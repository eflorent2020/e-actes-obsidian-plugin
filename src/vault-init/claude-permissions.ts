import { App, normalizePath } from "obsidian";
import type { LcmSettings } from "../settings";

/**
 * Réglage « Restreindre l'assistant au bac à sable » : règles `deny` de Claude Code (que Copilot lance dans le coffre)
 * dans `.claude/settings.json` du coffre. Interdits en lecture et en écriture : tous les dossiers du coffre sauf
 * 15 Bac à sable et 60 Documentation, l'export agenda.ics et .obsidian (réglages, dont les secrets de data.json).
 * Réglage « Autoriser les Notes des dossiers » : Notes/ de chaque dossier lisible et modifiable. Un refus de tout
 * l'arbre des dossiers (motif « ** ») ne peut pas être rouvert (ni par allow, ni par une exception « ! ») : on refuse
 * chaque élément d'un dossier (motif « <dossiers>/étoile/étoile »), puis l'exception « !<dossiers>/étoile/Notes »,
 * sans « ./ » (vérifié avec Claude Code en 2026-12 : _Dossier.md et Actes/ refusés, Notes/ lu et écrit). Le refus de
 * lecture vaut aussi pour la création d'un fichier : l'exception est posée en lecture ET en écriture.
 * Bash, WebFetch et WebSearch restent permis (choix du cabinet) : Bash pourrait lire ailleurs (`cat`), ce que la
 * version « bac à sable » d'AGENTS.md (templates/AGENTS-bac-a-sable.md) interdit (consigne, pas une barrière).
 * Les autres règles du fichier (celles du cabinet) ne sont jamais touchées ; les règles posées par le plugin sont
 * mémorisées dans son état (`claudeRules`) pour être retirées quand le réglage est désactivé.
 * Ces règles ne valent que pour Claude Code : Copilot avec un autre agent (OpenCode, Codex) ne les lit pas
 * (signalé par la liste de vérification de l'assistant, src/assistant-check.ts).
 * Fonctions pures testées (test/claude-permissions.test.ts).
 */

export const CLAUDE_SETTINGS_PATH = ".claude/settings.json";

/**
 * Sous-dossier de « 00 A classer » où l'assistant dépose les dictées reprises de l'enregistreur Plaud (skill
 * dictee-correspondance) : seule partie de « 00 A classer » ouverte à l'assistant, et seulement si le réglage
 * « Enregistreur Plaud » est actif (le reste de « 00 A classer » — courriels reçus — reste refusé).
 */
export const DICTEES_SUBFOLDER = "Dictées";
export const dicteesFolder = (s: Pick<LcmSettings, "inboxFolder">): string => normalizePath(`${s.inboxFolder}/${DICTEES_SUBFOLDER}`);

/** Premier niveau d'un chemin du coffre (« 20 Tableaux de bord/Agenda.base » → « 20 Tableaux de bord »). */
const top = (path: string) => normalizePath(path).split("/")[0];

/** Règles `deny` de la restriction au bac à sable, d'après l'arborescence fixe. (fonction pure, testée) */
export function sandboxDenyRules(s: LcmSettings): string[] {
  const allowed = new Set([top(s.sandboxFolder), top(s.delaisFolder)]); // 15 Bac à sable, 60 Documentation
  const folders = [s.inboxFolder, s.casesFolder, top(s.sidebarDashboard), s.officeFolder, s.peopleFolder, s.courtsFolder, s.archivesFolder]
    .map(top)
    .filter((f, i, all) => f && !allowed.has(f) && all.indexOf(f) === i);
  const cases = top(s.casesFolder);
  const inbox = top(s.inboxFolder);
  return [
    ...folders.flatMap((f) =>
      f === cases && s.claudianCaseNotes
        ? [`Read(${f}/*/*)`, `Read(!${f}/*/Notes)`, `Edit(${f}/*/*)`, `Edit(!${f}/*/Notes)`]
        : f === inbox && s.plaudMcp
          ? // dictées Plaud : même forme d'exception que les Notes des dossiers (un refus de « ** » ne se rouvre pas)
            [`Read(${f}/*)`, `Read(!${f}/${DICTEES_SUBFOLDER})`, `Edit(${f}/*)`, `Edit(!${f}/${DICTEES_SUBFOLDER})`]
          : [`Read(./${f}/**)`, `Edit(./${f}/**)`]
    ),
    `Read(./${normalizePath(s.icsPath)})`,
    "Read(./.obsidian/**)",
    "Edit(./.obsidian/**)",
  ];
}

/**
 * Règles `allow` de la restriction au bac à sable : ce qui est permis s'y fait sans demande de permission (moins de
 * fenêtres « Autoriser ? » dans Copilot) — écrire dans 15 Bac à sable, 60 Documentation (et les Notes des dossiers
 * si le réglage l'autorise), rechercher sur le web, les outils juridiques (serveur « alex »). Les refus (`deny`)
 * l'emportent toujours, dans tous les modes de Claude Code. WebFetch et Bash restent soumis à demande.
 * (fonction pure, testée)
 */
export function sandboxAllowRules(s: LcmSettings): string[] {
  const dirs = [top(s.sandboxFolder), top(s.delaisFolder)];
  const rules = dirs.flatMap((d) => [`Edit(./${d}/**)`, `Write(./${d}/**)`]);
  if (s.claudianCaseNotes) rules.push(`Edit(${top(s.casesFolder)}/*/Notes/**)`, `Write(${top(s.casesFolder)}/*/Notes/**)`);
  if (s.plaudMcp) rules.push(`Edit(./${dicteesFolder(s)}/**)`, `Write(./${dicteesFolder(s)}/**)`);
  return [...rules, "WebSearch", "mcp__alex__*"];
}

/**
 * Règles `allow` posées pendant la configuration initiale (onboarding, src/onboarding.ts) : l'assistant lit les
 * instructions cachées, modifie data.json du plugin et crée ou remplit la fiche de l'avocat par défaut
 * (`<peopleFolder>/Avocats/`, identité du cabinet) sans demande de permission. Retirées quand elle est terminée.
 * (fonction pure, testée)
 */
export function onboardingAllowRules(pluginDir: string, onboardingPath: string, peopleFolder: string): string[] {
  const data = normalizePath(`${pluginDir}/data.json`);
  const avocats = normalizePath(`${peopleFolder}/Avocats`);
  return [`Read(./${normalizePath(onboardingPath)})`, `Read(./${data})`, `Edit(./${data})`, `Read(./${avocats}/**)`, `Write(./${avocats}/**)`, `Edit(./${avocats}/**)`];
}

/**
 * Nouveau contenu de .claude/settings.json : dans la liste `permissions.<key>` (deny par défaut, ou allow), règles
 * `remove` (posées par le plugin auparavant) retirées, règles `add` ajoutées, sans doublon ; tout le reste conservé.
 * null si rien ne change. Lève une erreur si le fichier existant n'est pas un objet JSON (il n'est pas écrasé).
 * (fonction pure, testée)
 */
export function mergeDenyRules(current: string | null, add: string[], remove: string[], key: "deny" | "allow" = "deny"): string | null {
  const d = current?.trim() ? JSON.parse(current) : {};
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error(`${CLAUDE_SETTINGS_PATH} n'est pas un objet JSON`);
  const permissions = d.permissions && typeof d.permissions === "object" ? d.permissions : {};
  const before: string[] = Array.isArray(permissions[key]) ? permissions[key] : [];
  const kept = before.filter((r) => !remove.includes(r) || add.includes(r));
  const rules = [...kept, ...add.filter((r) => !kept.includes(r))];
  if (JSON.stringify(rules) === JSON.stringify(before)) return null;
  if (current === null && !rules.length) return null;
  const next = { ...d, permissions: { ...permissions, [key]: rules } };
  if (!rules.length) delete next.permissions[key];
  if (!Object.keys(next.permissions).length) delete next.permissions;
  return JSON.stringify(next, null, 2) + "\n";
}

/** Règles posées par le plugin : refus (restriction au bac à sable) et autorisations (configuration initiale). */
export interface ClaudeRules {
  deny: string[];
  allow: string[];
}

/** Refus puis autorisations du plugin fusionnés dans .claude/settings.json ; null si rien ne change. (fonction pure, testée) */
export function mergeClaudeRules(current: string | null, rules: ClaudeRules, previous: ClaudeRules): string | null {
  const afterDeny = mergeDenyRules(current, rules.deny, previous.deny, "deny");
  return mergeDenyRules(afterDeny ?? current, rules.allow, previous.allow, "allow") ?? afterDeny;
}

/**
 * Pose ou retire les règles du plugin ; renvoie les règles désormais posées (à mémoriser dans l'état).
 * `restricted` : restriction effective (réglage actif ET configuration initiale terminée) ; `allow` : autorisations
 * de la configuration initiale (vide une fois terminée).
 */
export async function ensureClaudePermissions(
  app: App,
  s: LcmSettings,
  previous: ClaudeRules,
  restricted: boolean,
  allow: string[] = []
): Promise<{ rules: ClaudeRules; changed: boolean }> {
  const rules = { deny: restricted ? sandboxDenyRules(s) : [], allow };
  const a = app.vault.adapter;
  const current = (await a.exists(CLAUDE_SETTINGS_PATH)) ? await a.read(CLAUDE_SETTINGS_PATH) : null;
  const next = mergeClaudeRules(current, rules, previous);
  if (next !== null) {
    if (!(await a.exists(".claude"))) await a.mkdir(".claude");
    await a.write(CLAUDE_SETTINGS_PATH, next);
  }
  return { rules, changed: next !== null };
}

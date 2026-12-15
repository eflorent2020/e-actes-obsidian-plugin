import { App, normalizePath } from "obsidian";
import type { LcmSettings } from "../settings";

/**
 * Réglage « Restreindre Claudian au bac à sable » : règles `deny` de Claude Code (que Claudian lance dans le coffre)
 * dans `.claude/settings.json` du coffre. Interdits en lecture et en écriture : tous les dossiers du coffre sauf
 * 15 Bac à sable et 60 Documentation, l'export agenda.ics et .obsidian (réglages, dont les secrets de data.json).
 * Réglage « Autoriser les Notes des dossiers » : Notes/ de chaque dossier lisible et modifiable. Un refus de tout
 * l'arbre des dossiers (motif « ** ») ne peut pas être rouvert (ni par allow, ni par une exception « ! ») : on refuse
 * chaque élément d'un dossier (motif « <dossiers>/étoile/étoile »), puis l'exception « !<dossiers>/étoile/Notes »,
 * sans « ./ » (vérifié avec Claude Code en 2026-12 : _Dossier.md et Actes/ refusés, Notes/ lu et écrit). Le refus de
 * lecture vaut aussi pour la création d'un fichier : l'exception est posée en lecture ET en écriture.
 * Bash, WebFetch et WebSearch restent permis (choix du cabinet) : Bash pourrait lire ailleurs (`cat`), ce que la
 * section « Mode bac à sable » d'AGENTS.md interdit (consigne, pas une barrière).
 * Les autres règles du fichier (celles du cabinet) ne sont jamais touchées ; les règles posées par le plugin sont
 * mémorisées dans son état (`claudeRules`) pour être retirées quand le réglage est désactivé.
 * Fonctions pures testées (test/claude-permissions.test.ts).
 */

export const CLAUDE_SETTINGS_PATH = ".claude/settings.json";

/** Premier niveau d'un chemin du coffre (« 20 Tableaux de bord/Agenda.base » → « 20 Tableaux de bord »). */
const top = (path: string) => normalizePath(path).split("/")[0];

/** Règles `deny` de la restriction au bac à sable, d'après l'arborescence fixe. (fonction pure, testée) */
export function sandboxDenyRules(s: LcmSettings): string[] {
  const allowed = new Set([top(s.sandboxFolder), top(s.delaisFolder)]); // 15 Bac à sable, 60 Documentation
  const folders = [s.inboxFolder, s.casesFolder, top(s.sidebarDashboard), s.officeFolder, s.peopleFolder, s.courtsFolder, s.archivesFolder]
    .map(top)
    .filter((f, i, all) => f && !allowed.has(f) && all.indexOf(f) === i);
  const cases = top(s.casesFolder);
  return [
    ...folders.flatMap((f) =>
      f === cases && s.claudianCaseNotes
        ? [`Read(${f}/*/*)`, `Read(!${f}/*/Notes)`, `Edit(${f}/*/*)`, `Edit(!${f}/*/Notes)`]
        : [`Read(./${f}/**)`, `Edit(./${f}/**)`]
    ),
    `Read(./${normalizePath(s.icsPath)})`,
    "Read(./.obsidian/**)",
    "Edit(./.obsidian/**)",
    // sauvegarde git (src/backup/) : copie compressée de tout le coffre, dossiers clients compris
    "Read(./.git/**)",
    "Edit(./.git/**)",
  ];
}

/**
 * Nouveau contenu de .claude/settings.json : règles `remove` (posées par le plugin auparavant) retirées, règles `add`
 * ajoutées, sans doublon ; tout le reste conservé. null si rien ne change. Lève une erreur si le fichier existant
 * n'est pas un objet JSON (il n'est pas écrasé). (fonction pure, testée)
 */
export function mergeDenyRules(current: string | null, add: string[], remove: string[]): string | null {
  const d = current?.trim() ? JSON.parse(current) : {};
  if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error(`${CLAUDE_SETTINGS_PATH} n'est pas un objet JSON`);
  const permissions = d.permissions && typeof d.permissions === "object" ? d.permissions : {};
  const before: string[] = Array.isArray(permissions.deny) ? permissions.deny : [];
  const kept = before.filter((r) => !remove.includes(r) || add.includes(r));
  const deny = [...kept, ...add.filter((r) => !kept.includes(r))];
  if (JSON.stringify(deny) === JSON.stringify(before)) return null;
  if (current === null && !deny.length) return null;
  const next = { ...d, permissions: { ...permissions, deny } };
  if (!deny.length) delete next.permissions.deny;
  if (!Object.keys(next.permissions).length) delete next.permissions;
  return JSON.stringify(next, null, 2) + "\n";
}

/** Pose ou retire les règles du plugin ; renvoie les règles désormais posées (à mémoriser dans l'état). */
export async function ensureClaudePermissions(app: App, s: LcmSettings, previous: string[]): Promise<{ rules: string[]; changed: boolean }> {
  const rules = s.claudianSandboxOnly ? sandboxDenyRules(s) : [];
  const a = app.vault.adapter;
  const current = (await a.exists(CLAUDE_SETTINGS_PATH)) ? await a.read(CLAUDE_SETTINGS_PATH) : null;
  const next = mergeDenyRules(current, rules, previous);
  if (next !== null) {
    if (!(await a.exists(".claude"))) await a.mkdir(".claude");
    await a.write(CLAUDE_SETTINGS_PATH, next);
  }
  return { rules, changed: next !== null };
}

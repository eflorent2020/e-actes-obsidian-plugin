import { App, Notice, TAbstractFile, normalizePath } from "obsidian";
import type AlexPlugin from "../main";
import type { LcmSettings } from "../settings";
import { PEOPLE_FOLDERS } from "../annuaire";
import { vocabTokens } from "../vocabulaire";
import agendaBase from "./templates/Agenda.base";
import audiencesBase from "./templates/Audiences.base";
import correspondanceBase from "./templates/Correspondance.base";
import echeancesBase from "./templates/Échéances.base";
import roleBase from "./templates/Rôle.base";
import facturesBase from "./templates/Factures.base";
import reglementsBase from "./templates/Règlements.base";
import tempsBase from "./templates/Temps non facturé.base";
import signatureNote from "./templates/Signature.md";
import invoiceModelNote from "./templates/Facture.md";
import standardPresentation from "./templates/Standard.docx";
import assignationDivorce from "./templates/Assignation en divorce JAF.md";
import { CATALOGUES, catalogueBasePath, delaiSeeds } from "../catalogues";
import { getVaultConfig, hasPropertyTypes, hasVaultConfig, propertyType, setPropertyType, setVaultConfig } from "../core/obsidian-internals";
import type { PluginState } from "../core/store";
import { SCHEMA } from "../schema";
import { ensureAgents } from "./agents";
import { seedSkills, skillsFolder, syncSkills } from "./skills";
import { CNB_MODELES, seedProvidedFiles } from "./modeles-cnb";
import { dicteesFolder, ensureClaudePermissions, sandboxAllowRules } from "./claude-permissions";
import { OPENCODE_CONFIG_PATH, ensureOpencodeConfig, opencodeMcpEntry, opencodePlaudEntry } from "./opencode-config";

/**
 * Structure « système » du coffre : dossiers racine numérotés et leur contenu par défaut.
 *
 * Au démarrage (et par la commande « Initialiser la structure du coffre »), tout élément ABSENT est créé ; rien
 * d'existant n'est jamais modifié, déplacé ni écrasé. Sur un coffre vide, le plugin installe donc l'arborescence
 * complète ; sur un coffre existant, il ne rajoute que ce qui manque.
 *
 * Les chemins viennent de src/arborescence.ts (emplacements fixes). Les modèles sont de vrais fichiers dans
 * `templates/` (embarqués dans main.js) ; `{{casesFolder}}` et `{{officeFolder}}` y sont remplacés par les réglages.
 * « 70 Archives » : le dossier et ses sous-dossiers vides (Agenda Cabinet, Dossiers, Personnes/<catégories>) ;
 * jamais de fichier dedans (règle 2 d'AGENTS.md).
 *
 * Instructions des assistants (AGENTS.md, contenu de l'éditeur, et CLAUDE.md) : créées ou mises à jour à chaque
 * passage (src/vault-init/agents.ts) ; les instructions propres au cabinet, sous la marque de fin, sont conservées.
 *
 * Réglages d'Obsidian dont le plugin dépend (VAULT_CONFIG, ex. « Détecter tous les types de fichiers » pour voir les
 * .docx exportés et les .msg) : appliqués une fois par coffre au démarrage (clé retenue dans l'état `vaultConfigApplied`,
 * un réglage que l'utilisateur désactive ensuite n'est pas réimposé), et à chaque commande « Initialiser la structure
 * du coffre ». API interne `vault.getConfig` / `vault.setConfig` (src/core/obsidian-internals.ts).
 */

export interface InitItem {
  kind: "folder" | "file";
  path: string;
  content?: string;
  /** Contenu binaire (modèle Word), à la place de `content`. */
  binary?: Uint8Array;
  /**
   * Contenu de départ : créé seulement si ce dossier vient d'être créé dans la même passe (coffre neuf, dossier
   * absent). Un élément que l'utilisateur a supprimé n'est donc jamais recréé au démarrage suivant.
   */
  seedOf?: string;
}

/** Délais de départ (défini dans catalogues.ts, réexporté pour les tests). */
export { delaiSeeds };

/** Tableaux de bord créés à côté de celui de l'agenda (nom de fichier → modèle). */
const DASHBOARDS: [string, string][] = [
  ["Rôle.base", roleBase],
  ["Échéances.base", echeancesBase],
  ["Audiences.base", audiencesBase],
  ["Correspondance.base", correspondanceBase],
];

/** Sous-dossier des tableaux de bord de la facturation, et ses vues (factures, règlements, temps non facturé). */
export const FACTURATION_DASHBOARD_DIR = "Facturation";
const FACTURATION_DASHBOARDS: [string, string][] = [
  ["Factures.base", facturesBase],
  ["Règlements.base", reglementsBase],
  ["Temps non facturé.base", tempsBase],
];

/** Sous-dossiers de la documentation. Modèles contient Présentations, Actes et Courriels (signature SMTP). */
export const DOCUMENTATION_SUBFOLDERS = ["Modèles", "Modèles/Présentations", "Modèles/Actes", "Modèles/Courriels", "Agent", "Agent/Skills"];

/**
 * Modèle Word de départ du dossier des présentations (export des actes, factures) : en-tête et pied de page génériques
 * (« [Nom du cabinet] »…) à personnaliser. Contenu de départ : créé seulement avec le dossier (coffre neuf).
 */
export const STANDARD_PRESENTATION = "Standard.docx";

/**
 * Modèle d'acte de départ (dossier `modelesFolder`) : créé seulement avec le dossier (coffre neuf). Ses variables
 * `{{prenom}}`… sont celles des modèles d'actes (src/modeles.ts), remplies à la génération : pas de `renderTemplate`.
 */
export const ACTE_MODEL_SEEDS: [string, string][] = [
  ["ASSIGNATION EN DIVORCE DEVANT LE JUGE AUX AFFAIRES FAMILIALES DU TRIBUNAL JUDICIAIRE DE LYON.md", assignationDivorce],
];

/** Sous-dossiers des archives (créés vides ; le contenu y est déplacé par l'utilisateur ou sur sa demande). */
export const ARCHIVE_SUBFOLDERS = ["Agenda Cabinet", "Dossiers", "Personnes"];

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

/**
 * Remplace les variables d'un modèle : `{{clé}}` par la valeur du réglage, `{{STATUT_ECHEANCE.A_FAIRE}}` par la
 * valeur du vocabulaire (src/vocabulaire.ts). Une variable inconnue reste telle quelle. (fonction pure)
 */
export function renderTemplate(t: string, s: LcmSettings): string {
  const vocab = vocabTokens();
  return t.replace(/\{\{([\w.]+)\}\}/g, (m, k: string) => {
    if (k in vocab) return vocab[k];
    const v = (s as unknown as Record<string, unknown>)[k];
    return typeof v === "string" ? v : m;
  });
}

/** Liste ordonnée (parents d'abord) des dossiers et fichiers système attendus. (fonction pure) */
export function vaultSpec(s: LcmSettings): InitItem[] {
  const n = (p: string) => normalizePath(p);
  const items: InitItem[] = [];
  const folder = (p: string) => p && items.push({ kind: "folder", path: n(p) });
  const file = (p: string, t: string) => items.push({ kind: "file", path: n(p), content: renderTemplate(t, s) });

  folder(s.inboxFolder);
  if (s.plaudMcp) folder(dicteesFolder(s)); // dictées de l'enregistreur Plaud (skill dictee-correspondance)
  folder(s.casesFolder);
  folder(s.sandboxFolder);

  const dash = dirOf(n(s.sidebarDashboard)) || "20 Tableaux de bord";
  folder(dash);
  file(s.sidebarDashboard, agendaBase);
  for (const [name, t] of DASHBOARDS) file(`${dash}/${name}`, t);
  folder(`${dash}/${FACTURATION_DASHBOARD_DIR}`);
  for (const [name, t] of FACTURATION_DASHBOARDS) file(`${dash}/${FACTURATION_DASHBOARD_DIR}/${name}`, t);

  folder(s.officeFolder);

  folder(s.peopleFolder);
  for (const { folder: sub } of PEOPLE_FOLDERS) folder(`${s.peopleFolder}/${sub}`);

  folder(s.courtsFolder);

  const doc = dirOf(n(s.delaisFolder)) || "60 Documentation";
  folder(doc);
  for (const sub of DOCUMENTATION_SUBFOLDERS) folder(`${doc}/${sub}`);
  folder(dirOf(n(s.mailSignature)));
  file(s.mailSignature, signatureNote); // signature des courriels SMTP, créée si elle manque (jamais réécrite)
  folder(dirOf(n(s.invoiceModel)));
  file(s.invoiceModel, invoiceModelNote); // modèle de la facture imprimée, créé s'il manque (jamais réécrit)
  const pres = n(s.presentationsFolder);
  folder(pres);
  items.push({ kind: "file", path: n(`${pres}/${STANDARD_PRESENTATION}`), binary: standardPresentation, seedOf: pres });
  const actes = n(s.modelesFolder);
  folder(actes);
  for (const [name, content] of ACTE_MODEL_SEEDS) items.push({ kind: "file", path: n(`${actes}/${name}`), content, seedOf: actes });
  // catalogues (src/catalogues.ts : actions, délais, fiches de personnes) : le dossier et sa vue .base à côté ;
  // contenu de départ (`seeds` : actions, délais, matières, actes) seulement dans un dossier neuf
  for (const c of CATALOGUES) {
    const dir = n(c.folder(s) || "");
    if (!dir || dir === "/") continue;
    folder(dir);
    file(catalogueBasePath(dir), c.baseTemplate.split("{{catalogueFolder}}").join(dir));
    for (const d of c.seeds?.(s) ?? []) items.push({ kind: "file", path: n(`${dir}/${d.name}.md`), content: d.content, seedOf: dir });
  }

  folder(s.archivesFolder);
  for (const sub of ARCHIVE_SUBFOLDERS) folder(`${s.archivesFolder}/${sub}`);
  for (const { folder: sub } of PEOPLE_FOLDERS) folder(`${s.archivesFolder}/Personnes/${sub}`);

  // dédoublonne (deux réglages peuvent désigner le même dossier) en gardant le premier
  const seen = new Set<string>();
  return items.filter((it) => !seen.has(it.path.toLowerCase()) && seen.add(it.path.toLowerCase()));
}

/** Réglage d'Obsidian (`.obsidian/app.json`) attendu par le plugin. */
export interface VaultConfigItem {
  key: string;
  value: unknown;
  label: string;
}

export const VAULT_CONFIG: VaultConfigItem[] = [
  {
    key: "showUnsupportedFiles",
    value: true,
    label: "Fichiers et liens → Détecter tous les types de fichiers (.docx exportés, .msg… visibles dans l'explorateur)",
  },
];

/**
 * Réglages à appliquer : différents de la valeur attendue, et pas déjà appliqués une fois au démarrage
 * (`force` = commande : tous). (fonction pure, testée)
 */
export function configToApply(current: (key: string) => unknown, applied: string[], force: boolean, spec: VaultConfigItem[] = VAULT_CONFIG): VaultConfigItem[] {
  return spec.filter((c) => current(c.key) !== c.value && (force || !applied.includes(c.key)));
}

/** Applique les réglages d'Obsidian attendus ; met à jour `vaultConfigApplied`. Jamais d'exception. */
export function ensureVaultConfig(app: App, s: Pick<PluginState, "vaultConfigApplied">, force: boolean): { changed: string[]; failed: string[]; settingsDirty: boolean } {
  const changed: string[] = [];
  const failed: string[] = [];
  if (!hasVaultConfig(app)) return { changed, failed: VAULT_CONFIG.map((c) => `${c.label} (API d'Obsidian indisponible)`), settingsDirty: false };
  for (const c of configToApply((k) => getVaultConfig(app, k), s.vaultConfigApplied, force)) {
    try {
      setVaultConfig(app, c.key, c.value);
      changed.push(c.label);
    } catch (e) {
      failed.push(`${c.label} (${(e as Error).message})`);
    }
  }
  const before = s.vaultConfigApplied.length;
  s.vaultConfigApplied = [...new Set([...s.vaultConfigApplied, ...VAULT_CONFIG.map((c) => c.key)])];
  return { changed, failed, settingsDirty: s.vaultConfigApplied.length !== before };
}

/** Propriétés numériques du schéma (tous types de notes), à déclarer « nombre » dans Obsidian. (fonction pure, testée) */
export function numberProperties(): string[] {
  const keys = new Set<string>();
  for (const fields of Object.values(SCHEMA)) for (const [k, f] of Object.entries(fields)) if (f.kind === "number") keys.add(k);
  return [...keys].sort();
}

/** Propriétés « date et heure » du schéma (type Obsidian « datetime »). (fonction pure, testée) */
export function datetimeProperties(): string[] {
  const keys = new Set<string>();
  for (const fields of Object.values(SCHEMA)) for (const [k, f] of Object.entries(fields)) if (f.kind === "datetime") keys.add(k);
  return [...keys].sort();
}

/** Propriétés dont le type Obsidian n'est pas encore « datetime ». (fonction pure, testée) */
export function datetimeTypesToSet(current: (key: string) => string | undefined): string[] {
  return datetimeProperties().filter((k) => current(k) !== "datetime");
}

/** Propriétés dont le type Obsidian n'est pas encore « number ». (fonction pure, testée) */
export function numberTypesToSet(current: (key: string) => string | undefined): string[] {
  return numberProperties().filter((k) => current(k) !== "number");
}

/**
 * Type « nombre » des propriétés numériques du schéma dans le panneau Propriétés d'Obsidian (saisie numérique,
 * tri) : appliqué à chaque démarrage et par la commande, le schéma fait foi. Jamais d'exception.
 */
export function ensurePropertyTypes(app: App): { changed: string[]; failed: string[] } {
  if (!hasPropertyTypes(app)) return { changed: [], failed: ["types des propriétés (API d'Obsidian indisponible)"] };
  const changed: string[] = [];
  const failed: string[] = [];
  const wanted: [string, string][] = [
    ...numberTypesToSet((key) => propertyType(app, key)).map((k): [string, string] => [k, "number"]),
    ...datetimeTypesToSet((key) => propertyType(app, key)).map((k): [string, string] => [k, "datetime"]),
  ];
  for (const [k, type] of wanted) {
    try {
      setPropertyType(app, k, type);
      changed.push(k);
    } catch (e) {
      failed.push(`${k} (${(e as Error).message})`);
    }
  }
  return { changed, failed };
}

/**
 * Fichiers de départ que le plugin crée dans un coffre neuf (chemin → contenu) : un tel fichier encore intact est
 * remplacé par la version de la sauvegarde quand le coffre la rejoint (src/backup/pull.ts, isStarter).
 */
export function starterFiles(s: LcmSettings): Map<string, Uint8Array> {
  const te = new TextEncoder();
  return new Map(vaultSpec(s).filter((it) => it.kind === "file").map((it) => [it.path, it.binary ?? te.encode(it.content ?? "")]));
}

/**
 * Contenu de départ (`seedOf` : modèles, catalogues…), jamais recréé une fois supprimé : chemins. Un tel fichier resté
 * intact mais absent de la sauvegarde rejointe avait été supprimé ailleurs : il est retiré ici plutôt que renvoyé.
 */
export function seedPaths(s: LcmSettings): Set<string> {
  return new Set(vaultSpec(s).filter((it) => it.kind === "file" && it.seedOf).map((it) => it.path));
}

/** Contenu identique au fichier de départ (fins de ligne CRLF / LF confondues pour un texte). (fonction pure, testée) */
export function isStarterContent(starter: Uint8Array | undefined, data: Uint8Array): boolean {
  if (!starter) return false;
  if (starter.length === data.length && starter.every((b, i) => b === data[i])) return true;
  const td = new TextDecoder("utf-8", { fatal: false });
  const norm = (b: Uint8Array) => td.decode(b).replace(/\r\n/g, "\n");
  return norm(starter) === norm(data);
}

/** Crée les éléments absents. Renvoie les chemins créés et les échecs (jamais d'exception). */
export async function ensureVaultStructure(app: App, s: LcmSettings): Promise<{ created: string[]; failed: string[] }> {
  const created: string[] = [];
  const failed: string[] = [];
  const exists = (p: string) => app.vault.getAbstractFileByPath(p) !== null;
  const createdNow = new Set<string>();
  for (const it of vaultSpec(s)) {
    if (exists(it.path)) continue;
    if (it.seedOf && !createdNow.has(it.seedOf)) continue; // contenu de départ : seulement dans un dossier neuf
    try {
      // parents manquants (chemin de réglage imbriqué) : créés au passage
      const parts = it.path.split("/");
      for (let i = 1; i < parts.length; i++) {
        const parent = parts.slice(0, i).join("/");
        if (!exists(parent)) {
          await app.vault.createFolder(parent);
          created.push(parent + "/");
        }
      }
      if (it.kind === "folder") {
        await app.vault.createFolder(it.path);
        createdNow.add(it.path);
      }
      else if (it.binary) await app.vault.createBinary(it.path, it.binary.slice().buffer);
      else await app.vault.create(it.path, it.content ?? "");
      created.push(it.kind === "folder" ? it.path + "/" : it.path);
    } catch (e) {
      // ex. même nom avec une autre casse sous Windows : on n'écrase rien
      failed.push(`${it.path} (${(e as Error).message})`);
    }
  }
  return { created, failed };
}

/** Commande + lancement (appelé par main.ts après la réparation des réglages). */
export class VaultInit {
  constructor(private plugin: AlexPlugin) {}

  register(): void {
    this.plugin.addCommand({
      id: "initialiser-structure",
      name: "Initialiser la structure du coffre (dossiers système manquants)",
      callback: () => void this.run(true),
    });
    // skills modifiées dans 60 Documentation/Agent/Skills : copies des agents mises à jour (src/vault-init/skills.ts)
    const p = this.plugin;
    const inSkills = (path: string) => path.startsWith(`${skillsFolder(p.settings.delaisFolder)}/`);
    const onChange = (file: TAbstractFile, oldPath?: string) => {
      if (inSkills(file.path) || (oldPath !== undefined && inSkills(oldPath))) this.scheduleSkillSync();
    };
    p.registerEvent(p.app.vault.on("create", (f) => onChange(f)));
    p.registerEvent(p.app.vault.on("modify", (f) => onChange(f)));
    p.registerEvent(p.app.vault.on("delete", (f) => onChange(f)));
    p.registerEvent(p.app.vault.on("rename", (f, old) => onChange(f, old)));
  }

  private skillTimer: number | null = null;

  /** Copies des skills mises à jour 10 secondes après la dernière modification de la source (saisie terminée). */
  private scheduleSkillSync(): void {
    if (this.skillTimer !== null) window.clearTimeout(this.skillTimer);
    this.skillTimer = window.setTimeout(() => {
      this.skillTimer = null;
      void this.syncSkillCopies();
    }, 10_000);
  }

  private async syncSkillCopies(): Promise<void> {
    const p = this.plugin;
    const r = await syncSkills(p.app, skillsFolder(p.settings.delaisFolder));
    if (r.changed.length) await p.log("info", "structure", `skills : ${r.changed.join(" ; ")}`);
    if (r.failed.length) {
      await p.log("warn", "structure", `skills non copiées : ${r.failed.join(" ; ")}`);
      new Notice(`alex-app.fr : skills non copiées pour l'assistant\n${r.failed.join("\n")}`, 10000);
    }
    await p.copilot.refreshSkills();
  }

  /** Règles de Claude Code (.claude/settings.json) d'après les réglages et la configuration initiale ; état mis à jour. */
  private async claudeRules(): Promise<boolean> {
    const p = this.plugin;
    const previous = { deny: p.state.claudeRules, allow: p.state.claudeAllowRules };
    const allow = [...p.onboarding.allowRules, ...(p.onboarding.restricted ? sandboxAllowRules(p.settings) : [])];
    const perms = await ensureClaudePermissions(p.app, p.settings, previous, p.onboarding.restricted, allow);
    if (JSON.stringify(perms.rules) !== JSON.stringify(previous)) {
      p.state.claudeRules = perms.rules.deny;
      p.state.claudeAllowRules = perms.rules.allow;
      await p.saveSettings();
    }
    return (await this.opencodeRules()) || perms.changed;
  }

  /**
   * Mêmes protections pour l'agent OpenCode de Copilot (modèle compatible OpenAI) : .opencode/opencode.json, posé
   * quel que soit l'agent choisi (l'utilisateur peut en changer dans Copilot). Jamais d'exception.
   */
  private async opencodeRules(): Promise<boolean> {
    const p = this.plugin;
    try {
      const r = await ensureOpencodeConfig(p.app, p.settings, p.state.opencodeRules, {
        restricted: p.onboarding.restricted,
        onboarding: p.onboarding.pending,
        pluginDir: p.manifest.dir ?? ".obsidian/plugins/alex",
        mcp: p.settings.assistantMcp ? opencodeMcpEntry(p.account.endpoints) : null,
        plaud: p.settings.plaudMcp ? opencodePlaudEntry() : null,
      });
      if (JSON.stringify(r.rules) !== JSON.stringify(p.state.opencodeRules)) {
        p.state.opencodeRules = r.rules;
        await p.saveSettings();
      }
      return r.changed;
    } catch (e) {
      await p.log("error", "structure", `${OPENCODE_CONFIG_PATH} non modifié`, e);
      return false;
    }
  }

  /** Outils juridiques activés / désactivés : serveur « Alex » d'OpenCode mis à jour. */
  async applyOpencodeMcp(): Promise<void> {
    await this.opencodeRules();
  }

  /** AGENTS.md (section bac à sable ou configuration initiale) et instructions cachées de la configuration. */
  private async agents(): Promise<{ changed: string[]; failed: string[] }> {
    const p = this.plugin;
    await p.onboarding.writeInstructions();
    return ensureAgents(p.app, p.manifest.dir ?? "", p.onboarding.restricted, p.settings.claudianCaseNotes, p.onboarding.pending);
  }

  /**
   * Restriction de l'assistant modifiée (réglage, ou configuration initiale terminée / relancée) : règles et AGENTS.md
   * mis à jour aussitôt. `notice` : message sur la restriction (pas à la fin de la configuration, qui a le sien).
   */
  async applyClaudeRestriction(notice = true): Promise<void> {
    const p = this.plugin;
    const restricted = p.onboarding.restricted;
    try {
      await this.claudeRules();
    } catch (e) {
      await p.log("error", "structure", ".claude/settings.json non modifié", e);
      new Notice(`.claude/settings.json : ${(e as Error).message}`);
    }
    await this.agents();
    const pending = p.onboarding.pending && p.settings.claudianSandboxOnly ? " (suspendue pendant la configuration initiale)" : "";
    await p.log("info", "structure", restricted ? "assistant restreint au bac à sable (.claude/settings.json)" : `restriction de l'assistant retirée${pending}`);
    if (notice) new Notice(restricted ? "Assistant restreint au bac à sable : ouvrir une nouvelle conversation dans Copilot." : `Restriction de l'assistant retirée${pending} : ouvrir une nouvelle conversation dans Copilot.`);
  }

  /** `verbose` : notice même si rien n'a été créé (commande). */
  async run(verbose: boolean): Promise<void> {
    const p = this.plugin;
    const { created, failed } = await ensureVaultStructure(p.app, p.settings);
    const config = ensureVaultConfig(p.app, p.state, verbose);
    if (config.settingsDirty) await p.saveSettings();
    failed.push(...config.failed);
    const types = ensurePropertyTypes(p.app);
    failed.push(...types.failed);
    if (types.changed.length) config.changed.push(`Type « nombre » : ${types.changed.join(", ")}`);
    const agents = await this.agents();
    try {
      if (await this.claudeRules()) {
        created.push(
          p.onboarding.restricted
            ? ".claude/settings.json, .opencode/opencode.json : assistant restreint au bac à sable"
            : p.onboarding.pending
              ? ".claude/settings.json : configuration initiale (restriction suspendue)"
              : ".claude/settings.json : restriction de l'assistant retirée"
        );
      }
    } catch (e) {
      failed.push(`.claude/settings.json (${(e as Error).message})`);
    }
    failed.push(...agents.failed);
    created.push(...agents.changed);
    const skills = await seedSkills(p.app, skillsFolder(p.settings.delaisFolder), p.state.skillHashes, p.settings.skillsRemoved);
    if (JSON.stringify(skills.hashes) !== JSON.stringify(p.state.skillHashes) || JSON.stringify(skills.removed) !== JSON.stringify(p.settings.skillsRemoved)) {
      p.state.skillHashes = skills.hashes;
      p.settings.skillsRemoved = skills.removed;
      await p.saveSettings();
    }
    // modèles d'actes du CNB (dossier CNB/<année>/<acte>/ des modèles d'actes) : mêmes règles que les skills
    const cnb = await seedProvidedFiles(p.app, normalizePath(p.settings.modelesFolder), CNB_MODELES, p.state.skillHashes, p.settings.modelesRemoved);
    if (JSON.stringify(cnb.hashes) !== JSON.stringify(p.state.skillHashes) || JSON.stringify(cnb.removed) !== JSON.stringify(p.settings.modelesRemoved)) {
      p.state.skillHashes = cnb.hashes;
      p.settings.modelesRemoved = cnb.removed;
      await p.saveSettings();
    }
    failed.push(...cnb.failed);
    created.push(...cnb.changed);
    if (cnb.kept.length) await p.log("info", "structure", `modèle du CNB modifié par le cabinet, conservé : ${cnb.kept.join(" ; ")}`);
    const copies = await syncSkills(p.app, skillsFolder(p.settings.delaisFolder));
    failed.push(...copies.failed);
    created.push(...copies.changed);
    if (copies.skipped.length) await p.log("info", "structure", `skill déjà posée autrement (lien de Copilot ou du cabinet), non copiée : ${copies.skipped.join(" ; ")}`);
    await p.copilot.refreshSkills();
    failed.push(...skills.failed);
    created.push(...skills.changed);
    if (skills.kept.length) await p.log("info", "structure", `skill modifiée par le cabinet, conservée : ${skills.kept.join(" ; ")}`);
    if (created.length) await p.log("info", "structure", `créé : ${created.join(" ; ")}`);
    if (config.changed.length) await p.log("info", "structure", `réglage d'Obsidian activé : ${config.changed.join(" ; ")}`);
    if (failed.length) await p.log("warn", "structure", `non créé : ${failed.join(" ; ")}`);
    // ce qui est créé ou activé n'est que journalisé (pas de notice) ; seuls les échecs sont signalés
    if (failed.length) {
      new Notice(`alex-app.fr : structure du coffre\nNon créé(s) :\n${failed.map((f) => `• ${f}`).join("\n")}`, 0);
    } else if (verbose) {
      const n = created.length + config.changed.length;
      new Notice(n ? `alex-app.fr : structure du coffre complétée (${n} élément(s), détail dans le journal).` : "alex-app.fr : structure du coffre complète, rien à créer.");
    }
  }
}

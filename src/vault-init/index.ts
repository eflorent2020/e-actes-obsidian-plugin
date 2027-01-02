import { App, Notice, Platform, TAbstractFile, TFile, normalizePath, parseYaml, stringifyYaml } from "obsidian";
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
import { CATALOGUES, catalogueBasePath } from "../catalogues";
import { withCalendarView } from "../agenda-calendar";
import { defaultActionColor, isColor, withColorColumn } from "../couleurs";
import { getVaultConfig, hasPropertyTypes, hasVaultConfig, hideRibbonItems, propertyType, ribbonItems, setPropertyType, setVaultConfig, type RibbonItem } from "../core/obsidian-internals";
import type { PluginState } from "../core/store";
import { SCHEMA } from "../schema";
import { ensureAgents } from "./agents";
import { seedSkills, skillsFolder, syncSkills } from "./skills";
import { CNB_MODELES, seedProvidedFiles } from "./modeles-cnb";
import { dicteesFolder, ensureClaudePermissions, sandboxAllowRules } from "./claude-permissions";
import { ensureRelais } from "./relais-bodacc";
import { relaisActif, syncRelais } from "../anonymisation";
import { OPENCODE_CONFIG_PATH, ensureOpencodeConfig, opencodeMcpEntry, opencodePlaudEntry } from "./opencode-config";
import type { DemandesCmd } from "./agents";
import { demandeUri, launchCommand } from "../anonymisation/demandes-core";

/** Commandes de demande écrites dans la consigne du bac à sable (système et coffre de ce poste), ou null si désactivé. */
export function demandesCmd(p: AlexPlugin): DemandesCmd | null {
  if (!p.settings.demandesAssistant || !p.settings.claudianSandboxOnly) return null;
  const platform = Platform.isWin ? "win32" : Platform.isMacOS ? "darwin" : "linux";
  const vault = p.app.vault.getName();
  const cmd = (op: "anonymiser" | "deanonymiser") => launchCommand(platform, demandeUri(vault, op, "AAAA-NNN"));
  return { anonymiser: cmd("anonymiser"), deanonymiser: cmd("deanonymiser") };
}

/**
 * Structure « système » du coffre : dossiers racine numérotés et leur contenu par défaut.
 *
 * Au démarrage (et par la commande « Initialiser la structure du coffre »), tout élément ABSENT est créé ; rien
 * d'existant n'est jamais modifié, déplacé ni écrasé. Sur un coffre vide, le plugin installe donc l'arborescence
 * complète ; sur un coffre existant, il ne rajoute que ce qui manque.
 *
 * Les chemins viennent de src/arborescence.ts (emplacements fixes). Les modèles sont de vrais fichiers dans
 * `templates/` (embarqués dans main.js) ; `{{casesFolder}}` et `{{officeFolder}}` y sont remplacés par les réglages.
 * « 70 Archives » : le dossier et son sous-dossier vide Dossiers/ (les fiches de personnes sont dans les zip des
 * dossiers archivés) ; jamais de fichier dedans (règle 2 d'AGENTS.md).
 *
 * Instructions des assistants (AGENTS.md, contenu de l'éditeur, et CLAUDE.md) : créées ou mises à jour à chaque
 * passage (src/vault-init/agents.ts) ; les instructions propres au cabinet, sous la marque de fin, sont conservées.
 *
 * Réglages d'Obsidian dont le plugin dépend (VAULT_CONFIG, ex. « Détecter tous les types de fichiers » pour voir les
 * .docx exportés et les .msg) : appliqués une fois par coffre au démarrage (clé retenue dans l'état `vaultConfigApplied`,
 * un réglage que l'utilisateur désactive ensuite n'est pas réimposé), et à chaque commande « Initialiser la structure
 * du coffre ». API interne `vault.getConfig` / `vault.setConfig` (src/core/obsidian-internals.ts).
 * Boutons du ruban sans usage au cabinet (RIBBON_HIDDEN : vue graphique, canvas…) : masqués selon la même règle (une
 * fois par coffre, clé « ribbon:<plugin> » dans `vaultConfigApplied` ; l'utilisateur peut les réafficher par le clic
 * droit sur le ruban), API interne `workspace.leftRibbon`.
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

/** Tableaux de bord créés à côté de celui de l'agenda (nom de fichier → modèle). */
const DASHBOARDS: [string, string][] = [
  ["Rôle.base", roleBase],
  ["Échéances.base", echeancesBase],
  ["Audiences.base", audiencesBase],
  ["Correspondance.base", correspondanceBase],
];

/** Sous-dossier des tableaux de bord de la facturation, et ses vues (factures, règlements, temps non facturé). */
const FACTURATION_DASHBOARD_DIR = "Facturation";
const FACTURATION_DASHBOARDS: [string, string][] = [
  ["Factures.base", facturesBase],
  ["Règlements.base", reglementsBase],
  ["Temps non facturé.base", tempsBase],
];

/** Sous-dossiers de la documentation. Modèles contient Présentations, Actes et Courriels (signature SMTP). */
const DOCUMENTATION_SUBFOLDERS = ["Modèles", "Modèles/Présentations", "Modèles/Actes", "Modèles/Courriels", "Agent", "Agent/Skills"];

/**
 * Modèle Word de départ du dossier des présentations (export des actes, factures) : en-tête et pied de page génériques
 * (« [Nom du cabinet] »…) à personnaliser. Contenu de départ : créé seulement avec le dossier (coffre neuf).
 */
export const STANDARD_PRESENTATION = "Standard.docx";

/**
 * Modèle d'acte de départ (dossier `modelesFolder`) : créé seulement avec le dossier (coffre neuf). Ses variables
 * `{{prenom}}`… sont celles des modèles d'actes (src/modeles.ts), remplies à la génération : pas de `renderTemplate`.
 */
const ACTE_MODEL_SEEDS: [string, string][] = [
  ["ASSIGNATION EN DIVORCE DEVANT LE JUGE AUX AFFAIRES FAMILIALES DU TRIBUNAL JUDICIAIRE DE LYON.md", assignationDivorce],
];

/** Sous-dossier des archives (créé vide), où « Archiver … » range les zip (src/archive.ts). */
const ARCHIVE_SUBFOLDER = "Dossiers";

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
  /** Contenu de départ du dossier `dir` (InitItem.seedOf) : texte tel quel, ou binaire. */
  const seed = (dir: string, name: string, content: string | Uint8Array) =>
    items.push({ kind: "file", path: n(`${dir}/${name}`), seedOf: dir, ...(typeof content === "string" ? { content } : { binary: content }) });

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

  const doc = dirOf(n(s.delaisFolder)) || "60 Documentation";
  folder(doc);
  folder(s.courtsFolder); // 60 Documentation/Juridictions
  for (const sub of DOCUMENTATION_SUBFOLDERS) folder(`${doc}/${sub}`);
  folder(dirOf(n(s.mailSignature)));
  file(s.mailSignature, signatureNote); // signature des courriels SMTP, créée si elle manque (jamais réécrite)
  folder(dirOf(n(s.invoiceModel)));
  file(s.invoiceModel, invoiceModelNote); // modèle de la facture imprimée, créé s'il manque (jamais réécrit)
  const pres = n(s.presentationsFolder);
  folder(pres);
  seed(pres, STANDARD_PRESENTATION, standardPresentation);
  const actes = n(s.modelesFolder);
  folder(actes);
  for (const [name, content] of ACTE_MODEL_SEEDS) seed(actes, name, content);
  // catalogues (src/catalogues.ts : actions, délais, fiches de personnes) : le dossier et sa vue .base à côté ;
  // contenu de départ (`seeds` : actions, délais, matières, actes) seulement dans un dossier neuf
  for (const c of CATALOGUES) {
    const dir = n(c.folder(s) || "");
    if (!dir || dir === "/") continue;
    folder(dir);
    if (c.baseTemplate) file(catalogueBasePath(dir), c.baseTemplate.split("{{catalogueFolder}}").join(dir));
    for (const d of c.seeds?.(s) ?? []) seed(dir, `${d.name}.md`, d.content);
  }

  folder(s.archivesFolder);
  folder(`${s.archivesFolder}/${ARCHIVE_SUBFOLDER}`);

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

/** Types Obsidian imposés par le schéma : « nombre » et « date et heure ». */
export type SchemaPropertyType = "number" | "datetime" | "color";

/**
 * Boutons du ruban masqués (id du plugin, première partie de l'id du bouton : indépendant de la langue) : vue
 * graphique, nouveau canvas, note quotidienne, insérer un modèle, nouvelle base, Templater, Copilot (remplacé par le
 * bouton de l'assistant, ui/sidebar-buttons.ts).
 */
export const RIBBON_HIDDEN = ["graph", "canvas", "daily-notes", "templates", "bases", "templater-obsidian", "copilot"];

const ribbonKey = (item: RibbonItem) => `ribbon:${item.id.split(":")[0]}`;

/**
 * Boutons du ruban à masquer : de RIBBON_HIDDEN, encore visibles, et pas déjà masqués une fois au démarrage
 * (`force` = commande : tous). (fonction pure, testée)
 */
export function ribbonToHide(items: RibbonItem[], applied: string[], force: boolean, hidden: string[] = RIBBON_HIDDEN): RibbonItem[] {
  return items.filter((it) => hidden.includes(it.id.split(":")[0]) && !it.hidden && (force || !applied.includes(ribbonKey(it))));
}

/**
 * Masque les boutons du ruban de RIBBON_HIDDEN ; retient dans `vaultConfigApplied` ceux qui existent (un plugin chargé
 * plus tard est traité au passage suivant). Jamais d'exception.
 */
export function ensureRibbon(app: App, s: Pick<PluginState, "vaultConfigApplied">, force: boolean): { changed: string[]; failed: string[]; settingsDirty: boolean } {
  const items = ribbonItems(app);
  if (!items) return { changed: [], failed: ["boutons du ruban (API d'Obsidian indisponible)"], settingsDirty: false };
  const todo = ribbonToHide(items, s.vaultConfigApplied, force);
  const changed: string[] = [];
  const failed: string[] = [];
  try {
    if (todo.length) hideRibbonItems(app, todo);
    if (todo.length) changed.push(`Ruban : masqué ${todo.map((it) => it.id.split(":").slice(1).join(":")).join(", ")}`);
  } catch (e) {
    failed.push(`boutons du ruban (${(e as Error).message})`);
  }
  const before = s.vaultConfigApplied.length;
  const seen = items.filter((it) => RIBBON_HIDDEN.includes(it.id.split(":")[0])).map(ribbonKey);
  s.vaultConfigApplied = [...new Set([...s.vaultConfigApplied, ...seen])];
  return { changed, failed, settingsDirty: s.vaultConfigApplied.length !== before };
}

/**
 * Mise à jour d'un coffre existant faite une seule fois (clé retenue dans `vaultConfigApplied`) : ce que l'utilisateur
 * défait ensuite n'est pas refait. `run` renvoie le libellé du changement, ou null s'il n'y avait rien à faire.
 * Erreur : journalisée, réessayée au démarrage suivant. Jamais d'exception.
 */
async function once(plugin: AlexPlugin, key: string, what: string, run: () => Promise<string | null>): Promise<string | null> {
  const state = plugin.state;
  if (state.vaultConfigApplied.includes(key)) return null;
  let done: string | null;
  try {
    done = await run();
  } catch (e) {
    await plugin.log("warn", "structure", `${what} : non fait`, e);
    return null;
  }
  state.vaultConfigApplied = [...state.vaultConfigApplied, key];
  await plugin.saveSettings();
  return done;
}

/** Fichier .base modifié par `transform` (objet YAML → nouvel objet, ou null si rien à changer). */
async function editBase(app: App, path: string, transform: (doc: Record<string, unknown>) => Record<string, unknown> | null): Promise<boolean> {
  const f = app.vault.getAbstractFileByPath(normalizePath(path));
  if (!(f instanceof TFile)) return false;
  let changed = false;
  await app.vault.process(f, (text) => {
    const next = transform((parseYaml(text) ?? {}) as Record<string, unknown>);
    changed = !!next;
    return next ? stringifyYaml(next) : text;
  });
  return changed;
}

/**
 * Mises à jour des coffres existants (les modèles les ont déjà pour un coffre neuf), une fois chacune :
 *  - Agenda.base : onglet « Calendrier », en premier : vue par défaut (seulement avec l'API des vues Bases, Obsidian
 *    1.10+ ; clé « -defaut » : il est aussi remis en tête là où une version précédente l'avait ajouté en dernier) ;
 *  - Actions.base : colonne « Couleur » ;
 *  - actions du catalogue sans couleur : couleur de leur famille (src/couleurs.ts), si l'action est connue.
 * Renvoie les libellés des changements.
 */
export async function upgradeVault(plugin: AlexPlugin): Promise<string[]> {
  const { app, settings: s } = plugin;
  const out: (string | null)[] = [];
  if (typeof plugin.registerBasesView === "function")
    out.push(await once(plugin, "base:agenda-calendrier-defaut", "onglet Calendrier", async () => ((await editBase(app, s.sidebarDashboard, withCalendarView)) ? `${s.sidebarDashboard} : onglet Calendrier par défaut` : null)));
  const actionsBase = catalogueBasePath(s.actionsFolder);
  out.push(await once(plugin, "base:actions-couleur", "colonne Couleur", async () => ((await editBase(app, actionsBase, withColorColumn)) ? `${actionsBase} : colonne Couleur` : null)));
  out.push(
    await once(plugin, "actions:couleur", "couleurs des actions", async () => {
      let n = 0;
      for (const f of app.vault.getMarkdownFiles()) {
        if (!f.path.startsWith(normalizePath(s.actionsFolder) + "/")) continue;
        const fm = app.metadataCache.getFileCache(f)?.frontmatter;
        const color = fm?.type === "action" && !isColor(fm.couleur) ? defaultActionColor(String(fm.code ?? f.basename)) : null;
        if (!color) continue;
        await app.fileManager.processFrontMatter(f, (m: Record<string, unknown>) => (m.couleur = color));
        n++;
      }
      return n ? `couleur ajoutée à ${n} action(s)` : null;
    })
  );
  return out.filter((x): x is string => !!x);
}

/** Propriétés du schéma (tous types de notes) de ce type, triées. (fonction pure, testée) */
export function schemaProperties(type: SchemaPropertyType): string[] {
  const keys = new Set<string>();
  for (const fields of Object.values(SCHEMA)) for (const [k, f] of Object.entries(fields)) if (f.kind === type) keys.add(k);
  return [...keys].sort();
}

/** Propriétés de ce type dont le type Obsidian (`current`) est différent. (fonction pure, testée) */
export function propertyTypesToSet(type: SchemaPropertyType, current: (key: string) => string | undefined): string[] {
  return schemaProperties(type).filter((k) => current(k) !== type);
}

/**
 * Types des propriétés du schéma dans le panneau Propriétés d'Obsidian (« nombre » : saisie numérique, tri ; « date
 * et heure » ; « couleur » : sélecteur de couleur) : appliqués à chaque démarrage et par la commande, le schéma fait foi. Jamais d'exception.
 */
export function ensurePropertyTypes(app: App): { changed: string[]; failed: string[] } {
  if (!hasPropertyTypes(app)) return { changed: [], failed: ["types des propriétés (API d'Obsidian indisponible)"] };
  const changed: string[] = [];
  const failed: string[] = [];
  const types: SchemaPropertyType[] = ["number", "datetime", "color"]; // « color » : type du plugin, ui/color-property.ts
  const wanted = types.flatMap((type) => propertyTypesToSet(type, (key) => propertyType(app, key)).map((k) => [k, type] as const));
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
    // boutons du ruban des plugins chargés après le démarrage (Templater…) : second passage
    this.plugin.app.workspace.onLayoutReady(() => {
      window.setTimeout(() => void this.lateRibbon(), 5000);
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

  private async lateRibbon(): Promise<void> {
    const p = this.plugin;
    if (p.ui.paused) return;
    const r = ensureRibbon(p.app, p.state, false);
    if (r.settingsDirty) await p.saveSettings();
    if (r.changed.length) await p.log("info", "structure", `réglage d'Obsidian activé : ${r.changed.join(" ; ")}`);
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
    const restricted = p.settings.claudianSandboxOnly;
    const perms = await ensureClaudePermissions(p.app, p.settings, previous, restricted, restricted ? sandboxAllowRules(p.settings) : []);
    if (JSON.stringify(perms.rules) !== JSON.stringify(previous)) {
      p.state.claudeRules = perms.rules.deny;
      p.state.claudeAllowRules = perms.rules.allow;
      await p.saveSettings();
    }
    const relais = await this.relaisBodacc();
    return (await this.opencodeRules()) || perms.changed || relais;
  }

  /**
   * Relais BODACC du bac à sable (réglage « Recherches BODACC depuis le bac à sable ») : hook de Claude Code, plugin
   * d'OpenCode et clés des copies posés ou retirés. Jamais d'exception.
   */
  private async relaisBodacc(): Promise<boolean> {
    const p = this.plugin;
    try {
      const on = relaisActif(p.settings);
      // le hook de Claude Code est exécuté par OpenCode (mode Bun) : sans OpenCode, pas de hook (restriction entière)
      const runtime = on ? await p.opencodeMcp.opencodeCli() : null;
      if (on && !runtime) await p.log("warn", "structure", "relais BODACC : OpenCode introuvable, hooks de Claude Code non posés");
      const changed = await ensureRelais(p.app, p.manifest.dir ?? "", runtime, on);
      if (on) void syncRelais(p);
      if (changed) await p.log("info", "structure", on ? "relais BODACC du bac à sable posé (Claude Code, OpenCode)" : "relais BODACC du bac à sable retiré");
      return changed;
    } catch (e) {
      await p.log("error", "structure", "relais BODACC non posé", e);
      return false;
    }
  }

  /**
   * Mêmes protections pour l'agent OpenCode de Copilot (modèle compatible OpenAI) : .opencode/opencode.json, posé
   * quel que soit l'agent choisi (l'utilisateur peut en changer dans Copilot). Jamais d'exception.
   */
  private async opencodeRules(): Promise<boolean> {
    const p = this.plugin;
    try {
      const r = await ensureOpencodeConfig(p.app, p.settings, p.state.opencodeRules, {
        restricted: p.settings.claudianSandboxOnly,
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

  /** AGENTS.md : instructions complètes, ou version bac à sable. */
  private async agents(): Promise<{ changed: string[]; failed: string[] }> {
    const p = this.plugin;
    return ensureAgents(p.app, p.manifest.dir ?? "", p.settings.claudianSandboxOnly, p.settings.claudianCaseNotes, relaisActif(p.settings), demandesCmd(p));
  }

  /**
   * Restriction de l'assistant modifiée (réglage) : règles et AGENTS.md mis à jour aussitôt. `notice` : message sur la
   * restriction.
   */
  async applyClaudeRestriction(notice = true): Promise<void> {
    const p = this.plugin;
    const restricted = p.settings.claudianSandboxOnly;
    try {
      await this.claudeRules();
    } catch (e) {
      await p.log("error", "structure", ".claude/settings.json non modifié", e);
      new Notice(`.claude/settings.json : ${(e as Error).message}`);
    }
    await this.agents();
    await p.log("info", "structure", restricted ? "assistant restreint au bac à sable (.claude/settings.json)" : "restriction de l'assistant retirée");
    if (notice) new Notice(restricted ? "Assistant restreint au bac à sable : ouvrir une nouvelle conversation dans Copilot." : "Restriction de l'assistant retirée : ouvrir une nouvelle conversation dans Copilot.");
  }

  /**
   * Fichiers fournis par le plugin et suivis par empreinte (src/vault-init/skills.ts) : skills de l'assistant et
   * modèles d'actes du CNB (CNB/<année>/<acte>/ des modèles d'actes) ; puis copies des skills pour les agents.
   * Empreintes et fichiers retirés par le cabinet enregistrés.
   */
  private async providedFiles(): Promise<{ changed: string[]; failed: string[] }> {
    const p = this.plugin;
    const s = p.settings;
    const changed: string[] = [];
    const failed: string[] = [];
    const track = async (r: { hashes: Record<string, string>; removed: string[]; changed: string[]; failed: string[]; kept: string[] }, removedKey: "skillsRemoved" | "modelesRemoved", kept: string) => {
      if (JSON.stringify(r.hashes) !== JSON.stringify(p.state.skillHashes) || JSON.stringify(r.removed) !== JSON.stringify(s[removedKey])) {
        p.state.skillHashes = r.hashes;
        s[removedKey] = r.removed;
        await p.saveSettings();
      }
      changed.push(...r.changed);
      failed.push(...r.failed);
      if (r.kept.length) await p.log("info", "structure", `${kept} : ${r.kept.join(" ; ")}`);
    };
    await track(await seedSkills(p.app, skillsFolder(s.delaisFolder), p.state.skillHashes, s.skillsRemoved), "skillsRemoved", "skill modifiée par le cabinet, conservée");
    await track(await seedProvidedFiles(p.app, normalizePath(s.modelesFolder), CNB_MODELES, p.state.skillHashes, s.modelesRemoved), "modelesRemoved", "modèle du CNB modifié par le cabinet, conservé");
    const copies = await syncSkills(p.app, skillsFolder(s.delaisFolder));
    changed.push(...copies.changed);
    failed.push(...copies.failed);
    if (copies.skipped.length) await p.log("info", "structure", `skill déjà posée autrement (lien de Copilot ou du cabinet), non copiée : ${copies.skipped.join(" ; ")}`);
    await p.copilot.refreshSkills();
    return { changed, failed };
  }

  /** `verbose` : notice même si rien n'a été créé (commande). */
  async run(verbose: boolean): Promise<void> {
    const p = this.plugin;
    const { created, failed } = await ensureVaultStructure(p.app, p.settings);
    const config = ensureVaultConfig(p.app, p.state, verbose);
    const ribbon = ensureRibbon(p.app, p.state, verbose);
    if (config.settingsDirty || ribbon.settingsDirty) await p.saveSettings();
    failed.push(...config.failed, ...ribbon.failed);
    config.changed.push(...ribbon.changed);
    const types = ensurePropertyTypes(p.app);
    failed.push(...types.failed);
    if (types.changed.length) config.changed.push(`Type « nombre » : ${types.changed.join(", ")}`);
    const agents = await this.agents();
    try {
      if (await this.claudeRules()) {
        created.push(
          p.settings.claudianSandboxOnly
            ? ".claude/settings.json, .opencode/opencode.json : assistant restreint au bac à sable"
            : ".claude/settings.json : restriction de l'assistant retirée"
        );
      }
    } catch (e) {
      failed.push(`.claude/settings.json (${(e as Error).message})`);
    }
    failed.push(...agents.failed);
    created.push(...agents.changed);
    created.push(...(await upgradeVault(p)));
    const provided = await this.providedFiles();
    failed.push(...provided.failed);
    created.push(...provided.changed);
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

import { App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import { compareText } from "./locale";
import { timed } from "./core/perf";
import type AlexPlugin from "./main";
import { LcmSettings, settingLines } from "./settings";
import { ensureFolder, inFolder, sanitizeFileName } from "./agenda";
import { FieldDef, NoteType, SCHEMA, renderFrontmatter } from "./schema";
import { DeleteCardModal, NewCourtModal, NewPersonModal, PEOPLE_FOLDERS } from "./annuaire";
import { ImportDepartementModal } from "./juridictions/import";
import actionsBase from "./vault-init/templates/Actions.base";
import delaisBase from "./vault-init/templates/Délais.base";
import personnesBase from "./vault-init/templates/Personnes.base";
import matieresBase from "./vault-init/templates/Matières.base";
import actesBase from "./vault-init/templates/Actes types.base";
import jurisprudenceBase from "./vault-init/templates/Jurisprudence.base";
import delaisMd from "./vault-init/templates/Délais.md";
import { parseDelais } from "./agenda";
import { actionSeeds, acteSeeds, matiereSeeds } from "./catalogue-seeds";
import { ACTES_LIES, AUDIENCES_A_VENIR, DOSSIERS_LIES, LinkedView, MODELES_LIES, PROCEDURES_LIEES, linkedViewSection, withLinkedView } from "./vues-liees";
import { PALETTE } from "./couleurs";

/**
 * Catalogues : listes tenues comme UNE NOTE PAR ÉLÉMENT dans un dossier (frontmatter décrit par schema.ts), avec une
 * vue Bases `<dossier>.base` à côté du dossier. Actuellement : délais et actions (60 Documentation/), fiches de
 * 40 Personnes/ (Clients, Parties adverses, Avocats, Experts et intervenants ; pas les archives), 60 Documentation/Juridictions/.
 *
 * Tout ce qui est commun est générique et piloté par CATALOGUES ci-dessous :
 *   - lecture des notes (catalogueFiles) ; création et suppression (openCreate / openRemove) : par défaut les fenêtres
 *     génériques NewCatalogueItemModal (champs tirés du schéma, clé `code`) et DeleteCatalogueItemModal (notes qui
 *     utilisent le code) ; un catalogue peut fournir les siennes (`create` / `remove` : personnes → fenêtres de l'annuaire) ;
 *   - interface (src/ui/folder-views.ts) : contenu du dossier et .base masqués dans l'explorateur, clic sur le dossier
 *     = vue .base, boutons natifs de la vue masqués et bouton « Nouveau … » ; barre en haut de chaque note
 *     (src/ui/catalogue-note-bar.ts) : retour au catalogue, « Supprimer … » ;
 *   - commandes et clic droit (actions/commands.ts, actions/file-menu.ts) ; structure du coffre (vault-init).
 *
 * Ajouter un catalogue : une entrée ici (type de note de schema.ts, dossier, libellés, modèle `.base` de
 * vault-init/templates/ où `{{catalogueFolder}}` = le dossier) ; soit `fields` (+ `usedBy`, `body`) pour les fenêtres
 * génériques (le type doit avoir une clé `code`), soit `create` / `remove`. vault-init crée le dossier et la vue.
 */

export interface CatalogueDef {
  /** Identifiant stable (journal, bouton de la vue). */
  id: string;
  /** `type` des notes du catalogue (schema.ts). */
  type: NoteType;
  /** Dossier du catalogue (emplacement fixe, src/arborescence.ts). */
  folder: (s: LcmSettings) => string;
  /** « Catalogue des actions » : bouton de retour, notices. */
  title: string;
  /** Libellés des boutons et commandes. */
  newLabel: string;
  /**
   * Actions propres au catalogue : clic droit sur son dossier (actions/file-menu.ts) et, s'il a une vue .base, boutons
   * de sa barre après « Nouveau … » (src/ui/folder-views.ts).
   */
  actions?: { label: string; icon: string; run: (plugin: AlexPlugin) => void }[];
  deleteLabel: string;
  /** Identifiants des commandes (stables : raccourcis clavier de l'utilisateur). */
  commandIds: { create: string; remove: string };
  /**
   * Modèle de la vue `<dossier>.base` (`{{catalogueFolder}}` = le dossier ; autres variables : vault-init) : le dossier
   * est alors un dossier « vue » (ui/folder-views.ts). Sans modèle : dossier ordinaire, notes visibles dans l'explorateur.
   */
  baseTemplate?: string;
  /** Fenêtres propres au catalogue (sinon : fenêtres génériques ci-dessous). */
  create?: (plugin: AlexPlugin) => void;
  remove?: (plugin: AlexPlugin, file: TFile) => void;
  /** Fenêtres génériques : champs de la création, dans l'ordre (clés du schéma ; `code` en premier) et leur libellé. */
  fields?: [key: string, label: string, desc?: string][];
  /** Fenêtres génériques : notes qui utilisent l'élément (chemins) et phrase d'avertissement de la suppression. */
  usedBy?: (app: App, code: string) => string[];
  usedByText?: (n: number, code: string) => string;
  /** Fenêtres génériques : corps de la note créée (après le frontmatter). */
  body?: (values: Record<string, unknown>) => string;
  /**
   * Vues liées (vues-liees.ts) présentes dans chaque note du catalogue, avec les anciens titres de section qu'elles
   * remplacent. Posées à la création par le corps de la note ; sur les notes existantes par la commande
   * « Mettre à jour les vues liées » (updateLinkedViews).
   */
  linkedViews?: [view: LinkedView, oldHeadings: string[]][];
  /**
   * Champs de la fenêtre générique qui pointent vers un autre catalogue (clé → id du catalogue) : saisie « a, b »,
   * chaque valeur doit être un code de ce catalogue ; enregistrée comme liste de liens vers ses notes.
   */
  linkFields?: Record<string, string>;
  /** Contenu de départ (une note par élément), créé par vault-init seulement dans un dossier neuf. */
  seeds?: (s: LcmSettings) => { name: string; content: string }[];
}

/** Lien vers l'élément `code` d'un catalogue : « [[<dossier>/<nom de fichier>|<code>]] ». (fonction pure) */
export function catalogueLink(folder: string, code: string): string {
  return `[[${normalizePath(folder)}/${catalogueFileName(code)}|${code}]]`;
}

/**
 * « divorce, Saisie immobilière » → liens vers les éléments d'un catalogue (codes connus, casse ignorée) ; `unknown` =
 * valeurs absentes du catalogue. (fonction pure, testée)
 */
export function parseCatalogueLinks(text: string, folder: string, codes: string[]): { links: string[]; unknown: string[] } {
  const links: string[] = [];
  const unknown: string[] = [];
  for (const raw of text.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)) {
    const code = codes.find((c) => c.toLowerCase() === raw.toLowerCase());
    if (!code) unknown.push(raw);
    else if (!links.includes(catalogueLink(folder, code))) links.push(catalogueLink(folder, code));
  }
  return { links, unknown };
}

/** Note de départ d'un catalogue (frontmatter du schéma + corps). */
const seedNote = (type: NoteType, values: Record<string, unknown>, body: string) => `${renderFrontmatter(type, { ...values, tags: [] })}\n\n${body}`;

/** Délais de départ : lignes du tableau du modèle templates/Délais.md (catalogue d'origine, à vérifier). (fonction pure) */
export function delaiSeeds(): { name: string; content: string }[] {
  return parseDelais(delaisMd).map((d) => {
    const v = { code: d.code, libelle: d.libelle, duree: d.duree, unite: d.unite, depart: d.depart, criticite: d.criticite, fondement: d.fondement };
    return { name: catalogueFileName(d.code), content: seedNote("delai", v, delaiBody(v)) };
  });
}

/** Texte d'une note avec les vues liées de son catalogue (remplacées ou ajoutées). (fonction pure, testée) */
export function withCatalogueViews(md: string, def: CatalogueDef): string {
  return (def.linkedViews ?? []).reduce((t, [v, old]) => withLinkedView(t, v, old), md);
}

/** Pose les vues liées dans toutes les notes des catalogues qui en ont (commande ; jamais automatiquement). */
export async function updateLinkedViews(plugin: AlexPlugin): Promise<{ changed: number; total: number }> {
  let changed = 0,
    total = 0;
  for (const def of CATALOGUES) {
    if (!def.linkedViews?.length) continue;
    for (const f of catalogueFiles(plugin.app, def.folder(plugin.settings))) {
      if (plugin.app.metadataCache.getFileCache(f)?.frontmatter?.type !== def.type) continue;
      total++;
      await plugin.app.vault.process(f, (text) => {
        const next = withCatalogueViews(text, def);
        if (next !== text) changed++;
        return next;
      });
    }
  }
  await plugin.log("info", "catalogue", `vues liées mises à jour : ${changed} note(s) sur ${total}`);
  return { changed, total };
}

/** Ouvre la création d'un élément (fenêtre propre au catalogue, sinon générique). */
export function openCreate(plugin: AlexPlugin, def: CatalogueDef): void {
  if (def.create) def.create(plugin);
  else new NewCatalogueItemModal(plugin, def).open();
}

/** Ouvre la suppression d'un élément (fenêtre propre au catalogue, sinon générique). */
export function openRemove(plugin: AlexPlugin, def: CatalogueDef, file: TFile): void {
  if (def.remove) def.remove(plugin, file);
  else new DeleteCatalogueItemModal(plugin, def, file).open();
}

/** Libellés des boutons de création des fiches de personnes, par sous-dossier. */
const PERSON_NEW_LABEL: Record<string, string> = {
  Clients: "Nouveau client",
  "Parties adverses": "Nouvelle partie adverse",
  Avocats: "Nouvel avocat",
  "Experts et intervenants": "Nouvel intervenant",
};

/** Échéances dont la propriété `key` vaut `code` (chemins triés). */
function echeancesWith(app: App, key: string, code: string): string[] {
  const out: string[] = [];
  for (const f of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (fm?.type === "echeance" && String(fm[key] ?? "").trim() === code) out.push(f.path);
  }
  return out.sort();
}

/** Corps d'une note de délai : titre et, si le fondement n'est pas contrôlé, un avertissement. (fonction pure) */
export function delaiBody(v: Record<string, unknown>): string {
  const lines = [`# ${String(v.libelle || v.code || "")}`, ""];
  if (/V[ÉE]RIFIER/i.test(String(v.fondement ?? ""))) lines.push("> [!warning] Fondement à vérifier", "> Vérifie ce délai (Légifrance, version en vigueur) avant de t'en servir.", "");
  return lines.join("\n");
}

export const CATALOGUES: CatalogueDef[] = [
  {
    id: "actions",
    type: "action",
    folder: (s) => s.actionsFolder,
    title: "Catalogue des actions",
    newLabel: "Nouvelle action",
    deleteLabel: "Supprimer l'action",
    commandIds: { create: "nouvelle-action", remove: "supprimer-action" },
    baseTemplate: actionsBase,
    fields: [
      ["code", "Code", "Valeur écrite dans la propriété « action » des échéances (unique)."],
      ["libelle", "Libellé"],
      ["agenda", "Agenda", "Action d'agenda."],
      ["couleur", "Couleur", "Couleur dans le calendrier de l'agenda."],
    ],
    usedBy: (app, code) => echeancesWith(app, "action", code),
    usedByText: (n, code) => `Utilisée par ${n} échéance(s) : elles gardent le code « ${code} », qui ne sera plus proposé (hors catalogue).`,
    body: (v) => `# ${String(v.code ?? "")}\n`,
    seeds: () => actionSeeds().map((a) => ({ name: catalogueFileName(a.code), content: seedNote("action", { ...a }, `# ${a.code}\n`) })),
  },
  {
    id: "delais",
    type: "delai",
    folder: (s) => s.delaisFolder,
    title: "Catalogue des délais",
    seeds: () => delaiSeeds(),
    newLabel: "Nouveau délai",
    deleteLabel: "Supprimer le délai",
    commandIds: { create: "nouveau-delai", remove: "supprimer-delai" },
    baseTemplate: delaisBase,
    fields: [
      ["code", "Code", "Identifiant court et unique (ex. appel-refere) ; repris dans « nature » de l'échéance calculée."],
      ["libelle", "Libellé", "ex. Appel d'une ordonnance de référé"],
      ["duree", "Durée"],
      ["unite", "Unité"],
      ["depart", "Point de départ", "Événement qui fait courir le délai (ex. Signification de l'ordonnance)."],
      ["criticite", "Criticité"],
      ["fondement", "Fondement", "Article ou texte ; « À VÉRIFIER » tant qu'il n'est pas contrôlé."],
    ],
    usedBy: (app, code) => echeancesWith(app, "nature", code),
    usedByText: (n, code) => `${n} échéance(s) ont la nature « ${code} » : elles gardent leurs dates ; ce délai ne sera plus proposé au calcul.`,
    body: delaiBody,
  },
  {
    id: "matieres",
    type: "matiere",
    folder: (s) => s.matieresFolder,
    title: "Catalogue des matières",
    newLabel: "Nouvelle matière",
    deleteLabel: "Supprimer la matière",
    commandIds: { create: "nouvelle-matiere", remove: "supprimer-matiere" },
    baseTemplate: matieresBase,
    fields: [
      ["code", "Code", "Valeur de la propriété « matiere » d'un dossier (ex. divorce)."],
      ["libelle", "Libellé"],
      ["famille", "Famille", "ex. Famille et personnes, Immobilier."],
    ],
    usedBy: (app, code) =>
      app.vault
        .getMarkdownFiles()
        .filter((f) => {
          const fm = app.metadataCache.getFileCache(f)?.frontmatter;
          return fm?.type === "dossier" && String(fm.matiere ?? "").trim() === code;
        })
        .map((f) => f.path)
        .sort(),
    usedByText: (n, code) => `${n} dossier(s) ont la matière « ${code} » : ils la gardent ; les actes liés gardent un lien cassé.`,
    body: (v) => `# ${String(v.libelle || v.code || "")}\n\n${linkedViewSection(ACTES_LIES)}`,
    linkedViews: [[ACTES_LIES, []]],
    seeds: () => matiereSeeds().map((m) => ({ name: catalogueFileName(m.code), content: seedNote("matiere", { ...m }, `# ${m.libelle}\n\n${linkedViewSection(ACTES_LIES)}`) })),
  },
  {
    id: "actes",
    type: "type_acte",
    folder: (s) => s.actesFolder,
    title: "Catalogue des actes",
    newLabel: "Nouvel acte",
    deleteLabel: "Supprimer l'acte",
    commandIds: { create: "nouvel-acte-type", remove: "supprimer-acte-type" },
    baseTemplate: actesBase,
    fields: [
      ["code", "Nom", "Nom de l'acte (ex. Assignation en divorce), unique."],
      ["description", "Description"],
      ["matieres", "Matières", "Codes des matières, séparés par des virgules (ex. divorce, saisie immobilière)."],
    ],
    linkFields: { matieres: "matieres" },
    usedBy: () => [],
    usedByText: (n) => `Utilisé par ${n} note(s).`,
    body: (v) => `# ${String(v.code ?? "")}\n\n${linkedViewSection(MODELES_LIES)}`,
    linkedViews: [[MODELES_LIES, []]],
    seeds: (s) =>
      acteSeeds().map((a) => ({
        name: catalogueFileName(a.code),
        content: seedNote("type_acte", { code: a.code, description: a.description, matieres: a.matieres.map((m) => catalogueLink(s.matieresFolder, m)) }, `# ${a.code}\n\n${linkedViewSection(MODELES_LIES)}`),
      })),
  },
  // fiches de jurisprudence : saisies à la main (fenêtres génériques ; la création depuis Judilibre a été retirée avec PISTE)
  {
    id: "jurisprudence",
    type: "jurisprudence",
    folder: (s) => s.jurisprudenceFolder,
    title: "Jurisprudence du cabinet",
    newLabel: "Nouvelle fiche de jurisprudence",
    deleteLabel: "Supprimer la fiche",
    commandIds: { create: "nouvelle-fiche-jurisprudence", remove: "supprimer-fiche-jurisprudence" },
    baseTemplate: jurisprudenceBase,
    fields: [
      ["code", "Référence", "Référence courte, unique (ex. Cass. 2e civ., 2020-01-23, n° 18-19.080)."],
      ["juridiction", "Juridiction"],
      ["date", "Date", "AAAA-MM-JJ"],
      ["numero", "Numéro", "Pourvoi ou RG."],
      ["lien", "Lien", "Adresse de la décision (Judilibre, Légifrance…)."],
    ],
    usedBy: () => [],
    usedByText: (n) => `Citée par ${n} note(s).`,
    body: (v) => `# ${String(v.code ?? "")}\n`,
  },
  // fiches de personnes : un catalogue par sous-dossier de 40 Personnes/, fenêtres de l'annuaire (rôle = sous-dossier,
  // « Me » pour un avocat ; suppression avec les notes qui citent la fiche)
  ...PEOPLE_FOLDERS.map(
    ({ folder, role }): CatalogueDef => ({
      id: `personnes-${role}`,
      type: "personne",
      folder: (s) => `${s.peopleFolder}/${folder}`,
      title: folder,
      newLabel: PERSON_NEW_LABEL[folder] ?? "Nouvelle personne",
      deleteLabel: "Supprimer la fiche",
      commandIds: { create: `nouvelle-fiche-${role}`, remove: `supprimer-fiche-${role}` },
      baseTemplate: personnesBase,
      create: (plugin) => new NewPersonModal(plugin, folder).open(),
      remove: (plugin, file) => new DeleteCardModal(plugin, file, "personne").open(),
      linkedViews: [[DOSSIERS_LIES, []]],
    })
  ),
  // fiches de juridictions (60 Documentation/Juridictions/, une note par juridiction) : dossier ordinaire, sans vue
  // .base ; fenêtres de l'annuaire
  {
    id: "juridictions",
    type: "juridiction",
    folder: (s) => s.courtsFolder,
    title: "Juridictions",
    newLabel: "Nouvelle juridiction",
    deleteLabel: "Supprimer la fiche",
    commandIds: { create: "nouvelle-fiche-juridiction", remove: "supprimer-fiche-juridiction" },
    create: (plugin) => new NewCourtModal(plugin).open(),
    remove: (plugin, file) => new DeleteCardModal(plugin, file, "juridiction").open(),
    // l'import REDACTES écrivait une liste figée « ## Dossiers » : remplacée par les procédures liées ; audiences à venir
    actions: [{ label: "Importer un département", icon: "download", run: (plugin) => new ImportDepartementModal(plugin).open() }],
    linkedViews: [
      [PROCEDURES_LIEES, ["Dossiers"]],
      [AUDIENCES_A_VENIR, []],
    ],
  },
];

/** Vue Bases d'un catalogue : `<dossier>.base`, à côté du dossier. (fonction pure) */
export const catalogueBasePath = (folder: string): string => `${normalizePath(folder)}.base`;

/** Nom de fichier d'un élément : le code sans les caractères interdits (« CCLS S/INJ » → « CCLS S-INJ »). (fonction pure) */
export function catalogueFileName(code: string): string {
  return sanitizeFileName(code).replace(/[ .]+$/, "") || "element";
}

/** Notes Markdown du dossier d'un catalogue (sous-dossiers compris). */
export function catalogueFiles(app: App, folder: string): TFile[] {
  // parcours du seul dossier du catalogue (pas des ~20 000 notes du coffre : appelé pour chaque note contrôlée)
  const root = folder ? app.vault.getAbstractFileByPath(normalizePath(folder)) : null;
  const out: TFile[] = [];
  const walk = (dir: TFolder): void => {
    for (const c of dir.children) {
      if (c instanceof TFolder) walk(c);
      else if (c instanceof TFile && c.extension === "md") out.push(c);
    }
  };
  if (root instanceof TFolder) walk(root);
  return out;
}

/** Codes d'un catalogue : propriété `code` de chaque note, à défaut son nom ; sans doublon, triés. */
export function catalogueCodes(app: App, folder: string): string[] {
  return timed("contrôles · catalogueCodes (dossier du catalogue)", () => catalogueCodesNow(app, folder));
}

function catalogueCodesNow(app: App, folder: string): string[] {
  const codes = catalogueFiles(app, folder).map((f) => String(app.metadataCache.getFileCache(f)?.frontmatter?.code ?? "").trim() || f.basename);
  return [...new Set(codes)].sort(compareText);
}

/** Valeurs proposées d'un champ (liste d'un réglage ou codes d'un catalogue), ou null s'il n'en a pas. */
export function proposedValues(app: App, s: LcmSettings, d: FieldDef): string[] | null {
  if (d.valuesSetting) return settingLines(s[d.valuesSetting]);
  if (d.valuesCatalogue === "matieres") return catalogueCodes(app, s.matieresFolder);
  return null;
}

/** Catalogue dont cette note est un élément (dossier + `type`), ou null. */
export function catalogueOf(app: App, s: LcmSettings, file: TFile): CatalogueDef | null {
  if (file.extension !== "md") return null;
  const type = app.metadataCache.getFileCache(file)?.frontmatter?.type;
  return CATALOGUES.find((c) => c.type === type && inFolder(file.path, normalizePath(c.folder(s)))) ?? null;
}

/** Catalogue dont ce dossier est la racine, ou null. */
export function catalogueOfFolder(s: LcmSettings, path: string): CatalogueDef | null {
  return CATALOGUES.find((c) => normalizePath(c.folder(s)) === path) ?? null;
}

// --------------------------------------------------------------------------- création

/** Fenêtre de création d'un élément ; champs et contrôles tirés du schéma (texte, nombre, liste, case à cocher). */
export class NewCatalogueItemModal extends Modal {
  private values: Record<string, unknown> = {};
  private errorsEl!: HTMLElement;

  constructor(private plugin: AlexPlugin, private def: CatalogueDef) {
    super(plugin.app);
    for (const [key] of def.fields ?? []) {
      const d = SCHEMA[def.type][key]?.default;
      if (d !== undefined) this.values[key] = d;
    }
    if (def.type === "action") this.values.agenda = true; // la plupart des actions REDACTES sont d'agenda
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(this.def.newLabel);
    let first = true;
    for (const [key, label, desc] of this.def.fields ?? []) {
      const f = SCHEMA[this.def.type][key];
      const s = new Setting(el).setName(label + (f?.required ? " *" : ""));
      if (desc) s.setDesc(desc);
      const enter = (input: HTMLElement) => input.addEventListener("keydown", (e) => (e as KeyboardEvent).key === "Enter" && void this.submit());
      if (f?.kind === "checkbox") s.addToggle((t) => t.setValue(this.values[key] === true).onChange((v) => (this.values[key] = v)));
      else if (f?.kind === "color") {
        this.values[key] ??= PALETTE.gris;
        s.addColorPicker((c) => c.setValue(String(this.values[key])).onChange((v) => (this.values[key] = v)));
      }
      else if (f?.kind === "enum" && f.values) {
        s.addDropdown((d) => {
          for (const v of f.values ?? []) d.addOption(v, v);
          d.setValue(String(this.values[key] ?? f.values?.[0] ?? "")).onChange((v) => (this.values[key] = v));
          this.values[key] ??= f.values?.[0];
        });
      } else {
        s.addText((t) => {
          if (f?.kind === "number") t.inputEl.type = "number";
          if (this.def.linkFields?.[key]) t.setPlaceholder("code, code…");
          t.setValue(this.values[key] === undefined ? "" : String(this.values[key])).onChange((v) => {
            const x = v.trim();
            this.values[key] = f?.kind === "number" ? (x === "" ? undefined : Number(x)) : x;
          });
          enter(t.inputEl);
          if (first) window.setTimeout(() => t.inputEl.focus(), 0);
        });
      }
      first = false;
    }
    this.errorsEl = el.createDiv({ cls: "lcm-errors" });
    new Setting(el)
      .addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()))
      .addButton((b) => b.setButtonText("Créer").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    this.errorsEl.empty();
    const errors: string[] = [];
    for (const [key, label] of this.def.fields ?? []) {
      const f = SCHEMA[this.def.type][key];
      const v = this.values[key];
      if (f?.required && (v === undefined || v === "" || (typeof v === "number" && !isFinite(v)))) errors.push(`${label} manquant.`);
      if (f?.kind === "number" && v !== undefined && !(typeof v === "number" && isFinite(v) && v > 0)) errors.push(`${label} : nombre positif attendu.`);
    }
    // champs liés à un autre catalogue : codes → liens vers ses notes
    const linked: Record<string, string[]> = {};
    for (const [key, catId] of Object.entries(this.def.linkFields ?? {})) {
      const target = CATALOGUES.find((c) => c.id === catId);
      if (!target) continue;
      const tdir = target.folder(this.plugin.settings);
      const codes = catalogueFiles(this.app, tdir)
        .map((f) => String(this.app.metadataCache.getFileCache(f)?.frontmatter?.code ?? "").trim())
        .filter(Boolean);
      const r = parseCatalogueLinks(String(this.values[key] ?? ""), tdir, codes);
      if (r.unknown.length) errors.push(`${target.title} : ${r.unknown.map((u) => `« ${u} »`).join(", ")} introuvable(s).`);
      linked[key] = r.links;
    }
    const code = String(this.values.code ?? "").trim();
    const dir = normalizePath(this.def.folder(this.plugin.settings));
    const path = normalizePath(`${dir}/${catalogueFileName(code)}.md`);
    if (code) {
      const taken = catalogueFiles(this.app, dir).some((f) => String(this.app.metadataCache.getFileCache(f)?.frontmatter?.code ?? "").trim().toUpperCase() === code.toUpperCase());
      if (taken) errors.push(`Le code « ${code} » existe déjà.`);
      // Windows : un même nom avec une autre casse est le même fichier
      else if (this.app.vault.getMarkdownFiles().some((f) => f.path.toLowerCase() === path.toLowerCase())) errors.push(`Une note « ${path} » existe déjà.`);
    }
    if (errors.length) return void errors.forEach((m) => this.errorsEl.createEl("div", { text: m }));
    try {
      await ensureFolder(this.app, dir);
      const values = { ...this.values, ...linked, code, tags: [] };
      await this.app.vault.create(path, `${renderFrontmatter(this.def.type, values)}\n\n${this.def.body?.(values) ?? ""}`);
      await this.plugin.log("info", "catalogue", `${this.def.id} : créé ${path}`);
      new Notice(`${this.def.title} : « ${code} » créé.`);
      this.close();
    } catch (e) {
      await this.plugin.log("error", "catalogue", `${this.def.id} : création impossible ${path}`, e);
      this.errorsEl.createEl("div", { text: `Création impossible : ${(e as Error).message}` });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// --------------------------------------------------------------------------- suppression

/** Confirmation de suppression d'un élément (corbeille d'Obsidian), avec les notes qui l'utilisent. */
export class DeleteCatalogueItemModal extends Modal {
  constructor(private plugin: AlexPlugin, private def: CatalogueDef, private file: TFile) {
    super(plugin.app);
  }

  onOpen(): void {
    const el = this.contentEl;
    const fm = this.app.metadataCache.getFileCache(this.file)?.frontmatter ?? {};
    const code = String(fm.code ?? "").trim() || this.file.basename;
    const used = this.def.usedBy?.(this.app, code) ?? [];
    this.titleEl.setText(`${this.def.deleteLabel} « ${code} » ?`);
    if (fm.libelle && fm.libelle !== code) el.createEl("p", { text: String(fm.libelle) });
    if (used.length) {
      const box = el.createDiv({ cls: "lcm-errors" });
      box.createEl("strong", { text: this.def.usedByText?.(used.length, code) ?? `Utilisé par ${used.length} note(s).` });
      const ul = box.createEl("ul");
      for (const p of used.slice(0, 8)) ul.createEl("li", { text: p });
      if (used.length > 8) ul.createEl("li", { text: `… et ${used.length - 8} autre(s)` });
    } else el.createEl("p", { cls: "lcm-muted", text: "Aucune échéance ne l'utilise." });
    el.createEl("p", { cls: "lcm-muted", text: "Le fichier part dans la corbeille définie dans les réglages d'Obsidian (récupérable)." });
    new Setting(el)
      .addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText("Supprimer")
          .setWarning()
          .onClick(async () => {
            try {
              await this.app.fileManager.trashFile(this.file);
              await this.plugin.log("info", "catalogue", `${this.def.id} : supprimé ${this.file.path} (${used.length} échéance(s) l'utilisaient)`);
              new Notice(`${this.def.title} : « ${code} » supprimé.`);
              this.close();
            } catch (e) {
              await this.plugin.log("error", "catalogue", `${this.def.id} : suppression impossible ${this.file.path}`, e);
              new Notice(`Suppression impossible : ${(e as Error).message}`);
            }
          })
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

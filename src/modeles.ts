import { App, Modal, Notice, Setting, SuggestModal, TFile, normalizePath } from "obsidian";
import { addSuggestField } from "./suggest";
import type AlexPlugin from "./main";
import { createUniqueFile, inFolder, sanitizeFileName } from "./agenda";
import { acteOfPath } from "./bordereau";
import { linkPathOf } from "./checks";
import { formatDateLong, normalizeDate } from "./dates";
import { appLocale } from "./locale";
import { ACTE_NOTE, ENFANTS, NATURES_ACTE, PROCEDURES_DIR, PROCEDURE_NOTE, stripFrontmatter } from "./schema";
import type { LcmSettings } from "./settings";
import { catalogueCodes, catalogueLink } from "./catalogues";
import { ACTES_DU_MODELE, linkedViewSection, stripLinkedView, withLinkedView } from "./vues-liees";

/**
 * Modèles d'actes : génération d'actes à partir des modèles du cabinet.
 *
 * Un modèle est une note du dossier `modelesFolder` (src/arborescence.ts) (`60 Documentation/Modèles/Actes/` par défaut) :
 * son corps (sans frontmatter) est le texte du document, avec des variables d'identité résolues depuis les fiches
 * du dossier : client (`client` de `_Dossier.md`) et partie adverse (`partie_adverse`, mêmes variables préfixées
 * `adverse_`). Voir identityValues pour la liste (civilité, nom, naissance en toutes lettres, domicile…).
 * Une variable sans valeur reste en place (notice).
 *
 * Points d'entrée : outil « baguette » dans l'en-tête de `_Acte.md` (ui/acte-header.ts) et commande
 * « Appliquer un modèle à l'acte » : choix du modèle, confirmation, puis REMPLACEMENT du corps de l'acte
 * (frontmatter conservé verbatim) + lien facultatif `modele` vers le modèle (schéma, from « modeles »).
 * Comme les matières et leurs actes types, le modèle affiche ses actes : section « Actes liés » (ACTES_DU_MODELE,
 * vue liée posée à la création du modèle et par « Mettre à jour les vues liées », updateModeleViews) ; cette section
 * est retirée du corps appliqué à l'acte (templateBody). Le modèle peut aussi citer son acte type (propriété
 * facultative `acte_type`, choisie à la création dans le catalogue 60 Documentation/Actes) : l'acte type affiche
 * ses modèles (MODELES_LIES, catalogue des actes types). Variables résolues par le plugin (fonctions pures testées) ;
 * Templater (dépendance obligatoire, src/templater.ts) sert aux modèles d'actes.
 */

// ---------------------------------------------------------------- logique pure (testée)

/** Bloc frontmatter d'une note (lignes `---` comprises, verbatim), ou "" s'il n'y en a pas. (fonction pure, testée) */
export function frontmatterBlock(md: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(md);
  return m ? m[0] : "";
}

/**
 * Corps d'un modèle : sans frontmatter, sans section « Actes liés » (vue du modèle, jamais copiée dans l'acte), sans
 * lignes vides de tête, un seul saut de ligne final. Le mode d'emploi d'un modèle est dans la note `_Notes.md` de son
 * dossier (MODEL_NOTES), jamais copiée. (fonction pure, testée)
 */
export function templateBody(md: string): string {
  return stripLinkedView(stripFrontmatter(md), ACTES_DU_MODELE).replace(/^(?:[ \t]*\r?\n)+/, "").replace(/\s*$/, "\n");
}

/** Note d'accompagnement d'un modèle (mode d'emploi, avertissements, notes du cabinet), à côté de lui : jamais un modèle. */
export const MODEL_NOTES = "_Notes.md";

export interface PlaceholderResult {
  text: string;
  /** Variables sans valeur (non remplacées), dédoublonnées. */
  unresolved: string[];
}

/** Variable de modèle `{{clé}}` (partagée avec l'export des actes, src/export/prepare.ts). */
const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;

/** Variables `{{clé}}` présentes dans un texte, dédoublonnées, dans l'ordre. (fonction pure, testée) */
export function placeholdersIn(text: string): string[] {
  const out = new Set<string>();
  const re = new RegExp(PLACEHOLDER.source, "g");
  for (let m = re.exec(text); m; m = re.exec(text)) out.add(m[1]);
  return [...out];
}

/** Remplace `{{clé}}` par values[clé] (non vide) ; une variable inconnue ou sans valeur reste telle quelle. (fonction pure, testée) */
export function resolvePlaceholders(body: string, values: Record<string, string>): PlaceholderResult {
  const unresolved = new Set<string>();
  const text = body.replace(new RegExp(PLACEHOLDER.source, "g"), (m, k: string) => {
    const v = values[k];
    if (v) return v;
    unresolved.add(k);
    return m;
  });
  return { text, unresolved: [...unresolved] };
}

/** Note dont le corps est remplacé par le modèle (frontmatter conservé verbatim, une ligne vide entre les deux). (fonction pure, testée) */
export function withTemplateBody(noteMd: string, templateMd: string, values: Record<string, string>): PlaceholderResult {
  const fm = frontmatterBlock(noteMd);
  const r = resolvePlaceholders(templateBody(templateMd), values);
  return { text: fm ? `${fm.replace(/\s*$/, "")}\n\n${r.text}` : r.text, unresolved: r.unresolved };
}

/**
 * Variables d'identité depuis le frontmatter d'une fiche (client ou partie adverse) :
 *  - `civilite`, `prenom`, `nom`, `nationalite`, `profession` ;
 *  - `ne_le` : « né le » / « née le » selon la civilité (accord) ;
 *  - `date_naissance` : date ISO imprimée en toutes lettres selon la langue (« 15 novembre 1959 ») ;
 *  - `naissance_ville`, `naissance_region` : département de naissance, sinon pays de naissance ;
 *  - `domicile_adresse_ligne1`, `domicile_code_postal`, `domicile_ville`.
 * Vides si absentes ou invalides. (fonction pure, testée)
 */
export function identityValues(fm: Record<string, unknown> | null | undefined): Record<string, string> {
  const f = fm ?? {};
  const str = (v: unknown) => String(v ?? "").trim();
  const dn = normalizeDate(f.date_naissance);
  const civ = str(f.civilite);
  return {
    civilite: civ,
    prenom: str(f.prenom),
    nom: str(f.nom),
    ne_le: civ === "Monsieur" ? "né le" : civ === "Madame" ? "née le" : "",
    date_naissance: dn ? formatDateLong(dn) : "",
    naissance_ville: str(f.naissance_ville),
    naissance_region: str(f.naissance_departement) || str(f.naissance_pays),
    nationalite: str(f.nationalite),
    profession: str(f.profession),
    domicile_adresse_ligne1: str(f.domicile_adresse_ligne1),
    domicile_code_postal: str(f.domicile_code_postal),
    domicile_ville: str(f.domicile_ville),
    // personne morale : la dénomination est `nom`, le siège social l'adresse de domicile
    forme_juridique: str(f.forme_juridique),
    rcs_ville: str(f.rcs_ville),
    representant: str(f.representant),
    siren: str(f.siren),
    ...familleValues(f),
  };
}

/** Adresse sur une ligne : « rue, code postal ville » (morceaux vides omis). (fonction pure, testée) */
export const oneLineAddress = (rue: unknown, cp: unknown, ville: unknown): string => {
  const str = (v: unknown) => String(v ?? "").trim();
  return [str(rue), [str(cp), str(ville)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
};

/**
 * Variables de la procédure de l'acte et de sa juridiction : `juridiction` (nom de la fiche), `juridiction_ville`,
 * `juridiction_adresse` (sur une ligne), `chambre` (procédure, sinon formation de la juridiction), `numero_rg`.
 * (fonction pure, testée)
 */
export function procedureValues(proc: Record<string, unknown> | null | undefined, court: { name: string; fm: Record<string, unknown> } | null): Record<string, string> {
  const p = proc ?? {};
  const c = court?.fm ?? {};
  const str = (v: unknown) => String(v ?? "").trim();
  return {
    juridiction: court?.name ?? "",
    juridiction_ville: str(c.ville),
    juridiction_adresse: oneLineAddress(c.adresse, c.code_postal, c.ville),
    chambre: str(p.chambre) || str(c.formation),
    numero_rg: str(p.numero_rg),
  };
}

/**
 * Prochaine audience à venir d'une procédure (la plus proche, à partir d'aujourd'hui) : `audience_date` (en toutes
 * lettres), `audience_heure`, `audience_salle` ; vides sinon. (fonction pure, testée)
 */
export function audienceValues(audiences: Record<string, unknown>[], today: string): Record<string, string> {
  const str = (v: unknown) => String(v ?? "").trim();
  const next = audiences
    .map((a) => ({ a, d: normalizeDate(a.date) }))
    .filter((x): x is { a: Record<string, unknown>; d: string } => !!x.d && x.d >= today && str(x.a.statut) !== "renvoyée" && str(x.a.statut) !== "radiée")
    .sort((x, y) => x.d.localeCompare(y.d))[0];
  return {
    audience_date: next ? formatDateLong(next.d) : "",
    audience_heure: next ? str(next.a.heure) : "",
    audience_salle: next ? str(next.a.salle) : "",
  };
}

/**
 * Variables de l'acte : `date_acte` (en toutes lettres), `commissaire_justice` (nom de sa fiche, propriété
 * `commissaire_justice`) et `commissaire_justice_adresse`. (fonction pure, testée)
 */
export function acteValues(acte: Record<string, unknown> | null | undefined, cj: { name: string; fm: Record<string, unknown> } | null): Record<string, string> {
  const d = normalizeDate((acte ?? {}).date);
  const f = cj?.fm ?? {};
  return {
    date_acte: d ? formatDateLong(d) : "",
    commissaire_justice: cj?.name ?? "",
    commissaire_justice_adresse: oneLineAddress(f.adresse ?? f.domicile_adresse_ligne1, f.code_postal ?? f.domicile_code_postal, f.ville ?? f.domicile_ville),
  };
}

/**
 * Variables facultatives de la fiche (famille, organismes) : `date_mariage` (en toutes lettres), `lieu_mariage`,
 * `regime_matrimonial`, `numero_securite_sociale`, `numero_caf`, `enfant_1_prenoms` … `enfant_5_prenoms`. (fonction pure, testée)
 */
export function familleValues(f: Record<string, unknown>): Record<string, string> {
  const str = (v: unknown) => String(v ?? "").trim();
  const dm = normalizeDate(f.date_mariage);
  return {
    date_mariage: dm ? formatDateLong(dm) : "",
    lieu_mariage: str(f.lieu_mariage),
    regime_matrimonial: str(f.regime_matrimonial),
    numero_securite_sociale: str(f.numero_securite_sociale),
    numero_caf: str(f.numero_caf),
    ...Object.fromEntries(ENFANTS.map((n) => [`enfant_${n}_prenoms`, str(f[`enfant_${n}_prenoms`])])),
  };
}

/**
 * Variables de l'avocat adverse depuis sa fiche : `avocat_adverse` (« Prénom NOM », sans « Maître »),
 * `avocat_adverse_barreau` (propriété `barreau`, ex. « Lyon »). Vides si pas de fiche. (fonction pure, testée)
 */
export function avocatAdverseValues(fm: Record<string, unknown> | null | undefined): Record<string, string> {
  const f = fm ?? {};
  const str = (v: unknown) => String(v ?? "").trim();
  return {
    avocat_adverse: [str(f.prenom), str(f.nom)].filter(Boolean).join(" "),
    avocat_adverse_barreau: str(f.barreau),
  };
}

/**
 * Variables de l'avocat du cabinet en charge depuis sa fiche : `avocat` (« Prénom NOM », sans « Maître »),
 * `avocat_barreau` (propriété `barreau`), `avocat_structure` (cabinet), `avocat_adresse`, `avocat_vestiaire`. Vides si
 * pas de fiche. (fonction pure, testée)
 */
export function avocatChargeValues(fm: Record<string, unknown> | null | undefined): Record<string, string> {
  const v = avocatAdverseValues(fm);
  const f = fm ?? {};
  return {
    avocat: v.avocat_adverse,
    avocat_barreau: v.avocat_adverse_barreau,
    avocat_structure: String(f.cabinet ?? "").trim(), // structure d'exercice
    avocat_adresse: oneLineAddress(f.adresse, f.code_postal, f.ville),
    avocat_vestiaire: String(f.vestiaire ?? "").trim(), // vestiaire Palais ou toque
  };
}

/** Préfixe les clés d'un jeu de valeurs (ex. « adverse_ » pour la partie adverse). (fonction pure, testée) */
export function withPrefix(values: Record<string, string>, prefix: string): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [prefix + k, v]));
}

// ---------------------------------------------------------------- accès au coffre

/** Modèles d'actes : notes du dossier `modelesFolder` (src/arborescence.ts), triées par nom. */
export function listModeles(app: App, s: LcmSettings): TFile[] {
  const folder = normalizePath(s.modelesFolder);
  return app.vault
    .getMarkdownFiles()
    .filter((f) => inFolder(f.path, folder) && f.name !== MODEL_NOTES)
    .sort((a, b) => a.basename.localeCompare(b.basename, appLocale()));
}

/** `_Dossier.md` de l'affaire et son frontmatter, ou null si la note manque. */
function dossierFrontmatter(app: App, s: LcmSettings, caseFolder: string): { note: TFile; fm: Record<string, unknown> } | null {
  const note = app.vault.getAbstractFileByPath(`${normalizePath(s.casesFolder)}/${caseFolder}/_Dossier.md`);
  if (!(note instanceof TFile)) return null;
  return { note, fm: app.metadataCache.getFileCache(note)?.frontmatter ?? {} };
}

/** Frontmatter de la fiche pointée par un lien (`client`, `partie_adverse`…) ; null si pas de lien ou fiche absente. */
function linkedFicheFm(app: App, note: TFile, linkValue: unknown): Record<string, unknown> | null {
  const lp = linkPathOf(linkValue);
  const fiche = lp ? app.metadataCache.getFirstLinkpathDest(lp, note.path) : null;
  return fiche ? app.metadataCache.getFileCache(fiche)?.frontmatter ?? null : null;
}

/** Variables d'identité de la fiche client liée par `_Dossier.md` (propriété `client`) ; vides si absente. */
export function clientValues(app: App, s: LcmSettings, caseFolder: string): Record<string, string> {
  const d = dossierFrontmatter(app, s, caseFolder);
  return d ? identityValues(linkedFicheFm(app, d.note, d.fm.client)) : {};
}

/** Variables d'identité de la partie adverse (propriété `partie_adverse` de `_Dossier.md`, lien vers une fiche), préfixées « adverse_ ». */
export function adverseValues(app: App, s: LcmSettings, caseFolder: string): Record<string, string> {
  const d = dossierFrontmatter(app, s, caseFolder);
  return d ? withPrefix(identityValues(linkedFicheFm(app, d.note, d.fm.partie_adverse)), "adverse_") : {};
}

/**
 * Variables de l'avocat adverse : celui de la procédure de l'acte (`avocat_adverse` de `_Procédure.md`) s'il est
 * renseigné, sinon celui du dossier (`avocat_adverse` de `_Dossier.md`) ; vides si aucun.
 */
export function avocatValues(app: App, s: LcmSettings, caseFolder: string, procFolder: string | null): Record<string, string> {
  if (procFolder) {
    const proc = app.vault.getAbstractFileByPath(normalizePath(`${s.casesFolder}/${caseFolder}/${PROCEDURES_DIR}/${procFolder}/${PROCEDURE_NOTE}`));
    if (proc instanceof TFile) {
      const pfm = app.metadataCache.getFileCache(proc)?.frontmatter ?? {};
      const fiche = linkedFicheFm(app, proc, pfm.avocat_adverse);
      if (fiche) return avocatAdverseValues(fiche);
    }
  }
  const d = dossierFrontmatter(app, s, caseFolder);
  return avocatAdverseValues(d ? linkedFicheFm(app, d.note, d.fm.avocat_adverse) : null);
}

/**
 * Variables de l'avocat du cabinet : fiche liée par `avocat_charge` de `_Dossier.md`, sinon fiche de l'avocat par
 * défaut (réglage) ; vides si aucune.
 */
export function avocatCabinetValues(app: App, s: LcmSettings, caseFolder: string): Record<string, string> {
  const d = dossierFrontmatter(app, s, caseFolder);
  const fiche = d ? linkedFicheFm(app, d.note, d.fm.avocat_charge) : null;
  if (fiche) return avocatChargeValues(fiche);
  const name = s.avocatParDefaut.replace(/^\[\[|\]\]$/g, "").trim();
  const f = name ? app.metadataCache.getFirstLinkpathDest(name, "") : null;
  return avocatChargeValues(f ? app.metadataCache.getFileCache(f)?.frontmatter ?? null : null);
}

/** Fiche pointée par un lien d'une note : nom et frontmatter, ou null. */
function linkedFiche(app: App, note: TFile, linkValue: unknown): { name: string; fm: Record<string, unknown> } | null {
  const lp = linkPathOf(linkValue);
  const f = lp ? app.metadataCache.getFirstLinkpathDest(lp, note.path) : null;
  return f ? { name: f.basename, fm: app.metadataCache.getFileCache(f)?.frontmatter ?? {} } : null;
}

/** Variables de la procédure de l'acte (juridiction, chambre, RG, prochaine audience) et de l'acte (date, commissaire de justice). */
export function acteContextValues(app: App, s: LcmSettings, acte: TFile, caseFolder: string, procFolder: string | null): Record<string, string> {
  const afm = app.metadataCache.getFileCache(acte)?.frontmatter ?? {};
  const out: Record<string, string> = acteValues(afm, linkedFiche(app, acte, afm.commissaire_justice));
  if (!procFolder) return out;
  const proc = app.vault.getAbstractFileByPath(normalizePath(`${s.casesFolder}/${caseFolder}/${PROCEDURES_DIR}/${procFolder}/${PROCEDURE_NOTE}`));
  if (!(proc instanceof TFile)) return out;
  const pfm = app.metadataCache.getFileCache(proc)?.frontmatter ?? {};
  const caseRoot = normalizePath(`${s.casesFolder}/${caseFolder}`);
  const audiences = app.vault
    .getMarkdownFiles()
    .filter((f) => inFolder(f.path, caseRoot))
    .map((f) => ({ f, fm: app.metadataCache.getFileCache(f)?.frontmatter }))
    .filter((x) => {
      if (x.fm?.type !== "audience") return false;
      const lp = linkPathOf(x.fm.procedure);
      return !!lp && app.metadataCache.getFirstLinkpathDest(lp, x.f.path)?.path === proc.path;
    })
    .map((x) => x.fm as Record<string, unknown>);
  return { ...out, ...procedureValues(pfm, linkedFiche(app, proc, pfm.juridiction)), ...audienceValues(audiences, new Date().toISOString().slice(0, 10)) };
}

/** La note elle-même si c'est le `_Acte.md` d'un acte (type « acte »), sinon null. */
export function acteNoteOf(app: App, s: LcmSettings, f: TFile): TFile | null {
  if (f.name !== ACTE_NOTE) return null;
  const ref = acteOfPath(app, s, f.path);
  return ref && ref.acteNote.path === f.path ? f : null;
}

// ---------------------------------------------------------------- assistant (choix + confirmation + application)

/** Création d'un modèle : clic droit sur le dossier des modèles → « Nouveau modèle d'acte … », ou commande. */
export class NewModeleModal extends Modal {
  private nom = "";
  private nature = "";
  private acteType = "";

  constructor(private plugin: AlexPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Nouveau modèle d'acte");
    const el = this.contentEl;
    new Setting(el)
      .setName("Nom")
      .setDesc("Nom de la note et du modèle (ex. ASSIGNATION EN DIVORCE DEVANT LE JAF LYON).")
      .addText((t) => {
        t.setPlaceholder("ex. ASSIGNATION EN DIVORCE…").setValue(this.nom).onChange((v) => (this.nom = v));
        window.setTimeout(() => t.inputEl.focus(), 0);
      });
    new Setting(el)
      .setName("Nature")
      .setDesc("Nature de l'acte produit par le modèle (propriété « nature » du modèle ; descriptive, non copiée dans l'acte).")
      .then((setting) =>
        addSuggestField(this.app, setting, { values: () => NATURES_ACTE, value: this.nature, free: true, onChange: (v) => (this.nature = v) })
      );
    new Setting(el)
      .setName("Acte type")
      .setDesc("Acte type du catalogue auquel le modèle se rattache (facultatif, propriété « acte_type » ; l'acte type affiche ses modèles).")
      .then((setting) =>
        addSuggestField(this.app, setting, {
          values: () => catalogueCodes(this.app, this.plugin.settings.actesFolder),
          value: this.acteType,
          onChange: (v) => (this.acteType = v),
        })
      );
    new Setting(el).addButton((b) => b.setButtonText("Créer").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const nom = sanitizeFileName(this.nom.trim());
    if (!nom) return void new Notice("Nom du modèle manquant.");
    const fm = [
      "---",
      "type: documentation",
      this.nature ? `nature: ${this.nature}` : "nature:",
      // lien facultatif vers l'acte type (schéma documentation, from « actes ») : l'acte type affiche ses modèles
      ...(this.acteType ? [`acte_type: ${JSON.stringify(catalogueLink(this.plugin.settings.actesFolder, this.acteType))}`] : []),
      "tags: []",
      "---",
      "",
    ];
    const file = await createUniqueFile(this.app, this.plugin.settings.modelesFolder, nom, fm.join("\n") + "\n" + linkedViewSection(ACTES_DU_MODELE));
    this.close();
    await this.app.workspace.getLeaf(false).openFile(file);
    await this.plugin.log("info", "modele", `Modèle créé : ${file.path}`);
    this.plugin.scheduleSync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Fenêtre de choix d'un modèle d'acte. */
class ModelePickerModal extends SuggestModal<TFile> {
  constructor(app: App, private modeles: TFile[], private folder: string, private onPick: (f: TFile) => void) {
    super(app);
    this.setPlaceholder("Choisir un modèle d'acte…");
    this.setInstructions([
      { command: "↑↓", purpose: "naviguer" },
      { command: "↵", purpose: "choisir" },
      { command: "échap", purpose: "annuler" },
    ]);
  }
  getSuggestions(query: string): TFile[] {
    const q = query.toLowerCase().trim();
    return this.modeles.filter((f) => !q || f.basename.toLowerCase().includes(q));
  }
  renderSuggestion(f: TFile, el: HTMLElement): void {
    el.createDiv({ text: f.basename });
    const rel = f.path.slice(this.folder.length + 1);
    if (rel.includes("/")) el.createEl("small", { text: rel.slice(0, rel.lastIndexOf("/")), cls: "lcm-muted" });
  }
  onChooseSuggestion(f: TFile): void {
    this.onPick(f);
  }
}

/** Confirmation : le corps de l'acte va être remplacé (propriétés conservées). */
class ConfirmApplyModal extends Modal {
  constructor(private plugin: AlexPlugin, private acte: TFile, private acteName: string, private modele: TFile, private values: Record<string, string>) {
    super(plugin.app);
  }
  onOpen(): void {
    this.titleEl.setText("Appliquer un modèle");
    const el = this.contentEl;
    el.createEl("p", { text: `« ${this.modele.basename} » va remplacer le corps de l'acte « ${this.acteName} ».` });
    el.createEl("p", { cls: "mod-warning", text: "Le contenu actuel du corps sera perdu. Les propriétés de la note sont conservées." });
    const ident = (p: string) => [this.values[p + "civilite"], this.values[p + "prenom"], this.values[p + "nom"]].filter(Boolean).join(" ");
    const naissance = (p: string) => {
      const date = this.values[p + "date_naissance"];
      const neLe = this.values[p + "ne_le"];
      return date ? `, ${neLe ? neLe + " " : ""}${date}` : "";
    };
    const client = ident("");
    const adverse = ident("adverse_");
    el.createEl("p", {
      cls: client ? undefined : "mod-warning",
      text: client ? `Client (fiche du dossier) : ${client}${naissance("")}` : "Fiche client du dossier introuvable ou incomplète.",
    });
    el.createEl("p", {
      cls: adverse ? undefined : "mod-warning",
      text: adverse ? `Partie adverse (fiche du dossier) : ${adverse}${naissance("adverse_")}` : "Partie adverse : pas de fiche liée (propriété « partie_adverse » du dossier).",
    });
    const nous = this.values.avocat;
    el.createEl("p", {
      cls: nous && this.values.avocat_barreau ? undefined : "mod-warning",
      text: !nous
        ? "Avocat du cabinet : pas de fiche (propriété « avocat_charge » du dossier ou réglage « Avocat par défaut »)."
        : `Avocat du cabinet : Maître ${nous}${this.values.avocat_barreau ? `, barreau de ${this.values.avocat_barreau}` : " — barreau non renseigné sur sa fiche (propriété « barreau »)."}`,
    });
    const avocat = this.values.avocat_adverse;
    const barreau = this.values.avocat_adverse_barreau;
    el.createEl("p", {
      cls: avocat && barreau ? undefined : "mod-warning",
      text: !avocat
        ? "Avocat adverse : pas de fiche liée (propriété « avocat_adverse » de la procédure ou du dossier)."
        : barreau
          ? `Avocat adverse : Maître ${avocat}, barreau de ${barreau}`
          : `Avocat adverse : Maître ${avocat} — barreau non renseigné sur sa fiche (propriété « barreau »).`,
    });
    el.createEl("p", { cls: "lcm-muted", text: "Les variables sans valeur restent en place dans la note (notice après application)." });
    new Setting(el)
      .addButton((b) =>
        b
          .setButtonText("Remplacer le corps")
          .setWarning()
          .onClick(() => {
            this.close();
            void applyModele(this.plugin, this.acte, this.modele, this.values);
          })
      )
      .addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()));
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

/** Assistant : choix d'un modèle puis confirmation (déclenché par l'utilisateur : outil « baguette » ou commande). */
export function openActeWizard(plugin: AlexPlugin, acte: TFile): void {
  const s = plugin.settings;
  const modeles = listModeles(plugin.app, s);
  if (!modeles.length) {
    new Notice(`Aucun modèle d'acte dans « ${s.modelesFolder} ». Ajoute-y une note (ex. une assignation type).`);
    return;
  }
  const ref = acteOfPath(plugin.app, s, acte.path);
  const values = ref
    ? {
        ...clientValues(plugin.app, s, ref.caseFolder),
        ...adverseValues(plugin.app, s, ref.caseFolder),
        ...avocatValues(plugin.app, s, ref.caseFolder, ref.procFolder),
        ...avocatCabinetValues(plugin.app, s, ref.caseFolder),
        ...acteContextValues(plugin.app, s, acte, ref.caseFolder, ref.procFolder),
      }
    : {};
  new ModelePickerModal(plugin.app, modeles, normalizePath(s.modelesFolder), (modele) => {
    new ConfirmApplyModal(plugin, acte, ref?.acteName ?? acte.basename, modele, values).open();
  }).open();
}

/** Applique le modèle : remplace le corps, garde le frontmatter, pose le lien facultatif `modele` ; signale les variables non résolues. */
export async function applyModele(plugin: AlexPlugin, acte: TFile, modele: TFile, values: Record<string, string>): Promise<void> {
  try {
    const [noteMd, templateMd] = await Promise.all([plugin.app.vault.read(acte), plugin.app.vault.read(modele)]);
    const r = withTemplateBody(noteMd, templateMd, values);
    await plugin.app.vault.process(acte, () => r.text);
    // lien acte → modèle (facultatif, schéma) : le modèle affiche ses actes (« Actes liés », vue liée)
    await plugin.app.fileManager.processFrontMatter(acte, (f: Record<string, unknown>) => { f.modele = `[[${modele.path}|${modele.basename}]]`; });
    await plugin.log("info", "modele", `Modèle « ${modele.basename} » appliqué à ${acte.path} (lien modele posé)`);
    new Notice(`Modèle appliqué : ${modele.basename}.`);
    if (r.unresolved.length)
      new Notice(`Variables non résolues (laissées en place) : ${r.unresolved.map((k) => `{{${k}}}`).join(", ")}. Vérifie les fiches client et partie adverse du dossier.`, 8000);
    plugin.scheduleSync();
  } catch (e) {
    await plugin.log("error", "modele", "application du modèle impossible", e);
    new Notice(`Application du modèle impossible : ${(e as Error).message}`);
  }
}

/** Remet la vue liée « Actes liés » dans les modèles existants (commande « Mettre à jour les vues liées » ; jamais automatiquement). */
export async function updateModeleViews(plugin: AlexPlugin): Promise<{ changed: number; total: number }> {
  let changed = 0,
    total = 0;
  for (const f of listModeles(plugin.app, plugin.settings)) {
    total++;
    await plugin.app.vault.process(f, (text) => {
      const next = withLinkedView(text, ACTES_DU_MODELE);
      if (next !== text) changed++;
      return next;
    });
  }
  await plugin.log("info", "modele", `vues liées des modèles : ${changed} note(s) mise(s) à jour sur ${total}`);
  return { changed, total };
}

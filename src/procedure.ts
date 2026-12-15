import { App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type EActesPlugin from "./main";
import { NewCourtModal } from "./annuaire";
import { ACTES_DE_LA_PROCEDURE, PIECES_DE_LA_PROCEDURE, linkedViewSection, withLinkedView } from "./vues-liees";
import { caseLink, ensureFolder, inFolder, linkText, listCases, sanitizeFileName } from "./agenda";
import { appLocale } from "./locale";
import { LcmSettings } from "./settings";
import { NATURES_PROCEDURE, PROCEDURES_DIR, PROCEDURE_SUBFOLDERS, SCHEMA, asLink, renderFrontmatter, stripFrontmatter, validate, withDefaults } from "./schema";
import { STATUT_PROCEDURE } from "./vocabulaire";

export interface ProcInfo {
  /** Nom du dossier de la procédure (ex. « 2026-02-20 Divorce - JAF Lyon »). */
  folder: string;
  path: string;
  note: TFile | null;
  fm: Record<string, unknown>;
}

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

export const procRoot = (s: LcmSettings, caseFolder: string, procFolder: string): string =>
  normalizePath(`${s.casesFolder}/${caseFolder}/${PROCEDURES_DIR}/${procFolder}`);

/** Procédures d'une affaire, de la plus ancienne à la plus récente (le nom commence par la date de saisine). */
export function listProcedures(app: App, s: LcmSettings, caseFolder: string | null): ProcInfo[] {
  if (!caseFolder) return [];
  const root = app.vault.getAbstractFileByPath(normalizePath(`${s.casesFolder}/${caseFolder}/${PROCEDURES_DIR}`));
  if (!(root instanceof TFolder)) return [];
  return root.children
    .filter((c): c is TFolder => c instanceof TFolder)
    .map((f) => {
      const note = app.vault.getAbstractFileByPath(`${f.path}/_Procédure.md`);
      const file = note instanceof TFile ? note : null;
      return { folder: f.name, path: f.path, note: file, fm: (file ? app.metadataCache.getFileCache(file)?.frontmatter : undefined) ?? {} };
    })
    .sort((a, b) => a.folder.localeCompare(b.folder));
}

/** Procédure proposée par défaut : la plus récente « en cours », sinon la plus récente. */
export function defaultProcedure(list: ProcInfo[]): ProcInfo | null {
  const open = list.filter((p) => !str(p.fm.statut) || str(p.fm.statut) === STATUT_PROCEDURE.EN_COURS);
  return open[open.length - 1] ?? list[list.length - 1] ?? null;
}

/** Libellé lisible : « Divorce - JAF Lyon (RG 26/01234) ». */
export function procedureLabel(p: ProcInfo): string {
  const rg = str(p.fm.numero_rg);
  return `${p.folder.replace(/^\d{4}-\d{2}-\d{2}\s+/, "")}${rg ? ` (RG ${rg})` : ""}`;
}

/** Lien YAML (entre guillemets) vers la note d'une procédure, ou "" si aucune. */
export function procedureLink(caseFolder: string | null, procFolder: string | null): string {
  if (!caseFolder || !procFolder) return "";
  return `"[[${caseFolder}/${PROCEDURES_DIR}/${procFolder}/_Procédure|${procFolder.replace(/^\d{4}-\d{2}-\d{2}\s+/, "")}]]"`;
}

/** Nom du dossier de procédure contenu dans un lien `[[…/Procédures/<proc>/_Procédure|…]]`. */
export function procFolderFromLink(v: unknown): string | null {
  const m = new RegExp(`${PROCEDURES_DIR}/([^/|\\]]+)/_Procédure`).exec(str(v));
  return m ? m[1] : null;
}

/** Tous les numéros RG d'une affaire (procédures, puis ancien `numero_rg` du dossier s'il existe encore). */
export function caseRgs(app: App, s: LcmSettings, caseFolder: string, caseFm: Record<string, unknown> = {}): string[] {
  const rgs = listProcedures(app, s, caseFolder).map((p) => str(p.fm.numero_rg));
  rgs.push(str(caseFm.numero_rg));
  return [...new Set(rgs.filter(Boolean))];
}

/** Dossier et procédure contenant un chemin (`<cases>/<dossier>/Procédures/<procédure>/…`), ou null. */
export function procOfPath(path: string, s: LcmSettings): { caseFolder: string; procFolder: string } | null {
  const root = normalizePath(s.casesFolder);
  if (!path.startsWith(root + "/")) return null;
  const parts = path.slice(root.length + 1).split("/");
  return parts.length >= 3 && parts[1] === PROCEDURES_DIR && parts[2] ? { caseFolder: parts[0], procFolder: parts[2] } : null;
}

/**
 * Liste déroulante « Procédure » (valeur = nom du dossier de procédure, "" = aucune).
 * `allowNone = false` : pas d'option « aucune » (ex. audience : toujours rattachée à une procédure ;
 * un acte, lui, peut être hors procédure).
 */
export function procedureDropdown(
  app: App,
  s: LcmSettings,
  setting: Setting,
  caseFolder: string | null,
  value: string | null,
  onChange: (v: string | null) => void,
  allowNone = true
): void {
  setting.addDropdown((d) => {
    if (allowNone) d.addOption("", "— aucune —");
    for (const p of listProcedures(app, s, caseFolder)) d.addOption(p.folder, procedureLabel(p));
    d.setValue(value ?? "").onChange((v) => onChange(v || null));
  });
}

// ---------------------------------------------------------------- création

/** Corps de _Procédure.md (le code fait foi). */
export const PROCEDURE_BODY = `
# {{title}}

**Objet :**

**Calendrier / état :**

${linkedViewSection(ACTES_DE_LA_PROCEDURE)}
${linkedViewSection(PIECES_DE_LA_PROCEDURE)}`;

export interface NewProcedureValues {
  nature: string;
  juridiction: string;
  numero_rg: string;
  date_saisine: string;
  role_client: string;
  chambre?: string;
  avocat_adverse?: string;
  procedure_parente?: string | null;
}

/** Crée « Procédures/<date> <Nature> - <Juridiction>/ » avec _Procédure.md (ses actes sont dans <dossier>/Actes/). */
export async function createProcedure(plugin: EActesPlugin, caseFolder: string, v: NewProcedureValues): Promise<TFile> {
  const { app, settings: s } = plugin;
  const nature = v.nature.trim();
  const jur = v.juridiction.trim();
  // date de saisine facultative : sans elle, pas de préfixe de date (« Divorce - JAF Lyon »)
  const date = (v.date_saisine ?? "").trim();
  const folderName = sanitizeFileName(`${date ? `${date} ` : ""}${nature.charAt(0).toUpperCase()}${nature.slice(1)}${jur ? ` - ${jur}` : ""}`);
  const root = procRoot(s, caseFolder, folderName);
  if (app.vault.getAbstractFileByPath(root)) throw new Error(`La procédure « ${folderName} » existe déjà dans ce dossier.`);

  const values: Record<string, unknown> = {
    dossier: caseLink(caseFolder).replace(/^"|"$/g, ""),
    nature,
    juridiction: jur ? asLink(jur) : "",
    chambre: v.chambre ?? "",
    numero_rg: v.numero_rg.replace(/^\s*(N°\s*)?RG\s*/i, "").trim(),
    role_client: v.role_client,
    avocat_adverse: v.avocat_adverse ?? "",
    date_saisine: v.date_saisine,
    procedure_parente: v.procedure_parente ? procedureLink(caseFolder, v.procedure_parente).replace(/^"|"$/g, "") : "",
  };
  // corps défini dans le code (PROCEDURE_BODY), aucun modèle
  const title = `${folderName.replace(/^\d{4}-\d{2}-\d{2}\s+/, "")}`;
  const content = `${renderFrontmatter("procedure", values)}\n${PROCEDURE_BODY.replace(/\{\{title\}\}/g, title)}`;
  await ensureFolder(app, root);
  for (const sub of PROCEDURE_SUBFOLDERS) await ensureFolder(app, `${root}/${sub}`);
  return app.vault.create(`${root}/_Procédure.md`, content);
}

/**
 * Remet la vue liée « Actes » dans les `_Procédure.md` existants du coffre (commande « Mettre à jour les vues liées ») :
 * l'ancienne base locale (`file.inFolder(this.file.folder + "/Actes")`) ne voit plus les actes, passés dans
 * `<dossier>/Actes/` ; `withLinkedView` la remplace par le filtre `file.hasLink(this.file)` et garde les annotations.
 * Archives non touchées (règle 2). Idempotent.
 */
export async function updateProcedureViews(plugin: EActesPlugin): Promise<{ changed: number; total: number }> {
  const { app, settings: s } = plugin;
  let changed = 0;
  let total = 0;
  for (const f of app.vault.getMarkdownFiles()) {
    if (f.name !== "_Procédure.md" || !inFolder(f.path, s.casesFolder)) continue;
    if (app.metadataCache.getFileCache(f)?.frontmatter?.type !== "procedure") continue;
    total++;
    await app.vault.process(f, (text) => {
      const next = withLinkedView(withLinkedView(text, ACTES_DE_LA_PROCEDURE), PIECES_DE_LA_PROCEDURE);
      if (next !== text) changed++;
      return next;
    });
  }
  await plugin.log("info", "procedure", `vues « Actes » mises à jour : ${changed} note(s) sur ${total}`);
  return { changed, total };
}

/** Juridiction (texte) d'une procédure, pour pré-remplir une audience. */
export function procedureJuridiction(app: App, s: LcmSettings, caseFolder: string | null, procFolder: string | null): string {
  const p = listProcedures(app, s, caseFolder).find((x) => x.folder === procFolder);
  return p ? linkText(p.fm.juridiction) : "";
}

// ---------------------------------------------------------------- champs partagés (Nouveau dossier / Nouvelle procédure)

/**
 * Création d'une valeur depuis le formulaire (bouton « + » à côté de la liste) : ouvre une fenêtre de création et
 * appelle `done` avec la valeur créée (ex. nom de la nouvelle fiche), qui est ajoutée à la liste et choisie.
 */
export type CreateValue = (done: (value: string) => void) => void;

/**
 * Ajoute les champs d'une procédure à un formulaire ; `values` est modifié en place. `create` : bouton « + » de
 * création par champ (ex. juridiction : fiche créée avec la recherche dans l'annuaire officiel).
 */
export function procedureFields(
  app: App,
  s: LcmSettings,
  el: HTMLElement,
  values: NewProcedureValues,
  courts: string[],
  create: Partial<Record<"nature" | "role_client" | "juridiction", { label: string; run: CreateValue }>> = {}
): void {
  /** Liste déroulante ; « Autre… » (saisie libre) seulement si `allowOther` (liste ouverte du schéma). */
  const open = (name: string, list: string[], key: "nature" | "role_client" | "juridiction", required: boolean, allowOther: boolean) => {
    const setting = new Setting(el).setName(name);
    let other: HTMLInputElement | null = null;
    const maker = create[key];
    if (maker)
      setting.addExtraButton((b) =>
        b
          .setIcon("plus")
          .setTooltip(maker.label)
          .onClick(() =>
            maker.run((value) => {
              const select = setting.controlEl.querySelector("select");
              if (!select) return;
              if (!Array.from(select.options).some((o) => o.value === value)) select.add(new Option(value, value), select.options[select.options.length - (allowOther ? 1 : 0)] ?? null);
              select.value = value;
              other?.hide();
              values[key] = value;
            })
          )
      );
    setting.addDropdown((d) => {
      d.addOption("", required ? "— choisir —" : "—");
      for (const x of list) d.addOption(x, x);
      if (allowOther) d.addOption("__autre", "Autre…");
      d.setValue(values[key]).onChange((x) => {
        other?.toggle(x === "__autre");
        values[key] = x === "__autre" ? other?.value.trim() ?? "" : x;
      });
    });
    if (allowOther)
      setting.addText((t) => {
        other = t.inputEl;
        t.inputEl.hide();
        t.setPlaceholder("valeur libre").onChange((x) => (values[key] = x.trim()));
      });
  };
  open("Nature", NATURES_PROCEDURE, "nature", true, !!SCHEMA.procedure.nature.open);
  open("Juridiction", courts, "juridiction", false, true);
  new Setting(el).setName("Chambre / formation").addText((t) => t.setPlaceholder("ex. Cabinet 3, 2e ch. B").onChange((x) => (values.chambre = x.trim())));
  new Setting(el)
    .setName("Numéro RG")
    .setDesc("Vide tant qu'il n'est pas attribué. Un RG par procédure.")
    .addText((t) => t.setPlaceholder("26/01234").onChange((x) => (values.numero_rg = x)));
  open("Rôle du client", SCHEMA.procedure.role_client.values ?? [], "role_client", false, !!SCHEMA.procedure.role_client.open);
  new Setting(el)
    .setName("Date de saisine")
    .setDesc("Facultative : date de l'acte introductif (assignation, requête, déclaration d'appel). Elle préfixe le nom de la procédure.")
    .addText((t) => {
      t.inputEl.type = "date";
      t.setValue(values.date_saisine).onChange((x) => (values.date_saisine = x));
    });
}

/** Erreurs d'une procédure à créer (valeurs par défaut du schéma comprises : statut « en cours »…). */
export function procedureErrors(values: NewProcedureValues, caseFolder: string): string[] {
  return validate("procedure", withDefaults("procedure", { ...values, dossier: caseFolder }));
}

export class NewProcedureModal extends Modal {
  private values: NewProcedureValues = { nature: "", juridiction: "", numero_rg: "", date_saisine: "", role_client: "", chambre: "" };
  private errorsEl!: HTMLElement;

  constructor(private plugin: EActesPlugin, private caseFolder: string | null) {
    super(plugin.app);
  }

  onOpen(): void {
    const { app } = this;
    const s = this.plugin.settings;
    const el = this.contentEl;
    this.titleEl.setText("Nouvelle procédure");
    new Setting(el).setName("Dossier").addDropdown((d) => {
      d.addOption("", "— choisir —");
      for (const c of listCases(app, s)) d.addOption(c.folder, c.folder);
      d.setValue(this.caseFolder ?? "").onChange((v) => {
        this.caseFolder = v || null;
        this.contentEl.empty();
        this.onOpen();
      });
    });
    const parent = new Setting(el).setName("Procédure parente").setDesc("Ex. le fond pour un appel, l'appel pour un pourvoi.");
    procedureDropdown(app, s, parent, this.caseFolder, this.values.procedure_parente ?? null, (v) => (this.values.procedure_parente = v));
    const courts = (app.vault.getAbstractFileByPath(normalizePath(s.courtsFolder)) as TFolder | null)?.children
      .filter((c): c is TFile => c instanceof TFile && c.extension === "md")
      .map((c) => c.basename)
      .sort((a, b) => a.localeCompare(b, appLocale())) ?? [];
    procedureFields(app, s, el, this.values, courts, {
      juridiction: { label: "Nouvelle juridiction (recherche dans l'annuaire officiel)", run: (done) => new NewCourtModal(this.plugin, (f) => done(f.basename)).open() },
    });
    this.errorsEl = el.createDiv({ cls: "lcm-calc" });
    new Setting(el).addButton((b) => b.setButtonText("Créer la procédure").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const s = this.plugin.settings;
    this.errorsEl.empty();
    const errors = this.caseFolder ? procedureErrors(this.values, this.caseFolder) : ["Choisis un dossier."];
    if (errors.length) {
      for (const e of errors) this.errorsEl.createDiv({ text: `⚠ ${e}` });
      return;
    }
    try {
      const note = await createProcedure(this.plugin, this.caseFolder as string, this.values);
      this.close();
      await this.app.workspace.getLeaf(false).openFile(note);
      new Notice("Procédure créée. Ajoute l'acte introductif dans Actes/ et renseigne « acte_introductif ».");
    } catch (e) {
      await this.plugin.log("error", "nouvelle-procedure", "création impossible", e);
      this.errorsEl.createDiv({ text: `⚠ ${(e as Error).message}` });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

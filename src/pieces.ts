import { App, Modal, Notice, Setting, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseLink, ensureFolder, listCases, sanitizeFileName } from "./agenda";
import { LcmSettings } from "./settings";
import { procedureDropdown, procedureLink } from "./procedure";
import { todayISO } from "./dates";
import { appLocale } from "./locale";
import { correspondanceDeLActe } from "./vues-liees";
import { ACTES_DIR, ACTE_NOTE, BORDEREAU_NOTE, CORRESPONDANCE_NOTE, NATURES_ACTE, PIECES_DIR, PIECE_NOTE, SCHEMA, acteLink, fileFormat, pieceName, renderFrontmatter } from "./schema";

/**
 * Pièces de l'affaire : Pièces/<pièce>/ contient la note `_Piece.md` et les fichiers (un ou plusieurs PDF, images,
 * tableurs, autres), plus les conversions déposées par d'autres plugins (images → PDF → `*.ocr.json`).
 * Une pièce n'a pas de numéro : c'est le bordereau de l'acte (liste `pieces` + tableau) qui la numérote ; une pièce
 * peut servir plusieurs actes et procédures (propriétés calculées `actes` / `procedures`).
 * Actes du dossier : <dossier>/Actes/<acte>/ = UN DOSSIER par acte : _Acte.md (propriétés + contenu), Bordereau des
 * pièces.md (bordereau, créé vide), Correspondances.md (base), et le fichier propre (PDF…, même nom que le dossier ;
 * pas une pièce). Procédure facultative (propriété `procedure` de _Acte.md).
 */

export const piecesRoot = (s: LcmSettings, caseFolder: string): string => normalizePath(`${s.casesFolder}/${caseFolder}/${PIECES_DIR}`);

export interface NewPiece {
  partie: "nous" | "adverse";
  description: string;
  date_document?: string;
}

/** Nom de la pièce, rendu unique dans Pièces/ (suffixe « (2) »… si besoin). */
export function uniquePieceName(plugin: FallkastenPlugin, caseFolder: string, p: NewPiece): string {
  const base = sanitizeFileName(pieceName(p.partie, p.description, p.date_document));
  let name = base;
  for (let i = 2; plugin.app.vault.getAbstractFileByPath(`${piecesRoot(plugin.settings, caseFolder)}/${name}`); i++) name = `${base} (${i})`;
  return name;
}

/** Lien complet vers un fichier (sans guillemets). */
const fileLink = (f: TFile): string => `[[${f.path}|${f.name}]]`;

/** Fichiers d'une pièce (hors notes markdown), triés par nom. */
export function pieceFilesOf(app: App, pieceFolderPath: string): TFile[] {
  const folder = app.vault.getAbstractFileByPath(normalizePath(pieceFolderPath));
  if (!(folder instanceof TFolder)) return [];
  return folder.children.filter((c): c is TFile => c instanceof TFile && c.extension !== "md").sort((a, b) => a.name.localeCompare(b.name, appLocale()));
}

/** Fichier proposé comme fichier principal : le premier PDF, sinon le premier fichier qui n'est pas un résultat d'OCR. */
export function mainFileCandidate(files: TFile[]): TFile | null {
  return files.find((f) => fileFormat(f.name) === "pdf") ?? files.find((f) => fileFormat(f.name) !== "ocr") ?? null;
}

/** Fichiers d'une pièce sélectionnables comme fichier principal : tous les fichiers du dossier, sauf la note `_Piece.md`. */
export function pieceFileChoices(app: App, pieceNote: TFile): TFile[] {
  const dir = pieceNote.parent;
  if (!(dir instanceof TFolder)) return [];
  return dir.children
    .filter((c): c is TFile => c instanceof TFile && c.name !== PIECE_NOTE)
    .sort((a, b) => a.name.localeCompare(b.name, appLocale()));
}

/** Propriétés calculées d'une pièce d'après le contenu de son dossier : la liste des fichiers. */
export function computedPieceProps(files: TFile[]): { fichiers: string[] } {
  return { fichiers: files.map(fileLink) };
}

/**
 * Met à jour `fichiers` de chaque `_Piece.md` (propriété calculée), uniquement si elle change ; retire les anciennes
 * propriétés calculées `formats` / `ocr` (supprimées du modèle). Appelé à chaque synchronisation : un fichier déposé
 * par un plugin de conversion apparaît ainsi dans la note.
 */
export async function syncPieceFiles(plugin: FallkastenPlugin): Promise<void> {
  const { app, settings: s } = plugin;
  for (const c of listCases(app, s)) {
    const root = app.vault.getAbstractFileByPath(piecesRoot(s, c.folder));
    if (!(root instanceof TFolder)) continue;
    for (const dir of root.children) {
      if (!(dir instanceof TFolder)) continue;
      const note = app.vault.getAbstractFileByPath(`${dir.path}/${PIECE_NOTE}`);
      if (!(note instanceof TFile)) continue;
      const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
      const want = computedPieceProps(pieceFilesOf(app, dir.path));
      const stale = "formats" in fm || "ocr" in fm;
      if (!stale && JSON.stringify(fm.fichiers ?? []) === JSON.stringify(want.fichiers)) continue;
      await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => {
        Object.assign(f, want);
        delete f.formats;
        delete f.ocr;
      });
    }
  }
}

/** Crée Pièces/<pièce>/ et sa note `_Piece.md` ; y déplace `file` s'il est fourni. Renvoie la note de la pièce. */
export async function createPiece(plugin: FallkastenPlugin, caseFolder: string, p: NewPiece, file?: TFile): Promise<TFile> {
  const { app, settings: s } = plugin;
  const name = uniquePieceName(plugin, caseFolder, p);
  const folder = `${piecesRoot(s, caseFolder)}/${name}`;
  await ensureFolder(app, folder);
  let moved: TFile | null = null;
  if (file) {
    await app.fileManager.renameFile(file, `${folder}/${name}${file.extension ? `.${file.extension}` : ""}`);
    moved = file;
  }
  const files = moved ? [moved] : [];
  const main = mainFileCandidate(files);
  const fm = renderFrontmatter(
    "piece",
    {
      dossier: caseLink(caseFolder).replace(/^"|"$/g, ""),
      partie: p.partie,
      description: p.description,
      date_document: p.date_document ?? "",
      fichier_principal: main ? fileLink(main) : "",
      ...computedPieceProps(files),
    },
    s.proprietesProposees
  );
  return app.vault.create(
    `${folder}/${PIECE_NOTE}`,
    `${fm}\n\n# ${name}\n\n**Observations :**\n\n> Fichiers de la pièce dans ce dossier (PDF, images, tableurs…) ; les conversions (images → PDF → \`*.ocr.json\`) y sont déposées par d'autres plugins. « fichiers » est mis à jour automatiquement. Le numéro de la pièce figure dans le bordereau de chaque acte qui la communique.\n`
  );
}

/** Dossier des actes d'une affaire : <dossier>/Actes. */
export const actesRoot = (s: LcmSettings, caseFolder: string): string => normalizePath(`${s.casesFolder}/${caseFolder}/${ACTES_DIR}`);

/** Corps de _Acte.md : pas de titre (le nom du dossier suffit), un emplacement pour le contenu. Le bordereau et la
 * base des correspondances sont des notes séparées du dossier d'acte (Bordereau des pièces.md, Correspondances.md). */
export const ACTE_BODY = `
ajouter le contenu de l'acte ici
`;

/**
 * Crée le DOSSIER d'acte <dossier>/Actes/<acte>/ (procédure facultative) avec :
 *  - _Acte.md (type acte : propriétés + contenu, sans pieces) ;
 *  - Bordereau des pièces.md (type bordereau : pieces + tableau, créé VIDE) ;
 *  - Correspondances.md (note libre : base des correspondances pointant vers _Acte.md).
 * Si `file` est fourni, il est rangé dans le dossier sous <acte>.<ext> (fichier propre, PAS une pièce).
 * Renvoie la note _Acte.md. Dossier déjà existant : réutilisé (notes manquantes créées).
 */
export async function createActe(
  plugin: FallkastenPlugin,
  caseFolder: string,
  procFolder: string | null,
  a: { name: string; nature: string; partie: string; date: string; numero?: number },
  file?: TFile
): Promise<TFile> {
  const { app, settings: s } = plugin;
  const name = sanitizeFileName(a.name);
  const folder = normalizePath(`${actesRoot(s, caseFolder)}/${name}`);
  await ensureFolder(app, folder);
  const dossier = caseLink(caseFolder).replace(/^"|"$/g, "");
  const procedure = procedureLink(caseFolder, procFolder).replace(/^"|"$/g, "");

  // 1. _Acte.md
  const actePath = `${folder}/${ACTE_NOTE}`;
  let note = app.vault.getAbstractFileByPath(actePath);
  if (!(note instanceof TFile)) {
    const fm = renderFrontmatter("acte", { dossier, procedure, nature: a.nature, partie: a.partie, date: a.date, numero: a.numero }, s.proprietesProposees);
    note = await app.vault.create(actePath, `${fm}\n${ACTE_BODY}`);
  }
  const noteFile = note as TFile;

  // 2. Bordereau des pièces.md (vide), créé automatiquement
  const bordPath = `${folder}/${BORDEREAU_NOTE}`;
  if (!(app.vault.getAbstractFileByPath(bordPath) instanceof TFile)) {
    const fm = renderFrontmatter("bordereau", { dossier, procedure, acte: acteLink(caseFolder, name).replace(/^"|"$/g, ""), date_communication: a.date, pieces: [] }, s.proprietesProposees);
    await app.vault.create(bordPath, `${fm}\n\n## Pièces\n\n`);
  }

  // 3. Correspondances.md (base ciblant _Acte.md, pas this.file). Pas de titre « ## Correspondance » : Obsidian
  // affiche déjà le nom de la note ; on ne pose que le bloc base.
  const corrPath = `${folder}/${CORRESPONDANCE_NOTE}`;
  if (!(app.vault.getAbstractFileByPath(corrPath) instanceof TFile)) {
    const acteNotePath = normalizePath(`${s.casesFolder}/${caseFolder}/${ACTES_DIR}/${name}/_Acte`);
    await app.vault.create(corrPath, `\n${correspondanceDeLActe(acteNotePath).block}\n`);
  }

  // 4. fichier propre de l'acte (PDF…), rangé dans le dossier ; pas une pièce
  if (file) {
    const ext = file.extension ? `.${file.extension}` : "";
    let target = normalizePath(`${folder}/${name}${ext}`);
    for (let i = 2; app.vault.getAbstractFileByPath(target); i++) target = normalizePath(`${folder}/${name} (${i})${ext}`);
    if (file.path !== target) await app.fileManager.renameFile(file, target);
    const link = `Fichier de l'acte : [[${file.path}|${file.name}]]`;
    await app.vault.process(noteFile, (text) => (text.includes(`[[${file.path}|`) || text.includes(`[[${file.path}]]`) ? text : `${text.replace(/\s*$/, "")}\n\n${link}\n`));
  }
  return noteFile;
}

/** Nom d'un acte : « AAAA-MM-JJ <Nature> [n°N] (<partie>) » (AGENTS.md, nommage des actes). (fonction pure, testée) */
export function acteName(date: string, nature: string, partie: string, numero?: number): string {
  const n = nature.trim();
  return sanitizeFileName(`${date} ${n.charAt(0).toUpperCase()}${n.slice(1)}${numero ? ` n°${numero}` : ""} (${partie})`);
}

/** « Nouvel acte » (clic droit sur <dossier>/Actes/) : un dossier d'acte (_Acte.md + Bordereau des pièces.md + Correspondances.md) ; procédure facultative. */
export class NewActeModal extends Modal {
  private date = todayISO();
  private nature = "";
  private numero = "";
  private partie = "nous";
  private procFolder: string | null;
  private errorsEl!: HTMLElement;

  constructor(private plugin: FallkastenPlugin, private caseFolder: string, procFolder: string | null = null) {
    super(plugin.app);
    this.procFolder = procFolder;
  }

  onOpen(): void {
    const el = this.contentEl;
    const s = this.plugin.settings;
    this.titleEl.setText(`Nouvel acte — ${this.caseFolder}`);
    new Setting(el).setName("Date").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.date).onChange((v) => (this.date = v));
    });
    new Setting(el).setName("Nature *").addDropdown((d) => {
      d.addOption("", "— choisir —");
      for (const n of NATURES_ACTE) d.addOption(n, n);
      d.setValue(this.nature).onChange((v) => (this.nature = v));
    });
    new Setting(el).setName("Numéro").setDesc("Facultatif (conclusions n°…).").addText((t) => {
      t.inputEl.type = "number";
      t.onChange((v) => (this.numero = v));
    });
    new Setting(el).setName("Partie").addDropdown((d) => {
      for (const p of SCHEMA.acte.partie.values ?? []) d.addOption(p, p);
      d.setValue(this.partie).onChange((v) => (this.partie = v));
    });
    const ps = new Setting(el).setName("Procédure").setDesc("Facultative : un acte peut ne relever d'aucune procédure.");
    procedureDropdown(this.app, s, ps, this.caseFolder, this.procFolder, (v) => (this.procFolder = v));
    this.errorsEl = el.createDiv({ cls: "lcm-errors" });
    new Setting(el).addButton((b) => b.setButtonText("Créer l'acte").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    this.errorsEl.empty();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.date)) return void this.errorsEl.createDiv({ text: "⚠ Date invalide." });
    if (!this.nature) return void this.errorsEl.createDiv({ text: "⚠ Nature manquante." });
    const numero = this.numero.trim() ? Number(this.numero) : undefined;
    if (numero !== undefined && !(Number.isInteger(numero) && numero > 0)) return void this.errorsEl.createDiv({ text: "⚠ Numéro invalide." });
    const name = acteName(this.date, this.nature, this.partie, numero);
    const root = actesRoot(this.plugin.settings, this.caseFolder);
    if (this.app.vault.getAbstractFileByPath(`${root}/${name}.md`) || this.app.vault.getAbstractFileByPath(`${root}/${name}`))
      return void this.errorsEl.createDiv({ text: `⚠ L'acte « ${name} » existe déjà.` });
    const note = await createActe(this.plugin, this.caseFolder, this.procFolder, { name, nature: this.nature, partie: this.partie, date: this.date, numero });
    this.close();
    await this.app.workspace.getLeaf(false).openFile(note);
    this.plugin.scheduleSync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Note `_Piece.md` d'une pièce cliquée : la note elle-même, son dossier, ou n'importe quel fichier du dossier de la pièce. */
export function pieceNoteOf(app: App, file: TAbstractFile): TFile | null {
  let note: TAbstractFile | null = null;
  if (file instanceof TFolder) note = app.vault.getAbstractFileByPath(normalizePath(`${file.path}/${PIECE_NOTE}`));
  else if (file instanceof TFile) {
    if (file.name === PIECE_NOTE) note = file;
    else note = app.vault.getAbstractFileByPath(normalizePath(`${file.parent?.path ?? ""}/${PIECE_NOTE}`));
  }
  if (!(note instanceof TFile)) return null;
  return app.metadataCache.getFileCache(note)?.frontmatter?.type === "piece" ? note : null;
}

/**
 * « Choisir le fichier principal… » d'une pièce : menu déroulant de tous les fichiers du dossier de la pièce
 * (hors `_Piece.md`) ; écrit `fichier_principal` (lien) sur la note. Le fichier communiqué / joint, en général le PDF.
 */
export class MainFileModal extends Modal {
  private choice = "";

  constructor(private plugin: FallkastenPlugin, private note: TFile) {
    super(plugin.app);
    const fm = plugin.app.metadataCache.getFileCache(note)?.frontmatter ?? {};
    const cur = String(fm.fichier_principal ?? "");
    const files = this.files();
    this.choice = files.find((f) => cur.includes(f.path))?.path ?? mainFileCandidate(files)?.path ?? "";
  }

  /** Tous les fichiers du dossier de la pièce, sauf la note `_Piece.md`. */
  private files(): TFile[] {
    return pieceFileChoices(this.plugin.app, this.note);
  }

  onOpen(): void {
    this.titleEl.setText(`Fichier principal — ${this.note.parent?.name ?? ""}`);
    const el = this.contentEl;
    const files = this.files();
    if (!files.length) {
      el.createDiv({ cls: "lcm-muted", text: "Aucun fichier dans cette pièce (hors _Piece.md)." });
      return;
    }
    new Setting(el)
      .setName("Fichier principal")
      .setDesc("Le fichier communiqué / joint (en général le PDF).")
      .addDropdown((d) => {
        d.addOption("", "— aucun —");
        for (const f of files) d.addOption(f.path, f.name);
        d.setValue(this.choice).onChange((v) => (this.choice = v));
      });
    new Setting(el).addButton((b) => b.setButtonText("Enregistrer").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const f = this.choice ? this.app.vault.getAbstractFileByPath(this.choice) : null;
    const link = f instanceof TFile ? `[[${f.path}|${f.name}]]` : "";
    await this.app.fileManager.processFrontMatter(this.note, (fm: Record<string, unknown>) => {
      fm.fichier_principal = link;
    });
    this.close();
    new Notice(`Fichier principal : ${f instanceof TFile ? f.name : "aucun"}.`);
    this.plugin.scheduleSync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

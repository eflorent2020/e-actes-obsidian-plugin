import { App, Modal, Notice, Setting, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import { addSuggestField } from "./suggest";
import type AlexPlugin from "./main";
import { caseLink, ensureFolder, listCases, sanitizeFileName } from "./agenda";
import { LcmSettings } from "./settings";
import { procedureDropdown, procedureLink } from "./procedure";
import { todayISO } from "./dates";
import { FileMetadata, readFileMetadata } from "./metadata";
import { findPieceByHash, noticeDuplicate } from "./piece-duplicates";
import { appLocale } from "./locale";
import { correspondanceDeLActe } from "./vues-liees";
import { ACTES_DIR, ACTE_NOTE, PROCEDURES_DIR, BORDEREAU_NOTE, CORRESPONDANCE_NOTE, NATURES_ACTE, PIECES_DIR, PIECE_NOTE, SCHEMA, acteLink, fileFormat, pieceName, renderFrontmatter } from "./schema";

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
  /** Nom de la pièce (lien du bordereau) ; par défaut la description. */
  nom?: string;
  description: string;
  date_document?: string;
}

/** Nom de la pièce, rendu unique dans Pièces/ (suffixe « (2) »… si besoin). */
export function uniquePieceName(plugin: AlexPlugin, caseFolder: string, p: NewPiece): string {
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

/** Anciennes propriétés calculées des pièces, retirées du modèle (`fichier_principal` suffit). */
const OBSOLETE_PIECE_PROPS = ["fichiers", "formats", "ocr"];

/**
 * Retire des `_Piece.md` des affaires en cours (jamais des archives) les anciennes propriétés calculées
 * (OBSOLETE_PIECE_PROPS), seulement si l'une est présente. Appelé à chaque synchronisation.
 */
export async function syncPieceFiles(plugin: AlexPlugin): Promise<void> {
  const { app, settings: s } = plugin;
  for (const c of listCases(app, s)) {
    const root = app.vault.getAbstractFileByPath(piecesRoot(s, c.folder));
    if (!(root instanceof TFolder)) continue;
    for (const dir of root.children) {
      if (!(dir instanceof TFolder)) continue;
      const note = app.vault.getAbstractFileByPath(`${dir.path}/${PIECE_NOTE}`);
      if (!(note instanceof TFile)) continue;
      const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
      if (!OBSOLETE_PIECE_PROPS.some((k) => k in fm)) continue;
      await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => {
        for (const k of OBSOLETE_PIECE_PROPS) delete f[k];
      });
    }
  }
}

/**
 * Crée Pièces/<pièce>/ et sa note `_Piece.md`. Avec `file` : le fichier y est déplacé, ou COPIÉ si `copy` (pièce
 * jointe d'une correspondance : l'original reste dans le dossier de la correspondance). Renvoie la note de la pièce.
 */
/**
 * Propriétés d'une note de pièce. `caseFolder` null : pièce encore dans « 00 A classer » (lien `dossier` vide, posé au
 * classement : src/desktop-inbox.ts).
 */
export function pieceFrontmatter(caseFolder: string | null, piece: NewPiece, main: TFile | null, meta: FileMetadata): string {
  return renderFrontmatter("piece", {
    dossier: caseFolder ? caseLink(caseFolder).replace(/^"|"$/g, "") : "",
    partie: piece.partie,
    nom: (piece.nom ?? "").trim() || piece.description,
    description: piece.description,
    date_document: piece.date_document ?? "",
    fichier_principal: main ? fileLink(main) : "",
    // métadonnées présentes seulement (propriétés facultatives)
    ...(meta.location ? { localisation: meta.location } : {}),
    ...(meta.tool ? { outil_creation: meta.tool } : {}),
    ...(meta.modified ? { date_modification: meta.modified } : {}),
    ...(meta.author ? { piece_auteur: meta.author } : {}),
    ...(meta.hash ? { empreinte: meta.hash } : {}),
  });
}

/**
 * Crée la pièce (voir pieceFrontmatter). Fichier identique (même empreinte SHA-256) à celui d'une pièce du dossier :
 * rien n'est créé, notification, null.
 */
export async function createPiece(plugin: AlexPlugin, caseFolder: string, p: NewPiece, file?: TFile, copy = false): Promise<TFile | null> {
  const { app, settings: s } = plugin;
  // métadonnées du fichier (date de prise de vue / de création, coordonnées GPS, empreinte) : avant le nom, qui porte la date
  const meta = file ? await readFileMetadata(app, file) : {};
  const twin = file && meta.hash ? await findPieceByHash(app, [piecesRoot(s, caseFolder)], meta.hash, file.stat.size) : null;
  if (file && twin) {
    noticeDuplicate(file.name, twin);
    await plugin.log("info", "pièce", `${file.path} non ajoutée à ${caseFolder} : même empreinte que ${twin.path}`);
    return null;
  }
  const piece: NewPiece = { ...p, date_document: p.date_document || meta.date };
  const name = uniquePieceName(plugin, caseFolder, piece);
  const folder = `${piecesRoot(s, caseFolder)}/${name}`;
  await ensureFolder(app, folder);
  let moved: TFile | null = null;
  if (file) {
    const target = `${folder}/${name}${file.extension ? `.${file.extension}` : ""}`;
    if (copy) moved = await app.vault.copy(file, target);
    else {
      await app.fileManager.renameFile(file, target);
      moved = file;
    }
  }
  const fm = pieceFrontmatter(caseFolder, piece, mainFileCandidate(moved ? [moved] : []), meta);
  return app.vault.create(
    `${folder}/${PIECE_NOTE}`,
    `${fm}\n` // note sobre : propriétés seulement (pas de titre ni de texte d'aide)
  );
}

/** Dossier des actes : <dossier>/Actes, ou <dossier>/Procédures/<procédure>/Actes pour un acte de procédure. */
export const actesRoot = (s: LcmSettings, caseFolder: string, procFolder: string | null = null): string =>
  normalizePath(`${s.casesFolder}/${caseFolder}/${procFolder ? `${PROCEDURES_DIR}/${procFolder}/` : ""}${ACTES_DIR}`);

/** Corps de _Acte.md : pas de titre (le nom du dossier suffit), un emplacement pour le contenu. Le bordereau et la
 * base des correspondances sont des notes séparées du dossier d'acte (Bordereau des pièces.md, Correspondances.md). */
export const ACTE_BODY = `
ajouter le contenu de l'acte ici
`;

/**
 * Crée le DOSSIER d'acte avec : dans la procédure (Procédures/<procédure>/Actes/<acte>/) si `procFolder` est donné,
 * sinon dans le dossier (<dossier>/Actes/<acte>/) :
 *  - _Acte.md (type acte : propriétés + contenu, sans pieces) ;
 *  - Bordereau des pièces.md (type bordereau : pieces + tableau, créé VIDE) ;
 *  - Correspondances.md (note libre : base des correspondances pointant vers _Acte.md).
 * Si `file` est fourni, il est rangé dans le dossier sous <acte>.<ext> (fichier propre, PAS une pièce).
 * Renvoie la note _Acte.md. Dossier déjà existant : réutilisé (notes manquantes créées).
 */
export async function createActe(
  plugin: AlexPlugin,
  caseFolder: string,
  procFolder: string | null,
  a: { name: string; nature: string; partie: string; date: string; numero?: number },
  file?: TFile
): Promise<TFile> {
  const { app, settings: s } = plugin;
  const name = sanitizeFileName(a.name);
  const folder = normalizePath(`${actesRoot(s, caseFolder, procFolder)}/${name}`);
  await ensureFolder(app, folder);
  const dossier = caseLink(caseFolder).replace(/^"|"$/g, "");
  const procedure = procedureLink(caseFolder, procFolder).replace(/^"|"$/g, "");

  // 1. _Acte.md
  const actePath = `${folder}/${ACTE_NOTE}`;
  let note = app.vault.getAbstractFileByPath(actePath);
  if (!(note instanceof TFile)) {
    const fm = renderFrontmatter("acte", { dossier, procedure, nature: a.nature, partie: a.partie, date: a.date, numero: a.numero });
    note = await app.vault.create(actePath, `${fm}\n${ACTE_BODY}`);
  }
  const noteFile = note as TFile;

  // 2. Bordereau des pièces.md (vide), créé automatiquement
  const bordPath = `${folder}/${BORDEREAU_NOTE}`;
  if (!(app.vault.getAbstractFileByPath(bordPath) instanceof TFile)) {
    const fm = renderFrontmatter("bordereau", { dossier, procedure, acte: acteLink(caseFolder, name, procFolder).replace(/^"|"$/g, ""), date_communication: a.date, pieces: [] });
    await app.vault.create(bordPath, `${fm}\n\n## Pièces\n\n`);
  }

  // 3. Correspondances.md (base ciblant _Acte.md, pas this.file). Pas de titre « ## Correspondance » : Obsidian
  // affiche déjà le nom de la note ; on ne pose que le bloc base.
  const corrPath = `${folder}/${CORRESPONDANCE_NOTE}`;
  if (!(app.vault.getAbstractFileByPath(corrPath) instanceof TFile)) {
    const acteNotePath = normalizePath(`${folder}/_Acte`);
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

/**
 * « Nouvel acte » (clic droit sur <dossier>/Actes/, sur une procédure ou son dossier Actes/) : un dossier d'acte
 * (_Acte.md + Bordereau des pièces.md + Correspondances.md), dans la procédure choisie, sinon dans le dossier.
 */
export class NewActeModal extends Modal {
  private date = todayISO();
  private nature = "";
  private numero = "";
  private partie = "nous";
  private procFolder: string | null;
  private errorsEl!: HTMLElement;

  constructor(private plugin: AlexPlugin, private caseFolder: string, procFolder: string | null = null) {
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
    addSuggestField(this.app, new Setting(el).setName("Nature *"), {
      values: () => NATURES_ACTE,
      value: this.nature,
      placeholder: "Assignation, conclusions… (tapez pour chercher)",
      free: !!SCHEMA.acte.nature.open,
      onChange: (v) => (this.nature = v),
    });
    new Setting(el).setName("Numéro").setDesc("Facultatif (conclusions n°…).").addText((t) => {
      t.inputEl.type = "number";
      t.onChange((v) => (this.numero = v));
    });
    new Setting(el).setName("Partie").addDropdown((d) => {
      for (const p of SCHEMA.acte.partie.values ?? []) d.addOption(p, p);
      d.setValue(this.partie).onChange((v) => (this.partie = v));
    });
    const ps = new Setting(el).setName("Procédure").setDesc("Facultative. Avec une procédure, l'acte est rangé dans son dossier Actes ; sans, dans celui du dossier.");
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
    const root = actesRoot(this.plugin.settings, this.caseFolder, this.procFolder);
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

  constructor(private plugin: AlexPlugin, private note: TFile) {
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

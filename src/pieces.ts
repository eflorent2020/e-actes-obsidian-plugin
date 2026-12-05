import { App, Modal, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseLink, ensureFolder, listCases, sanitizeFileName } from "./agenda";
import { LcmSettings } from "./settings";
import { procedureDropdown, procedureLink } from "./procedure";
import { todayISO } from "./dates";
import { ACTES_DIR, FORMAT_ORDER, NATURES_ACTE, PIECES_DIR, PIECE_NOTE, SCHEMA, fileFormat, pieceName, renderFrontmatter } from "./schema";

/**
 * Pièces de l'affaire : Pièces/<pièce>/ contient la note `_Piece.md` et les fichiers (un ou plusieurs PDF, images,
 * tableurs, autres), plus les conversions déposées par d'autres plugins (images → PDF → `*.ocr.json`).
 * Une pièce n'a pas de numéro : c'est le bordereau d'un acte qui la numérote.
 * Actes du dossier : <dossier>/Actes/<acte>/ contient la note `acte` (même nom), son PDF et éventuellement son bordereau ;
 * la procédure de l'acte (facultative) est sa propriété `procedure`.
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
  return folder.children.filter((c): c is TFile => c instanceof TFile && c.extension !== "md").sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/** Fichier proposé comme fichier principal : le premier PDF, sinon le premier fichier qui n'est pas un résultat d'OCR. */
export function mainFileCandidate(files: TFile[]): TFile | null {
  return files.find((f) => fileFormat(f.name) === "pdf") ?? files.find((f) => fileFormat(f.name) !== "ocr") ?? null;
}

/** Propriétés calculées d'une pièce d'après le contenu de son dossier. */
export function computedPieceProps(files: TFile[]): { fichiers: string[]; formats: string[]; ocr: string | null } {
  const formats = new Set(files.map((f) => fileFormat(f.name)));
  const ocr = files.find((f) => fileFormat(f.name) === "ocr");
  return { fichiers: files.map(fileLink), formats: FORMAT_ORDER.filter((x) => formats.has(x as never)), ocr: ocr ? fileLink(ocr) : null };
}

/**
 * Met à jour `fichiers`, `formats` et `ocr` de chaque `_Piece.md` (propriétés calculées), uniquement si elles changent.
 * Appelé à chaque synchronisation : un fichier déposé par un plugin de conversion apparaît ainsi dans la note.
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
      const same = (k: keyof typeof want) => JSON.stringify(fm[k] ?? (k === "ocr" ? null : [])) === JSON.stringify(want[k]);
      if (same("fichiers") && same("formats") && same("ocr")) continue;
      await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => Object.assign(f, want));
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
    `${fm}\n\n# ${name}\n\n**Observations :**\n\n> Fichiers de la pièce dans ce dossier (PDF, images, tableurs…) ; les conversions (images → PDF → \`*.ocr.json\`) y sont déposées par d'autres plugins. « fichiers », « formats » et « ocr » sont mis à jour automatiquement. Le numéro de la pièce figure dans le bordereau de chaque acte qui la communique.\n`
  );
}

/** Dossier des actes d'une affaire : <dossier>/Actes. */
export const actesRoot = (s: LcmSettings, caseFolder: string): string => normalizePath(`${s.casesFolder}/${caseFolder}/${ACTES_DIR}`);

/**
 * Crée <dossier>/Actes/<acte>/ et la note de l'acte (procédure facultative) ; y déplace `file` s'il est fourni.
 * Renvoie la note de l'acte.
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
  const folder = `${actesRoot(s, caseFolder)}/${name}`;
  let note = app.vault.getAbstractFileByPath(`${folder}/${name}.md`);
  await ensureFolder(app, folder);
  if (!(note instanceof TFile)) {
    const fm = renderFrontmatter(
      "acte",
      {
        dossier: caseLink(caseFolder).replace(/^"|"$/g, ""),
        procedure: procedureLink(caseFolder, procFolder).replace(/^"|"$/g, ""),
        nature: a.nature,
        partie: a.partie,
        date: a.date,
        numero: a.numero,
      },
      s.proprietesProposees
    );
    note = await app.vault.create(`${folder}/${name}.md`, `${fm}\n\n# ${name}\n\n**Résumé :**\n\n**Demandes (dispositif) :**\n`);
  }
  if (file) {
    let target = normalizePath(`${folder}/${name}${file.extension ? `.${file.extension}` : ""}`);
    for (let i = 2; app.vault.getAbstractFileByPath(target); i++) target = normalizePath(`${folder}/${name} (${i}).${file.extension}`);
    await app.fileManager.renameFile(file, target);
  }
  return note as TFile;
}

/** Nom d'un acte : « AAAA-MM-JJ <Nature> [n°N] (<partie>) » (AGENTS.md, nommage des actes). (fonction pure, testée) */
export function acteName(date: string, nature: string, partie: string, numero?: number): string {
  const n = nature.trim();
  return sanitizeFileName(`${date} ${n.charAt(0).toUpperCase()}${n.slice(1)}${numero ? ` n°${numero}` : ""} (${partie})`);
}

/** « Nouvel acte » (clic droit sur <dossier>/Actes/) : un sous-dossier d'acte avec sa note ; procédure facultative. */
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
    if (this.app.vault.getAbstractFileByPath(`${actesRoot(this.plugin.settings, this.caseFolder)}/${name}`)) return void this.errorsEl.createDiv({ text: `⚠ L'acte « ${name} » existe déjà.` });
    const note = await createActe(this.plugin, this.caseFolder, this.procFolder, { name, nature: this.nature, partie: this.partie, date: this.date, numero });
    this.close();
    await this.app.workspace.getLeaf(false).openFile(note);
    this.plugin.scheduleSync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

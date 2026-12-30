import { App, Modal, Notice, Platform, Setting, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { caseLink, ensureFolder, inFolder, listCases, sanitizeFileName } from "./agenda";
import { readFileMetadata, sha256 } from "./metadata";
import { findPieceByHash, noticeDuplicate } from "./piece-duplicates";
import { pieceDescription } from "./classer";
import { NewPiece, pieceFrontmatter, piecesRoot, uniquePieceName } from "./pieces";
import { pieceMainFile } from "./mail";
import { PIECE_NOTE } from "./schema";
import { DESKTOP_INBOX_NAME, IMPORTED_DIR, desktopInboxDir, ensureDesktopInbox, watchedDir } from "./desktop-inbox-path";

export { DESKTOP_INBOX_NAME, IMPORTED_DIR, desktopInboxDir, ensureDesktopInbox, watchedDir };

/**
 * Dossier « A classer Alex » du Bureau (réglages « Fichiers à classer ») : quel que soit le système, un dossier sur
 * le Bureau de l'utilisateur où déposer des fichiers (scans, PDF, photos…). Au clic sur « 00 A classer » (comme
 * l'import des courriels) et par la commande, chaque fichier (sous-dossiers compris, chacun séparément) devient une
 * PIÈCE À CLASSER dans « 00 A classer » : un dossier « AAAA-MM-JJ <nom> » avec la note `_Piece.md` (lien `dossier`
 * vide, métadonnées et empreinte) et le fichier, numérisée automatiquement (src/ocr.ts registerAutoOcr). L'original est
 * déplacé dans le sous-dossier « Importés » du dossier du Bureau : rien n'est supprimé, rien n'est importé deux fois.
 * Fichier identique (même empreinte SHA-256) à une pièce à classer ou d'un dossier : pas de nouvelle pièce,
 * notification ; l'original va quand même dans « Importés » (src/piece-duplicates.ts).
 * Classement : clic droit → « Classer la pièce dans un dossier… » (déplacée dans Pièces/ du dossier choisi).
 * Application de bureau seulement.
 */

/** Fichier à ignorer : caché, système, temporaire ou en cours de téléchargement / d'écriture. (fonction pure, testée) */
export function isIgnoredFile(name: string): boolean {
  return /^\./.test(name) || /^~\$/.test(name) || /^(thumbs\.db|desktop\.ini|\.ds_store)$/i.test(name) || /\.(tmp|part|crdownload|download|partial)$/i.test(name);
}

/**
 * Fichiers à importer, chemins relatifs (« / ») au dossier surveillé, triés ; `list(rel)` donne les entrées d'un
 * sous-dossier (rel "" : la racine). Le sous-dossier « Importés » de la racine est ignoré. (fonction pure, testée)
 */
export function importableFiles(list: (rel: string) => { name: string; dir: boolean }[], rel = ""): string[] {
  const out: string[] = [];
  for (const e of list(rel)) {
    if (isIgnoredFile(e.name)) continue;
    const child = rel ? `${rel}/${e.name}` : e.name;
    if (e.dir) {
      if (!rel && e.name === IMPORTED_DIR) continue;
      out.push(...importableFiles(list, child));
    } else out.push(child);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

/** Nom libre « base », sinon « base (2) »… (`taken` : nom déjà pris). (fonction pure, testée) */
export function freeName(base: string, ext: string, taken: (name: string) => boolean): string {
  const dot = ext ? `.${ext}` : "";
  if (!taken(`${base}${dot}`)) return `${base}${dot}`;
  for (let i = 2; ; i++) if (!taken(`${base} (${i})${dot}`)) return `${base} (${i})${dot}`;
}

/** « AAAA-MM-JJ » d'une date (heure locale). */
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ---------------------------------------------------------------- import

let running = false;

/**
 * Importe les fichiers du dossier du Bureau dans « 00 A classer » (une pièce à classer par fichier) et déplace les
 * originaux dans « Importés ». `manual` : notice même s'il n'y a rien.
 */
export async function importDesktopFiles(plugin: AlexPlugin, manual = false): Promise<void> {
  if (!Platform.isDesktopApp || !plugin.settings.desktopInboxEnabled) {
    if (manual) new Notice("Import des fichiers du Bureau désactivé (réglages : « Fichiers à classer »).");
    return;
  }
  if (running) return;
  running = true;
  const fs = require("fs") as typeof import("fs");
  const path = require("path") as typeof import("path");
  const root = watchedDir(plugin);
  const errors: string[] = [];
  let done = 0;
  let skipped = 0;
  try {
    await ensureDesktopInbox(plugin);
    const files = importableFiles((rel) =>
      fs.readdirSync(path.join(root, ...rel.split("/").filter(Boolean)), { withFileTypes: true }).map((d) => ({ name: d.name, dir: d.isDirectory() }))
    );
    if (!files.length) {
      if (manual) new Notice(`Aucun fichier à importer dans « ${root} ».`);
      return;
    }
    const notice = new Notice(`Import des fichiers du Bureau : 0 / ${files.length}…`, 0);
    for (const rel of files) {
      const abs = path.join(root, ...rel.split("/"));
      try {
        const st = await fs.promises.stat(abs);
        const bytes = await fs.promises.readFile(abs);
        const piece = await writeInboxPiece(plugin, path.basename(abs), bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, st.mtime);
        if (!piece) skipped++;
        // original déplacé dans Importés/<même chemin> (jamais supprimé ; nom libre si déjà présent)
        const destDir = path.join(root, IMPORTED_DIR, ...rel.split("/").slice(0, -1));
        await fs.promises.mkdir(destDir, { recursive: true });
        const ext = path.extname(abs).slice(1);
        const base = path.basename(abs, ext ? `.${ext}` : "");
        await fs.promises.rename(abs, path.join(destDir, freeName(base, ext, (n) => fs.existsSync(path.join(destDir, n)))));
        done++;
        notice.setMessage(`Import des fichiers du Bureau : ${done} / ${files.length}…`);
      } catch (e) {
        errors.push(`${rel} : ${(e as Error).message}`);
      }
    }
    notice.hide();
    await plugin.log(errors.length ? "warn" : "info", "bureau", `${done} fichier(s) importé(s) depuis ${root}${skipped ? ` dont ${skipped} déjà présent(s), passé(s)` : ""}${errors.length ? ` ; échecs : ${errors.join(" ; ")}` : ""}`);
    new Notice(
      `${done - skipped} fichier(s) du Bureau importé(s) dans « ${plugin.settings.inboxFolder} » (pièces à classer)${skipped ? `, ${skipped} déjà présent(s) passé(s)` : ""}${errors.length ? `\n${errors.length} échec(s) : voir journal.log` : ""}.`,
      errors.length ? 0 : 8000
    );
  } catch (e) {
    await plugin.log("error", "bureau", `import impossible depuis ${root}`, e);
    new Notice(`Import des fichiers du Bureau impossible : ${(e as Error).message}`, 0);
  } finally {
    running = false;
  }
}

/**
 * Pièce à classer dans « 00 A classer » : dossier « AAAA-MM-JJ <description> », fichier, note `_Piece.md`. null (rien
 * créé, notification) si le fichier est déjà une pièce, à classer ou d'un dossier en cours.
 */
async function writeInboxPiece(plugin: AlexPlugin, fileName: string, bytes: ArrayBuffer, mtime: Date): Promise<TFile | null> {
  const { app, settings: s } = plugin;
  const inbox = normalizePath(s.inboxFolder);
  const roots = [inbox, ...listCases(app, s).map((c) => piecesRoot(s, c.folder))];
  const twin = await findPieceByHash(app, roots, await sha256(bytes), bytes.byteLength);
  if (twin) {
    noticeDuplicate(fileName, twin);
    await plugin.log("info", "bureau", `${fileName} non importé : même empreinte que ${twin.path}`);
    return null;
  }
  const description = pieceDescription(fileName);
  const folderName = freeName(sanitizeFileName(`${isoDay(mtime)} ${description}`), "", (n) => !!app.vault.getAbstractFileByPath(`${inbox}/${n}`));
  const folder = `${inbox}/${folderName}`;
  await ensureFolder(app, folder);
  const file = await app.vault.createBinary(normalizePath(`${folder}/${sanitizeFileName(fileName)}`), bytes);
  const meta = await readFileMetadata(app, file);
  const piece: NewPiece = { partie: "nous", description, date_document: meta.date || `${isoDay(mtime)}T00:00` };
  // création de _Piece.md : numérisation automatique (src/ocr.ts registerAutoOcr), comme pour une pièce de dossier
  return app.vault.create(`${folder}/${PIECE_NOTE}`, `${pieceFrontmatter(null, piece, file, meta)}\n`);
}

// ---------------------------------------------------------------- classement

/** Note `_Piece.md` d'une pièce à classer visée par un clic (son dossier dans « 00 A classer », ou un fichier dedans). */
export function inboxPieceOf(app: App, inboxFolder: string, target: TAbstractFile): TFile | null {
  const inbox = normalizePath(inboxFolder);
  if (!inFolder(target.path, inbox) || target.path === inbox) return null;
  const folder = target instanceof TFolder ? target : target.parent;
  if (!folder || folder.parent?.path !== inbox) return null;
  const note = app.vault.getAbstractFileByPath(`${folder.path}/${PIECE_NOTE}`);
  return note instanceof TFile && app.metadataCache.getFileCache(note)?.frontmatter?.type === "piece" ? note : null;
}

/**
 * Déplace la pièce à classer dans Pièces/ du dossier : nom de pièce du dossier, liens `dossier` et `partie` posés.
 * Pièce déjà présente dans le dossier (même empreinte du fichier principal) : laissée dans « 00 A classer »,
 * notification, null.
 */
export async function classInboxPiece(plugin: AlexPlugin, note: TFile, caseFolder: string, partie: "nous" | "adverse"): Promise<string | null> {
  const { app, settings: s } = plugin;
  const folder = note.parent!;
  const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  const main = pieceMainFile(app, note.path);
  if (main) {
    const hash = String(fm.empreinte ?? "").trim() || (await sha256(await app.vault.readBinary(main)));
    const twin = await findPieceByHash(app, [piecesRoot(s, caseFolder)], hash, main.stat.size);
    if (twin) {
      noticeDuplicate(folder.name, twin);
      await plugin.log("info", "bureau", `${note.path} non classée dans ${caseFolder} : même empreinte que ${twin.path}`);
      return null;
    }
  }
  const piece: NewPiece = { partie, nom: String(fm.nom ?? ""), description: String(fm.description ?? folder.name), date_document: String(fm.date_document ?? "").slice(0, 10) || undefined };
  const name = uniquePieceName(plugin, caseFolder, piece);
  await ensureFolder(app, piecesRoot(s, caseFolder));
  const target = `${piecesRoot(s, caseFolder)}/${name}`;
  await app.fileManager.renameFile(folder, target); // liens (fichier_principal…) mis à jour par Obsidian
  const moved = app.vault.getAbstractFileByPath(`${target}/${PIECE_NOTE}`);
  if (moved instanceof TFile)
    await app.fileManager.processFrontMatter(moved, (f: Record<string, unknown>) => {
      f.dossier = caseLink(caseFolder).replace(/^"|"$/g, ""); // valeur YAML : sans les guillemets du gabarit
      f.partie = partie;
    });
  return target;
}

/** Fenêtre « Classer la pièce dans un dossier… » : dossier et partie, pour une ou plusieurs pièces à classer. */
export class ClassInboxPiecesModal extends Modal {
  private caseFolder = "";
  private partie: "nous" | "adverse" = "nous";

  constructor(private plugin: AlexPlugin, private notes: TFile[]) {
    super(plugin.app);
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(this.notes.length > 1 ? `Classer ${this.notes.length} pièces dans un dossier` : `Classer « ${this.notes[0].parent?.name} »`);
    const cases = listCases(this.app, this.plugin.settings);
    this.caseFolder = cases[0]?.folder ?? "";
    new Setting(el).setName("Dossier").addDropdown((d) => {
      for (const c of cases) d.addOption(c.folder, c.folder);
      d.setValue(this.caseFolder).onChange((v) => (this.caseFolder = v));
    });
    new Setting(el)
      .setName("Pièce produite par")
      .addDropdown((d) => d.addOption("nous", "nous").addOption("adverse", "adverse").setValue(this.partie).onChange((v) => (this.partie = v as "nous" | "adverse")));
    el.createEl("p", { cls: "setting-item-description", text: "La pièce est déplacée dans Pièces/ du dossier choisi, sans numéro (le numéro est donné par le bordereau d'un acte)." });
    new Setting(el).addButton((b) => b.setButtonText("Classer").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    if (!this.caseFolder) return void new Notice("Choisir un dossier.");
    this.close();
    const done: string[] = [];
    for (const note of this.notes) {
      try {
        const moved = await classInboxPiece(this.plugin, note, this.caseFolder, this.partie);
        if (moved) done.push(moved); // sinon déjà présente : notifiée
      } catch (e) {
        new Notice(`« ${note.parent?.name} » non classée : ${(e as Error).message}`, 0);
        await this.plugin.log("error", "bureau", `classement de ${note.path} impossible`, e);
      }
    }
    if (done.length) new Notice(`${done.length} pièce(s) classée(s) dans « ${this.caseFolder} ».`);
    this.plugin.scheduleSync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}


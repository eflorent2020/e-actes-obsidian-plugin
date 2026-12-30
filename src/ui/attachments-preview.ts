import { App, MarkdownView, TFile, TFolder, loadPdfJs, setIcon } from "obsidian";
import type { UiContext, UiFeature } from "./feature";
import { formatSize, isOriginalMessage } from "../mail";
import { isTechnicalFile } from "../classer";
import { CORRESPONDANCE_FOLDER_NOTE } from "../schema";

/**
 * Aperçu des pièces jointes sous une note de correspondance (`_Correspondance.md` d'un dossier-correspondance) :
 * vignettes des fichiers présents dans son dossier (images ; PDF : première page ; autres : icône), clic = ouvre le
 * fichier dans un onglet. Rien n'est écrit dans la note : le panneau suit le contenu du dossier (pièce jointe ajoutée,
 * fichier déposé ou retiré). Exclus : la note, le message d'origine (original.eml / .msg), les fichiers techniques.
 * Placé en bas de la note, en lecture (`.mod-footer`) comme en édition (`.cm-sizer`). Retiré en pause.
 */

const PANEL = "lcm-attachments-panel";
/** Au-delà, le panneau s'ouvre replié. */
const OPEN_MAX = 4;
/** PDF plus gros : pas de vignette (icône), pour ne pas ralentir l'ouverture de la note. */
const PDF_THUMB_MAX_BYTES = 30 * 1048576;
const THUMB_WIDTH = 160;

// ------------------------------------------------------------------ pure helpers (tested)

/** Fichiers à montrer : ni notes, ni message d'origine, ni fichiers techniques ; triés par nom. (fonction pure, testée) */
export function previewFiles<T extends { name: string; extension: string }>(files: T[]): T[] {
  return files
    .filter((f) => f.extension !== "md" && !isOriginalMessage(f.name) && !isTechnicalFile(f.name))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Genre de vignette d'après l'extension. (fonction pure, testée) */
export function thumbKind(ext: string): "image" | "pdf" | "other" {
  if (/^(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(ext)) return "image";
  return /^pdf$/i.test(ext) ? "pdf" : "other";
}

/** Le panneau s'ouvre-t-il replié ? (fonction pure, testée) */
export function startsCollapsed(count: number): boolean {
  return count > OPEN_MAX;
}

// ------------------------------------------------------------------ feature

export class AttachmentsPreview implements UiFeature {
  /** Repli choisi par l'utilisateur pour une note (sinon : selon le nombre de fichiers). */
  private collapsed = new Map<string, boolean>();
  private timer: number | null = null;

  constructor(private ctx: UiContext) {}

  private get app() {
    return this.ctx.plugin.app;
  }

  register(): void {
    const p = this.ctx.plugin;
    const later = () => this.schedule();
    p.registerEvent(p.app.workspace.on("file-open", later));
    p.registerEvent(p.app.workspace.on("layout-change", later));
    // un passage par lot de changements (src/core/change-batch.ts), pas un par note pendant l'indexation
    p.changes.on((b) => (b.initial || b.files.some((f) => f.name === CORRESPONDANCE_FOLDER_NOTE)) && later());
    // fichier ajouté, retiré ou renommé dans un dossier-correspondance
    p.registerEvent(p.app.vault.on("create", later));
    p.registerEvent(p.app.vault.on("delete", later));
    p.registerEvent(p.app.vault.on("rename", later));
    p.registerEvent(p.app.vault.on("modify", (f) => f instanceof TFile && f.extension !== "md" && later()));
  }

  private schedule(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.apply();
    }, 300);
  }

  apply(): void {
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) this.render(leaf.view);
    });
  }

  /** Note de dossier-correspondance de type correspondance, sinon null. */
  private correspondanceFolder(file: TFile | null): TFolder | null {
    if (!this.ctx.active || !file || file.name !== CORRESPONDANCE_FOLDER_NOTE || !(file.parent instanceof TFolder)) return null;
    return this.app.metadataCache.getFileCache(file)?.frontmatter?.type === "correspondance" ? file.parent : null;
  }

  private render(view: MarkdownView): void {
    const folder = this.correspondanceFolder(view.file);
    const files = folder ? previewFiles(folder.children.filter((c): c is TFile => c instanceof TFile)) : [];
    const sig = files.map((f) => `${f.path}|${f.stat.mtime}`).join("\n");
    const hosts = [view.containerEl.querySelector<HTMLElement>(".markdown-reading-view .mod-footer"), view.containerEl.querySelector<HTMLElement>(".markdown-source-view .cm-sizer")];
    for (const host of hosts) {
      if (!host) continue;
      const existing = host.querySelector<HTMLElement>(`:scope > .${PANEL}`);
      if (!files.length || !view.file) {
        existing?.remove();
        continue;
      }
      if (existing && existing.dataset.sig === sig && existing.dataset.note === view.file.path) continue;
      existing?.remove();
      const panel = createDiv({ cls: PANEL });
      panel.dataset.sig = sig;
      panel.dataset.note = view.file.path;
      // avant les mentions liées intégrées d'Obsidian, s'il y en a
      const backlinks = host.querySelector(":scope > .embedded-backlinks");
      if (backlinks) host.insertBefore(panel, backlinks);
      else host.appendChild(panel);
      this.fill(panel, view.file.path, files);
    }
  }

  private fill(panel: HTMLElement, notePath: string, files: TFile[]): void {
    const isCollapsed = () => this.collapsed.get(notePath) ?? startsCollapsed(files.length);
    const head = panel.createDiv({ cls: "lcm-attachments-head" });
    const chevron = head.createSpan({ cls: "lcm-attachments-chevron" });
    head.createSpan({ text: `Pièces jointes (${files.length})` });
    const grid = panel.createDiv({ cls: "lcm-attachments-grid" });
    const sync = () => {
      setIcon(chevron, isCollapsed() ? "chevron-right" : "chevron-down");
      grid.toggleClass("is-collapsed", isCollapsed());
    };
    head.onclick = () => {
      this.collapsed.set(notePath, !isCollapsed());
      // toutes les vues de cette note (lecture et édition) suivent
      document.querySelectorAll<HTMLElement>(`.${PANEL}`).forEach((p) => {
        if (p.dataset.note === notePath) p.dataset.sig = ""; // forcer le redessin
      });
      this.apply();
    };
    sync();
    for (const f of files) attachmentCard(this.app, grid, f);
  }

  dispose(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    document.querySelectorAll(`.${PANEL}`).forEach((el) => el.remove());
  }
}

// ------------------------------------------------------------------ vignettes (aussi dans l'aperçu avant envoi, src/smtp.ts)

/** Vignettes PDF déjà calculées : chemin|date de modification → data URL. */
const thumbs = new Map<string, string>();

/** Vignette d'un fichier (image, première page du PDF, icône), nom et taille ; clic = ouvre le fichier dans un onglet. */
export function attachmentCard(app: App, grid: HTMLElement, f: TFile, onOpen?: () => void): void {
  const card = grid.createDiv({ cls: "lcm-attachment", attr: { title: `${f.name} — ouvrir dans un onglet` } });
  const thumb = card.createDiv({ cls: "lcm-attachment-thumb" });
  const kind = thumbKind(f.extension);
  if (kind === "image") thumb.createEl("img", { attr: { src: app.vault.getResourcePath(f), alt: f.name, loading: "lazy" } });
  else if (kind === "pdf" && f.stat.size <= PDF_THUMB_MAX_BYTES) void pdfThumb(app, thumb, f);
  else setIcon(thumb, kind === "pdf" ? "file-text" : "file");
  card.createDiv({ cls: "lcm-attachment-name", text: f.name });
  card.createDiv({ cls: "lcm-attachment-size", text: formatSize(f.stat.size) });
  card.onclick = (e) => {
    e.preventDefault();
    onOpen?.();
    void app.workspace.getLeaf("tab").openFile(f);
  };
}

/** Première page du PDF en vignette (pdf.js d'Obsidian), mise en cache ; icône si la lecture échoue. */
async function pdfThumb(app: App, el: HTMLElement, f: TFile): Promise<void> {
  const key = `${f.path}|${f.stat.mtime}`;
  let url = thumbs.get(key);
  if (!url) {
    setIcon(el, "file-text"); // en attendant
    try {
      const pdfjs = await loadPdfJs();
      const data = await app.vault.readBinary(f);
      const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
      try {
        const page = await doc.getPage(1);
        const scale = (THUMB_WIDTH / page.getViewport({ scale: 1 }).width) * (window.devicePixelRatio || 1);
        const vp = page.getViewport({ scale });
        const canvas = createEl("canvas");
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        const ctx2d = canvas.getContext("2d");
        if (!ctx2d) return;
        await page.render({ canvasContext: ctx2d, viewport: vp }).promise;
        url = canvas.toDataURL("image/png");
        thumbs.set(key, url);
      } finally {
        await doc.destroy();
      }
    } catch {
      return; // PDF illisible ou protégé : l'icône reste
    }
  }
  el.empty();
  el.createEl("img", { attr: { src: url, alt: f.name } });
}

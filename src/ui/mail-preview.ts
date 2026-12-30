import { MarkdownView, Platform, TFile, TFolder, setIcon } from "obsidian";
import type { UiContext, UiFeature } from "./feature";
import { formatSize } from "../mail";
import { isMailFile, mailDateText, readMailFile } from "../mail-text";
import { PIECE_NOTE } from "../schema";

/**
 * Aperçu d'un courriel sous une note de pièce (`_Piece.md`) : quand le dossier de la pièce contient un message
 * (.eml, .reml de la reprise REDACTES, .msg d'Outlook, ou fichier sans extension au format RFC 822 ; lecture : src/mail-text.ts), le panneau « Courriel » affiche
 * ses en-têtes (de, à, cc, date, objet), son texte et la liste de ses pièces jointes. Affichage seulement : rien
 * n'est écrit dans la note. Le HTML du message est converti en texte (aucun script ni image distante chargés).
 * Lecture locale (application de bureau seulement) ; placé en bas de la note comme l'aperçu des pièces
 * jointes (attachments-preview.ts). Retiré en pause.
 */

const PANEL = "lcm-mail-preview";

// ------------------------------------------------------------------ feature

export class MailPreview implements UiFeature {
  private timer: number | null = null;
  /** Rendus enchaînés (lecture asynchrone des messages : pas deux panneaux posés en même temps). */
  private queue: Promise<void> = Promise.resolve();
  /** Panneaux repliés par l'utilisateur (chemin du message). */
  private collapsed = new Set<string>();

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
    p.changes.on((b) => (b.initial || b.files.some((f) => f.name === PIECE_NOTE)) && later());
    p.registerEvent(p.app.vault.on("create", later));
    p.registerEvent(p.app.vault.on("delete", later));
    p.registerEvent(p.app.vault.on("rename", later));
  }

  private schedule(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.apply();
    }, 300);
  }

  apply(): Promise<void> {
    return (this.queue = this.queue.then(() => this.renderAll()).catch(() => undefined));
  }

  private async renderAll(): Promise<void> {
    const views: MarkdownView[] = [];
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) views.push(leaf.view);
    });
    for (const v of views) await this.render(v);
  }

  /** Dossier d'une note de pièce (type piece), sinon null. */
  private pieceFolder(file: TFile | null): TFolder | null {
    if (!this.ctx.active || !Platform.isDesktopApp || !file || file.name !== PIECE_NOTE || !(file.parent instanceof TFolder)) return null;
    return this.app.metadataCache.getFileCache(file)?.frontmatter?.type === "piece" ? file.parent : null;
  }

  private async render(view: MarkdownView): Promise<void> {
    const folder = this.pieceFolder(view.file);
    const mails: TFile[] = [];
    if (folder) {
      const files = folder.children.filter((c): c is TFile => c instanceof TFile && c.extension !== "md");
      for (const f of files.sort((a, b) => a.name.localeCompare(b.name))) if (await isMailFile(this.app, f)) mails.push(f);
    }
    const sig = mails.map((f) => `${f.path}|${f.stat.mtime}|${this.collapsed.has(f.path) ? 1 : 0}`).join("\n");
    const hosts = [view.containerEl.querySelector<HTMLElement>(".markdown-reading-view .mod-footer"), view.containerEl.querySelector<HTMLElement>(".markdown-source-view .cm-sizer")];
    for (const host of hosts) {
      if (!host) continue;
      const existing = host.querySelector<HTMLElement>(`:scope > .${PANEL}`);
      if (!mails.length || !view.file) {
        existing?.remove();
        continue;
      }
      if (existing && existing.dataset.sig === sig && existing.dataset.note === view.file.path) continue;
      existing?.remove();
      const panel = createDiv({ cls: PANEL });
      panel.dataset.sig = sig;
      panel.dataset.note = view.file.path;
      const backlinks = host.querySelector(":scope > .embedded-backlinks");
      if (backlinks) host.insertBefore(panel, backlinks);
      else host.appendChild(panel);
      for (const f of mails) await this.fill(panel, f);
    }
  }

  private async fill(panel: HTMLElement, f: TFile): Promise<void> {
    const box = panel.createDiv({ cls: "lcm-mail-preview-item" });
    const head = box.createDiv({ cls: "lcm-attachments-head" });
    const chevron = head.createSpan({ cls: "lcm-attachments-chevron" });
    setIcon(chevron, this.collapsed.has(f.path) ? "chevron-right" : "chevron-down");
    head.createSpan({ text: `Courriel — ${f.name}` });
    head.onclick = () => {
      if (this.collapsed.has(f.path)) this.collapsed.delete(f.path);
      else this.collapsed.add(f.path);
      void this.apply();
    };
    if (this.collapsed.has(f.path)) return;
    const m = await readMailFile(this.app, f);
    if (!m) {
      box.createDiv({ cls: "lcm-muted", text: "Message illisible : aperçu impossible." });
      return;
    }
    const table = box.createDiv({ cls: "lcm-mail-preview-headers" });
    const row = (label: string, value: string) => {
      if (!value) return;
      table.createDiv({ cls: "lcm-mail-preview-label", text: label });
      table.createDiv({ cls: "lcm-mail-preview-value", text: value });
    };
    row("De", m.from);
    row("À", m.to);
    row("Cc", m.cc);
    row("Date", mailDateText(m.date));
    row("Objet", m.subject || "(sans objet)");
    box.createDiv({ cls: "lcm-mail-preview-body", text: m.text || "(message vide)" });
    if (m.attachments.length) {
      box.createDiv({ cls: "lcm-mail-preview-label", text: `Pièces jointes du message (${m.attachments.length}) :` });
      const ul = box.createEl("ul", { cls: "lcm-mail-preview-attachments" });
      for (const a of m.attachments) ul.createEl("li", { text: `${a.name} (${formatSize(a.size)})` });
    }
  }

  dispose(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    document.querySelectorAll(`.${PANEL}`).forEach((el) => el.remove());
  }
}

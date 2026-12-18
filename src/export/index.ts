import { Component, MarkdownRenderer, Modal, Notice, Setting, TFile } from "obsidian";
import type EActesPlugin from "../main";
import { ActeRef, acteOfPath } from "../bordereau";
import { vaultBasePath } from "../core/paths";
import { defaultTemplate } from "./default-template";
import { fillTemplate } from "./docx-fill";
import { ExportFormat, exportPath, isDraftPath } from "./naming";
import { CONVERTER_LABEL, PdfConverter, availableConverters, convertPdf, pdfAvailable } from "./pdf";
import { acteHtml, templateLayout } from "./pdf-html";
import { prepareActeMarkdown } from "./prepare";
import { TemplateChoice, TemplatePickerModal, listTemplates } from "./template-picker";
import { WalkNode, walkActe } from "./walk";

/**
 * Export d'un acte (_Acte.md) en Word ou en PDF, dans le dossier de l'acte : `<acte> (projet).docx|.pdf`.
 * Points d'entrée : icônes de l'en-tête de _Acte.md (ui/acte-header.ts) et commandes « Exporter l'acte en … ».
 * Étapes : choix du modèle Word → lecture + préparation (prepare.ts) → confirmation si variables non résolues ou
 * export précédent à remplacer → rendu Obsidian → représentation intermédiaire (walk.ts) → remplissage du modèle
 * (docx-fill.ts) → [PDF : Word, sinon LibreOffice, sinon rendu simplifié confirmé (pdf.ts)] → écriture. L'acte lui-même n'est jamais modifié.
 * Voir DESIGN.md, « Export des actes ».
 */

const FORMAT_LABEL: Record<ExportFormat, string> = { docx: "Word", pdf: "PDF" };

const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** Confirmation avant export (variables non résolues, export précédent remplacé). « Annuler » a le focus. */
class ConfirmExportModal extends Modal {
  private done = false;
  constructor(plugin: EActesPlugin, private messages: string[], private resolve: (ok: boolean) => void) {
    super(plugin.app);
  }
  onOpen(): void {
    this.titleEl.setText("Exporter l'acte");
    for (const m of this.messages) this.contentEl.createEl("p", { text: m, cls: "mod-warning" });
    let cancel: HTMLButtonElement | null = null;
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Exporter quand même").setWarning().onClick(() => this.finish(true)))
      .addButton((b) => {
        b.setButtonText("Annuler").onClick(() => this.finish(false));
        cancel = b.buttonEl;
      });
    window.setTimeout(() => cancel?.focus(), 0);
  }
  private finish(ok: boolean): void {
    this.done = true;
    this.resolve(ok);
    this.close();
  }
  onClose(): void {
    if (!this.done) this.resolve(false);
    this.contentEl.empty();
  }
}

const confirmExport = (plugin: EActesPlugin, messages: string[]) =>
  messages.length ? new Promise<boolean>((resolve) => new ConfirmExportModal(plugin, messages, resolve).open()) : Promise.resolve(true);

/** Rendu Obsidian du texte (liens, intégrations, HTML) → arbre DOM, puis représentation intermédiaire. */
async function renderActe(plugin: EActesPlugin, markdown: string, sourcePath: string, meta: { title: string; subject?: string }) {
  const el = document.createElement("div");
  const owner = new Component();
  owner.load();
  try {
    await MarkdownRenderer.render(plugin.app, markdown, el, sourcePath, owner);
    return walkActe(el as unknown as WalkNode, meta);
  } finally {
    owner.unload();
  }
}

async function templateBytes(plugin: EActesPlugin, choice: TemplateChoice): Promise<Uint8Array> {
  return choice.kind === "file" ? new Uint8Array(await plugin.app.vault.readBinary(choice.file)) : defaultTemplate();
}

async function writeFile(plugin: EActesPlugin, path: string, bytes: Uint8Array): Promise<void> {
  if (!isDraftPath(path)) throw new Error(`chemin refusé (pas un export « (projet) ») : ${path}`);
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const existing = plugin.app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) await plugin.app.vault.modifyBinary(existing, data);
  else await plugin.app.vault.createBinary(path, data);
}

const SIMPLIFIED_WARNING =
  "Ni Microsoft Word ni LibreOffice sur ce poste : PDF en rendu simplifié. Papier à en-tête en première page, pied de page et styles du modèle sont repris, mais la mise en page n'est pas identique au fichier Word. Pour un PDF fidèle, installez LibreOffice ou exportez en Word.";

/** Avertissements à confirmer avant l'export. (fonction pure, testée) */
export function exportWarnings(chain: PdfConverter[], unresolved: string[], existing: string | null): string[] {
  const out: string[] = [];
  if (chain[0] === "electron") out.push(SIMPLIFIED_WARNING);
  if (unresolved.length) out.push(`Variables non remplies : ${unresolved.map((k) => `{{${k}}}`).join(", ")}. Elles apparaîtront telles quelles dans le document.`);
  if (existing) out.push(`« ${existing} » existe déjà et sera remplacé.`);
  return out;
}

interface ExportJob {
  plugin: EActesPlugin;
  file: TFile;
  format: ExportFormat;
  choice: TemplateChoice;
  ref: ActeRef;
  target: string;
  markdown: string;
  chain: PdfConverter[];
}

/** Rendu, remplissage du modèle et conversion PDF éventuelle. */
async function produce(job: ExportJob): Promise<{ bytes: Uint8Array; via: string; extra: string[]; ignored: number }> {
  const { plugin, ref } = job;
  const subject = [basename(ref.caseFolder), ref.procFolder ? basename(ref.procFolder) : ""].filter(Boolean).join(" – ");
  const doc = await renderActe(plugin, job.markdown, job.file.path, { title: ref.acteName, subject });
  const template = await templateBytes(plugin, job.choice);
  const filled = await fillTemplate(template, doc);
  const extra = [...filled.warnings, ...doc.ignored.map((i) => `ignoré : ${i}`)];
  if (job.format === "docx") return { bytes: filled.bytes, via: "", extra, ignored: doc.ignored.length };
  const html = async () => acteHtml(doc, await templateLayout(template));
  const pluginDir = `${vaultBasePath(plugin.app) ?? ""}/${plugin.manifest.dir ?? ""}`;
  const pdf = await convertPdf({ docx: filled.bytes, html }, job.chain, pluginDir, plugin.settings.sofficePath);
  const via = ` (${CONVERTER_LABEL[pdf.via]}${pdf.failures.length ? ` ; échec : ${pdf.failures.join(" ; ")}` : ""})`;
  return { bytes: pdf.bytes, via, extra, ignored: doc.ignored.length };
}

/**
 * Texte Markdown quelconque → Word rempli dans un modèle du cabinet, puis PDF (même circuit que l'export d'un acte) :
 * utilisé par l'émission des factures (src/facturation-emission.ts). Rien n'est écrit : octets rendus.
 */
export async function renderWithTemplate(
  plugin: EActesPlugin,
  markdown: string,
  sourcePath: string,
  meta: { title: string; subject?: string },
  choice: TemplateChoice,
  chain: PdfConverter[],
  opts: { pdfa?: boolean } = {}
): Promise<{ docx: Uint8Array; pdf: Uint8Array; via: string; pdfa: boolean; warnings: string[] }> {
  const doc = await renderActe(plugin, markdown, sourcePath, meta);
  const template = await templateBytes(plugin, choice);
  const filled = await fillTemplate(template, doc);
  const html = async () => acteHtml(doc, await templateLayout(template));
  const pluginDir = `${vaultBasePath(plugin.app) ?? ""}/${plugin.manifest.dir ?? ""}`;
  const pdf = await convertPdf({ docx: filled.bytes, html }, chain, pluginDir, plugin.settings.sofficePath, opts);
  const via = `${CONVERTER_LABEL[pdf.via]}${pdf.failures.length ? ` ; échec : ${pdf.failures.join(" ; ")}` : ""}`;
  return { docx: filled.bytes, pdf: pdf.bytes, via, pdfa: pdf.pdfa, warnings: [...filled.warnings, ...doc.ignored.map((i) => `ignoré : ${i}`)] };
}

async function rememberTemplate(plugin: EActesPlugin, choice: TemplateChoice): Promise<void> {
  if (choice.kind !== "file" || plugin.state.lastExportTemplate === choice.file.path) return;
  plugin.state.lastExportTemplate = choice.file.path;
  await plugin.saveSettings();
}

/** Préparation : cible, texte, convertisseurs ; null si l'export n'est pas possible (notice affichée). */
async function prepareJob(plugin: EActesPlugin, file: TFile, format: ExportFormat, choice: TemplateChoice): Promise<ExportJob | null> {
  const ref = acteOfPath(plugin.app, plugin.settings, file.path);
  if (!ref) return null;
  const base = vaultBasePath(plugin.app);
  const target = exportPath(ref.folder, ref.acteName, format, base ? base.length + 1 : 0);
  const prep = prepareActeMarkdown(await plugin.app.vault.read(file));
  const chain = format === "pdf" ? await availableConverters(plugin.settings.sofficePath) : [];
  if (format === "pdf" && !chain.length) {
    new Notice("Export PDF impossible : ni Microsoft Word, ni LibreOffice, ni impression intégrée disponibles.");
    return null;
  }
  const existing = plugin.app.vault.getAbstractFileByPath(target) ? basename(target) : null;
  if (!(await confirmExport(plugin, exportWarnings(chain, prep.unresolved, existing)))) return null;
  return { plugin, file, format, choice, ref, target, markdown: prep.markdown, chain };
}

async function runExport(plugin: EActesPlugin, file: TFile, format: ExportFormat, choice: TemplateChoice): Promise<void> {
  const job = await prepareJob(plugin, file, format, choice);
  if (!job) return;
  const label = FORMAT_LABEL[format];
  const started = Date.now();
  const notice = new Notice(`Export ${label} en cours…`, 0);
  try {
    const r = await produce(job);
    await writeFile(plugin, job.target, r.bytes);
    await rememberTemplate(plugin, choice);
    const templateName = choice.kind === "file" ? choice.file.basename : "sans modèle";
    await plugin.log("info", "export", `${label}${r.via} ${job.target} (modèle : ${templateName}, ${Date.now() - started} ms)${r.extra.length ? " ; " + r.extra.join(" ; ") : ""}`);
    new Notice(`Exporté : ${basename(job.target)}${r.via} — dossier de l'acte.${r.ignored ? `\nNon exporté : ${r.ignored} image(s).` : ""}`, 6000);
  } catch (e) {
    await plugin.log("error", "export", `export ${label} impossible : ${file.path}`, e);
    new Notice(`Export ${label} impossible : ${(e as Error).message}`, 10000);
  } finally {
    notice.hide();
  }
}

/** Export de l'acte : choix du modèle Word, puis export (déclenché par l'utilisateur : icône ou commande). */
export function exportActe(plugin: EActesPlugin, file: TFile, format: ExportFormat): void {
  const s = plugin.settings;
  if (!acteOfPath(plugin.app, s, file.path)) {
    new Notice("Cette note n'est pas la note d'un acte (_Acte.md).");
    return;
  }
  if (format === "pdf" && !pdfAvailable(s.sofficePath)) {
    new Notice("Export PDF indisponible sur cet appareil (application de bureau requise).");
    return;
  }
  const templates = listTemplates(plugin.app, s.presentationsFolder);
  const go = (c: TemplateChoice) => void runExport(plugin, file, format, c);
  if (!templates.length) {
    new Notice(`Aucun modèle Word dans « ${s.presentationsFolder} » : mise en page simple.`);
    go({ kind: "builtin" });
    return;
  }
  new TemplatePickerModal(plugin.app, templates, plugin.state.lastExportTemplate, s.presentationsFolder, go).open();
}

import { App, FileSystemAdapter, Modal, Notice, Platform, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseOfPath, createUniqueFile, inFolder, linkText, listCases, q, sanitizeFileName } from "./agenda";
import { formatFR, todayISO } from "./dates";
import { defaultProcedure, listProcedures, procedureLabel } from "./procedure";
import { acteSources } from "./bordereau";

// ------------------------------------------------------------------ helpers

const asList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v === null || v === undefined || v === "" ? [] : [v]).map((x) => String(x).trim()).filter(Boolean);

const linkPath = (s: string): string | null => {
  const m = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(s.trim());
  return m ? m[1] : null;
};

const isEmail = (s: string): boolean => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function inline(s: string): string {
  return escapeHtml(s)
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, (_m, p: string) => p.split("/").pop() ?? p)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    .replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, "$1<i>$2</i>");
}

/** Minimal Markdown → HTML for an email body (paragraphs, line breaks, lists, bold, italic). */
export function markdownToHtml(md: string): string {
  const blocks = md.replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
  const out: string[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      out.push("<ul>" + lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("") + "</ul>");
    } else if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      out.push("<ol>" + lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ""))}</li>`).join("") + "</ol>");
    } else {
      out.push(`<p style="margin:0 0 1em 0">${lines.map(inline).join("<br>")}</p>`);
    }
  }
  return `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${out.join("\n")}</div>`;
}

/** Text of the "## Message" section of a note. */
export function extractMessage(content: string): string {
  const body = content.replace(/^---\n[\s\S]*?\n---\n?/, "");
  const m = /^##\s+Message\s*$/m.exec(body);
  if (!m) return "";
  const rest = body.slice(m.index + m[0].length);
  const next = /^#{1,2}\s+/m.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).trim();
}

function vaultBasePath(app: App): string | null {
  const a = app.vault.adapter;
  return a instanceof FileSystemAdapter ? a.getBasePath() : null;
}

function absPath(app: App, vaultPath: string): string {
  const base = vaultBasePath(app) ?? "";
  return `${base}\\${vaultPath.replace(/\//g, "\\")}`;
}

export function outlookAvailable(): boolean {
  return Platform.isDesktopApp && Platform.isWin;
}

interface Person {
  name: string;
  email: string;
  role: string;
}

function listPeople(plugin: FallkastenPlugin): Person[] {
  const out: Person[] = [];
  for (const f of plugin.app.vault.getMarkdownFiles()) {
    if (!inFolder(f.path, plugin.settings.peopleFolder)) continue;
    const fm = plugin.app.metadataCache.getFileCache(f)?.frontmatter;
    const email = String(fm?.email ?? "").trim();
    if (email) out.push({ name: f.basename, email, role: String(fm?.role ?? "") });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ outlook bridge

export interface ScriptResult {
  status: "sent" | "not_sent" | "pending" | "error" | "ok" | "outlook_closed" | "not_found";
  id?: string;
  sentOn?: string;
  msgPath?: string | null;
  message?: string;
  results?: ScriptResult[];
}

export function runScript<T = ScriptResult>(plugin: FallkastenPlugin, mode: "prepare" | "check" | "import" | "calendar", payload: unknown): Promise<T> {
  return runScriptRaw(plugin, mode, payload) as unknown as Promise<T>;
}

export { absPath, isEmail, asList };

/** Script Outlook livré avec le plugin, relatif au dossier du plugin. */
export const BUNDLED_OUTLOOK_SCRIPT = "scripts/windows/outlook-envoi.ps1";

function runScriptRaw(plugin: FallkastenPlugin, mode: "prepare" | "check" | "import" | "calendar", payload: unknown): Promise<ScriptResult> {
  const cp = require("child_process") as typeof import("child_process");
  const fs = require("fs") as typeof import("fs");
  const os = require("os") as typeof import("os");
  const path = require("path") as typeof import("path");

  // réglage vide = script fourni avec le plugin (<dossier du plugin>/scripts/windows/outlook-envoi.ps1)
  const scriptRel = plugin.settings.outlookScript.trim() || `${plugin.manifest.dir}/${BUNDLED_OUTLOOK_SCRIPT}`;
  const script = absPath(plugin.app, normalizePath(scriptRel));
  if (!fs.existsSync(script)) return Promise.resolve({ status: "error", message: `Script introuvable : ${scriptRel}` });

  const tag = `lcm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const jsonPath = path.join(os.tmpdir(), `${tag}.json`);
  const resultPath = path.join(os.tmpdir(), `${tag}-result.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(payload), "utf8");

  return new Promise((resolve) => {
    const child = cp.spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-File", script, "-Mode", mode, "-JsonPath", jsonPath, "-ResultPath", resultPath],
      { windowsHide: true }
    );
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", (e: Error) => resolve({ status: "error", message: e.message }));
    child.on("close", () => {
      let res: ScriptResult = { status: "error", message: stderr.trim() || "Pas de résultat du script Outlook." };
      try {
        if (fs.existsSync(resultPath)) res = JSON.parse(fs.readFileSync(resultPath, "utf8").replace(/^﻿/, "")) as ScriptResult;
      } catch (e) {
        res = { status: "error", message: (e as Error).message };
      }
      for (const p of [jsonPath, resultPath]) {
        try {
          fs.unlinkSync(p);
        } catch {
          /* already gone */
        }
      }
      resolve(res);
    });
  });
}

// ------------------------------------------------------------------ prepare & send

export function isOutgoingEmail(app: App, file: TFile | null): boolean {
  if (!file) return false;
  const fm = app.metadataCache.getFileCache(file)?.frontmatter;
  return !!fm && fm.type === "correspondance" && fm.support === "email" && fm.sens === "sortant";
}

export function isSent(app: App, file: TFile): boolean {
  const fm = app.metadataCache.getFileCache(file)?.frontmatter;
  return fm?.envoye === true || String(fm?.envoye) === "true";
}

const pending = new Set<string>();

export async function prepareInOutlook(plugin: FallkastenPlugin, file: TFile): Promise<void> {
  const { app, settings } = plugin;
  if (!outlookAvailable()) return void new Notice("L'envoi via Outlook n'est disponible que sur Windows (Outlook classique).");
  if (pending.has(file.path)) return void new Notice("Un message Outlook est déjà ouvert pour cette note.");
  const fm = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
  const errors: string[] = [];

  const resolveRecipients = (field: string): string[] => {
    const out: string[] = [];
    for (const v of asList(fm[field])) {
      const lp = linkPath(v);
      if (lp) {
        const dest = app.metadataCache.getFirstLinkpathDest(lp, file.path);
        const email = dest ? String(app.metadataCache.getFileCache(dest)?.frontmatter?.email ?? "").trim() : "";
        if (!dest) errors.push(`${field} : la fiche « ${lp} » n'existe pas.`);
        else if (!isEmail(email)) errors.push(`${field} : pas d'adresse email valide dans la fiche « ${dest.basename} ».`);
        else out.push(email);
      } else if (isEmail(v)) out.push(v);
      else errors.push(`${field} : « ${v} » n'est ni un lien vers une fiche ni une adresse email.`);
    }
    return out;
  };

  const to = resolveRecipients("a");
  const cc = resolveRecipients("cc");
  if (!to.length && !errors.some((e) => e.startsWith("a :"))) errors.push("Aucun destinataire (propriété « a »).");
  const subject = String(fm.objet ?? "").trim();
  if (!subject) errors.push("Objet manquant (propriété « objet »).");

  const attachments: string[] = [];
  let totalBytes = 0;
  for (const v of asList(fm.pieces_jointes)) {
    const lp = linkPath(v) ?? v;
    const dest = app.metadataCache.getFirstLinkpathDest(lp, file.path);
    if (!dest) errors.push(`Pièce jointe introuvable : ${lp}`);
    else {
      attachments.push(absPath(app, dest.path));
      totalBytes += dest.stat.size;
    }
  }

  const message = extractMessage(await app.vault.read(file));
  if (!message) errors.push("Section « ## Message » vide ou absente.");

  if (errors.length) {
    new Notice("Envoi impossible :\n• " + errors.join("\n• "), 12000);
    return;
  }
  const mb = totalBytes / 1048576;
  if (mb > settings.mailMaxMb) {
    const ok = await confirmModal(app, `Les pièces jointes pèsent ${mb.toFixed(1)} Mo (limite conseillée : ${settings.mailMaxMb} Mo). Le message risque d'être refusé. Continuer ?`);
    if (!ok) return;
  }

  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const preparedAt = new Date().toISOString();
  await app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => {
    f.outlook_id = id;
    f.outlook_prepare_le = preparedAt;
  });

  const msgDir = absPath(app, `${file.parent?.path ?? ""}/pièces jointes`);
  const title = file.basename.replace(/^\d{4}-\d{2}-\d{2}\s+/, "");
  pending.add(file.path);
  new Notice("Outlook : le message est prêt. Relis-le, puis clique sur Envoyer dans Outlook.", 10000);
  plugin.refreshMailStatus();

  const res = await runScript(plugin, "prepare", {
    id,
    to,
    cc,
    subject,
    html: markdownToHtml(message),
    attachments,
    msgDir,
    title,
    waitMinutes: settings.mailWaitMinutes,
  });
  pending.delete(file.path);
  plugin.refreshMailStatus();
  await handleResult(plugin, file, res);
}

async function handleResult(plugin: FallkastenPlugin, file: TFile, res: ScriptResult): Promise<void> {
  await plugin.log(res.status === "error" ? "error" : "info", "envoi outlook", `${file.path} : ${res.status}${res.message ? ` - ${res.message}` : ""}`);
  if (res.status === "sent" && res.sentOn) await markSent(plugin, file, res);
  else if (res.status === "not_sent") new Notice(`Message non envoyé (fenêtre Outlook fermée) : ${file.basename}`);
  else if (res.status === "pending")
    new Notice(`Pas encore d'envoi détecté pour « ${file.basename} ». Lance « Vérifier les envois Outlook » plus tard.`, 10000);
  else if (res.status === "error") new Notice(`Outlook : ${res.message ?? "erreur inconnue"}`, 12000);
}

async function markSent(plugin: FallkastenPlugin, file: TFile, res: ScriptResult): Promise<void> {
  const { app } = plugin;
  const sentDate = (res.sentOn ?? "").slice(0, 10);
  const msgName = res.msgPath ? res.msgPath.split(/[\\/]/).pop() ?? "" : "";
  const folder = file.parent?.path ?? "";

  await app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => {
    f.envoye = true;
    f.date_envoi = sentDate;
    f.envoye_le = res.sentOn;
    if (msgName) f.copie_msg = `[[${folder}/pièces jointes/${msgName}|${msgName}]]`;
  });

  // keep the file name date in line with the sending date
  let current = file;
  const m = /^(\d{4}-\d{2}-\d{2})\s+(.*)$/.exec(file.basename);
  if (m && m[1] !== sentDate) {
    let target = normalizePath(`${folder}/${sentDate} ${m[2]}.md`);
    for (let i = 2; app.vault.getAbstractFileByPath(target); i++) target = normalizePath(`${folder}/${sentDate} ${m[2]} (${i}).md`);
    await app.fileManager.renameFile(file, target);
    const renamed = app.vault.getAbstractFileByPath(target);
    if (renamed instanceof TFile) current = renamed;
  }

  if (plugin.settings.chronologieAuto) await addToChronologie(plugin, current, sentDate);
  new Notice(`✉ Courriel envoyé le ${formatFR(sentDate)} : ${current.basename}${msgName ? " (copie .msg enregistrée)" : ""}`, 8000);
}

async function addToChronologie(plugin: FallkastenPlugin, file: TFile, date: string): Promise<void> {
  const caseFolder = caseOfPath(file.path, plugin.settings);
  if (!caseFolder) return;
  const fm = plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
  const who = asList(fm.a).map(linkText).join(", ");
  const objet = String(fm.objet ?? "").trim();
  const line = `- **${date}** Courriel à ${who}${objet ? ` : ${objet}` : ""}. [[${file.basename}]]`;
  await insertChronologieLine(plugin, caseFolder, date, line, `[[${file.basename}]]`);
}

/** Inserts a dated bullet in the case's Chronologie.md, keeping chronological order. */
export async function insertChronologieLine(plugin: FallkastenPlugin, caseFolder: string, date: string, line: string, dedupe: string): Promise<void> {
  const { app } = plugin;
  const chrono = app.vault.getAbstractFileByPath(normalizePath(`${plugin.settings.casesFolder}/${caseFolder}/Chronologie.md`));
  if (!(chrono instanceof TFile)) return;
  await app.vault.process(chrono, (text) => {
    if (text.includes(dedupe)) return text;
    const lines = text.split("\n");
    let insertAt = -1;
    let lastBullet = -1;
    for (let i = 0; i < lines.length; i++) {
      const mm = /^- \*\*(\d{4}-\d{2}-\d{2})\*\*/.exec(lines[i]);
      if (!mm) continue;
      lastBullet = i;
      if (mm[1] > date) {
        insertAt = i;
        break;
      }
    }
    if (insertAt === -1) insertAt = lastBullet === -1 ? lines.length : lastBullet + 1;
    lines.splice(insertAt, 0, line);
    return lines.join("\n");
  });
}

/** Looks in Outlook's Sent Items for prepared but unconfirmed emails. */
export async function checkSent(plugin: FallkastenPlugin, manual: boolean): Promise<void> {
  if (!outlookAvailable()) return;
  const { app } = plugin;
  const todo: { file: TFile; id: string; since: string }[] = [];
  for (const f of app.vault.getMarkdownFiles()) {
    if (!isOutgoingEmail(app, f) || isSent(app, f) || pending.has(f.path)) continue;
    const fm = app.metadataCache.getFileCache(f)?.frontmatter ?? {};
    if (fm.outlook_id) todo.push({ file: f, id: String(fm.outlook_id), since: String(fm.outlook_prepare_le ?? new Date(0).toISOString()) });
  }
  if (!todo.length) {
    if (manual) new Notice("Aucun courriel en attente de confirmation d'envoi.");
    return;
  }
  const res = await runScript(plugin, "check", {
    items: todo.map((t) => ({
      id: t.id,
      since: t.since,
      msgDir: absPath(app, `${t.file.parent?.path ?? ""}/pièces jointes`),
      title: t.file.basename.replace(/^\d{4}-\d{2}-\d{2}\s+/, ""),
    })),
  });
  if (res.status === "outlook_closed") {
    if (manual) new Notice("Outlook n'est pas ouvert : impossible de vérifier les envois.");
    return;
  }
  if (res.status === "error") return void new Notice(`Outlook : ${res.message ?? "erreur"}`, 10000);
  let found = 0;
  for (const r of res.results ?? []) {
    const t = todo.find((x) => x.id === r.id);
    if (t && r.status === "sent") {
      await markSent(plugin, t.file, r);
      found++;
    }
  }
  if (manual && !found) new Notice(`Aucun des ${todo.length} courriel(s) préparé(s) n'a encore été envoyé.`);
}

export function pendingCount(): number {
  return pending.size;
}

// ------------------------------------------------------------------ modals

function confirmModal(app: App, text: string): Promise<boolean> {
  return new Promise((resolve) => {
    const m = new Modal(app);
    let answered = false;
    m.titleEl.setText("Confirmation");
    m.contentEl.createEl("p", { text });
    new Setting(m.contentEl)
      .addButton((b) => b.setButtonText("Annuler").onClick(() => m.close()))
      .addButton((b) =>
        b
          .setButtonText("Continuer")
          .setCta()
          .onClick(() => {
            answered = true;
            m.close();
          })
      );
    m.onClose = () => resolve(answered);
    m.open();
  });
}

/** Support d'une correspondance sortante : courriel (préparé dans Outlook) ou courrier postal (imprimé, posté). */
export type OutgoingSupport = "email" | "courrier postal";

export class NewMailModal extends Modal {
  private caseFolder: string | null;
  private acte: string | null = null;
  private to: string[] = [];
  private cc: string[] = [];
  private objet = "";
  private selected = new Set<string>();
  private people: Person[] = [];
  private body!: HTMLElement;

  constructor(private plugin: FallkastenPlugin, caseFolder: string | null, private support: OutgoingSupport = "email") {
    super(plugin.app);
    this.caseFolder = caseFolder;
  }

  private get postal(): boolean {
    return this.support === "courrier postal";
  }

  /** « Courriel » / « Courrier » (nom de fichier et titre, AGENTS.md). */
  private get kindLabel(): string {
    return this.postal ? "Courrier" : "Courriel";
  }

  onOpen(): void {
    this.titleEl.setText(this.postal ? "Nouveau courrier sortant" : "Nouveau courriel sortant");
    this.people = listPeople(this.plugin);
    this.objet = this.defaultSubject();
    this.body = this.contentEl.createDiv({ cls: "lcm-mail" });
    this.render();
  }

  private caseFm(): Record<string, unknown> {
    const c = listCases(this.app, this.plugin.settings).find((x) => x.folder === this.caseFolder);
    return (c?.caseNote ? this.app.metadataCache.getFileCache(c.caseNote)?.frontmatter : undefined) ?? {};
  }

  private defaultSubject(): string {
    if (!this.caseFolder) return "";
    const title = this.caseFolder.replace(/^\d{4}-\d{3}\s+/, "");
    const proc = defaultProcedure(listProcedures(this.app, this.plugin.settings, this.caseFolder));
    const rg = String(proc?.fm.numero_rg ?? this.caseFm().numero_rg ?? "").trim();
    return `${title}${rg ? ` - RG ${rg}` : ""} - `;
  }

  /** Fichiers joignables : pièces du dossier (un sous-dossier chacune), actes (anciens sous-dossiers), pièces jointes. */
  private caseFiles(): { group: string; files: TFile[] }[] {
    if (!this.caseFolder) return [];
    const s = this.plugin.settings;
    const root = `${s.casesFolder}/${this.caseFolder}`;
    const filesIn = (path: string, deep: boolean): TFile[] => {
      const folder = this.app.vault.getAbstractFileByPath(normalizePath(path));
      if (!(folder instanceof TFolder)) return [];
      const out: TFile[] = [];
      for (const c of folder.children) {
        if (c instanceof TFile && c.extension !== "md" && !/\.ocr\.json$/i.test(c.name)) out.push(c); // pas les résultats d'OCR
        else if (deep && c instanceof TFolder) out.push(...filesIn(c.path, false));
      }
      return out.sort((a, b) => a.path.localeCompare(b.path));
    };
    const groups: { group: string; files: TFile[] }[] = [{ group: "Pièces du dossier", files: filesIn(`${root}/Pièces`, true) }];
    groups.push({ group: "Actes du dossier", files: filesIn(`${root}/Actes`, true) });
    // ancien emplacement des actes (Procédures/<proc>/Actes/)
    for (const p of listProcedures(this.app, s, this.caseFolder)) groups.push({ group: `${procedureLabel(p)} · Actes`, files: filesIn(`${p.path}/Actes`, true) });
    groups.push({ group: "Correspondance/pièces jointes", files: filesIn(`${root}/Correspondance/pièces jointes`, false) });
    return groups;
  }

  private render(): void {
    const el = this.body;
    el.empty();

    new Setting(el).setName("Dossier").addDropdown((d) => {
      d.addOption("", "— choisir —");
      for (const c of listCases(this.app, this.plugin.settings)) d.addOption(c.folder, c.folder);
      d.setValue(this.caseFolder ?? "").onChange((v) => {
        this.caseFolder = v || null;
        this.acte = null;
        this.objet = this.defaultSubject();
        this.selected.clear();
        this.render();
      });
    });

    if (this.caseFolder) {
      const actes = acteSources(this.app, this.plugin.settings, this.caseFolder);
      new Setting(el).setName("Acte").setDesc("Facultatif : l'acte auquel ce courriel se rattache (il apparaîtra dans la note d'acte).").addDropdown((d) => {
        d.addOption("", "— aucun —");
        for (const a of actes) d.addOption(a.acteNote.path, a.acteName);
        d.setValue(this.acte ?? "").onChange((v) => (this.acte = v || null));
      });
    }

    this.recipients(el, "À", this.to);
    if (!this.postal) this.recipients(el, "Cc", this.cc);

    new Setting(el).setName("Objet").addText((t) => {
      t.setValue(this.objet).onChange((v) => (this.objet = v));
      t.inputEl.style.width = "100%";
    });

    const groups = this.caseFiles();
    if (groups.some((g) => g.files.length)) {
      el.createEl("h6", { text: this.postal ? "Pièces jointes (annexes)" : "Pièces jointes" });
      for (const g of groups) {
        if (!g.files.length) continue;
        el.createDiv({ cls: "lcm-muted", text: g.group });
        for (const f of g.files) {
          const row = el.createEl("label", { cls: "lcm-attach" });
          const cb = row.createEl("input", { type: "checkbox" });
          cb.checked = this.selected.has(f.path);
          cb.onchange = () => (cb.checked ? this.selected.add(f.path) : this.selected.delete(f.path));
          row.appendText(` ${f.name} (${(f.stat.size / 1024).toFixed(0)} Ko)`);
        }
      }
    } else if (this.caseFolder) {
      el.createDiv({ cls: "lcm-muted", text: "Aucun fichier dans Pièces/, dans les actes des procédures, ni dans pièces jointes/ de ce dossier." });
    }

    new Setting(el).addButton((b) => b.setButtonText("Créer la note").setCta().onClick(() => void this.submit()));
  }

  private recipients(el: HTMLElement, label: string, list: string[]): void {
    const s = new Setting(el).setName(label);
    const chips = s.descEl.createDiv({ cls: "lcm-chips" });
    for (const r of list) {
      const chip = chips.createSpan({ cls: "lcm-chip", text: linkText(r) });
      const x = chip.createSpan({ cls: "lcm-chip-x", text: "×" });
      x.onclick = () => {
        list.splice(list.indexOf(r), 1);
        this.render();
      };
    }
    s.addDropdown((d) => {
      d.addOption("", "+ fiche…");
      for (const p of this.people) d.addOption(p.name, this.postal || !p.email ? p.name : `${p.name} <${p.email}>`);
      d.onChange((v) => {
        if (v && !list.includes(`[[${v}]]`)) list.push(`[[${v}]]`);
        this.render();
      });
    });
    s.addText((t) => {
      t.setPlaceholder(this.postal ? "ou nom du destinataire" : "ou adresse@exemple.fr");
      t.inputEl.onkeydown = (e: KeyboardEvent) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const v = t.getValue().trim();
        if (v && (this.postal || isEmail(v)) && !list.includes(v)) {
          list.push(v);
          this.render();
        } else if (!this.postal) new Notice("Adresse email invalide.");
      };
    });
  }

  private async submit(): Promise<void> {
    if (!this.caseFolder) return void new Notice("Choisis un dossier.");
    if (!this.to.length) return void new Notice(`Ajoute au moins un destinataire (puis Entrée pour ${this.postal ? "un nom" : "une adresse"}).`);
    const objet = this.objet.trim();
    if (!objet) return void new Notice("Objet manquant.");

    const first = this.to[0];
    const firstName = linkText(first);
    const person = this.people.find((p) => `[[${p.name}]]` === first);
    const greeting = person?.role === "avocat" ? "Mon cher Confrère," : "Madame, Monsieur,";
    const closing = person?.role === "avocat" ? "Bien confraternellement," : "Je vous prie d'agréer l'expression de mes salutations distinguées.";
    const yamlList = (l: string[]) => (l.length ? "\n" + l.map((x) => `  - ${q(x)}`).join("\n") : " []");
    const attach = [...this.selected].map((p) => {
      const name = p.split("/").pop() ?? p;
      return `[[${p}|${name}]]`;
    });

    const content = [
      "---",
      "type: correspondance",
      `dossier: "[[${this.caseFolder}/_Dossier|${this.caseFolder.split(" ")[0]}]]"`,
      ...(this.acte ? [`acte: "[[${this.acte}|${this.acte.split("/").pop()?.replace(/\.md$/, "")}]]"`] : []),
      `support: ${this.support}`,
      "sens: sortant",
      ...(this.postal ? [] : ["envoye: false"]), // suivi d'envoi Outlook : courriel seulement
      "date_reception:",
      "date_envoi:",
      "de: nous",
      `a:${yamlList(this.to)}`,
      ...(this.postal ? [] : [`cc:${yamlList(this.cc)}`]),
      `objet: ${q(objet)}`,
      `pieces_jointes:${yamlList(attach)}`,
      "---",
      "",
      `# ${this.kindLabel} à ${firstName}`,
      "",
      "## Message",
      "",
      greeting,
      "",
      "",
      "",
      closing,
      "",
      "## Résumé",
      "",
      "## Actions à mener",
      "- [ ] ",
      "",
    ].join("\n");

    const folder = `${this.plugin.settings.casesFolder}/${this.caseFolder}/Correspondance`;
    const file = await createUniqueFile(this.app, folder, sanitizeFileName(`${todayISO()} ${this.kindLabel} à ${firstName}`), content);
    this.close();
    await this.app.workspace.getLeaf(false).openFile(file);
    new Notice(
      this.postal
        ? "Rédige le courrier sous « ## Message » ; à l'envoi, renseigne date_envoi (et le nom du fichier si la date change)."
        : "Rédige le message sous « ## Message », puis lance « Préparer l'envoi dans Outlook ».",
      8000
    );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

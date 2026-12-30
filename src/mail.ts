import { App, Modal, Notice, Platform, Setting, TFile, TFolder, normalizePath } from "obsidian";
import { bundledScript } from "./core/bundled-scripts";
import { addSuggestField } from "./suggest";
import { absPath } from "./core/paths";
import { runProcess } from "./core/process";
import type AlexPlugin from "./main";
import { caseLinkFull, caseOfPath, ensureFolder, inFolder, linkText, listCases, q, sanitizeFileName } from "./agenda";
import { mailFolderName } from "./imap-import";
import { formatDate, todayISO } from "./dates";
import { defaultProcedure, listProcedures, procedureLabel } from "./procedure";
import { ActeRef, acteSources, casePieces } from "./bordereau";
import { mainFileCandidate, pieceFilesOf } from "./pieces";
import { LcmSettings, mailBackendOf } from "./settings";
import { CORRESPONDANCE_DIR, CORRESPONDANCE_FOLDER_NOTE, ORIGINAL_MESSAGE } from "./schema";

// ------------------------------------------------------------------ helpers

const asList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v === null || v === undefined || v === "" ? [] : [v]).map((x) => String(x).trim()).filter(Boolean);

const linkPath = (s: string): string | null => {
  const m = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(s.trim());
  return m ? m[1] : null;
};

/**
 * Adresses tapées librement : séparées par virgule, point-virgule ou espace ; « Nom <adresse> » → adresse.
 * (fonction pure, testée)
 */
export function splitAddresses(text: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const chunk of text.split(/[,;\n]/)) {
    const bracket = /<([^<>]*)>/.exec(chunk); // « Jean Dupont <jean@x.fr> » : l'adresse entre chevrons
    const parts = bracket ? [bracket[1]] : chunk.split(/\s+/);
    for (const part of parts) {
      const a = part.trim().replace(/^mailto:/i, "");
      if (!a) continue;
      if (isEmail(a)) valid.push(a);
      else invalid.push(bracket ? chunk.trim() : a);
    }
  }
  return { valid, invalid };
}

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

/** Minimal Markdown → HTML for an email body (paragraphs, line breaks, lists, bold, italic, citation « > »). */
export function markdownToHtml(md: string): string {
  return `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${blocksToHtml(md)}</div>`;
}

const QUOTE_STYLE = "margin:0 0 1em 0;padding:0 0 0 1em;border-left:2px solid #999;color:#444";

function blocksToHtml(md: string): string {
  const blocks = md.replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
  const out: string[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    if (lines.every((l) => /^\s*>/.test(l))) {
      // citation (réponse) : « > » retiré, échappements de l'import (\#, \---) annulés, contenu rendu à l'intérieur
      const inner = lines.map((l) => l.replace(/^\s*> ?/, "").replace(/^(\s*)\\(#|---|===|\*\*\*)/, "$1$2")).join("\n");
      out.push(`<blockquote style="${QUOTE_STYLE}">${blocksToHtml(inner)}</blockquote>`);
    } else if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      out.push("<ul>" + lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("") + "</ul>");
    } else if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      out.push("<ol>" + lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ""))}</li>`).join("") + "</ol>");
    } else {
      out.push(`<p style="margin:0 0 1em 0">${lines.map(inline).join("<br>")}</p>`);
    }
  }
  return out.join("\n");
}

/** Taille lisible : « 12 Ko », « 3.4 Mo ». (fonction pure, testée) */
export function formatSize(bytes: number): string {
  return bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1048576).toFixed(1)} Mo`;
}

// ------------------------------------------------------------------ sections Objet / Message (fonctions pures, testées)

/** Corps de la note, sans les propriétés. */
const bodyOf = (content: string): string => content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "");

/** Texte comparable : sans accents, minuscules, sans « : » ni « ** » autour. */
const normTitle = (t: string): string =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\*+/g, "").replace(/\s*:\s*$/, "").trim().toLowerCase();

/** Titre `#`, `##` ou `###` reconnu comme section `name` (« objet », « message »), casse, accents et « : » final indifférents. */
function isSectionHeading(line: string, name: string): boolean {
  const m = /^#{1,3}\s+(.+?)\s*$/.exec(line);
  return !!m && normTitle(m[1]) === name;
}

interface Section {
  /** Ligne du titre. */
  heading: number;
  /** Lignes du contenu : [from, to[. */
  from: number;
  to: number;
}

/** Section `name` du corps (lignes) : du titre jusqu'au titre `#`/`##` suivant ou à l'autre section connue. */
function findSection(lines: string[], name: string): Section | null {
  const heading = lines.findIndex((l) => isSectionHeading(l, name));
  if (heading < 0) return null;
  let to = heading + 1;
  while (to < lines.length && !/^#{1,2}\s/.test(lines[to]) && !isSectionHeading(lines[to], name === "objet" ? "message" : "objet")) to++;
  return { heading, from: heading + 1, to };
}

/** Ligne « Objet : … » (hors section Message), à défaut de section `## Objet`. */
const INLINE_SUBJECT = /^\s*\**\s*objet\s*\**\s*:\s*\**\s*(.*?)\s*$/i;

function inlineSubjectLine(lines: string[]): number {
  const msg = findSection(lines, "message");
  return lines.findIndex((l, i) => (!msg || i < msg.heading || i >= msg.to) && INLINE_SUBJECT.test(l.normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
}

export interface SubjectInfo {
  /** Objet (première ligne non vide de la section, ou texte de la ligne « Objet : »). */
  subject: string;
  /** Section `## Objet` ou ligne « Objet : » trouvée. */
  found: boolean;
  /** Plusieurs lignes non vides dans la section : seule la première est l'objet. */
  multiline: boolean;
}

/** Objet d'un courriel ou courrier sortant, lu dans le corps de la note. (fonction pure, testée) */
export function extractSubject(content: string): SubjectInfo {
  const lines = bodyOf(content).split(/\r?\n/);
  const sec = findSection(lines, "objet");
  if (sec) {
    const filled = lines.slice(sec.from, sec.to).map((l) => l.trim()).filter(Boolean);
    return { subject: (filled[0] ?? "").replace(/\s+/g, " "), found: true, multiline: filled.length > 1 };
  }
  const i = inlineSubjectLine(lines);
  if (i < 0) return { subject: "", found: false, multiline: false };
  const m = INLINE_SUBJECT.exec(lines[i].normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
  // texte d'origine (avec accents) : même position que dans la ligne normalisée, à partir du « : »
  const raw = lines[i].slice(lines[i].indexOf(":") + 1).replace(/\*+/g, "").trim();
  return { subject: m ? raw.replace(/\s+/g, " ") : "", found: true, multiline: false };
}

/** Texte de la section « Message » (seule partie envoyée) ; "" si la section manque. (fonction pure, testée) */
export function extractMessage(content: string): string {
  const lines = bodyOf(content).split(/\r?\n/);
  const sec = findSection(lines, "message");
  return sec ? lines.slice(sec.from, sec.to).join("\n").trim() : "";
}

/** La note a-t-elle une section « Message » ? (fonction pure, testée) */
export function hasMessageSection(content: string): boolean {
  return !!findSection(bodyOf(content).split(/\r?\n/), "message");
}

/**
 * Remet les titres manquants sans toucher au texte : `## Objet` (avec l'objet de la propriété, s'il existe) avant le
 * message, ou sous le titre « # … » ; `## Message` juste après la ligne d'objet (le texte qui suit devient le message).
 * (fonction pure, testée)
 */
export function repairOutgoing(content: string, fallbackSubject: string): { content: string; changes: string[] } {
  const body = bodyOf(content);
  const head = content.slice(0, content.length - body.length);
  const lines = body.split(/\r?\n/);
  const changes: string[] = [];
  let subjectLine = -1; // dernière ligne de l'objet (après laquelle insérer « ## Message »)

  const sec = findSection(lines, "objet");
  const inline = sec ? -1 : inlineSubjectLine(lines);
  if (sec) {
    const filledAt = lines.slice(sec.from, sec.to).findIndex((l) => l.trim());
    subjectLine = filledAt < 0 ? sec.heading : sec.from + filledAt;
  } else if (inline >= 0) subjectLine = inline;
  else {
    const msg = findSection(lines, "message");
    const title = lines.findIndex((l) => /^#\s/.test(l));
    const at = msg ? msg.heading : title >= 0 ? title + 1 : 0;
    const block = ["## Objet", fallbackSubject.trim(), ""];
    if (at > 0 && lines[at - 1].trim()) block.unshift("");
    lines.splice(at, 0, ...block);
    subjectLine = at + block.length - 2;
    changes.push("section « ## Objet » ajoutée");
  }

  if (!findSection(lines, "message")) {
    lines.splice(subjectLine + 1, 0, "", "## Message");
    changes.push("section « ## Message » ajoutée");
  }
  return { content: head + lines.join("\n"), changes };
}

export function outlookAvailable(): boolean {
  return Platform.isDesktopApp && Platform.isWin;
}

/**
 * Outlook local : messagerie « Outlook local » choisie dans les réglages ET Outlook utilisable (Windows,
 * application de bureau). Faux en mode IMAP : les commandes Outlook (préparer, vérifier, importer, synchroniser
 * l'agenda) disparaissent.
 */
export function localOutlookEnabled(plugin: AlexPlugin): boolean {
  return mailBackendOf(plugin.settings) === "outlook" && outlookAvailable();
}

interface Person {
  name: string;
  email: string;
  role: string;
}

function listPeople(plugin: AlexPlugin): Person[] {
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

export type ScriptMode = "prepare" | "check" | "import" | "calendar" | "folders";

export interface ScriptResult {
  status: "sent" | "not_sent" | "pending" | "error" | "ok" | "outlook_closed" | "not_found";
  id?: string;
  sentOn?: string;
  msgPath?: string | null;
  message?: string;
  /** prepare : brouillon resté dans le dossier « à envoyer » (fenêtre fermée sans envoi). */
  kept?: boolean;
  /**
   * prepare d'une réponse : rattachement au fil de discussion. outlook = réponse Outlook au courriel retrouvé dans la
   * messagerie ; msg = réponse au courriel ouvert depuis son original.msg ; headers = nouveau message avec les en-têtes
   * In-Reply-To / References seulement ; none = pas de rattachement possible.
   */
  threaded?: "outlook" | "msg" | "headers" | "none";
  results?: ScriptResult[];
}

export function runScript<T = ScriptResult>(plugin: AlexPlugin, mode: ScriptMode, payload: unknown): Promise<T> {
  return runScriptRaw(plugin, mode, payload) as unknown as Promise<T>;
}

export { isEmail, asList };

/** Script Outlook livré avec le plugin, relatif au dossier du plugin. */
export const BUNDLED_OUTLOOK_SCRIPT = "scripts/windows/outlook-envoi.ps1";

async function runScriptRaw(plugin: AlexPlugin, mode: ScriptMode, payload: unknown): Promise<ScriptResult> {
  const fs = require("fs") as typeof import("fs");
  const os = require("os") as typeof import("os");
  const path = require("path") as typeof import("path");

  // réglage vide = script intégré au plugin, écrit dans son dossier (scripts/windows/outlook-envoi.ps1)
  const custom = plugin.settings.outlookScript.trim();
  const script = custom ? absPath(plugin.app, normalizePath(custom)) : bundledScript(absPath(plugin.app, plugin.manifest.dir ?? ""), BUNDLED_OUTLOOK_SCRIPT);
  if (!fs.existsSync(script)) return { status: "error", message: `Script introuvable : ${custom || script}` };

  const tag = `lcm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const jsonPath = path.join(os.tmpdir(), `${tag}.json`);
  const resultPath = path.join(os.tmpdir(), `${tag}-result.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(payload), "utf8");

  // pas de délai : un import Outlook volumineux peut être long
  const r = await runProcess("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-File", script, "-Mode", mode, "-JsonPath", jsonPath, "-ResultPath", resultPath]);
  let res: ScriptResult = { status: "error", message: r.error?.message || r.stderr || "Pas de résultat du script Outlook." };
  try {
    if (!r.error && fs.existsSync(resultPath)) res = JSON.parse(fs.readFileSync(resultPath, "utf8").replace(/^﻿/, "")) as ScriptResult;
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
  return res;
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

/** Note d'une correspondance-dossier (Correspondance/<correspondance>/_Correspondance.md). */
export function isFolderNote(file: TFile): boolean {
  return file.name === CORRESPONDANCE_FOLDER_NOTE && !!file.parent;
}

/** Message d'origine ou copie envoyée (`original.msg`, `original (2).msg`…) : jamais joint à un envoi. (fonction pure, testée) */
export function isOriginalMessage(name: string): boolean {
  return new RegExp(`^${ORIGINAL_MESSAGE}( \\(\\d+\\))?\\.(eml|msg)$`, "i").test(name);
}

/** Pièces jointes d'un envoi : les fichiers déposés dans le dossier de la correspondance (hors notes et message d'origine). */
export function folderAttachments(file: TFile): TFile[] {
  return (file.parent?.children ?? [])
    .filter((c): c is TFile => c instanceof TFile && c.extension !== "md" && !isOriginalMessage(c.name))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Dossier où ranger la copie du message envoyé : celui de la correspondance (ancienne note seule : pièces jointes/). */
export function sentCopyDir(file: TFile): string {
  return isFolderNote(file) ? file.parent?.path ?? "" : `${file.parent?.path ?? ""}/pièces jointes`;
}

/** Contenu d'un courriel sortant, lu dans sa note : destinataires résolus, objet, message, fichiers joints. */
export interface OutgoingMail {
  to: string[];
  cc: string[];
  subject: string;
  /** Section « ## Message » (Markdown). */
  message: string;
  attachments: TFile[];
  totalBytes: number;
  errors: string[];
  /** Avertissements non bloquants (objet sur plusieurs lignes…). */
  warnings: string[];
  /** Section Objet ou Message introuvable : la note peut être réparée (repairOutgoing). */
  repairable: boolean;
  /** Réponse : Message-ID du courriel d'origine (`en_reponse_a` → sa propriété `message_id`), sinon "". */
  inReplyTo: string;
  /** Réponse : message d'origine enregistré par Outlook (`original.msg` du courriel d'origine), sinon null. */
  replyMsg: TFile | null;
}

/** Copie Outlook du courriel d'origine : `original.msg` de son dossier (sinon `original (2).msg`…), ou null. */
function originalMsgOf(note: TFile | null): TFile | null {
  const files = (note?.parent?.children ?? []).filter((c): c is TFile => c instanceof TFile && c.extension.toLowerCase() === "msg" && isOriginalMessage(c.name));
  return files.sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))[0] ?? null;
}

/**
 * Message sans la citation finale de la réponse (« Le …, X a écrit : » + lignes « > ») : avec Outlook, la réponse est
 * créée par Outlook lui-même, qui ajoute sa propre citation du message d'origine. (fonction pure, testée)
 */
export function stripTrailingQuote(message: string): string {
  const lines = message.replace(/\r\n/g, "\n").split("\n");
  let end = lines.length;
  while (end > 0 && !lines[end - 1].trim()) end--;
  const last = end;
  while (end > 0 && /^\s*>/.test(lines[end - 1])) end--;
  if (end === last) return message; // pas de citation à la fin
  while (end > 0 && !lines[end - 1].trim()) end--;
  if (end > 0 && /(a|avons|ont) écrit\s*:\s*$/i.test(lines[end - 1])) end--;
  return lines.slice(0, end).join("\n").trimEnd();
}

/** Lit et vérifie un courriel sortant (adresses tirées des fiches, pièces jointes = fichiers du dossier de la correspondance). */
export async function collectOutgoing(app: App, file: TFile): Promise<OutgoingMail> {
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
  const content = await app.vault.read(file);
  const warnings: string[] = [];
  const subj = extractSubject(content);
  const subject = subj.subject;
  if (!subj.found) errors.push("Section « ## Objet » introuvable dans la note.");
  else if (!subject) errors.push("Objet vide (section « ## Objet »).");
  if (subj.multiline) warnings.push(`Objet sur plusieurs lignes : seule la première est utilisée (« ${subject} »).`);

  const attachments: TFile[] = [];
  if (isFolderNote(file)) attachments.push(...folderAttachments(file)); // correspondance-dossier : les fichiers déposés dans son dossier
  else
    for (const v of asList(fm.pieces_jointes)) {
      const lp = linkPath(v) ?? v;
      const dest = app.metadataCache.getFirstLinkpathDest(lp, file.path);
      if (dest) attachments.push(dest);
      else errors.push(`Pièce jointe introuvable : ${lp}`);
    }
  const totalBytes = attachments.reduce((n, f) => n + f.stat.size, 0);

  const message = extractMessage(content);
  const hasMessage = hasMessageSection(content);
  if (!hasMessage) errors.push("Section « ## Message » introuvable dans la note : rien n'est envoyé (jamais la note entière).");
  else if (!message) errors.push("Message vide (section « ## Message »).");
  // réponse : Message-ID du courriel d'origine (fil de discussion, en-têtes In-Reply-To / References)
  const origin = linkPath(String(fm.en_reponse_a ?? "")) ?? "";
  const originNote = origin ? app.metadataCache.getFirstLinkpathDest(origin, file.path) : null;
  const inReplyTo = originNote ? String(app.metadataCache.getFileCache(originNote)?.frontmatter?.message_id ?? "").trim() : "";
  const replyMsg = originalMsgOf(originNote);
  return { to, cc, subject, message, attachments, totalBytes, errors, warnings, repairable: !subj.found || !hasMessage, inReplyTo, replyMsg };
}

/** Liens `pieces_jointes` écrits dans la note : ce qui part avec le message. */
export function attachmentLinks(files: TFile[]): string[] {
  return files.map((x) => `[[${x.path}|${x.name}]]`);
}

export async function prepareInOutlook(plugin: AlexPlugin, file: TFile): Promise<void> {
  const { app, settings } = plugin;
  if (mailBackendOf(plugin.settings) !== "outlook") return void new Notice("Messagerie IMAP choisie dans les réglages : l'envoi via Outlook est désactivé.");
  if (!outlookAvailable()) return void new Notice("L'envoi via Outlook n'est disponible que sur Windows (Outlook classique).");
  if (pending.has(file.path)) return void new Notice("Un message Outlook est déjà ouvert pour cette note.");
  const mail = await collectOutgoing(app, file);
  if (mail.errors.length) return void new OutgoingErrorsModal(plugin, file, mail).open();
  if (mail.warnings.length) new Notice(mail.warnings.join("\n"), 8000);
  const { to, cc, subject, message, attachments: files, totalBytes } = mail;
  const attachments = files.map((f) => absPath(app, f.path));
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
    f.objet = subject; // reflet de la section « ## Objet »
    if (isFolderNote(file)) f.pieces_jointes = attachmentLinks(files); // ce qui part avec le message
  });

  const msgDir = absPath(app, sentCopyDir(file));
  const isReply = !!(mail.inReplyTo || mail.replyMsg);
  pending.add(file.path);
  new Notice("Outlook : le message est prêt. Relis-le, puis clique sur Envoyer dans Outlook.", 10000);
  plugin.refreshMailStatus();

  const res = await runScript(plugin, "prepare", {
    id,
    to,
    cc,
    subject,
    html: markdownToHtml(message),
    // réponse : le script rattache le message au fil de discussion (vraie réponse Outlook au courriel d'origine,
    // retrouvé par son Message-ID ou ouvert depuis son original.msg ; sinon en-têtes In-Reply-To / References)
    reply: isReply
        ? {
            messageId: mail.inReplyTo,
            msgPath: mail.replyMsg ? absPath(app, mail.replyMsg.path) : "",
            importFolder: settings.importFolder,
            doneSubfolder: settings.importDoneSubfolder,
            htmlNoQuote: markdownToHtml(stripTrailingQuote(message)),
          }
        : null,
    attachments,
    msgDir,
    msgName: `${ORIGINAL_MESSAGE}.msg`,
    waitMinutes: settings.mailWaitMinutes,
    toSendFolder: settings.toSendFolder,
  });
  pending.delete(file.path);
  plugin.refreshMailStatus();
  if (isReply) {
    await plugin.log("info", "envoi outlook", `${file.path} : réponse rattachée au fil (${res.threaded ?? "?"})`);
    if (res.threaded === "none") new Notice("Courriel d'origine introuvable dans Outlook (ni son Message-ID ni son original.msg) : la réponse n'est pas rattachée au fil de discussion.", 10000);
  }
  await handleResult(plugin, file, res);
}

async function handleResult(plugin: AlexPlugin, file: TFile, res: ScriptResult): Promise<void> {
  await plugin.log(res.status === "error" ? "error" : "info", "envoi outlook", `${file.path} : ${res.status}${res.message ? ` - ${res.message}` : ""}`);
  if (res.status === "sent" && res.sentOn) await markSent(plugin, file, res);
  else if (res.status === "not_sent")
    new Notice(
      res.kept
        ? `Message non envoyé : brouillon conservé dans le dossier Outlook « ${plugin.settings.toSendFolder} ». Son envoi sera repéré plus tard (« Vérifier les envois Outlook »). ${file.basename}`
        : `Message non envoyé (fenêtre Outlook fermée) : ${file.basename}`,
      res.kept ? 10000 : 5000
    );
  else if (res.status === "pending")
    new Notice(`Pas encore d'envoi détecté pour « ${file.basename} ». Lance « Vérifier les envois Outlook » plus tard.`, 10000);
  else if (res.status === "error") new Notice(`Outlook : ${res.message ?? "erreur inconnue"}`, 12000);
}

export async function markSent(plugin: AlexPlugin, file: TFile, res: Pick<ScriptResult, "sentOn" | "msgPath">): Promise<void> {
  const { app } = plugin;
  const sentDate = (res.sentOn ?? "").slice(0, 10);
  const msgName = res.msgPath ? res.msgPath.split(/[\\/]/).pop() ?? "" : "";
  const copyDir = sentCopyDir(file);

  await app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => {
    f.envoye = true;
    f.date_envoi = (res.sentOn ?? "").slice(0, 16) || sentDate; // date et heure d'envoi (datetime)
    f.envoye_le = res.sentOn;
    if (msgName) f.copie_msg = `[[${copyDir}/${msgName}|${msgName}]]`;
  });

  // date du nom en accord avec la date d'envoi : celui du dossier de la correspondance (ancienne note seule : la note)
  const item = isFolderNote(file) ? file.parent : file;
  const m = item ? /^(\d{4}-\d{2}-\d{2})\s+(.*?)(\.md)?$/.exec(item.name) : null;
  if (item && item.parent && m && m[1] !== sentDate) {
    const ext = m[3] ?? "";
    const parent = item.parent.path === "/" ? "" : `${item.parent.path}/`;
    let target = normalizePath(`${parent}${sentDate} ${m[2]}${ext}`);
    for (let i = 2; app.vault.getAbstractFileByPath(target); i++) target = normalizePath(`${parent}${sentDate} ${m[2]} (${i})${ext}`);
    await app.fileManager.renameFile(item, target);
  }

  new Notice(`✉ Courriel envoyé le ${formatDate(sentDate)} : ${isFolderNote(file) ? file.parent?.name : file.basename}${msgName ? ` (copie ${msgName} enregistrée)` : ""}`, 8000);
}

/** Looks in Outlook's Sent Items for prepared but unconfirmed emails. */
export async function checkSent(plugin: AlexPlugin, manual: boolean): Promise<void> {
  if (!localOutlookEnabled(plugin)) return;
  const { app } = plugin;
  const todo: { file: TFile; id: string; since: string }[] = [];
  for (const f of app.vault.getMarkdownFiles()) {
    if (inFolder(f.path, plugin.settings.sandboxFolder) || !isOutgoingEmail(app, f) || isSent(app, f) || pending.has(f.path)) continue;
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
      msgDir: absPath(app, sentCopyDir(t.file)),
      msgName: `${ORIGINAL_MESSAGE}.msg`,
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

export function confirmModal(app: App, text: string): Promise<boolean> {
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

/**
 * Envoi impossible : liste des problèmes ; si une section Objet / Message manque, bouton « Réparer la note » (titres
 * remis, texte intact, objet repris de la propriété `objet` s'il existe). Rien n'est envoyé.
 */
export class OutgoingErrorsModal extends Modal {
  constructor(private plugin: AlexPlugin, private file: TFile, private mail: Pick<OutgoingMail, "errors" | "repairable">) {
    super(plugin.app);
  }

  onOpen(): void {
    this.setTitle("Envoi impossible");
    const ul = this.contentEl.createEl("ul");
    for (const e of this.mail.errors) ul.createEl("li", { text: e });
    const bar = new Setting(this.contentEl);
    if (this.mail.repairable)
      bar.setDesc("« Réparer la note » remet les titres manquants (## Objet, ## Message) sans modifier ton texte. Vérifie ensuite la note, puis relance l'envoi.").addButton((b) =>
        b
          .setButtonText("Réparer la note")
          .setCta()
          .onClick(async () => {
            const fallback = String(this.app.metadataCache.getFileCache(this.file)?.frontmatter?.objet ?? "");
            let changes: string[] = [];
            await this.app.vault.process(this.file, (c) => {
              const r = repairOutgoing(c, fallback);
              changes = r.changes;
              return r.content;
            });
            this.close();
            await this.app.workspace.getLeaf(false).openFile(this.file);
            new Notice(changes.length ? `Note réparée (${changes.join(", ")}). Vérifie l'objet et le message, puis relance l'envoi.` : "Rien à réparer.", 10000);
          })
      );
    bar.addButton((b) => b.setButtonText("Fermer").onClick(() => this.close()));
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ------------------------------------------------------------------ pièces du dossier jointes à un courriel

/**
 * Choix de pièces du dossier (uniquement) : puces des pièces choisies (× pour retirer) + liste déroulante des autres.
 * `selected` (chemins des notes `_Piece.md`) est modifié sur place ; `rerender` redessine la fenêtre.
 */
export function pieceChips(el: HTMLElement, app: App, s: LcmSettings, caseFolder: string, selected: string[], rerender: () => void): void {
  const all = casePieces(app, s, caseFolder);
  const set = new Setting(el)
    .setName("Pièces jointes")
    .setDesc(all.length ? "Pièces du dossier : leur fichier principal est copié dans le dossier du courriel (la pièce reste intacte)." : "Aucune pièce dans ce dossier.");
  const chips = set.descEl.createDiv({ cls: "lcm-chips" });
  for (const path of selected) {
    const chip = chips.createSpan({ cls: "lcm-chip", text: all.find((x) => x.note.path === path)?.folder ?? path });
    chip.createSpan({ cls: "lcm-chip-x", text: "×" }).onclick = () => {
      selected.splice(selected.indexOf(path), 1);
      rerender();
    };
  }
  const free = all.filter((p) => !selected.includes(p.note.path));
  if (free.length)
    set.addDropdown((d) => {
      d.addOption("", "+ pièce du dossier…");
      for (const p of free) d.addOption(p.note.path, p.folder);
      d.onChange((v) => {
        if (v) selected.push(v);
        rerender();
      });
    });
}

/** Fichier à joindre d'une pièce : son `fichier_principal`, sinon le fichier proposé par défaut (premier PDF…). */
export function pieceMainFile(app: App, notePath: string): TFile | null {
  const note = app.vault.getAbstractFileByPath(notePath);
  if (!(note instanceof TFile)) return null;
  const v = String(app.metadataCache.getFileCache(note)?.frontmatter?.fichier_principal ?? "").trim();
  const lp = v ? linkPath(v) ?? v : "";
  const main = lp ? app.metadataCache.getFirstLinkpathDest(lp, note.path) : null;
  return main ?? mainFileCandidate(pieceFilesOf(app, note.parent?.path ?? ""));
}

/** Copie le fichier principal des pièces dans `dir` (noms uniques : « … (2) ») ; pièces sans fichier : `missing`. */
export async function copyPiecesInto(app: App, notePaths: string[], dir: string): Promise<{ copies: TFile[]; missing: string[] }> {
  const copies: TFile[] = [];
  const missing: string[] = [];
  for (const path of notePaths) {
    const src = pieceMainFile(app, path);
    if (!src) {
      missing.push(path.split("/").slice(-2, -1)[0] ?? path);
      continue;
    }
    let target = normalizePath(`${dir}/${src.name}`);
    for (let i = 2; app.vault.getAbstractFileByPath(target); i++) target = normalizePath(`${dir}/${src.basename} (${i}).${src.extension}`);
    copies.push(await app.vault.copy(src, target));
  }
  return { copies, missing };
}

// ------------------------------------------------------------------ fichiers de l'ordinateur joints à un courriel

/** Nom de fichier libre dans `dir` : « nom.pdf », sinon « nom (2).pdf »… (`exists` : chemin déjà pris). (fonction pure, testée) */
export function freeFileName(dir: string, name: string, exists: (path: string) => boolean): string {
  const clean = sanitizeFileName(name) || "fichier";
  const dot = clean.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
  let target = normalizePath(`${dir}/${clean}`);
  for (let i = 2; exists(target); i++) target = normalizePath(`${dir}/${base} (${i})${ext}`);
  return target;
}

/**
 * Fichiers choisis sur l'ordinateur : puces (× pour retirer) + bouton « Depuis l'ordinateur… » (sélecteur de fichiers
 * du système, plusieurs possibles). `files` est modifié sur place ; `rerender` redessine la fenêtre.
 */
export function localFileChips(el: HTMLElement, files: File[], rerender: () => void, label = "Fichiers de l'ordinateur"): void {
  const set = new Setting(el).setName(label).setDesc(files.length ? "" : "Copiés dans le dossier du courriel (l'original reste sur l'ordinateur).");
  const chips = set.descEl.createDiv({ cls: "lcm-chips" });
  for (const f of files) {
    const chip = chips.createSpan({ cls: "lcm-chip", text: `${f.name} (${formatSize(f.size)})` });
    chip.createSpan({ cls: "lcm-chip-x", text: "×" }).onclick = () => {
      files.splice(files.indexOf(f), 1);
      rerender();
    };
  }
  set.addButton((b) =>
    b
      .setButtonText("Depuis l'ordinateur…")
      .setIcon("upload")
      .onClick(() => {
        const input = createEl("input", { attr: { type: "file", multiple: "" } });
        input.onchange = () => {
          for (const f of Array.from(input.files ?? [])) if (!files.some((x) => x.name === f.name && x.size === f.size)) files.push(f);
          rerender();
        };
        input.click();
      })
  );
}

/** Copie les fichiers de l'ordinateur dans `dir` (noms uniques). */
export async function copyLocalFilesInto(app: App, files: File[], dir: string): Promise<TFile[]> {
  const out: TFile[] = [];
  for (const f of files) {
    const target = freeFileName(dir, f.name, (p) => !!app.vault.getAbstractFileByPath(p));
    out.push(await app.vault.createBinary(target, await f.arrayBuffer()));
  }
  return out;
}

/** Courriel sortant non envoyé, dossier-correspondance d'une affaire : on peut y joindre des pièces. */
export function canAttachPieces(plugin: AlexPlugin, file: TFile | null): file is TFile {
  return !!file && isOutgoingEmail(plugin.app, file) && !isSent(plugin.app, file) && isFolderNote(file) && !!caseOfPath(file.path, plugin.settings);
}

/**
 * « Ajouter une pièce jointe… » : pièces du dossier et/ou fichiers de l'ordinateur copiés dans le dossier du courriel,
 * `pieces_jointes` mis à jour.
 */
export class AttachPiecesModal extends Modal {
  private selected: string[] = [];
  private local: File[] = [];

  constructor(private plugin: AlexPlugin, private note: TFile) {
    super(plugin.app);
  }

  onOpen(): void {
    this.setTitle("Ajouter des pièces jointes");
    this.render();
  }

  private render(): void {
    const el = this.contentEl;
    el.empty();
    const caseFolder = caseOfPath(this.note.path, this.plugin.settings) ?? "";
    pieceChips(el, this.app, this.plugin.settings, caseFolder, this.selected, () => this.render());
    localFileChips(el, this.local, () => this.render());
    new Setting(el).addButton((b) =>
      b
        .setButtonText("Joindre")
        .setCta()
        .setDisabled(!this.selected.length && !this.local.length)
        .onClick(async () => {
          b.setDisabled(true);
          const dir = this.note.parent?.path ?? "";
          const { copies, missing } = await copyPiecesInto(this.app, this.selected, dir);
          copies.push(...(await copyLocalFilesInto(this.app, this.local, dir)));
          await this.app.fileManager.processFrontMatter(this.note, (f: Record<string, unknown>) => (f.pieces_jointes = attachmentLinks(folderAttachments(this.note))));
          this.close();
          if (copies.length) {
            const prepared = !!this.app.metadataCache.getFileCache(this.note)?.frontmatter?.outlook_id;
            new Notice(
              `📎 Joint : ${copies.map((c) => c.name).join(", ")}${prepared ? " — le brouillon déjà préparé dans Outlook n'est pas modifié : relance « Préparer l'envoi dans Outlook »." : ""}`,
              prepared ? 10000 : 5000
            );
          }
          if (missing.length) new Notice(`Pièce sans fichier, non jointe : ${missing.join(", ")}`, 10000);
        })
    );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ------------------------------------------------------------------ correspondance créée depuis un acte

/**
 * Fichier propre d'un acte parmi les fichiers de son dossier : `<nom du dossier d'acte>.<ext>` (pas une note, pas un
 * projet exporté « (projet) »), ou null. (fonction pure, testée)
 */
export function pickActeFile<T extends { basename: string; extension: string }>(folderName: string, files: T[]): T | null {
  return files.find((f) => f.extension !== "md" && f.basename === folderName) ?? null;
}

/** Fichier propre (PDF…) de l'acte, ou null. */
export function acteMainFile(app: App, acte: ActeRef): TFile | null {
  const dir = app.vault.getAbstractFileByPath(acte.folder);
  return dir instanceof TFolder ? pickActeFile(acte.acteName, dir.children.filter((c): c is TFile => c instanceof TFile)) : null;
}

/** Libellé d'un acte pour un objet : « Conclusions n°1 » (sans la date ni la partie). (fonction pure, testée) */
export function acteSubjectLabel(acteName: string): string {
  return acteName.replace(/^\d{4}-\d{2}-\d{2}\s+/, "").replace(/\s*\((?:nous|adverse|juridiction|tiers)\)\s*$/, "").trim();
}

/** Réponse à un courriel : fenêtre « Nouveau courriel » pré-remplie (src/reply.ts). */
export interface ReplyDraft {
  /** Note du courriel d'origine (lien `en_reponse_a`). */
  source: TFile;
  to: string[];
  cc: string[];
  objet: string;
  /** Message d'origine cité (« Le …, X a écrit : » + lignes « > »), placé sous la formule finale. */
  quote: string;
  /** Chemin de la note d'acte du courriel d'origine, repris. */
  acte: string | null;
  /** Lien `procedure` du courriel d'origine, repris tel quel ("" si aucun). */
  procedure: string;
  /** Message-ID d'origine (information : l'envoi SMTP le relit via `en_reponse_a`). */
  inReplyTo: string;
}

export class NewMailModal extends Modal {
  private caseFolder: string | null;
  private acte: string | null = null;
  private to: string[] = [];
  private cc: string[] = [];
  private objet = "";
  /** Notes `_Piece.md` des pièces du dossier à joindre (leur fichier principal est copié dans la correspondance). */
  private pieces: string[] = [];
  /** Fichiers choisis sur l'ordinateur (copiés dans le dossier de la correspondance à la création). */
  private local: File[] = [];
  private people: Person[] = [];
  private body!: HTMLElement;

  /** Correspondance créée depuis un acte : son fichier propre, joint si `attachActe`. */
  private acteFile: TFile | null = null;
  private attachActe = false;

  constructor(
    private plugin: AlexPlugin,
    caseFolder: string | null,
    private support: OutgoingSupport = "email",
    private reply: ReplyDraft | null = null,
    /** Clic droit sur un acte → « Nouvelle correspondance » : acte et procédure rattachés, fichier de l'acte proposé. */
    private fromActe: ActeRef | null = null
  ) {
    super(plugin.app);
    this.caseFolder = caseFolder;
    if (reply) {
      this.to = [...reply.to];
      this.cc = [...reply.cc];
      this.acte = reply.acte;
    }
    if (fromActe) {
      this.acte = fromActe.acteNote.path;
      this.acteFile = acteMainFile(plugin.app, fromActe);
      this.attachActe = !!this.acteFile;
    }
  }

  /** Lien `procedure` à poser : celui du courriel d'origine (réponse, même dossier) ou de l'acte. */
  private procedureLink(): string {
    if (this.reply?.procedure && caseOfPath(this.reply.source.path, this.plugin.settings) === this.caseFolder) return this.reply.procedure;
    if (this.fromActe) return String(this.app.metadataCache.getFileCache(this.fromActe.acteNote)?.frontmatter?.procedure ?? "").trim();
    return "";
  }

  private get postal(): boolean {
    return this.support === "courrier postal";
  }

  /** « Courriel » / « Courrier » (nom de fichier et titre, AGENTS.md). */
  private get kindLabel(): string {
    return this.postal ? "Courrier" : "Courriel";
  }

  onOpen(): void {
    this.titleEl.setText(
      this.reply
        ? `Répondre à « ${this.reply.source.parent?.name ?? this.reply.source.basename} »`
        : this.fromActe
          ? `Nouvelle correspondance — ${this.fromActe.acteName}`
          : this.postal
            ? "Nouveau courrier sortant"
            : "Nouveau courriel sortant"
    );
    this.people = listPeople(this.plugin);
    this.objet = this.reply?.objet ?? this.defaultSubject();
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
    const procs = listProcedures(this.app, this.plugin.settings, this.caseFolder);
    // depuis un acte : la procédure de l'acte (son RG), et l'acte nommé dans l'objet
    const proc = (this.fromActe?.procFolder ? procs.find((p) => p.folder === this.fromActe!.procFolder) : null) ?? defaultProcedure(procs);
    const rg = String(proc?.fm.numero_rg ?? this.caseFm().numero_rg ?? "").trim();
    return `${title}${rg ? ` - RG ${rg}` : ""} - ${this.fromActe ? acteSubjectLabel(this.fromActe.acteName) : ""}`;
  }

  private render(): void {
    const el = this.body;
    el.empty();

    if (this.fromActe) {
      // depuis un acte : dossier et acte fixés ; choix du support et du fichier de l'acte
      new Setting(el).setName("Support").addDropdown((d) => {
        d.addOption("email", "Courriel");
        d.addOption("courrier postal", "Courrier postal");
        d.setValue(this.support).onChange((v) => {
          this.support = v as OutgoingSupport;
          this.render();
        });
      });
      new Setting(el)
        .setName("Joindre le fichier de l'acte")
        .setDesc(this.acteFile ? `${this.acteFile.name} est copié dans le dossier de la correspondance (l'acte reste intact).` : "Aucun fichier de l'acte (PDF…) dans son dossier.")
        .addToggle((t) => t.setValue(this.attachActe).setDisabled(!this.acteFile).onChange((v) => (this.attachActe = v)));
    }
    if (!this.fromActe)
      addSuggestField(this.app, new Setting(el).setName("Dossier"), {
        values: () => listCases(this.app, this.plugin.settings).map((c) => c.folder),
        value: this.caseFolder ?? "",
        placeholder: "Numéro ou nom du dossier…",
        onChange: (v) => {
          if ((v || null) === this.caseFolder) return;
          this.caseFolder = v || null;
          this.acte = null;
          this.pieces = [];
          this.objet = this.defaultSubject();
          this.render();
        },
      });

    if (this.caseFolder && !this.fromActe) {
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
      t.inputEl.addClass("lcm-input-full");
    });

    if (this.caseFolder && !this.postal) pieceChips(el, this.app, this.plugin.settings, this.caseFolder, this.pieces, () => this.render());
    localFileChips(el, this.local, () => this.render(), this.postal ? "Annexes de l'ordinateur" : "Fichiers de l'ordinateur");
    if (this.reply?.quote) el.createDiv({ cls: "lcm-muted", text: "Le message d'origine est cité sous la formule finale (section « ## Message »)." });

    el.createDiv({
      cls: "lcm-muted",
      text: `La correspondance est un dossier de ${CORRESPONDANCE_DIR}/ (note ${CORRESPONDANCE_FOLDER_NOTE}) : dépose-y les fichiers à joindre${this.postal ? " (annexes)" : " ; ils partent avec le message"}.`,
    });

    new Setting(el).addButton((b) => b.setButtonText("Créer la note").setCta().onClick(() => void this.submit()));
  }

  /** Texte saisi mais pas encore ajouté, par champ (À / Cc) : gardé d'un redessin à l'autre, ajouté à la création. */
  private pending: Record<string, string> = {};

  /** Ajoute le texte saisi au champ (adresses séparées par , ; ou espace) ; false si une adresse est invalide (texte gardé). */
  private commit(label: string, list: string[]): boolean {
    const text = (this.pending[label] ?? "").trim();
    if (!text) return true;
    if (this.postal) {
      if (!list.includes(text)) list.push(text);
      this.pending[label] = "";
      return true;
    }
    const { valid, invalid } = splitAddresses(text);
    for (const a of valid) if (!list.some((x) => x.toLowerCase() === a.toLowerCase())) list.push(a);
    this.pending[label] = invalid.join(", ");
    if (invalid.length) new Notice(`${label} : adresse invalide : ${invalid.join(", ")}`);
    return !invalid.length;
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
      t.setValue(this.pending[label] ?? "");
      t.onChange((v) => (this.pending[label] = v));
      const add = () => {
        const before = list.length;
        this.commit(label, list);
        if (list.length !== before) this.render();
      };
      t.inputEl.onkeydown = (e: KeyboardEvent) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        add();
      };
      // en quittant le champ (Tab, clic ailleurs) : ajouté aussi, un peu plus tard pour ne pas avaler le clic en cours
      // (ex. « Créer la note », qui prend de toute façon en compte le texte saisi)
      t.inputEl.onblur = () => window.setTimeout(() => this.body.isConnected && add(), 250);
    });
  }

  private async submit(): Promise<void> {
    if (!this.caseFolder) return void new Notice("Choisis un dossier.");
    // adresses tapées sans Entrée : prises en compte
    if (!this.commit("À", this.to) || (!this.postal && !this.commit("Cc", this.cc))) return void this.render();
    if (!this.to.length) return void new Notice(`Ajoute au moins un destinataire (fiche ou ${this.postal ? "nom" : "adresse"}).`);
    const objet = this.objet.trim();
    if (!objet) return void new Notice("Objet manquant.");

    const first = this.to[0];
    const firstName = linkText(first);
    const person = this.people.find((p) => `[[${p.name}]]` === first);
    const greeting = person?.role === "avocat" ? "Mon cher Confrère," : "Madame, Monsieur,";
    const closing = person?.role === "avocat" ? "Bien confraternellement," : "Je vous prie d'agréer l'expression de mes salutations distinguées.";
    const yamlList = (l: string[]) => (l.length ? "\n" + l.map((x) => `  - ${q(x)}`).join("\n") : " []");

    const content = [
      "---",
      "type: correspondance",
      `dossier: ${caseLinkFull(this.caseFolder)}`, // numéro + nom
      ...(this.acte ? [`acte: "[[${this.acte}|${this.acte.split("/").pop()?.replace(/\.md$/, "")}]]"`] : []),
      // réponse : procédure reprise (si même dossier), lien vers le courriel d'origine
      ...(this.procedureLink() ? [`procedure: ${q(this.procedureLink())}`] : []),
      ...(this.reply ? [`en_reponse_a: ${q(`[[${this.reply.source.path}|${this.reply.source.parent?.name ?? this.reply.source.basename}]]`)}`] : []),
      `support: ${this.support}`,
      "sens: sortant",
      ...(this.postal ? [] : ["envoye: false"]), // suivi d'envoi Outlook : courriel seulement
      "date_reception:",
      "date_envoi:",
      "de: nous",
      `a:${yamlList(this.to)}`,
      ...(this.postal ? [] : [`cc:${yamlList(this.cc)}`]),
      `objet: ${q(objet)}`, // reflet de la section « ## Objet » (recopié par le plugin)
      "pieces_jointes: []",
      "---",
      "",
      `# ${this.kindLabel} à ${firstName}`,
      "",
      "## Objet",
      objet,
      "",
      "## Message",
      "",
      greeting,
      "",
      "",
      "",
      closing,
      "",
      ...(this.reply?.quote ? [this.reply.quote, ""] : []),
    ].join("\n");

    // une correspondance = un dossier (Correspondance/<date> → <destinataire abrégé> - <objet>/) avec sa note _Correspondance.md
    const corr = `${this.plugin.settings.casesFolder}/${this.caseFolder}/${CORRESPONDANCE_DIR}`;
    const wanted = mailFolderName(todayISO(), (!this.postal && person?.email) || firstName, objet, true);
    let dir = normalizePath(`${corr}/${wanted}`);
    for (let i = 2; this.app.vault.getAbstractFileByPath(dir); i++) dir = normalizePath(`${corr}/${wanted} (${i})`);
    await ensureFolder(this.app, dir);
    const file = await this.app.vault.create(`${dir}/${CORRESPONDANCE_FOLDER_NOTE}`, content);
    if (this.pieces.length || this.local.length || (this.attachActe && this.acteFile)) {
      const { copies, missing } = await copyPiecesInto(this.app, this.pieces, dir);
      if (this.attachActe && this.acteFile) copies.unshift(await this.app.vault.copy(this.acteFile, freeFileName(dir, this.acteFile.name, (p) => !!this.app.vault.getAbstractFileByPath(p))));
      copies.push(...(await copyLocalFilesInto(this.app, this.local, dir)));
      if (copies.length) await this.app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => (f.pieces_jointes = attachmentLinks(copies)));
      if (missing.length) new Notice(`Pièce sans fichier, non jointe : ${missing.join(", ")}`, 10000);
    }
    this.close();
    await this.app.workspace.getLeaf(false).openFile(file);
    new Notice(
      this.postal
        ? "Rédige le courrier sous « ## Message » ; dépose les annexes dans son dossier ; à l'envoi, renseigne date_envoi (date et heure, et le nom du dossier si la date change)."
        : mailBackendOf(this.plugin.settings) === "imap"
          ? "Rédige le message sous « ## Message », dépose les pièces jointes dans son dossier, puis clic droit → « Envoyer le courriel… »."
          : "Rédige le message sous « ## Message », dépose les pièces jointes dans son dossier, puis lance « Préparer l'envoi dans Outlook ».",
      8000
    );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

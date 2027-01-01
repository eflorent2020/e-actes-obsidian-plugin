import { App, Platform, TFile } from "obsidian";
import { formatSize } from "./mail";

/**
 * Lecture LOCALE d'un courriel déposé comme fichier (pièce) : .eml, .reml (reprise REDACTES), fichier sans extension
 * au format RFC 822 (mailparser), .msg d'Outlook (@kenjiuno/msgreader). Rien n'est envoyé hors du poste.
 * Utilisée par l'aperçu sous `_Piece.md` (ui/mail-preview.ts) et par la « Reconnaissance optique de caractères »
 * (ocr.ts : un courriel est converti ici en Markdown au lieu d'être envoyé au service d'OCR).
 * Bibliothèques chargées à la demande (Node : application de bureau seulement).
 */

/** Au-delà, pas de lecture (message à ouvrir dans un logiciel de messagerie). */
export const MAIL_MAX_BYTES = 20 * 1048576;
/** Texte du message tronqué au-delà (note lisible). */
const TEXT_MAX_CHARS = 20000;
/** Octets lus pour reconnaître un fichier sans extension. */
const SNIFF_BYTES = 4096;

// ------------------------------------------------------------------ pure helpers (tested)

/** Genre de courriel d'après l'extension ; "sniff" = sans extension, à reconnaître d'après son contenu. (fonction pure, testée) */
export function mailFileKind(extension: string): "mime" | "msg" | "sniff" | null {
  const e = extension.toLowerCase();
  if (e === "eml" || e === "reml") return "mime";
  if (e === "msg") return "msg";
  return e === "" ? "sniff" : null;
}

/**
 * Le début du fichier est-il un en-tête de courriel RFC 822 ? Lignes « Nom: valeur » (ou suites indentées) jusqu'à
 * la première ligne vide, avec au moins deux des en-têtes From, To, Date, Subject, Message-ID, MIME-Version.
 * (fonction pure, testée)
 */
export function looksLikeMail(head: string): boolean {
  const lines = head.replace(/\r\n?/g, "\n").split("\n");
  const known = new Set<string>();
  for (const line of lines) {
    if (line === "") break;
    if (/^[ \t]/.test(line)) continue; // suite d'un en-tête
    const m = /^([!-9;-~]+):/.exec(line);
    if (!m) return false;
    const name = m[1].toLowerCase();
    if (["from", "to", "date", "subject", "message-id", "mime-version"].includes(name)) known.add(name);
  }
  return known.size >= 2;
}

/** Texte affiché : blancs de fin et lignes vides en série réduits, tronqué au-delà de `max`. (fonction pure, testée) */
export function tidyText(text: string, max = TEXT_MAX_CHARS): string {
  const t = text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t ]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t.length > max ? `${t.slice(0, max).trimEnd()}\n\n[…] (texte tronqué)` : t;
}

/**
 * Texte brut rendu inerte en Markdown Obsidian : pas de titre, citation, liste, règle, bloc de code (retrait), lien
 * interne, HTML, code ni commentaire involontaires. (fonction pure, testée)
 */
export function escapeMarkdownText(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/^[ \t]+/, "") // un retrait de 4 espaces ferait un bloc de code
        .replace(/[\\`<[\]]|%%/g, (c) => (c === "%%" ? "\\%\\%" : `\\${c}`))
        .replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2") // « 1. » : liste numérotée
        .replace(/^([#>+*-]|=+$)/, "\\$1")
    )
    .join("\n");
}

export interface MailView {
  from: string;
  to: string;
  cc: string;
  date: Date | null;
  subject: string;
  text: string;
  /** `path` : fichier extrait dans le coffre (src/mail-attachments.ts), lié depuis la note. */
  attachments: { name: string; size: number; path?: string }[];
}

/** Date affichée : « vendredi 6 novembre 2026 à 09:06 ». */
export function mailDateText(d: Date | null): string {
  return d && !isNaN(d.getTime()) ? d.toLocaleString("fr-FR", { dateStyle: "full", timeStyle: "short" }) : "";
}

/** Corps de `_Piece.md` tiré d'un courriel (en-têtes, message, pièces jointes). (fonction pure, testée) */
export function mailToMarkdown(m: MailView, fileName: string): string {
  const head: string[] = [];
  const row = (label: string, value: string) => value && head.push(`**${label} :** ${escapeMarkdownText(value.replace(/\s*\n\s*/g, " "))}`);
  row("De", m.from);
  row("À", m.to);
  row("Cc", m.cc);
  row("Date", mailDateText(m.date));
  row("Objet", m.subject.trim() || "(sans objet)");
  const out = [`## Courriel`, "", `> Converti sur ce poste depuis \`${fileName.replace(/`/g, "'")}\`.`, "", head.join("  \n"), "", "### Message", "", escapeMarkdownText(m.text) || "(message vide)"];
  if (m.attachments.length) {
    out.push("", `### Pièces jointes du message (${m.attachments.length})`, "");
    for (const a of m.attachments) out.push(`- ${a.path ? `[[${a.path}|${a.name.replace(/[[\]|]/g, " ")}]]` : escapeMarkdownText(a.name)} (${formatSize(a.size)})`);
  }
  return out.join("\n") + "\n";
}

// ------------------------------------------------------------------ lecture

type AddressField = { text?: string } | { text?: string }[] | undefined;
const addressText = (a: AddressField): string => (Array.isArray(a) ? a.map((x) => x.text ?? "").filter(Boolean).join(", ") : a?.text ?? "");

async function htmlToText(html: string): Promise<string> {
  const { convert } = await import("html-to-text");
  return convert(html, { wordwrap: false, selectors: [{ selector: "img", format: "skip" }] });
}

/** Courriel MIME (.eml, .reml, sans extension). */
async function readMime(data: ArrayBuffer): Promise<MailView> {
  const { simpleParser } = await import("mailparser");
  const p = await simpleParser(Buffer.from(data));
  // HTML converti ici, sans retour à la ligne forcé (le texte que mailparser tire du HTML est coupé à 80 colonnes)
  const text = typeof p.html === "string" && p.html.trim() ? await htmlToText(p.html) : p.text ?? "";
  return {
    from: addressText(p.from),
    to: addressText(p.to),
    cc: addressText(p.cc),
    date: p.date ?? null,
    subject: p.subject ?? "",
    text: tidyText(text),
    attachments: (p.attachments ?? []).map((a) => ({ name: a.filename || "(sans nom)", size: a.size ?? a.content?.length ?? 0 })),
  };
}

/** HTML d'un .msg stocké en octets : jeu de caractères lu dans la balise meta, sinon UTF-8. */
function decodeHtmlBytes(bytes: Uint8Array): string {
  const meta = /charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(bytes.slice(0, 2048)));
  try {
    return new TextDecoder(meta?.[1] ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** Courriel Outlook (.msg). */
async function readMsg(data: ArrayBuffer): Promise<MailView> {
  const { default: MsgReader } = await import("@kenjiuno/msgreader");
  const d = new MsgReader(data).getFileData();
  if (d.error) throw new Error(d.error);
  const person = (name?: string, email?: string) => (name && email && name !== email ? `${name} <${email}>` : name || email || "");
  const recips = (type: "to" | "cc") =>
    (d.recipients ?? [])
      .filter((r) => (r.recipType ?? "to") === type)
      .map((r) => person(r.name, r.smtpAddress || r.email))
      .filter(Boolean)
      .join(", ");
  let text = d.body ?? "";
  if (d.bodyHtml?.trim()) text = await htmlToText(d.bodyHtml);
  else if (d.html?.length) text = await htmlToText(decodeHtmlBytes(d.html));
  const when = d.messageDeliveryTime || d.clientSubmitTime || d.creationTime;
  return {
    from: person(d.senderName, d.senderSmtpAddress || d.senderEmail),
    to: recips("to"),
    cc: recips("cc"),
    date: when ? new Date(when) : null,
    subject: d.subject ?? "",
    text: tidyText(text),
    attachments: (d.attachments ?? []).filter((a) => !a.attachmentHidden).map((a) => ({ name: a.fileName || a.name || "(sans nom)", size: a.contentLength ?? 0 })),
  };
}

/** Messages déjà lus : chemin|date de modification → contenu (ou null : illisible). */
const cache = new Map<string, MailView | null>();

/** Lit un courriel du coffre ; null s'il est illisible. */
export async function readMailFile(app: App, f: TFile): Promise<MailView | null> {
  const key = `${f.path}|${f.stat.mtime}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  let out: MailView | null = null;
  try {
    const data = await app.vault.readBinary(f);
    out = mailFileKind(f.extension) === "msg" ? await readMsg(data) : await readMime(data);
  } catch {
    out = null;
  }
  cache.set(key, out);
  return out;
}

/** Le fichier est-il un courriel lisible ici ? (.eml / .reml / .msg, ou sans extension avec des en-têtes de courriel) */
export async function isMailFile(app: App, f: TFile): Promise<boolean> {
  const kind = mailFileKind(f.extension);
  if (!kind || !Platform.isDesktopApp || f.stat.size > MAIL_MAX_BYTES) return false;
  if (kind !== "sniff") return true;
  try {
    const head = await app.vault.readBinary(f);
    return looksLikeMail(new TextDecoder("latin1").decode(head.slice(0, SNIFF_BYTES)));
  } catch {
    return false;
  }
}

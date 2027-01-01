import { normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import type { ImportContext, ImportedMail, ImportResult } from "./import";
import { imapConnect, imapEnsureFolders, imapError, mailboxPath } from "./imap";
import { wantedMailFolders } from "./mail-folders";
import { CORRESPONDANCE_FOLDER_NOTE, ORIGINAL_MESSAGE } from "./schema";
import { expandZip } from "./zip-extract";

/**
 * Import IMAP : équivalent du mode `import` du script Outlook (scripts/windows/outlook-envoi.ps1), même résultat
 * (ImportResult) pour que la suite (notes dans « 00 A classer », résumé) soit commune.
 *   - lit chaque courriel du dossier `importFolder` du serveur IMAP ;
 *   - écrit dans « 00 A classer » un dossier par courriel (forme d'une correspondance, src/schema.ts) : la note
 *     `_Correspondance.md` (écrite par import.ts), le message d'origine `original.eml` et les pièces jointes à plat
 *     (images du corps et pièces des messages transférés joints comprises, archives .zip décompressées) ; une pièce jointe illisible est signalée
 *     dans la note sans bloquer le courriel ;
 *   - déplace le courriel dans le sous-dossier `importDoneSubfolder` (créé s'il manque). Rien n'est supprimé ni envoyé.
 * Anti-doublon : en-tête Message-ID, comme le script Outlook (propriété `message_id` des notes, commune).
 * Dossiers manquants (à importer, importés, à envoyer) créés d'abord (src/mail-folders.ts).
 * Bibliothèques chargées à la demande (imapflow, mailparser : Node seulement, pas sur mobile).
 */

// ------------------------------------------------------------------ pure helpers (tested)

/** Nom de fichier ou de dossier propre et court (même règle que Get-CleanName du script Outlook). (fonction pure, testée) */
export function cleanName(s: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const strip = (t: string) => t.trim().replace(/\.+$/, "").trim();
  let t = strip((s ?? "").replace(/[\\/:*?"<>|#^[\]\x00-\x1F]/g, " ").replace(/\s+/g, " "));
  if (t.length > max) t = strip(t.slice(0, max));
  return t;
}

/** Flèche du sens d'une correspondance dans le nom de son dossier : → sortant, ← entrant. */
export const SENS_ARROW = { sortant: "→", entrant: "←" } as const;

/** Adresse (ou nom) abrégée dans le nom du dossier : 12 caractères au plus, puis « … ». */
const ADDRESS_MAX = 12;

/**
 * Nom du dossier d'une correspondance : `AAAA-MM-JJ <→|←> <adresse abrégée> - <objet>`. Adresse : celle de
 * l'expéditeur (entrant) ou du premier destinataire (sortant), coupée à 12 caractères suivis de « … ».
 * Noms des correspondances créées avant ce format : inchangés. (fonction pure, testée)
 */
export function mailFolderName(date: string, address: string, subject: string, outgoing: boolean): string {
  const addr = cleanName(address, 200) || "inconnu";
  const short = addr.length > ADDRESS_MAX ? `${addr.slice(0, ADDRESS_MAX).trimEnd()}…` : addr;
  const base = `${date} ${outgoing ? SENS_ARROW.sortant : SENS_ARROW.entrant} ${short}`;
  const subj = cleanName(subject, 60);
  return subj ? `${base} - ${subj}` : base;
}

/** Date locale `AAAA-MM-JJTHH:mm:ss` (format du script Outlook). (fonction pure, testée) */
export function localStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export interface AttachmentInfo {
  filename?: string;
  contentType: string;
  contentDisposition?: string;
  cid?: string;
  related?: boolean;
  size: number;
}


/** Nom de fichier d'une pièce jointe ; un message joint prend l'extension .eml. (fonction pure, testée) */
export function attachmentName(a: AttachmentInfo): string {
  let n = cleanName(a.filename ?? "", 80);
  if (!n) {
    // sans nom : « image.png », « piece-jointe.pdf »… d'après le type
    const sub = (/^[^/]+\/([a-z0-9.+-]+)/i.exec(a.contentType)?.[1] ?? "").toLowerCase();
    const ext = ({ jpeg: "jpg", "svg+xml": "svg", plain: "txt", rfc822: "eml" } as Record<string, string>)[sub] ?? (/^[a-z0-9]{2,5}$/.test(sub) ? sub : "");
    n = (/^image\//i.test(a.contentType) ? "image" : "piece-jointe") + (ext ? `.${ext}` : "");
  }
  if (/^message\/rfc822$/i.test(a.contentType) && !/\.(eml|msg)$/i.test(n)) n += ".eml";
  return n;
}

/** Nom de fichier libre parmi `taken` : `nom.ext`, `nom (2).ext`… (fonction pure, testée) */
export function uniqueName(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  const m = /^(.*?)(\.[^.]*)?$/.exec(name);
  const stem = m?.[1] ?? name;
  const ext = m?.[2] ?? "";
  for (let i = 2; ; i++) {
    const c = `${stem} (${i})${ext}`;
    if (!taken.has(c.toLowerCase())) return c;
  }
}

export interface Address {
  name: string;
  email: string;
}

/** Nom affiché d'une adresse : fiche de 40 Personnes, sinon le nom, sinon l'adresse (Get-DisplayName). (fonction pure, testée) */
export function displayName(a: Address, emailToPerson: Map<string, string>): string {
  const e = (a.email ?? "").toLowerCase();
  return emailToPerson.get(e) ?? (a.name || e);
}

// ------------------------------------------------------------------ IMAP

function addresses(v: unknown): Address[] {
  const out: Address[] = [];
  for (const group of Array.isArray(v) ? v : v ? [v] : []) {
    for (const a of (group as { value?: { name?: string; address?: string; group?: unknown[] }[] }).value ?? []) {
      if (a.address) out.push({ name: a.name ?? "", email: a.address });
    }
  }
  return out;
}

/** Lit le dossier IMAP, écrit les fichiers dans « 00 A classer » et renvoie les courriels (comme le script Outlook). */
export async function fetchImapMails(plugin: AlexPlugin, ctx: ImportContext, knownIds: string[]): Promise<ImportResult> {
  const s = plugin.settings;
  if (!mailboxPath(s.importFolder).length) return { status: "error", message: "dossier à importer non renseigné dans les réglages." };
  const { simpleParser } = await import("mailparser");
  const { convert } = await import("html-to-text");
  const toText = (html: string) => convert(html, { wordwrap: false, selectors: [{ selector: "img", format: "skip" }] });

  let client: Awaited<ReturnType<typeof imapConnect>>;
  let createdFolders: string[] = [];
  try {
    client = await imapConnect(s, (m) => void plugin.log("warn", "import imap", m));
  } catch (e) {
    return { status: "error", message: (e as Error).message };
  }
  try {
    // dossiers manquants (à importer, importés, à envoyer) créés avant l'import
    createdFolders = (await imapEnsureFolders(client, wantedMailFolders(s))).map((f) => f.join("/"));
  } catch (e) {
    await client.logout().catch(() => undefined);
    return { status: "error", message: `création des dossiers impossible (${imapError(e)}).` };
  }

  const src = mailboxPath(s.importFolder);
  const done = [...src, ...mailboxPath(s.importDoneSubfolder)];
  const known = new Set(knownIds);
  const mine = new Set([s.mailUser.trim().toLowerCase()].filter((x) => x.includes("@")));
  const imported: ImportedMail[] = [];
  const errors: string[] = [];
  let duplicates = 0;
  const moveToDone = async (uid: number) => {
    await client.messageMove(String(uid), done, { uid: true });
  };

  let lock;
  try {
    lock = await client.getMailboxLock(src);
  } catch (e) {
    await client.logout().catch(() => undefined);
    return { status: "error", message: `dossier IMAP « ${s.importFolder} » introuvable (${imapError(e)}).` };
  }
  try {
    const box = client.mailbox;
    const count = box && typeof box === "object" ? box.exists : 0;
    // 1. liste légère (uid + Message-ID) ; 2. téléchargement un par un (pas d'autre commande pendant un fetch)
    const list = count ? await client.fetchAll("1:*", { uid: true, envelope: true }) : [];
    for (const item of list) {
      const id = item.envelope?.messageId || `imap:${box && typeof box === "object" ? box.uidValidity : ""}:${item.uid}`;
      try {
        if (known.has(id)) {
          duplicates++;
          await moveToDone(item.uid);
          continue;
        }
        const msg = await client.fetchOne(String(item.uid), { uid: true, source: true, internalDate: true }, { uid: true });
        if (!msg || !msg.source) throw new Error("message illisible");
        const mail = await writeMail(plugin, ctx, msg.source, id, msg.internalDate, mine, simpleParser, toText);
        imported.push(mail);
        known.add(id);
        await moveToDone(item.uid);
      } catch (e) {
        errors.push(`${item.envelope?.subject ?? `message ${item.uid}`} : ${imapError(e)}`);
      }
    }
  } finally {
    lock.release();
    await client.logout().catch(() => undefined);
  }
  return { status: "ok", folderPath: s.importFolder, imported, duplicates, ignored: 0, errors, createdFolders };
}

type Parser = typeof import("mailparser").simpleParser;

/** Profondeur maximale des messages transférés dont les pièces jointes sont extraites. */
const MAX_NESTING = 3;

type Attachment = Awaited<ReturnType<Parser>>["attachments"][number];

/** Fichiers écrits pour un courriel : pièces jointes (images comprises), échecs (nom : raison). */
interface Written {
  attachments: string[];
  missing: string[];
}

/**
 * Écrit les pièces jointes d'un message (et, pour un message transféré joint, celles qu'il contient, jusqu'à
 * MAX_NESTING niveaux) ; une pièce jointe illisible est notée dans `missing` sans bloquer les autres.
 */
export async function writeAttachments(
  plugin: AlexPlugin,
  dir: string,
  list: Attachment[],
  out: Written,
  taken: Set<string>,
  simpleParser: Parser,
  depth: number
): Promise<void> {
  for (const a of list) {
    const label = a.filename || a.contentType;
    try {
      // archive .zip : ses fichiers écrits à la place (chacun deviendra une pièce au classement) ; original.eml la garde
      const parts = await expandZip(attachmentName(a), new Uint8Array(a.content), (why) => out.missing.push(`${label} : archive gardée telle quelle (${why})`));
      for (const p of parts) {
        const name = uniqueName(cleanName(p.name, 80) || "piece-jointe", taken);
        taken.add(name.toLowerCase());
        await plugin.app.vault.createBinary(normalizePath(`${dir}/${name}`), toArrayBuffer(Buffer.from(p.content)));
        out.attachments.push(name);
      }
      if (/^message\/rfc822$/i.test(a.contentType) && depth < MAX_NESTING) {
        // message transféré joint : ses propres pièces jointes extraites à côté
        const inner = await simpleParser(a.content);
        await writeAttachments(plugin, dir, inner.attachments ?? [], out, taken, simpleParser, depth + 1);
      }
    } catch (e) {
      out.missing.push(`${label} : ${(e as Error).message}`);
    }
  }
}

/**
 * Écrit le dossier d'un courriel (original.eml, pièces jointes) et renvoie sa description.
 * En cas d'échec (dossier, message d'origine), le sous-dossier incomplet est retiré : le courriel reste dans le
 * dossier à importer et sera repris au prochain import, sans doublon « (2) ».
 */
async function writeMail(
  plugin: AlexPlugin,
  ctx: ImportContext,
  source: Buffer,
  messageId: string,
  internalDate: Date | string | undefined,
  mine: Set<string>,
  simpleParser: Parser,
  toText: (html: string) => string
): Promise<ImportedMail> {
  const p = await simpleParser(source);
  const from = addresses(p.from)[0] ?? { name: "", email: "" };
  const me = (a: Address) => mine.has(a.email.toLowerCase());
  const to = addresses(p.to).map((a) => ({ ...a, me: me(a) }));
  const cc = addresses(p.cc).map((a) => ({ ...a, me: me(a) }));
  const outgoing = me(from);
  // date : envoi pour un courriel sortant, réception (date IMAP) pour un entrant
  const received = internalDate ? new Date(internalDate) : undefined;
  const when = (outgoing ? p.date : received) ?? p.date ?? received ?? new Date();
  const date = localStamp(when).slice(0, 10);
  const party = outgoing ? to[0] : from;
  const wanted = mailFolderName(date, party?.email || party?.name || "", p.subject ?? "", outgoing);
  let folder = wanted;
  for (let k = 2; plugin.app.vault.getAbstractFileByPath(normalizePath(`${ctx.inbox}/${folder}`)); k++) folder = `${wanted} (${k})`;
  const dir = normalizePath(`${ctx.inbox}/${folder}`);
  await plugin.app.vault.createFolder(dir);

  const msgName = `${ORIGINAL_MESSAGE}.eml`;
  const out: Written = { attachments: [], missing: [] };
  try {
    await plugin.app.vault.createBinary(`${dir}/${msgName}`, toArrayBuffer(source));
    const taken = new Set([msgName.toLowerCase(), CORRESPONDANCE_FOLDER_NOTE.toLowerCase()]);
    await writeAttachments(plugin, dir, p.attachments ?? [], out, taken, simpleParser, 0);
  } catch (e) {
    const incomplete = plugin.app.vault.getFolderByPath(dir);
    if (incomplete) await plugin.app.vault.delete(incomplete, true).catch(() => undefined); // sous-dossier incomplet retiré
    throw e;
  }
  return {
    messageId,
    folder,
    msg: msgName,
    attachments: out.attachments,
    missing: out.missing,
    subject: p.subject ?? "",
    senderName: from.name,
    senderEmail: from.email,
    to,
    cc,
    when: localStamp(when),
    outgoing,
    body: p.text || (typeof p.html === "string" ? toText(p.html) : ""), // courriel HTML seul : texte reconstitué
  };
}

function toArrayBuffer(b: Buffer): ArrayBuffer {
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

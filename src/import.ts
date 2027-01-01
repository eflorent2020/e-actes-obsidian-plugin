import { Notice, TFile, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { inFolder, listCases, q } from "./agenda";
import { todayISO } from "./dates";
import { absPath } from "./core/paths";
import { Platform } from "obsidian";
import { asList, outlookAvailable, runScript } from "./mail";
import { cleanName, fetchImapMails, uniqueName } from "./imap-import";
import { expandZip, isZipName } from "./zip-extract";
import { mailBackendOf } from "./settings";
import { CORRESPONDANCE_FOLDER_NOTE, toDatetime } from "./schema";
import { CaseCandidate, caseCandidates, emailIndex, matchCase } from "./case-match";
export { linkedName } from "./case-match";
export type { CaseCandidate, CaseMatch, CaseRole } from "./case-match";

export interface ImportedMail {
  messageId: string;
  folder: string;
  msg: string;
  attachments: string[];
  /** Pièces jointes non enregistrées (pièce jointe « cloud » d'Outlook, illisible…) : « nom : raison ». */
  missing?: string[];
  /** Pièces jointes vues par Outlook (script d'import ; absent : IMAP, version antérieure du script). */
  attachmentCount?: number;
  subject: string;
  senderName: string;
  senderEmail: string;
  to: { name: string; email: string; me?: boolean }[];
  cc: { name: string; email: string; me?: boolean }[];
  when: string; // yyyy-MM-ddTHH:mm:ss (local)
  outgoing: boolean;
  body: string;
}

export interface ImportResult {
  status: "ok" | "error" | "outlook_closed";
  message?: string;
  folderPath?: string;
  imported?: ImportedMail[] | ImportedMail;
  duplicates?: number;
  ignored?: number;
  errors?: string[] | string;
  /** Dossiers de la messagerie créés avant l'import (manquants). */
  createdFolders?: string[] | string;
}

/** Rôle d'une personne dans une affaire (fiche liée dans _Dossier.md ou une procédure). */
export interface ImportContext {
  inbox: string;
  emailToPerson: Map<string, string>; // lowercase email -> person note basename
  cases: CaseCandidate[];
  today: string;
  /** Date et heure de l'import (AAAA-MM-JJTHH:mm), propriété `importe_le`. */
  now: string;
}

/** Propriété anti-doublon des courriels importés : en-tête MIME `Message-ID` (RFC 5322), commun à Outlook et IMAP. */
export const MESSAGE_ID_KEY = "message_id";
/** Ancien nom (versions antérieures), encore lu ; renommé au démarrage hors archives (migrateMessageIdKey). */
export const LEGACY_MESSAGE_ID_KEY = "outlook_message_id";

// ------------------------------------------------------------------ pure helpers (tested)

/**
 * Renomme une propriété sans changer sa place (modifie `fm` sur place) ; si la nouvelle existe déjà, elle est gardée
 * et l'ancienne retirée. (fonction pure, testée)
 */
export function renameKeyInPlace(fm: Record<string, unknown>, from: string, to: string): void {
  if (!(from in fm)) return;
  const entries = Object.entries(fm);
  for (const k of Object.keys(fm)) delete fm[k];
  for (const [k, v] of entries) {
    if (k === from) {
      if (!entries.some(([x]) => x === to)) fm[to] = v;
    } else fm[k] = v;
  }
}


/**
 * Destinataire ou expéditeur tel qu'écrit dans la note : lien vers sa fiche de 40 Personnes, sinon l'adresse
 * d'origine (`Nom <adresse>`). Le cabinet (`me`) garde son adresse d'origine : pas de « nous » dans `a` / `cc`
 * d'un courriel importé (on voit ainsi à quelle adresse du cabinet il a été envoyé).
 */
function personRef(p: { name: string; email: string; me?: boolean }, ctx: ImportContext): string {
  if (p.me) return originalAddress(p);
  const person = ctx.emailToPerson.get((p.email ?? "").toLowerCase());
  if (person) return `[[${person}]]`;
  return originalAddress(p);
}

function originalAddress(p: { name: string; email: string }): string {
  if (p.name && p.email && p.name !== p.email) return `${p.name} <${p.email}>`;
  return p.email || p.name || "";
}

/** Dossier suggéré pour un courriel : d'après ses correspondants (adresses) et son objet (case-match.ts). (fonction pure, testée) */
export function suggestCase(mail: ImportedMail, ctx: ImportContext): { folder: string; reason: string } | null {
  const addresses = mail.outgoing ? [...mail.to, ...mail.cc] : [{ name: mail.senderName, email: mail.senderEmail }];
  const where = mail.outgoing ? "destinataire" : "expéditeur";
  const correspondents = addresses.map((a) => ({ name: a.name ?? "", email: (a.email ?? "").toLowerCase(), where }) as const);
  const m = matchCase({ correspondents, subject: mail.subject }, { cases: ctx.cases, emailToPerson: ctx.emailToPerson, personNames: [] })[0];
  return m ? { folder: m.folder, reason: m.reason } : null;
}

function quoteBody(body: string): string {
  const text = body.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return "> (message vide)";
  return text
    .split("\n")
    .map((l) => (l.trim() ? `> ${l.replace(/^(\s*)(#|---|===|\*\*\*)/, "$1\\$2")}` : ">"))
    .join("\n");
}

export function buildImportNote(mail: ImportedMail, ctx: ImportContext): string {
  const date = mail.when.slice(0, 10);
  const time = mail.when.slice(11, 16);
  const dir = `${ctx.inbox}/${mail.folder}`;
  const link = (name: string) => q(`[[${dir}/${name}|${name}]]`);
  const list = (items: string[]) => (items.length ? "\n" + items.map((x) => `  - ${x}`).join("\n") : " []");
  const sugg = suggestCase(mail, ctx);
  const from = personRef({ name: mail.senderName, email: mail.senderEmail }, ctx);
  const to = mail.to.map((p) => q(personRef(p, ctx)));
  const cc = mail.cc.map((p) => q(personRef(p, ctx)));
  const d = `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;

  const fm = [
    "---",
    "type: correspondance",
    "dossier:",
    "support: email",
    `sens: ${mail.outgoing ? "sortant" : "entrant"}`,
    // date et heure (propriétés datetime) : réception pour un courriel reçu, envoi pour un courriel envoyé
    `date_reception: ${mail.outgoing ? "" : mail.when.slice(0, 16)}`,
    `date_envoi: ${mail.outgoing ? mail.when.slice(0, 16) : ""}`,
  ];
  if (mail.outgoing) fm.push("envoye: true");
  fm.push(
    `de: ${mail.outgoing ? "nous" : q(from)}`,
    `a:${list(to)}`,
    `cc:${list(cc)}`,
    `objet: ${q(mail.subject || "(sans objet)")}`,
    `pieces_jointes:${list(mail.attachments.map(link))}`,
    `copie_msg: ${link(mail.msg)}`,
    `dossier_suggere: ${sugg ? q(`[[${sugg.folder}/_Dossier|${sugg.folder.split(" ")[0]}]]`) : ""}`,
    `raison_suggestion: ${sugg ? q(sugg.reason) : ""}`,
    `${MESSAGE_ID_KEY}: ${q(mail.messageId)}`,
    `importe_le: ${ctx.now}`,
    "---",
    "",
    `# ${mail.subject || "(sans objet)"}`,
    "",
    mail.outgoing
      ? `**Envoyé le :** ${d} à ${time} · **À :** ${mail.to.map((p) => personRef(p, ctx)).join(", ")}`
      : `**Reçu le :** ${d} à ${time} · **De :** ${from}`,
    ""
  );
  if (sugg) fm.push(`> [!tip] Dossier suggéré : [[${sugg.folder}/_Dossier|${sugg.folder}]] (${sugg.reason})`, "");
  // en tête, hors de « ## Pièces jointes » (réécrite au classement) : l'avertissement reste après le classement
  const missing = mail.missing ?? [];
  if (missing.length)
    fm.push(
      "> [!warning] Pièces jointes non enregistrées",
      "> Elles restent dans le message d'origine (et dans la messagerie) :",
      ...missing.map((m) => `> - ${m}`),
      ""
    );

  // ordre : message d'origine en tête, pièces jointes en bas (section réécrite au classement)
  fm.push("## Message d'origine", "", quoteBody(mail.body), "");
  fm.push("## Pièces jointes", mail.attachments.length ? mail.attachments.map((a) => `- [[${dir}/${a}|${a}]]`).join("\n") : "Aucune.", "");
  return fm.join("\n");
}

// ------------------------------------------------------------------ Obsidian side

function buildContext(plugin: AlexPlugin): ImportContext {
  const { settings } = plugin;
  const emailToPerson = emailIndex(plugin);
  return { inbox: normalizePath(settings.inboxFolder), emailToPerson, cases: caseCandidates(plugin), today: todayISO(), now: toDatetime(new Date()) };
}

/** Message-ID des courriels déjà importés (archives comprises ; ancienne propriété encore lue). */
function knownMessageIds(plugin: AlexPlugin): string[] {
  const ids: string[] = [];
  for (const f of plugin.app.vault.getMarkdownFiles()) {
    const fm = plugin.app.metadataCache.getFileCache(f)?.frontmatter;
    for (const k of [MESSAGE_ID_KEY, LEGACY_MESSAGE_ID_KEY]) if (fm?.[k]) ids.push(String(fm[k]));
  }
  return ids;
}

/**
 * Notes importées par une version antérieure : `outlook_message_id` → `message_id`, à la même place dans les
 * propriétés. Au démarrage ; jamais dans les archives (règle 2 de AGENTS.md : l'ancienne propriété y reste, elle est
 * encore lue pour l'anti-doublon). Renvoie le nombre de notes modifiées.
 */
export async function migrateMessageIdKey(plugin: AlexPlugin): Promise<number> {
  const { app, settings } = plugin;
  let n = 0;
  for (const f of app.vault.getMarkdownFiles()) {
    if (inFolder(f.path, settings.archivesFolder) || inFolder(f.path, settings.sandboxFolder)) continue;
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (!fm || !(LEGACY_MESSAGE_ID_KEY in fm)) continue;
    await app.fileManager.processFrontMatter(f, (front: Record<string, unknown>) => renameKeyInPlace(front, LEGACY_MESSAGE_ID_KEY, MESSAGE_ID_KEY));
    n++;
  }
  if (n) await plugin.log("info", "migration", `${n} note(s) : ${LEGACY_MESSAGE_ID_KEY} → ${MESSAGE_ID_KEY}`);
  return n;
}

let running = false;

/**
 * Liste depuis le JSON du script PowerShell : ConvertTo-Json écrit un tableau d'un seul élément comme cet élément,
 * et un tableau vide comme rien. (fonction pure, testée)
 */
export function toArray<T>(v: T | T[] | null | undefined): T[] {
  return v === null || v === undefined || (v as unknown) === "" ? [] : Array.isArray(v) ? v : [v];
}

/** Courriel tel que renvoyé par le script, listes rétablies (pièces jointes, destinataires). (fonction pure, testée) */
/** Code renvoyé par le script d'import pour un courriel S/MIME (script en ASCII), et son message. */
export const SMIME_MISSING = "courriel chiffré ou signé (S/MIME) : Outlook ne donne pas accès à ses pièces jointes par programme, les ouvrir dans Outlook";

export function normalizeMail(m: ImportedMail): ImportedMail {
  const attachments = toArray(m.attachments);
  const missing = toArray(m.missing).map((x) => (x === "smime" ? SMIME_MISSING : x));
  return { ...m, attachments, missing: [...missing, ...unexplainedMissing(m.attachmentCount, attachments, missing)], to: toArray(m.to), cc: toArray(m.cc) };
}

/**
 * Outlook voit des pièces jointes, le script n'en a enregistré aucune et n'a rien signalé : écart rendu visible dans la
 * note (encadré « Pièces jointes non enregistrées ») plutôt qu'un silence. (fonction pure, testée)
 */
export function unexplainedMissing(seen: number | undefined, saved: string[], missing: string[]): string[] {
  if (!seen || saved.length || missing.length) return [];
  return [`${seen} pièce(s) jointe(s) vue(s) par Outlook, aucune enregistrée : les ouvrir dans Outlook (message d'origine), et signaler ce courriel`];
}

/** Ligne du journal sur les pièces jointes d'un courriel importé ; null s'il n'y a rien à dire. (fonction pure, testée) */
export function attachmentLogLine(m: ImportedMail): string | null {
  const missing = m.missing ?? [];
  if (!m.attachmentCount && !missing.length) return null;
  const seen = m.attachmentCount === undefined ? "" : `${m.attachmentCount} vue(s) par Outlook, `;
  return `« ${m.folder} » : pièces jointes ${seen}${m.attachments.length} enregistrée(s)${missing.length ? `, ${missing.length} non enregistrée(s) (${missing.join(" ; ")})` : ""}`;
}

/** Résumé de l'import (morceaux de la notice et du journal). (fonction pure, testée) */
export function importSummary(r: { created: number; suggested: number; duplicates: number; ignored: number; errors: number; inbox: string; importFolder: string; source?: string }): string[] {
  const source = r.source ?? "Outlook";
  const parts = [`${r.created} courriel(s) importé(s) dans ${r.inbox}`];
  if (r.suggested) parts.push(`${r.suggested} avec un dossier suggéré`);
  if (r.duplicates) parts.push(`${r.duplicates} déjà importé(s), ignoré(s)`);
  if (r.ignored) parts.push(`${r.ignored} élément(s) qui ne sont pas des courriels, laissé(s) dans ${source}`);
  if (!r.created && !r.duplicates && !r.ignored && !r.errors) parts[0] = `Le dossier ${source} « ${r.importFolder} » est vide`;
  return parts;
}

/** Écrit une note par courriel dans « À classer » ; renvoie les notes créées et le nombre de dossiers suggérés. */
/**
 * Import Outlook : archives .zip jointes (écrites par le script) remplacées par les fichiers qu'elles contiennent,
 * comme à l'import IMAP (src/zip-extract.ts) ; le .msg d'origine garde l'archive. Archive illisible : gardée, notée.
 * Dossier écrit hors d'Obsidian, pas encore indexé : lecture et écriture par l'adapter.
 */
export async function expandOutlookZips(plugin: AlexPlugin, ctx: ImportContext, m: ImportedMail): Promise<ImportedMail> {
  if (!m.attachments.some(isZipName)) return m;
  const fs = plugin.app.vault.adapter;
  const dir = normalizePath(`${ctx.inbox}/${m.folder}`);
  const taken = new Set([m.msg, CORRESPONDANCE_FOLDER_NOTE, ...m.attachments].map((n) => n.toLowerCase()));
  const attachments: string[] = [];
  const missing = [...(m.missing ?? [])];
  for (const a of m.attachments) {
    if (!isZipName(a)) {
      attachments.push(a);
      continue;
    }
    try {
      const parts = await expandZip(a, new Uint8Array(await fs.readBinary(`${dir}/${a}`)), (why) => missing.push(`${a} : archive gardée telle quelle (${why})`));
      if (parts.length === 1 && parts[0].name === a) {
        attachments.push(a);
        continue;
      }
      for (const p of parts) {
        const name = uniqueName(cleanName(p.name, 80) || "piece-jointe", taken);
        taken.add(name.toLowerCase());
        await fs.writeBinary(`${dir}/${name}`, p.content.buffer.slice(p.content.byteOffset, p.content.byteOffset + p.content.byteLength) as ArrayBuffer);
        attachments.push(name);
      }
      await fs.remove(`${dir}/${a}`);
    } catch (e) {
      attachments.push(a);
      missing.push(`${a} : décompression impossible (${(e as Error).message})`);
    }
  }
  return { ...m, attachments, missing };
}

async function writeImportedMails(plugin: AlexPlugin, ctx: ImportContext, mails: ImportedMail[], errors: string[]): Promise<{ created: string[]; suggested: number }> {
  const created: string[] = [];
  let suggested = 0;
  for (const raw of mails) {
    const m = await expandOutlookZips(plugin, ctx, normalizeMail(raw));
    if (suggestCase(m, ctx)) suggested++;
    const path = normalizePath(`${ctx.inbox}/${m.folder}/${CORRESPONDANCE_FOLDER_NOTE}`);
    try {
      const vault = plugin.app.vault;
      const parent = path.slice(0, path.lastIndexOf("/"));
      // dossier créé par l'import IMAP (Vault) : API Vault ; dossier écrit par le script Outlook, hors d'Obsidian et pas
      // encore indexé : l'adapter est le seul moyen d'y écrire tout de suite
      if (vault.getFolderByPath(parent) && !vault.getAbstractFileByPath(path)) await vault.create(path, buildImportNote(m, ctx));
      else await vault.adapter.write(path, buildImportNote(m, ctx));
      created.push(path);
      const line = attachmentLogLine(m);
      if (line) await plugin.log(m.missing?.length ? "warn" : "info", "import", line);
    } catch (e) {
      errors.push(`${m.subject} : ${(e as Error).message}`);
    }
  }
  return { created, suggested };
}

/** Notice de fin d'import (clic : ouvre le premier courriel importé), journal, notice d'erreurs. */
async function reportImport(plugin: AlexPlugin, source: string, parts: string[], created: string[], errors: string[]): Promise<void> {
  const app = plugin.app;
  const n = new Notice(`✉ Import ${source} : ${parts.join(" · ")}.${created.length ? " Clique pour ouvrir le premier courriel." : ""}`, 15000);
  if (created.length) {
    n.messageEl.addClass("lcm-notice");
    n.messageEl.onclick = () => {
      // ouvre le premier courriel importé (dans « À classer ») ; le classer depuis son clic droit
      const first = app.vault.getAbstractFileByPath(normalizePath(created[0]));
      if (first instanceof TFile) void app.workspace.getLeaf(false).openFile(first);
    };
  }
  await plugin.log(errors.length ? "warn" : "info", `import ${source.toLowerCase()}`, `${parts.join(" · ")}${errors.length ? ` | erreurs : ${errors.join(" ; ")}` : ""}`);
  if (errors.length) new Notice(`Import ${source}, ${errors.length} erreur(s) :\n• ${errors.join("\n• ")}`, 0);
}

/** Lance le script Outlook d'import (courriels du dossier de messagerie `importFolder` copiés dans « À classer »). */
async function runImportScript(plugin: AlexPlugin, ctx: ImportContext): Promise<ImportResult> {
  const emailNames: Record<string, string> = {};
  ctx.emailToPerson.forEach((name, email) => (emailNames[email] = name));
  return runScript<ImportResult>(plugin, "import", {
    folderName: plugin.settings.importFolder,
    doneSubfolder: plugin.settings.importDoneSubfolder,
    destRoot: absPath(plugin.app, ctx.inbox),
    knownIds: knownMessageIds(plugin),
    emailNames,
  });
}

/** Import possible avec la messagerie choisie : Outlook local (Windows) ou IMAP (application de bureau). */
export function mailImportAvailable(plugin: AlexPlugin): boolean {
  return mailBackendOf(plugin.settings) === "imap" ? Platform.isDesktopApp : outlookAvailable();
}

/** Importe dans « 00 A classer » les courriels du dossier `importFolder` de la messagerie choisie (Outlook ou IMAP). */
export async function importMails(plugin: AlexPlugin): Promise<void> {
  const settings = plugin.settings;
  const imap = mailBackendOf(settings) === "imap";
  const source = imap ? "IMAP" : "Outlook";
  if (imap && !Platform.isDesktopApp) return void new Notice("L'import IMAP n'est disponible que dans l'application de bureau.");
  if (!imap && !outlookAvailable()) return void new Notice("L'import Outlook n'est disponible que sur Windows (Outlook classique).");
  if (running) return void new Notice(`Un import ${source} est déjà en cours.`);
  running = true;
  const working = new Notice(`Import du dossier ${source} « ${settings.importFolder} » en cours…`, 0);
  try {
    const ctx = buildContext(plugin);
    const res = imap ? await fetchImapMails(plugin, ctx, knownMessageIds(plugin)) : await runImportScript(plugin, ctx);
    working.hide();
    if (res.status === "outlook_closed") return void new Notice("Ouvre Outlook avant de lancer l'import.");
    if (res.status === "error") {
      await plugin.log("error", `import ${source.toLowerCase()}`, res.message ?? "erreur inconnue");
      return void new Notice(`Import ${source} : ${res.message ?? "erreur inconnue"}`, 12000);
    }
    const errors = toArray(res.errors);
    const createdFolders = toArray(res.createdFolders);
    if (createdFolders.length) new Notice(`📁 Dossiers créés dans ${source} : ${createdFolders.map((c) => `« ${c} »`).join(", ")}`, 8000);
    const { created, suggested } = await writeImportedMails(plugin, ctx, toArray(res.imported), errors);
    const parts = importSummary({
      created: created.length,
      suggested,
      duplicates: res.duplicates ?? 0,
      ignored: res.ignored ?? 0,
      errors: errors.length,
      inbox: ctx.inbox,
      importFolder: settings.importFolder,
      source,
    });
    await reportImport(plugin, source, parts, created, errors);
  } finally {
    working.hide();
    running = false;
  }
}

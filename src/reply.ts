import { App, Notice, TFile, TFolder } from "obsidian";
import type EActesPlugin from "./main";
import { caseOfPath } from "./agenda";
import { NewMailModal, ReplyDraft, isFolderNote, splitAddresses } from "./mail";
import { MESSAGE_ID_KEY } from "./import";
import { CORRESPONDANCE_FOLDER_NOTE } from "./schema";

/**
 * « Répondre » / « Répondre à tous » sur un courriel d'un dossier (Correspondance/<courriel>/_Correspondance.md),
 * comme dans une messagerie : la fenêtre « Nouveau courriel sortant » s'ouvre pré-remplie
 *   - À : l'expéditeur (courriel reçu) ou les destinataires (courriel envoyé : relance) ;
 *   - Cc (répondre à tous) : les autres destinataires, sans le cabinet ;
 *   - Objet : « RE: <objet> » ;
 *   - Message : formule, puis le message d'origine cité (« Le …, X a écrit : » + lignes « > ») ;
 *   - lien `en_reponse_a` vers la note d'origine ; acte et procédure repris. En SMTP, les en-têtes In-Reply-To /
 *     References (Message-ID d'origine) rattachent la réponse au fil de discussion (src/smtp.ts).
 */

const asList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v === null || v === undefined || v === "" ? [] : [v]).map((x) => String(x).trim()).filter(Boolean);

/** Objet de la réponse : « RE: » ajouté une seule fois (RE/TR/FW/AW existants : gardés tels quels). (fonction pure, testée) */
export function replySubject(objet: string): string {
  const s = objet.trim();
  if (!s || s === "(sans objet)") return "RE: ";
  return /^(re|ré|aw)\s*:/i.test(s) ? s : `RE: ${s}`;
}

/**
 * Destinataire d'une propriété de correspondance → valeur du champ « À » / « Cc » de la fenêtre : `[[Fiche]]` pour
 * un lien, l'adresse pour « Nom <adresse> » ou une adresse ; null pour `nous` ou un texte sans adresse.
 * (fonction pure, testée)
 */
export function recipientOf(v: string): string | null {
  const link = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(v.trim());
  if (link) return `[[${link[1].trim().split("/").pop()?.replace(/\.md$/, "")}]]`;
  return splitAddresses(v).valid[0] ?? null;
}

/**
 * Destinataires de la réponse. Courriel reçu : À = expéditeur ; tous : Cc = destinataires d'origine (À + Cc).
 * Courriel envoyé (relance) : À = ses destinataires ; tous : Cc = son Cc. Le cabinet (`nous`, ses adresses) et les
 * doublons sont retirés. (fonction pure, testée)
 */
export function replyRecipients(fm: Record<string, unknown>, own: string[], all: boolean): { to: string[]; cc: string[] } {
  const mine = new Set(own.map((a) => a.toLowerCase()));
  const seen = new Set<string>();
  const pick = (values: string[]): string[] => {
    const out: string[] = [];
    for (const v of values) {
      const r = recipientOf(v);
      const key = r?.toLowerCase() ?? "";
      if (!r || mine.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push(r);
    }
    return out;
  };
  const outgoing = fm.sens === "sortant";
  const to = pick(outgoing ? asList(fm.a) : asList(fm.de));
  const cc = all ? pick(outgoing ? asList(fm.cc) : [...asList(fm.a), ...asList(fm.cc)]) : [];
  return { to, cc };
}

/** Lignes d'une section `## <titre>` du corps (jusqu'au titre #/## suivant), sans lignes vides en bord. */
function section(content: string, title: RegExp): string | null {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => /^#{1,2}\s+/.test(l) && title.test(l.replace(/^#{1,2}\s+/, "").trim()));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++)
    if (/^#{1,2}\s+/.test(lines[i])) {
      end = i;
      break;
    }
  return lines.slice(start + 1, end).join("\n").trim();
}

/**
 * Message d'origine cité pour la réponse : la section « ## Message d'origine » (courriel importé, déjà en « > »),
 * sinon « ## Message » (courriel créé ici), mise en « > ». Précédé de « Le <date>, <qui> a écrit : ».
 * (fonction pure, testée)
 */
export function quotedOriginal(content: string, header: string): string {
  const imported = section(content, /^message d'origine$/i);
  const own = imported === null ? section(content, /^message\s*:?$/i) : null;
  const text = imported ?? (own ? own.split("\n").map((l) => (l.trim() ? `> ${l}` : ">")).join("\n") : "");
  return text ? `${header}\n\n${text}` : "";
}

/** Date de la citation : « 27/11/2026 à 09:41 » d'après `date_reception` / `date_envoi` (AAAA-MM-JJTHH:mm). (fonction pure, testée) */
export function quoteDate(v: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(String(v ?? ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` à ${m[4]}` : ""}` : "";
}

/** Note de courriel à laquelle on peut répondre : clic sur la note ou sur son dossier, dans Correspondance/ d'un dossier. */
export function replyTarget(plugin: EActesPlugin, file: TFile | TFolder | null): TFile | null {
  const { app } = plugin;
  const note = file instanceof TFolder ? app.vault.getAbstractFileByPath(`${file.path}/${CORRESPONDANCE_FOLDER_NOTE}`) : file;
  if (!(note instanceof TFile) || !isFolderNote(note) || !caseOfPath(note.path, plugin.settings)) return null;
  const fm = app.metadataCache.getFileCache(note)?.frontmatter;
  if (!fm || fm.type !== "correspondance" || fm.support !== "email") return null;
  // un courriel sortant pas encore envoyé n'appelle pas de réponse
  if (fm.sens === "sortant" && !(fm.envoye === true || String(fm.envoye) === "true")) return null;
  return fm.sens === "entrant" || fm.sens === "sortant" ? note : null;
}

/** Adresses du cabinet (réglages Expéditeur et Identifiant) : jamais en destinataire d'une réponse. */
function ownAddresses(plugin: EActesPlugin): string[] {
  const { mailFrom, mailUser } = plugin.settings;
  return splitAddresses(`${mailFrom ?? ""}, ${mailUser ?? ""}`).valid;
}

/** Brouillon de réponse lu dans la note d'origine. */
export async function replyDraft(plugin: EActesPlugin, note: TFile, all: boolean): Promise<ReplyDraft> {
  const app: App = plugin.app;
  const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  const { to, cc } = replyRecipients(fm, ownAddresses(plugin), all);
  const outgoing = fm.sens === "sortant";
  const who = outgoing ? "nous" : String(fm.de ?? "").replace(/^\[\[(?:[^\]|]*\|)?([^\]]*)\]\]$/, "$1").trim() || "l'expéditeur";
  const when = quoteDate(outgoing ? fm.date_envoi : fm.date_reception);
  const header = outgoing ? `Le ${when || "…"}, nous avons écrit :` : `Le ${when || "…"}, ${who} a écrit :`;
  const acte = String(fm.acte ?? "").trim();
  const acteDest = acte ? app.metadataCache.getFirstLinkpathDest(/^\[\[([^\]|#]+)/.exec(acte)?.[1] ?? acte, note.path) : null;
  return {
    source: note,
    to,
    cc,
    objet: replySubject(String(fm.objet ?? "")),
    quote: quotedOriginal(await app.vault.read(note), header),
    acte: acteDest?.path ?? null,
    procedure: String(fm.procedure ?? "").trim(),
    inReplyTo: String(fm[MESSAGE_ID_KEY] ?? "").trim(),
  };
}

/** Ouvre la fenêtre de réponse. */
export async function openReply(plugin: EActesPlugin, note: TFile, all: boolean): Promise<void> {
  const caseFolder = caseOfPath(note.path, plugin.settings);
  if (!caseFolder) return void new Notice("Ce courriel n'est pas rangé dans un dossier.");
  const draft = await replyDraft(plugin, note, all);
  if (!draft.to.length) new Notice("Aucune adresse de réponse trouvée dans la note : choisis le destinataire.", 6000);
  new NewMailModal(plugin, caseFolder, "email", draft).open();
}

import type { ImapFlow } from "imapflow";
import { LcmSettings, mailSecurityOf } from "./settings";

/**
 * Connexion IMAP commune (import, dossiers de la messagerie). imapflow est chargé à la demande (Node seulement,
 * pas sur mobile).
 */

// ------------------------------------------------------------------ pure helpers (tested)

/** Chemin d'un dossier saisi dans les réglages (« INBOX/EXPORT ») → segments (séparateur du serveur appliqué par imapflow). (fonction pure, testée) */
export function mailboxPath(folder: string): string[] {
  return (folder ?? "").split("/").map((x) => x.trim()).filter(Boolean);
}

/** Options de connexion d'imapflow selon la sécurité choisie. (fonction pure, testée) */
export function imapConnection(s: Pick<LcmSettings, "imapHost" | "imapPort" | "imapSecurity" | "mailUser" | "mailPassword">) {
  const sec = mailSecurityOf(s.imapSecurity);
  return {
    host: s.imapHost.trim(),
    port: s.imapPort,
    secure: sec === "tls",
    doSTARTTLS: sec === "starttls" ? true : sec === "none" ? false : undefined,
    auth: { user: s.mailUser, pass: s.mailPassword },
    logger: false as const,
    connectionTimeout: 30000,
  };
}

/** Réglages de connexion incomplets : message à afficher, sinon null. (fonction pure, testée) */
export function imapSettingsProblem(s: Pick<LcmSettings, "imapHost" | "mailUser">): string | null {
  if (!s.imapHost.trim()) return "serveur IMAP non renseigné dans les réglages.";
  if (!s.mailUser.trim()) return "identifiant non renseigné dans les réglages.";
  return null;
}

/** Message d'erreur lisible (authentification, connexion). */
export function imapError(e: unknown): string {
  const err = e as { authenticationFailed?: boolean; code?: string; message?: string; responseText?: string };
  if (err.authenticationFailed) return "identifiant ou mot de passe refusé par le serveur IMAP.";
  if (err.code === "ENOTFOUND") return "serveur IMAP introuvable (vérifier son nom).";
  if (err.code === "ECONNREFUSED" || err.code === "ETIMEDOUT") return "connexion au serveur IMAP impossible (vérifier le port et la sécurité).";
  return err.responseText || err.message || String(e);
}

export interface MailboxEntry {
  path: string;
  delimiter: string;
}

/**
 * Le dossier `segments` existe-t-il parmi `list` (réponse de LIST) ? Comparaison segment par segment, avec ou sans le
 * préfixe d'espace de noms (« INBOX. » chez certains serveurs), sans tenir compte de la casse pour INBOX. (fonction pure, testée)
 */
export function mailboxExists(list: MailboxEntry[], segments: string[], nsPrefix = ""): boolean {
  const key = (parts: string[]) => parts.map((p, i) => (i === 0 && /^inbox$/i.test(p) ? "INBOX" : p)).join("\u0000");
  const want = key(segments);
  for (const e of list) {
    const parts = e.delimiter ? e.path.split(e.delimiter) : [e.path];
    if (key(parts) === want) return true;
    const prefix = nsPrefix && e.delimiter ? nsPrefix.split(e.delimiter).filter(Boolean) : [];
    if (prefix.length && key(parts) === key([...prefix, ...segments])) return true;
  }
  return false;
}

// ------------------------------------------------------------------ connexion

/** Ouvre une connexion (erreur lisible levée si elle échoue). À fermer avec `client.logout()`. */
export async function imapConnect(s: LcmSettings, onError: (msg: string) => void): Promise<ImapFlow> {
  const problem = imapSettingsProblem(s);
  if (problem) throw new Error(problem);
  const { ImapFlow } = await import("imapflow");
  const client = new ImapFlow(imapConnection(s));
  client.on("error", (e: unknown) => onError(imapError(e)));
  try {
    await client.connect();
  } catch (e) {
    throw new Error(imapError(e));
  }
  return client;
}

/** Crée les dossiers manquants parmi `folders` (une seule commande LIST) ; renvoie ceux qui ont été créés. */
export async function imapEnsureFolders(client: ImapFlow, folders: string[][]): Promise<string[][]> {
  const list = await client.list();
  const ns = (client as unknown as { namespace?: { prefix?: string } }).namespace?.prefix ?? "";
  const created: string[][] = [];
  for (const f of folders) {
    if (!f.length || mailboxExists(list, f, ns)) continue;
    const r = await client.mailboxCreate(f);
    if (r.created !== false) created.push(f);
    list.push({ path: r.path, delimiter: list[0]?.delimiter ?? "/" } as (typeof list)[number]);
  }
  return created;
}

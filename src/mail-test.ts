import type { LcmSettings } from "./settings";
import { imapConnect } from "./imap";
import { smtpConnection, smtpError } from "./smtp";

/**
 * Test de la messagerie IMAP / SMTP (assistant de configuration) : connexion et identifiants vérifiés sur les deux
 * serveurs, sans rien envoyer ni lire. imapflow et nodemailer sont chargés à la demande (application de bureau).
 */

export type MailTestSettings = Pick<
  LcmSettings,
  "imapHost" | "imapPort" | "imapSecurity" | "smtpHost" | "smtpPort" | "smtpSecurity" | "mailUser" | "mailPassword"
>;

/** Résultat par serveur : null si la connexion a réussi, sinon le problème. */
export interface MailTestResult {
  imap: string | null;
  smtp: string | null;
}

/** Les deux lignes à afficher. (fonction pure, testée) */
export function mailTestLines(r: MailTestResult): { ok: boolean; text: string }[] {
  return [
    { ok: !r.imap, text: r.imap ? `Réception (IMAP) : ${r.imap}` : "Réception (IMAP) : connexion réussie." },
    { ok: !r.smtp, text: r.smtp ? `Envoi (SMTP) : ${r.smtp}` : "Envoi (SMTP) : connexion réussie." },
  ];
}

async function testImap(s: MailTestSettings): Promise<string | null> {
  try {
    const client = await imapConnect(s as LcmSettings, () => undefined);
    await client.logout().catch(() => undefined);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

async function testSmtp(s: MailTestSettings): Promise<string | null> {
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport(smtpConnection(s));
  try {
    await transport.verify();
    return null;
  } catch (e) {
    return smtpError(e);
  } finally {
    transport.close();
  }
}

/** Les deux serveurs, en parallèle. */
export async function testMail(s: MailTestSettings): Promise<MailTestResult> {
  const [imap, smtp] = await Promise.all([testImap(s), testSmtp(s)]);
  return { imap, smtp };
}

import { App, Modal, Notice, Platform, Setting, TFile, normalizePath, sanitizeHTMLToDom } from "obsidian";
import type EActesPlugin from "./main";
import { LcmSettings, mailBackendOf, mailSecurityOf } from "./settings";
import { attachmentLinks, collectOutgoing, formatSize, OutgoingErrorsModal, confirmModal, isEmail, isOutgoingEmail, isSent, localOutlookEnabled, markdownToHtml, markSent, OutgoingMail, sentCopyDir } from "./mail";
import { openSettingsTab } from "./core/obsidian-internals";
import { localStamp } from "./imap-import";
import { MESSAGE_ID_KEY } from "./import";
import { ORIGINAL_MESSAGE } from "./schema";
import { attachmentCard } from "./ui/attachments-preview";
import { imapConnect, imapEnsureFolders, imapError, mailboxPath } from "./imap";

/**
 * Envoi d'un courriel sortant par SMTP (messagerie « IMAP / SMTP »). L'utilisateur voit l'aperçu du message final et
 * clique lui-même sur Envoyer ; le message tel qu'envoyé est enregistré dans `original.eml` (dossier de la
 * correspondance) et la note est marquée envoyée. nodemailer est chargé à la demande (Node seulement, pas sur mobile).
 */

// ------------------------------------------------------------------ pure helpers (tested)

/** Adresse d'expédition : réglage « Adresse d'expédition », sinon l'identifiant s'il est une adresse ; null si aucune. (fonction pure, testée) */
export function senderOf(s: Pick<LcmSettings, "mailFrom" | "mailUser">): string | null {
  const from = (s.mailFrom ?? "").trim();
  if (from) return isEmail(addressOf(from)) ? from : null;
  const user = (s.mailUser ?? "").trim();
  return isEmail(user) ? user : null;
}

/** Adresse seule de « Nom <adresse> » (ou l'adresse telle quelle). (fonction pure, testée) */
export function addressOf(v: string): string {
  const m = /<([^<>]+)>\s*$/.exec(v);
  return (m ? m[1] : v).trim();
}

/** Message-ID unique sur le domaine de l'expéditeur : « <horodatage.aléa@domaine> ». (fonction pure, testée) */
export function newMessageId(sender: string, now = Date.now(), rand = Math.random()): string {
  const domain = addressOf(sender).split("@")[1] || "localhost";
  return `<${now.toString(36)}.${rand.toString(36).slice(2, 12)}@${domain}>`;
}

/** Texte de la note de signature : sans propriétés ni commentaires Obsidian (%% … %%) ; vide = pas de signature. (fonction pure, testée) */
export function signatureText(note: string): string {
  return note
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "")
    .replace(/%%[\s\S]*?%%/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
}

/** Message suivi de la signature (paragraphe à part), ou le message seul. (fonction pure, testée) */
export function withSignature(message: string, signature: string): string {
  return signature ? `${message.trimEnd()}\n\n${signature}` : message;
}

/** Options de connexion de nodemailer selon la sécurité choisie. (fonction pure, testée) */
export function smtpConnection(s: Pick<LcmSettings, "smtpHost" | "smtpPort" | "smtpSecurity" | "mailUser" | "mailPassword">) {
  const sec = mailSecurityOf(s.smtpSecurity);
  return {
    host: s.smtpHost.trim(),
    port: s.smtpPort,
    secure: sec === "tls",
    requireTLS: sec === "starttls",
    ignoreTLS: sec === "none",
    auth: s.mailUser.trim() ? { user: s.mailUser.trim(), pass: s.mailPassword } : undefined,
    connectionTimeout: 30000,
    greetingTimeout: 30000,
    socketTimeout: 120000,
  };
}

/** Réglages d'envoi incomplets : message à afficher, sinon null. (fonction pure, testée) */
export function smtpSettingsProblem(s: Pick<LcmSettings, "smtpHost" | "mailFrom" | "mailUser">): string | null {
  if (!s.smtpHost.trim()) return "serveur SMTP non renseigné dans les réglages.";
  if (!senderOf(s)) return "adresse d'expédition à renseigner dans les réglages (l'identifiant n'est pas une adresse électronique).";
  return null;
}

/** Message d'erreur SMTP lisible. */
export function smtpError(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; response?: string; message?: string };
  if (err.code === "EAUTH") return "identifiant ou mot de passe refusé par le serveur SMTP.";
  if (err.code === "EDNS" || err.code === "ENOTFOUND") return "serveur SMTP introuvable (vérifier son nom).";
  if (err.code === "ECONNECTION" || err.code === "ETIMEDOUT" || err.code === "ECONNREFUSED" || err.code === "ESOCKET")
    return "connexion au serveur SMTP impossible (vérifier le port et la sécurité).";
  if (err.code === "EENVELOPE") return `adresse refusée par le serveur : ${err.response ?? err.message ?? ""}`;
  return err.response || err.message || String(e);
}

// ------------------------------------------------------------------ envoi

/** Envoi SMTP possible : messagerie IMAP / SMTP choisie, application de bureau. */
export function smtpSendEnabled(plugin: EActesPlugin): boolean {
  return mailBackendOf(plugin.settings) === "imap" && Platform.isDesktopApp;
}

/** Courriel sortant de la note, non encore envoyé, avec la messagerie IMAP / SMTP. */
export function canSendBySmtp(plugin: EActesPlugin, file: TFile | null): file is TFile {
  return !!file && smtpSendEnabled(plugin) && isOutgoingEmail(plugin.app, file) && !isSent(plugin.app, file);
}

/**
 * Courriel sortant non envoyé, mais aucun moyen de l'envoyer depuis ce poste (ex. messagerie « Outlook local » hors
 * Windows) : l'entrée « Envoyer le courriel… » reste proposée et explique quoi régler (sendUnavailableHelp).
 */
export function cannotSendHere(plugin: EActesPlugin, file: TFile | null): file is TFile {
  return !!file && isOutgoingEmail(plugin.app, file) && !isSent(plugin.app, file) && !smtpSendEnabled(plugin) && !localOutlookEnabled(plugin);
}

/** Pourquoi l'envoi est impossible ici, et quoi faire. (fonction pure, testée) */
export function sendUnavailableReason(backend: string, desktop: boolean, windows: boolean): string {
  if (!desktop) return "L'envoi d'un courriel demande l'application de bureau d'Obsidian.";
  if (backend === "outlook" && !windows)
    return "La messagerie choisie est « Outlook local », qui ne fonctionne que sous Windows. Pour envoyer depuis ce poste, choisissez « IMAP / SMTP » dans Paramètres → e-actes.app → Messagerie et renseignez vos serveurs.";
  return "Aucune messagerie utilisable pour l'envoi : choisissez-en une dans Paramètres → e-actes.app → Messagerie.";
}

/** Explique pourquoi l'envoi est impossible, puis ouvre les réglages du plugin. */
export function sendUnavailableHelp(plugin: EActesPlugin): void {
  new Notice(sendUnavailableReason(mailBackendOf(plugin.settings), Platform.isDesktopApp, Platform.isWin), 15000);
  openSettingsTab(plugin.app, plugin.manifest.id);
}

const sending = new Set<string>();

/** Vérifie la note, puis ouvre l'aperçu ; l'envoi part du bouton « Envoyer » de l'aperçu. */
export async function sendBySmtp(plugin: EActesPlugin, file: TFile): Promise<void> {
  if (!smtpSendEnabled(plugin)) return void new Notice("L'envoi SMTP demande la messagerie « IMAP / SMTP » (réglages) et l'application de bureau.");
  if (sending.has(file.path)) return void new Notice("Envoi déjà en cours pour ce courriel.");
  const problem = smtpSettingsProblem(plugin.settings);
  if (problem) return void new Notice(`Envoi impossible : ${problem}`, 10000);
  const mail = await collectOutgoing(plugin.app, file);
  if (mail.errors.length) return void new OutgoingErrorsModal(plugin, file, mail).open();
  const mb = mail.totalBytes / 1048576;
  if (mb > plugin.settings.mailMaxMb) {
    const ok = await confirmModal(plugin.app, `Les pièces jointes pèsent ${mb.toFixed(1)} Mo (limite conseillée : ${plugin.settings.mailMaxMb} Mo). Le message risque d'être refusé. Continuer ?`);
    if (!ok) return;
  }
  const from = senderOf(plugin.settings) as string;
  mail.message = withSignature(mail.message, await readSignature(plugin)); // signature SMTP (pas avec Outlook)
  new SendPreviewModal(plugin.app, plugin, file, mail, from, newMessageId(from)).open();
}

/** Signature des courriels SMTP (note `mailSignature` de l'arborescence) ; vide si la note manque ou est vide. */
async function readSignature(plugin: EActesPlugin): Promise<string> {
  const f = plugin.app.vault.getAbstractFileByPath(normalizePath(plugin.settings.mailSignature));
  return f instanceof TFile ? signatureText(await plugin.app.vault.read(f)) : "";
}

/** Construit le message MIME (texte + HTML + pièces jointes), l'envoie, enregistre original.eml, marque la note. */
async function deliver(plugin: EActesPlugin, file: TFile, mail: OutgoingMail, from: string, messageId: string): Promise<void> {
  const { app, settings } = plugin;
  const MailComposer = (await import("nodemailer/lib/mail-composer")).default;
  const nodemailer = await import("nodemailer");
  const sentAt = new Date();
  const attachments = await Promise.all(
    mail.attachments.map(async (f) => ({ filename: f.name, content: Buffer.from(await app.vault.readBinary(f)) }))
  );
  const raw = await new MailComposer({
    from,
    to: mail.to,
    cc: mail.cc.length ? mail.cc : undefined,
    subject: mail.subject,
    text: mail.message,
    html: markdownToHtml(mail.message),
    attachments,
    messageId,
    // réponse : rattachée au fil de discussion du courriel d'origine
    inReplyTo: mail.inReplyTo || undefined,
    references: mail.inReplyTo || undefined,
    date: sentAt,
  })
    .compile()
    .build();

  const transport = nodemailer.createTransport(smtpConnection(settings));
  try {
    await transport.sendMail({ envelope: { from: addressOf(from), to: [...mail.to, ...mail.cc] }, raw });
  } finally {
    transport.close();
  }

  // copie du message tel qu'envoyé, dans le dossier de la correspondance
  const dir = sentCopyDir(file);
  let emlPath = normalizePath(`${dir}/${ORIGINAL_MESSAGE}.eml`);
  for (let i = 2; app.vault.getAbstractFileByPath(emlPath); i++) emlPath = normalizePath(`${dir}/${ORIGINAL_MESSAGE} (${i}).eml`);
  let saved = "";
  try {
    const bytes = new Uint8Array(raw);
    await app.vault.createBinary(emlPath, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    saved = emlPath;
  } catch (e) {
    await plugin.log("error", "envoi smtp", `${file.path} : copie .eml non enregistrée - ${(e as Error).message}`);
  }

  const copied = await copyToSentFolder(plugin, raw, sentAt);

  await app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => {
    f[MESSAGE_ID_KEY] = messageId;
    f.objet = mail.subject; // objet tel qu'envoyé
    f.pieces_jointes = attachmentLinks(mail.attachments);
  });
  await markSent(plugin, file, { sentOn: localStamp(sentAt), msgPath: saved || null });
  await plugin.log("info", "envoi smtp", `${file.path} : envoyé (${messageId})`);
  if (copied) new Notice(`Copie déposée dans le dossier IMAP « ${settings.sentFolder.trim()} ».`, 5000);
}

/**
 * Copie du message envoyé dans le dossier IMAP des envoyés (réglage ; créé s'il manque), marquée lue. Le courriel est
 * déjà parti : un échec est signalé (notice, journal), sans plus. Renvoie vrai si la copie est déposée.
 */
async function copyToSentFolder(plugin: EActesPlugin, raw: Buffer, sentAt: Date): Promise<boolean> {
  const folder = mailboxPath(plugin.settings.sentFolder ?? "");
  if (!folder.length) return false;
  try {
    const client = await imapConnect(plugin.settings, (m) => void plugin.log("warn", "envoi smtp", m));
    try {
      await imapEnsureFolders(client, [folder]);
      await client.append(folder, raw, ["\\Seen"], sentAt);
      return true;
    } finally {
      await client.logout().catch(() => undefined);
    }
  } catch (e) {
    const msg = e instanceof Error && !(e as { responseText?: string }).responseText ? e.message : imapError(e);
    await plugin.log("warn", "envoi smtp", `copie dans « ${folder.join("/")} » impossible : ${msg}`);
    new Notice(`Courriel envoyé, mais copie dans le dossier IMAP « ${folder.join("/")} » impossible : ${msg}`, 10000);
    return false;
  }
}

// ------------------------------------------------------------------ aperçu

class SendPreviewModal extends Modal {
  constructor(app: App, private plugin: EActesPlugin, private file: TFile, private mail: OutgoingMail, private from: string, private messageId: string) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, mail } = this;
    this.setTitle("Aperçu du courriel à envoyer");
    contentEl.addClass("lcm-send-preview");

    const head = contentEl.createDiv({ cls: "lcm-mail-head" });
    const row = (label: string, value: string) => {
      if (!value) return;
      const r = head.createDiv({ cls: "lcm-mail-row" });
      r.createSpan({ cls: "lcm-mail-label", text: label });
      r.createSpan({ cls: "lcm-mail-value", text: value });
    };
    row("De", this.from);
    row("À", mail.to.join(", "));
    row("Cc", mail.cc.join(", "));
    row("Objet", mail.subject);
    row("Message-ID", this.messageId);
    row("En réponse à", mail.inReplyTo);

    for (const w of mail.warnings) contentEl.createDiv({ cls: "lcm-mail-warning", text: `⚠ ${w}` });

    // corps tel qu'envoyé (version HTML) ; texte échappé par markdownToHtml, puis assaini
    contentEl.createDiv({ cls: "lcm-mail-body" }).appendChild(sanitizeHTMLToDom(markdownToHtml(mail.message)));

    // pièces jointes : vignettes (clic = ouvre le fichier ; l'aperçu se ferme, rien n'est envoyé)
    const n = mail.attachments.length;
    contentEl.createDiv({
      cls: "lcm-attachments-head lcm-send-attachments-head",
      text: n ? `Pièces jointes (${n}) — ${formatSize(mail.totalBytes)}` : "Aucune pièce jointe (fichiers déposés dans le dossier du courriel)",
    });
    if (n) {
      const grid = contentEl.createDiv({ cls: "lcm-attachments-grid" });
      for (const f of mail.attachments) attachmentCard(this.app, grid, f, () => this.close());
    }

    const buttons = new Setting(contentEl);
    buttons.addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()));
    buttons.addButton((b) =>
      b
        .setButtonText("Envoyer")
        .setCta()
        .onClick(async () => {
          if (sending.has(this.file.path)) return;
          sending.add(this.file.path);
          b.setDisabled(true).setButtonText("Envoi…");
          try {
            await deliver(this.plugin, this.file, mail, this.from, this.messageId);
            this.close();
          } catch (e) {
            const msg = smtpError(e);
            await this.plugin.log("error", "envoi smtp", `${this.file.path} : ${msg}`);
            new Notice(`Courriel non envoyé : ${msg}`, 12000);
            b.setDisabled(false).setButtonText("Envoyer");
          } finally {
            sending.delete(this.file.path);
          }
        })
    );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

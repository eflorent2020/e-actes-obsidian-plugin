import { test } from "node:test";
import * as assert from "node:assert/strict";
import { attachmentName, cleanName, displayName, localStamp, mailFolderName, uniqueName } from "../src/imap-import";
import { imapConnection, imapSettingsProblem, mailboxExists, mailboxPath } from "../src/imap";
import { mailFoldersSignature, wantedMailFolders } from "../src/mail-folders";
import { DEFAULT_SETTINGS } from "../src/settings";

test("cleanName : caractères interdits remplacés, espaces réduits, coupé sans point final", () => {
  assert.equal(cleanName('RE: [Dupont] a/b  "x"?', 80), "RE Dupont a b x");
  assert.equal(cleanName("abc...", 80), "abc");
  assert.equal(cleanName("abcdef ghij", 7), "abcdef");
  assert.equal(cleanName("", 10), "");
});

test("nom du dossier d'une correspondance : date, flèche du sens, adresse abrégée, objet", () => {
  assert.equal(mailFolderName("2026-11-27", "martin@avocat.fr", "RG 26/01234 Conclusions", false), "2026-11-27 ← martin@avoca… - RG 26 01234 Conclusions");
  assert.equal(mailFolderName("2026-11-27", "martin@avocat.fr", "Réponse", true), "2026-11-27 → martin@avoca… - Réponse");
  assert.equal(mailFolderName("2026-11-27", "a@b.fr", "", false), "2026-11-27 ← a@b.fr");
  assert.equal(mailFolderName("2026-11-27", "123456789012", "x", true), "2026-11-27 → 123456789012 - x"); // 12 : pas coupé
  assert.equal(mailFolderName("2026-11-27", "Jean Dupont Martin", "x", true), "2026-11-27 → Jean Dupont… - x"); // espace final retiré
  assert.equal(mailFolderName("2026-11-27", "", "Objet", false), "2026-11-27 ← inconnu - Objet");
  assert.equal(mailFolderName("2026-11-27", "a/b:c", "", true), "2026-11-27 → a b c"); // caractères interdits
});

test("chemin IMAP : segments sans vides", () => {
  assert.deepEqual(mailboxPath("INBOX/EXPORT"), ["INBOX", "EXPORT"]);
  assert.deepEqual(mailboxPath(" EXPORT / Importés /"), ["EXPORT", "Importés"]);
  assert.deepEqual(mailboxPath(""), []);
});

test("date locale au format du script Outlook", () => {
  assert.equal(localStamp(new Date(2026, 0, 5, 9, 3, 7)), "2026-01-05T09:03:07");
});


test("nom des pièces jointes : nettoyé, message joint en .eml, doublons numérotés", () => {
  assert.equal(attachmentName({ filename: "Conclusions n°3.pdf", contentType: "application/pdf", size: 1 }), "Conclusions n°3.pdf");
  assert.equal(attachmentName({ contentType: "application/pdf", size: 1 }), "piece-jointe.pdf");
  assert.equal(attachmentName({ contentType: "image/jpeg", size: 1 }), "image.jpg");
  assert.equal(attachmentName({ contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 1 }), "piece-jointe");
  assert.equal(attachmentName({ contentType: "message/rfc822", size: 1 }), "piece-jointe.eml");
  assert.equal(attachmentName({ filename: "Transfert", contentType: "message/rfc822", size: 1 }), "Transfert.eml");
  const taken = new Set(["a.pdf", "a (2).pdf"]);
  assert.equal(uniqueName("A.pdf", taken), "A (3).pdf");
  assert.equal(uniqueName("b.pdf", taken), "b.pdf");
});

test("nom affiché : fiche de personne, sinon nom, sinon adresse", () => {
  const m = new Map([["martin@avocat.fr", "Me Martin"]]);
  assert.equal(displayName({ name: "P. Martin", email: "Martin@avocat.fr" }, m), "Me Martin");
  assert.equal(displayName({ name: "Greffe", email: "g@j.fr" }, m), "Greffe");
  assert.equal(displayName({ name: "", email: "G@J.fr" }, m), "g@j.fr");
});

test("connexion IMAP selon la sécurité", () => {
  const base = { ...DEFAULT_SETTINGS, imapHost: " imap.x.fr ", mailUser: "u", mailPassword: "p" };
  const tls = imapConnection(base);
  assert.equal(tls.host, "imap.x.fr");
  assert.equal(tls.secure, true);
  const st = imapConnection({ ...base, imapSecurity: "starttls", imapPort: 143 });
  assert.equal(st.secure, false);
  assert.equal(st.doSTARTTLS, true);
  assert.equal(imapConnection({ ...base, imapSecurity: "none" }).doSTARTTLS, false);
});

test("réglages IMAP incomplets signalés", () => {
  assert.match(imapSettingsProblem({ imapHost: "", mailUser: "u" }) ?? "", /serveur/);
  assert.match(imapSettingsProblem({ imapHost: "h", mailUser: " " }) ?? "", /identifiant/);
  assert.equal(imapSettingsProblem({ imapHost: "h", mailUser: "u" }), null);
});

test("dossier IMAP existant : séparateur du serveur, préfixe d'espace de noms, INBOX sans casse", () => {
  const dot = [{ path: "INBOX", delimiter: "." }, { path: "INBOX.A classer", delimiter: "." }, { path: "INBOX.A classer.Importés", delimiter: "." }];
  assert.equal(mailboxExists(dot, ["A classer"], "INBOX."), true, "préfixe INBOX. ajouté par le serveur");
  assert.equal(mailboxExists(dot, ["A classer", "Importés"], "INBOX."), true);
  assert.equal(mailboxExists(dot, ["inbox", "A classer"], "INBOX."), true, "chemin complet saisi");
  assert.equal(mailboxExists(dot, ["A envoyer"], "INBOX."), false);
  const slash = [{ path: "A classer", delimiter: "/" }];
  assert.equal(mailboxExists(slash, ["A classer"]), true);
  assert.equal(mailboxExists(slash, ["a classer"]), false, "casse respectée hors INBOX");
});

test("dossiers voulus : à importer, importés (dedans), à envoyer ; noms vides ignorés", () => {
  const s = { importFolder: "A classer", importDoneSubfolder: "Importés", toSendFolder: "A envoyer" };
  assert.deepEqual(wantedMailFolders(s), [["A classer"], ["A classer", "Importés"], ["A envoyer"]]);
  assert.deepEqual(wantedMailFolders({ ...s, importFolder: "INBOX/EXPORT", toSendFolder: "" }), [["INBOX", "EXPORT"], ["INBOX", "EXPORT", "Importés"]]);
  assert.deepEqual(wantedMailFolders({ ...s, importFolder: " " }), [["A envoyer"]]);
  assert.deepEqual(wantedMailFolders({ ...s, mailBackend: "imap" as const, sentFolder: "INBOX/envoyés" }).slice(-1)[0], ["INBOX", "envoyés"]);
  assert.equal(wantedMailFolders({ ...s, mailBackend: "outlook" as const, sentFolder: "INBOX/envoyés" }).length, 3);
});

test("signature des dossiers : change avec la messagerie, le serveur, l'identifiant ou un dossier ; pas avec le mot de passe", () => {
  const base = { ...DEFAULT_SETTINGS, mailBackend: "imap" as const, imapHost: "imap.x.fr", mailUser: "u@x.fr" };
  const sig = mailFoldersSignature(base);
  assert.equal(mailFoldersSignature({ ...base, mailPassword: "autre" }), sig);
  assert.notEqual(mailFoldersSignature({ ...base, toSendFolder: "Brouillons" }), sig);
  assert.notEqual(mailFoldersSignature({ ...base, imapHost: "imap.y.fr" }), sig);
  assert.notEqual(mailFoldersSignature({ ...base, mailBackend: "outlook" }), sig);
});

import { writeAttachments } from "../src/imap-import";
import { simpleParser } from "mailparser";

test("pièces jointes IMAP : à plat (image du corps comprise), message transféré extrait, échec isolé", async () => {
  const eml = [
    "From: a@b.fr", "To: c@d.fr", "Subject: Fwd", "MIME-Version: 1.0", "Content-Type: multipart/mixed; boundary=XX", "",
    "--XX", "Content-Type: text/html", "", "<p>Voir <img src=cid:sig@x></p>",
    "--XX", "Content-Type: image/png", "Content-ID: <sig@x>", "Content-Transfer-Encoding: base64", "", "iVBORw0KGgo=",
    "--XX", "Content-Type: message/rfc822", "Content-Disposition: attachment; filename=\"orig.eml\"", "",
    "From: x@y.fr", "Subject: Original", "Content-Type: multipart/mixed; boundary=ZZ", "",
    "--ZZ", "Content-Type: text/plain", "", "corps",
    "--ZZ", "Content-Type: application/pdf; name=\"inner.pdf\"", "Content-Disposition: attachment; filename=\"inner.pdf\"", "Content-Transfer-Encoding: base64", "", "JVBERi0=",
    "--ZZ--",
    "--XX", "Content-Type: application/pdf; name=\"bloque.pdf\"", "Content-Disposition: attachment; filename=\"bloque.pdf\"", "Content-Transfer-Encoding: base64", "", "JVBERi0=",
    "--XX--", "",
  ].join("\r\n");
  const p = await simpleParser(Buffer.from(eml));
  const written: string[] = [];
  const dirs: string[] = [];
  // API Vault (createFolder / createBinary), comme le code
  const vault = {
    createFolder: async (d: string) => void dirs.push(d),
    createBinary: async (f: string) => {
      if (f.endsWith("bloque.pdf")) throw new Error("disque plein");
      written.push(f);
    },
  };
  const plugin = { app: { vault } } as never;
  const out = { attachments: [] as string[], missing: [] as string[] };
  await writeAttachments(plugin, "inbox/m", p.attachments, out, new Set(["original.eml", "_correspondance.md"]), simpleParser, 0);
  assert.deepEqual(dirs, [], "pas de sous-dossier");
  assert.deepEqual(out.attachments, ["image.png", "orig.eml", "inner.pdf"], "image du corps à plat ; pièce jointe du message transféré extraite");
  assert.equal(out.missing.length, 1);
  assert.match(out.missing[0], /^bloque\.pdf : disque plein$/);
});

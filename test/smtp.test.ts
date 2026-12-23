import { test } from "node:test";
import * as assert from "node:assert/strict";
import { addressOf, newMessageId, senderOf, signatureText, withSignature, smtpConnection, smtpError, smtpSettingsProblem, sendUnavailableReason } from "../src/smtp";
import { DEFAULT_SETTINGS } from "../src/settings";

test("addressOf : adresse seule de « Nom <adresse> »", () => {
  assert.equal(addressOf("Me Dupont <dupont@cabinet.fr>"), "dupont@cabinet.fr");
  assert.equal(addressOf(" dupont@cabinet.fr "), "dupont@cabinet.fr");
});

test("senderOf : réglage d'expédition, sinon identifiant s'il est une adresse", () => {
  assert.equal(senderOf({ mailFrom: "Me Dupont <dupont@cabinet.fr>", mailUser: "dupont" }), "Me Dupont <dupont@cabinet.fr>");
  assert.equal(senderOf({ mailFrom: "", mailUser: "dupont@cabinet.fr" }), "dupont@cabinet.fr");
  assert.equal(senderOf({ mailFrom: "", mailUser: "dupont" }), null);
  assert.equal(senderOf({ mailFrom: "pas une adresse", mailUser: "dupont@cabinet.fr" }), null);
});

test("newMessageId : domaine de l'expéditeur, forme <x@domaine>", () => {
  assert.match(newMessageId("Me Dupont <dupont@cabinet.fr>", 1, 0.5), /^<1\.[0-9a-z]+@cabinet\.fr>$/);
  assert.notEqual(newMessageId("a@b.fr"), newMessageId("a@b.fr"));
});

test("smtpConnection : sécurité → options nodemailer", () => {
  const base = { ...DEFAULT_SETTINGS, smtpHost: " smtp.x.fr ", mailUser: "u", mailPassword: " p " };
  const tls = smtpConnection({ ...base, smtpSecurity: "tls", smtpPort: 465 });
  assert.deepEqual([tls.host, tls.port, tls.secure, tls.requireTLS, tls.ignoreTLS], ["smtp.x.fr", 465, true, false, false]);
  assert.deepEqual(tls.auth, { user: "u", pass: " p " });
  const st = smtpConnection({ ...base, smtpSecurity: "starttls", smtpPort: 587 });
  assert.deepEqual([st.secure, st.requireTLS, st.ignoreTLS], [false, true, false]);
  const none = smtpConnection({ ...base, smtpSecurity: "none", smtpPort: 25, mailUser: "" });
  assert.deepEqual([none.secure, none.ignoreTLS, none.auth], [false, true, undefined]);
});

test("smtpSettingsProblem : serveur et expéditeur requis", () => {
  assert.match(smtpSettingsProblem({ smtpHost: "", mailFrom: "", mailUser: "a@b.fr" }) ?? "", /serveur SMTP/);
  assert.match(smtpSettingsProblem({ smtpHost: "s", mailFrom: "", mailUser: "a" }) ?? "", /adresse d'expédition/);
  assert.equal(smtpSettingsProblem({ smtpHost: "s", mailFrom: "", mailUser: "a@b.fr" }), null);
});

test("smtpError : messages lisibles", () => {
  assert.match(smtpError({ code: "EAUTH" }), /mot de passe/);
  assert.match(smtpError({ code: "ECONNECTION" }), /port/);
  assert.equal(smtpError({ response: "550 refusé" }), "550 refusé");
});

test("signatureText : sans propriétés ni commentaires", () => {
  const note = "---\ntype: documentation\n---\n%%\nmode d'emploi\n%%\nMaître X\nAvocat\n";
  assert.equal(signatureText(note), "Maître X\nAvocat");
  assert.equal(signatureText("---\ntype: documentation\n---\n%% rien %%\n"), "");
  assert.equal(signatureText("Me Y <!-- note -->"), "Me Y");
});

test("withSignature : paragraphe à part, rien si vide", () => {
  assert.equal(withSignature("Bonjour,\n\nCordialement\n", "Me X"), "Bonjour,\n\nCordialement\n\nMe X");
  assert.equal(withSignature("Bonjour", ""), "Bonjour");
});

test("envoi impossible sur ce poste : Outlook local hors Windows → IMAP / SMTP conseillé ; mobile → bureau", () => {
  assert.match(sendUnavailableReason("outlook", true, false), /ne fonctionne que sous Windows.*IMAP \/ SMTP/);
  assert.match(sendUnavailableReason("imap", false, false), /application de bureau/);
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ImportedMail, SMIME_MISSING, attachmentLogLine, normalizeMail, unexplainedMissing } from "../src/import";

const mail = (o: Partial<ImportedMail>): ImportedMail =>
  ({ messageId: "<a@b>", folder: "2027-01-02 ← maitre - Conclusions", msg: "original.msg", attachments: [], subject: "s", senderName: "", senderEmail: "", to: [], cc: [], when: "2027-01-02T10:00:00", outgoing: false, body: "", ...o }) as ImportedMail;

test("import Outlook : pièces jointes vues mais aucune enregistrée ni signalée → encadré", () => {
  assert.deepEqual(unexplainedMissing(2, [], []), ["2 pièce(s) jointe(s) vue(s) par Outlook, aucune enregistrée : les ouvrir dans Outlook (message d'origine), et signaler ce courriel"]);
  assert.deepEqual(unexplainedMissing(2, ["a.pdf"], []), []);
  assert.deepEqual(unexplainedMissing(2, [], ["x : cloud"]), []);
  assert.deepEqual(unexplainedMissing(undefined, [], []), [], "IMAP ou ancien script : pas de comptage");
  assert.deepEqual(normalizeMail(mail({ attachmentCount: 1 })).missing, unexplainedMissing(1, [], []));
});

test("import Outlook : courriel S/MIME signalé en français ; ligne du journal", () => {
  const m = normalizeMail(mail({ attachmentCount: 1, missing: "smime" as unknown as string[] }));
  assert.deepEqual(m.missing, [SMIME_MISSING]);
  assert.match(attachmentLogLine(m)!, /1 vue\(s\) par Outlook, 0 enregistrée\(s\), 1 non enregistrée\(s\) \(courriel chiffré ou signé/);
  assert.equal(attachmentLogLine(normalizeMail(mail({ attachmentCount: 2, attachments: ["a.pdf", "b.pdf"] }))), "« 2027-01-02 ← maitre - Conclusions » : pièces jointes 2 vue(s) par Outlook, 2 enregistrée(s)");
  assert.equal(attachmentLogLine(normalizeMail(mail({}))), null);
});

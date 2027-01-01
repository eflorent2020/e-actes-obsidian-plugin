import { test } from "node:test";
import * as assert from "node:assert/strict";
import { mimeAttachments, placeAttachment } from "../src/mail-attachments";
import { mailToMarkdown } from "../src/mail-text";

test("pièces jointes : nom libre, ou fichier déjà extrait (même nom / variante, même taille)", () => {
  const sib = new Map([["2025-12-05 reml", 688], ["_Piece.md", 766], ["Bulletin.pdf", 100], ["Bulletin (2).pdf", 200]]);
  assert.deepEqual(placeAttachment("Attestation CAF.pdf", 10, sib), { name: "Attestation CAF.pdf", existing: false });
  assert.deepEqual(placeAttachment("Bulletin.pdf", 100, sib), { name: "Bulletin.pdf", existing: true });
  assert.deepEqual(placeAttachment("bulletin.PDF", 200, sib), { name: "Bulletin (2).pdf", existing: true });
  assert.deepEqual(placeAttachment("Bulletin.pdf", 300, sib), { name: "Bulletin (3).pdf", existing: false });
  assert.deepEqual(placeAttachment("Bulletin.pdf.zip", 100, sib), { name: "Bulletin.pdf.zip", existing: false });
  assert.deepEqual(placeAttachment("a+b (x).pdf", 5, new Map([["a+b (x).pdf", 5]])), { name: "a+b (x).pdf", existing: true });
});

test("pièces jointes : lues dans un courriel MIME, image intégrée au corps ignorée", async () => {
  const eml = [
    "From: a@b.fr", "To: c@d.fr", "Subject: Bulletins", "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="X"', "",
    "--X", 'Content-Type: multipart/related; boundary="Y"', "",
    "--Y", "Content-Type: text/html; charset=utf-8", "", '<p>Bonjour <img src="cid:logo"></p>',
    "--Y", "Content-Type: image/png", "Content-ID: <logo>", "Content-Disposition: inline", "Content-Transfer-Encoding: base64", "", "iVBORw0KGgo=",
    "--Y--",
    "--X", 'Content-Type: application/pdf; name="Bulletin sept.pdf"', 'Content-Disposition: attachment; filename="Bulletin sept.pdf"', "Content-Transfer-Encoding: base64", "", Buffer.from("%PDF-1.4 x").toString("base64"),
    "--X--", "",
  ].join("\r\n");
  const list = await mimeAttachments(Buffer.from(eml));
  assert.deepEqual(list.map((a) => a.name), ["Bulletin sept.pdf"]);
  assert.equal(Buffer.from(list[0].content).toString(), "%PDF-1.4 x");
});

test("courriel → Markdown : pièce jointe extraite liée depuis la note", () => {
  const md = mailToMarkdown({ from: "a", to: "", cc: "", date: null, subject: "x", text: "y", attachments: [{ name: "Bulletin.pdf", size: 2048, path: "10 Dossiers/P/Bulletin.pdf" }] }, "m.eml");
  assert.ok(md.includes("- [[10 Dossiers/P/Bulletin.pdf|Bulletin.pdf]] ("), md);
});

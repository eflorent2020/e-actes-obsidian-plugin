import { test } from "node:test";
import * as assert from "node:assert/strict";
import { escapeMarkdownText, looksLikeMail, mailFileKind, mailToMarkdown, tidyText } from "../src/mail-text";

test("aperçu courriel : extensions lues (.eml, .reml, .msg), sans extension à reconnaître", () => {
  assert.equal(mailFileKind("eml"), "mime");
  assert.equal(mailFileKind("REML"), "mime");
  assert.equal(mailFileKind("msg"), "msg");
  assert.equal(mailFileKind(""), "sniff");
  for (const e of ["pdf", "md", "rmsg"]) assert.equal(mailFileKind(e), null, e);
});

test("aperçu courriel : en-têtes RFC 822 reconnus (reprise REDACTES sans extension)", () => {
  const reml = "From: a@b.fr\r\nSubject: \r\nTo: Isabelle\r\nMIME-Version: 1.0\r\nContent-Type: text/html;\r\n\tcharset=iso-8859-1\r\n\r\n<div>Bonjour</div>";
  assert.ok(looksLikeMail(reml));
  assert.ok(!looksLikeMail("%PDF-1.7\n%âãÏÓ\n1 0 obj"));
  assert.ok(!looksLikeMail("Bonjour,\n\nvoici le texte."));
  assert.ok(!looksLikeMail("Content-Type: text/plain\n\nx")); // aucun en-tête d'adresse, de date ni d'objet
  assert.ok(!looksLikeMail("From: a@b.fr\n\ncorps")); // un seul en-tête connu
});

test("aperçu courriel : texte nettoyé et tronqué", () => {
  assert.equal(tidyText("  Bonjour  \r\n\r\n\r\n\r\nSuite  \n"), "Bonjour\n\nSuite");
  assert.equal(tidyText("abcdef", 3), "abc\n\n[…] (texte tronqué)");
});

test("courriel → Markdown : texte inerte (titres, listes, liens internes, HTML, retraits)", () => {
  assert.equal(escapeMarkdownText("# Titre\n> cité\n- tiret\n1. un\n    retrait\n[[lien]] <b>x</b> `c` %%n%%\n==="), "\\# Titre\n\\> cité\n\\- tiret\n1\\. un\nretrait\n\\[\\[lien\\]\\] \\<b>x\\</b> \\`c\\` \\%\\%n\\%\\%\n\\===");
  assert.equal(escapeMarkdownText("Bonjour, 2026. Suite"), "Bonjour, 2026. Suite");
});

test("courriel → Markdown : en-têtes, message, pièces jointes", () => {
  const md = mailToMarkdown(
    { from: "a@b.fr", to: "Isabelle", cc: "", date: null, subject: " ", text: "Bonjour\n\n- point", attachments: [{ name: "Statuts.pdf", size: 2048 }] },
    "2026-11-04 reml"
  );
  assert.ok(md.startsWith("## Courriel\n\n> Converti sur ce poste depuis `2026-11-04 reml`.\n\n**De :** a@b.fr  \n**À :** Isabelle  \n**Objet :** (sans objet)\n\n### Message\n\nBonjour\n\n\\- point\n"), md);
  assert.ok(md.includes("### Pièces jointes du message (1)\n\n- Statuts.pdf ("));
  assert.ok(!md.includes("**Cc"));
  assert.ok(!md.includes("**Date"));
});

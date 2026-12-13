import { test } from "node:test";
import * as assert from "node:assert/strict";
import { quoteDate, quotedOriginal, recipientOf, replyRecipients, replySubject } from "../src/reply";
import { freeFileName, markdownToHtml, stripTrailingQuote } from "../src/mail";

test("objet de la réponse : RE: une seule fois", () => {
  assert.equal(replySubject("Conclusions n°3"), "RE: Conclusions n°3");
  assert.equal(replySubject("RE: Conclusions"), "RE: Conclusions");
  assert.equal(replySubject("re : Conclusions"), "re : Conclusions");
  assert.equal(replySubject("TR: Conclusions"), "RE: TR: Conclusions");
  assert.equal(replySubject(""), "RE: ");
  assert.equal(replySubject("(sans objet)"), "RE: ");
});

test("destinataire : lien → [[Fiche]], « Nom <adresse> » → adresse, nous → rien", () => {
  assert.equal(recipientOf("[[Me Martin]]"), "[[Me Martin]]");
  assert.equal(recipientOf("[[40 Personnes/Avocats/Me Martin.md|Me Martin]]"), "[[Me Martin]]");
  assert.equal(recipientOf("Jean Dupont <jean@x.fr>"), "jean@x.fr");
  assert.equal(recipientOf("jean@x.fr"), "jean@x.fr");
  assert.equal(recipientOf("nous"), null);
});

test("répondre / répondre à tous : courriel reçu", () => {
  const fm = { sens: "entrant", de: "[[Me Martin]]", a: ["Cabinet <cabinet@x.fr>", "[[Jean Dupont]]"], cc: ["greffe@tj.fr", "[[Me Martin]]"] };
  assert.deepEqual(replyRecipients(fm, ["cabinet@x.fr"], false), { to: ["[[Me Martin]]"], cc: [] });
  assert.deepEqual(replyRecipients(fm, ["CABINET@x.fr"], true), { to: ["[[Me Martin]]"], cc: ["[[Jean Dupont]]", "greffe@tj.fr"] });
});

test("répondre à un courriel envoyé (relance) : À = ses destinataires", () => {
  const fm = { sens: "sortant", de: "nous", a: ["[[Me Martin]]"], cc: ["greffe@tj.fr"] };
  assert.deepEqual(replyRecipients(fm, [], true), { to: ["[[Me Martin]]"], cc: ["greffe@tj.fr"] });
});

test("citation : message d'origine importé (déjà en « > »), sinon section Message", () => {
  const imported = "---\ntype: correspondance\n---\n# Objet\n\n## Message d'origine\n\n> Bonjour,\n>\n> Texte\n\n## Pièces jointes\nAucune.\n";
  assert.equal(quotedOriginal(imported, "Le 27/11/2026, Me Martin a écrit :"), "Le 27/11/2026, Me Martin a écrit :\n\n> Bonjour,\n>\n> Texte");
  const own = "## Objet\nSujet\n\n## Message\n\nMon cher Confrère,\n\nTexte\n";
  assert.equal(quotedOriginal(own, "H"), "H\n\n> Mon cher Confrère,\n>\n> Texte");
  assert.equal(quotedOriginal("# Rien", "H"), "");
});

test("date de la citation", () => {
  assert.equal(quoteDate("2026-11-27T09:41"), "27/11/2026 à 09:41");
  assert.equal(quoteDate("2026-11-27"), "27/11/2026");
  assert.equal(quoteDate(null), "");
});

test("HTML : citation « > » en blockquote, échappements de l'import annulés", () => {
  const html = markdownToHtml("Bien à vous,\n\nLe 27/11, X a écrit :\n\n> Bonjour\n>\n> \\# pas un titre");
  assert.match(html, /<blockquote[^>]*><p[^>]*>Bonjour<\/p>\n<p[^>]*># pas un titre<\/p><\/blockquote>/);
  assert.doesNotMatch(html, /&gt;/);
});

test("nom de fichier libre : (2), (3)… ; caractères interdits remplacés", () => {
  const taken = new Set(["D/a.pdf", "D/a (2).pdf"]);
  assert.equal(freeFileName("D", "a.pdf", (p) => taken.has(p)), "D/a (3).pdf");
  assert.equal(freeFileName("D", "b:c.pdf", () => false), "D/b-c.pdf");
  assert.equal(freeFileName("D", "LISEZMOI", (p) => p === "D/LISEZMOI"), "D/LISEZMOI (2)");
});

test("Outlook : citation finale retirée (Outlook cite lui-même le message d'origine)", () => {
  const msg = "Mon cher Confrère,\n\nTexte.\n\nBien confraternellement,\n\nLe 27/11/2026 à 09:41, Me Martin a écrit :\n\n> Bonjour\n>\n> Suite\n";
  assert.equal(stripTrailingQuote(msg), "Mon cher Confrère,\n\nTexte.\n\nBien confraternellement,");
  assert.equal(stripTrailingQuote("A\n\nLe 1/1, nous avons écrit :\n> x"), "A");
  assert.equal(stripTrailingQuote("Sans citation\n"), "Sans citation\n");
  assert.equal(stripTrailingQuote("> citation\n\nTexte après"), "> citation\n\nTexte après", "citation au milieu : gardée");
});

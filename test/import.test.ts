import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ImportedMail, importSummary, normalizeMail, toArray } from "../src/import";

// Import Outlook (src/import.ts) : JSON du script PowerShell, résumé de fin d'import.

test("toArray : ConvertTo-Json écrit un tableau d'un élément comme l'élément, un tableau vide comme rien", () => {
  assert.deepEqual(toArray(["a", "b"]), ["a", "b"]);
  assert.deepEqual(toArray("a"), ["a"]);
  assert.deepEqual(toArray({ x: 1 }), [{ x: 1 }]);
  assert.deepEqual(toArray(undefined), []);
  assert.deepEqual(toArray(null), []);
  assert.deepEqual(toArray(""), []);
});

test("normalizeMail : pièces jointes et destinataires remis en listes ; le reste inchangé", () => {
  const raw = { messageId: "1", folder: "f", subject: "S", attachments: "a.pdf", to: { name: "Me Martin", email: "m@x.fr" } } as unknown as ImportedMail;
  const m = normalizeMail(raw);
  assert.deepEqual([m.attachments, m.to, m.cc], [["a.pdf"], [{ name: "Me Martin", email: "m@x.fr" }], []]);
  assert.equal(m.subject, "S");
  assert.equal(raw.attachments as unknown, "a.pdf", "l'objet d'origine n'est pas modifié");
});

test("importSummary : compteurs présents seulement ; dossier vide si rien du tout", () => {
  const base = { created: 0, suggested: 0, duplicates: 0, ignored: 0, errors: 0, inbox: "00 A classer", importFolder: "EXPORT" };
  assert.deepEqual(importSummary({ ...base, created: 3, suggested: 1, duplicates: 2 }), ["3 courriel(s) importé(s) dans 00 A classer", "1 avec un dossier suggéré", "2 déjà importé(s), ignoré(s)"]);
  assert.deepEqual(importSummary(base), ["Le dossier Outlook « EXPORT » est vide"]);
  assert.deepEqual(importSummary({ ...base, errors: 1 }), ["0 courriel(s) importé(s) dans 00 A classer"], "avec des erreurs : pas « vide »");
  assert.deepEqual(importSummary({ ...base, ignored: 1 }), ["0 courriel(s) importé(s) dans 00 A classer", "1 élément(s) qui ne sont pas des courriels, laissé(s) dans Outlook"]);
});

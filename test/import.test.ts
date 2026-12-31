import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ImportedMail, buildImportNote, importSummary, normalizeMail, renameKeyInPlace, toArray } from "../src/import";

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
  assert.deepEqual(importSummary({ ...base, source: "IMAP" }), ["Le dossier IMAP « EXPORT » est vide"]);
});

test("renameKeyInPlace : même place, valeur gardée ; nouvelle déjà présente → ancienne retirée", () => {
  const fm: Record<string, unknown> = { type: "correspondance", outlook_message_id: "<a@b>", importe_le: "2026-12-01" };
  renameKeyInPlace(fm, "outlook_message_id", "message_id");
  assert.deepEqual(Object.keys(fm), ["type", "message_id", "importe_le"]);
  assert.equal(fm.message_id, "<a@b>");
  const both: Record<string, unknown> = { outlook_message_id: "<old>", message_id: "<new>" };
  renameKeyInPlace(both, "outlook_message_id", "message_id");
  assert.deepEqual(both, { message_id: "<new>" });
  const none: Record<string, unknown> = { a: 1 };
  renameKeyInPlace(none, "outlook_message_id", "message_id");
  assert.deepEqual(none, { a: 1 });
});

test("note importée : « a » / « cc » tels que l'original (adresse du cabinet gardée, pas « nous ») ; fiche liée sinon", () => {
  const mail: ImportedMail = {
    messageId: "<x@y>", folder: "2026-12-01 Courriel de Me Martin", msg: "2026-12-01 original.eml", attachments: [], subject: "RG 26/01234",
    senderName: "P. Martin", senderEmail: "martin@avocat.fr",
    to: [{ name: "Cabinet Florent", email: "contact@cabinet.fr", me: true }, { name: "", email: "greffe@justice.fr" }],
    cc: [{ name: "Moi", email: "moi@cabinet.fr", me: true }],
    when: "2026-12-01T10:00:00", outgoing: false, body: "",
  };
  const ctx = { inbox: "00 A classer", emailToPerson: new Map([["martin@avocat.fr", "Me Martin"]]), cases: [], today: "2026-12-09", now: "2026-12-09T10:00" };
  const note = buildImportNote(mail, ctx);
  assert.match(note, /\na:\n {2}- "Cabinet Florent <contact@cabinet\.fr>"\n {2}- "?greffe@justice\.fr"?\n/);
  assert.match(note, /\ncc:\n {2}- "Moi <moi@cabinet\.fr>"\n/);
  assert.match(note, /\nde: "\[\[Me Martin\]\]"\n/);
  assert.doesNotMatch(note, /- "?nous"?/);
});

test("note importée : pièces jointes non enregistrées signalées hors de « Pièces jointes »", () => {
  const mail: ImportedMail = {
    messageId: "<x@y>", folder: "2026-12-01 Courriel de X", msg: "2026-12-01 original.msg", attachments: ["a.pdf"],
    missing: ["Contrat.docx : pièce jointe cloud"], subject: "S",
    senderName: "X", senderEmail: "x@y.fr", to: [], cc: [], when: "2026-12-01T10:00:00", outgoing: false, body: "",
  };
  const ctx = { inbox: "00 A classer", emailToPerson: new Map<string, string>(), cases: [], today: "2026-12-09", now: "2026-12-09T10:00" };
  const note = buildImportNote(mail, ctx);
  const warn = note.indexOf("[!warning] Pièces jointes non enregistrées");
  assert.ok(warn > 0 && warn < note.indexOf("## Message d'origine"), "en tête, hors de la section réécrite au classement");
  assert.match(note, /> - Contrat\.docx : pièce jointe cloud/);
  const plain = buildImportNote({ ...mail, missing: [] }, ctx);
  assert.ok(!plain.includes("[!warning]"));
});

test("note importée : message d'origine en tête, pièces jointes en bas, ni Résumé ni Actions à mener", () => {
  const mail: ImportedMail = {
    messageId: "<x@y>", folder: "F", msg: "o.eml", attachments: ["a.pdf"], subject: "S",
    senderName: "X", senderEmail: "x@y.fr", to: [], cc: [], when: "2026-12-01T10:00:00", outgoing: false, body: "Bonjour",
  };
  const note = buildImportNote(mail, { inbox: "00 A classer", emailToPerson: new Map(), cases: [], today: "2026-12-09", now: "2026-12-09T10:00" });
  const i = (h: string) => note.indexOf(h);
  assert.ok(i("## Message d'origine") > 0 && i("## Message d'origine") < i("## Pièces jointes"));
  assert.ok(note.trimEnd().endsWith("- [[00 A classer/F/a.pdf|a.pdf]]"), "pièces jointes en dernier");
  assert.ok(!note.includes("## Résumé") && !note.includes("## Actions à mener"));
});

import { isOriginalMessage } from "../src/mail";
import { correspondanceNoteOfFolder } from "../src/ui/acte-folder-click";
import { expectedTypes } from "../src/checks";
import { DEFAULT_SETTINGS } from "../src/settings";

test("correspondance-dossier : original jamais joint, clic sur le dossier → _Correspondance.md, type attendu", () => {
  assert.ok(isOriginalMessage("original.eml") && isOriginalMessage("original.msg") && isOriginalMessage("Original (2).msg"));
  assert.ok(!isOriginalMessage("original.pdf") && !isOriginalMessage("copie original.msg") && !isOriginalMessage("Conclusions.pdf"));
  const D = "10 Dossiers/2026-014 Dupont c. Dupont";
  assert.equal(correspondanceNoteOfFolder(`${D}/Correspondance/2026-12-01 x@y.fr - Objet`, DEFAULT_SETTINGS), `${D}/Correspondance/2026-12-01 x@y.fr - Objet/_Correspondance.md`);
  assert.equal(correspondanceNoteOfFolder(`${D}/Correspondance`, DEFAULT_SETTINGS), null);
  assert.equal(correspondanceNoteOfFolder(`${D}/Correspondance/a/b`, DEFAULT_SETTINGS), null);
  assert.deepEqual(expectedTypes(`${D}/Correspondance/2026-12-01 x/_Correspondance.md`, DEFAULT_SETTINGS), ["correspondance"]);
  assert.equal(expectedTypes(`${D}/Correspondance/2026-12-01 x/autre.md`, DEFAULT_SETTINGS), null, "autres notes du dossier libres");
});

import { caseLinkFull } from "../src/agenda";
import { DATETIME, fieldIssues, toDatetime } from "../src/schema";
import { propertyTypesToSet, schemaProperties } from "../src/vault-init";

test("correspondance : dossier = numéro + nom ; procedure facultative ; dates et heures", () => {
  assert.equal(caseLinkFull("2026-014 Dupont c. Dupont"), '"[[2026-014 Dupont c. Dupont/_Dossier|2026-014 Dupont c. Dupont]]"');
  assert.equal(toDatetime(new Date(2026, 11, 9, 8, 5, 59)), "2026-12-09T08:05");
  assert.ok(DATETIME.test("2026-12-09T08:05") && DATETIME.test("2026-12-09T08:05:30") && !DATETIME.test("2026-12-09"));
  assert.deepEqual(schemaProperties("datetime"), ["date_document", "date_envoi", "date_reception", "emise_a", "importe_le", "numerise_a"]);
  assert.deepEqual(propertyTypesToSet("datetime", (k) => (k === "date_envoi" ? "datetime" : "date")), ["date_document", "date_reception", "emise_a", "importe_le", "numerise_a"]);
  const base = { support: "email", sens: "entrant", date_reception: "2026-12-09T08:05", importe_le: "2026-12-09T09:00" };
  assert.deepEqual(fieldIssues("correspondance", base).map((i) => i.key), []);
  assert.deepEqual(fieldIssues("correspondance", { ...base, date_reception: "2026-12-09" }).map((i) => i.key), ["date_reception"]);
  const mail: ImportedMail = {
    messageId: "<x>", folder: "F", msg: "original.eml", attachments: [], subject: "S", senderName: "", senderEmail: "x@y.fr",
    to: [], cc: [], when: "2026-12-01T10:07:45", outgoing: false, body: "",
  };
  const note = buildImportNote(mail, { inbox: "00 A classer", emailToPerson: new Map(), cases: [], today: "2026-12-09", now: "2026-12-09T11:30" });
  assert.match(note, /\ndate_reception: 2026-12-01T10:07\n/);
  assert.match(note, /\ndate_envoi: \n/);
  assert.match(note, /\nimporte_le: 2026-12-09T11:30\n/);
});

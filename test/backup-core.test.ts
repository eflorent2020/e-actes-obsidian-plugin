import { test } from "node:test";
import * as assert from "node:assert/strict";
import { caseKey, freeName, normalizePathName, normalizeSegment } from "../src/backup/names";
import { isSynced } from "../src/backup/exclusions";
import { CALM_MS, MAX_WAIT_MS, due, readyAt, touch } from "../src/backup/schedule";

// Cœur de la sauvegarde côté plugin (BACKUP-SPEC.md §7.5, §8) : noms, exclusions, calendrier d'envoi.

test("noms : NFC, caractères interdits sous Windows, point ou espace final, noms réservés", () => {
  assert.equal(normalizeSegment("Pièce.pdf"), "Pièce.pdf");
  assert.equal(normalizeSegment('a:b<c>d"e|f?g*h\\i.pdf'), "a-b-c-d-e-f-g-h-i.pdf");
  assert.equal(normalizeSegment("tab\tici.md"), "tab-ici.md");
  assert.equal(normalizeSegment("fin. . "), "fin");
  assert.equal(normalizeSegment("..."), "-");
  assert.equal(normalizeSegment("CON"), "CON_");
  assert.equal(normalizeSegment("nul.txt"), "nul_.txt");
  assert.equal(normalizeSegment("com1.md"), "com1_.md");
  assert.equal(normalizeSegment("console.md"), "console.md");
  assert.equal(normalizeSegment("15 Bac à sable"), "15 Bac à sable");
  assert.equal(normalizePathName("10 Dossiers/Dupont: appel/Pièce?.pdf"), "10 Dossiers/Dupont- appel/Pièce-.pdf");
  assert.equal(normalizePathName("déjà/conforme.md"), "déjà/conforme.md");
});

test("noms : casse et premier nom libre", () => {
  assert.equal(caseKey("Note.MD"), caseKey("note.md"));
  const taken = new Set(["a/b.pdf", "a/b (2).pdf", "a/sans"].map(caseKey));
  const isTaken = (p: string) => taken.has(caseKey(p));
  assert.equal(freeName("a/B.pdf", isTaken), "a/B (3).pdf");
  assert.equal(freeName("a/libre.pdf", isTaken), "a/libre.pdf");
  assert.equal(freeName("a/sans", isTaken), "a/sans (2)");
  assert.equal(freeName("a.b/sans", (p) => p === "a.b/sans"), "a.b/sans (2)");
});

test("exclusions : configuration, corbeille, git, temporaires, agenda, boîte d'arrivée, réglables", () => {
  const s = { configDir: ".obsidian", icsPath: "agenda.ics", inboxFolder: "00 A classer", extra: ["Privé", " "] };
  for (const p of ["10 Dossiers/Dupont/Notes.md", "agenda.ics.md", "00 A classer bis/x.md", "Privée/x.md", "Pièce.pdf"]) {
    assert.ok(isSynced(p, s), p);
  }
  for (const p of [".obsidian/plugins/x/data.json", ".trash/a.md", ".git/HEAD", "a/~$rapport.docx", "a/x.tmp", "a/.DS_Store",
    "agenda.ics", "00 A classer/courriel.eml", "Privé/x.md", "Privé", "a/Thumbs.db", "a/dl.crdownload"]) {
    assert.ok(!isSynced(p, s), p);
  }
  assert.ok(isSynced("agenda.ics", { ...s, icsPath: "Agenda/agenda.ics" }));
});

test("calendrier d'envoi : 30 s de calme, 5 min au plus en saisie continue", () => {
  let p = touch(undefined, 0);
  assert.equal(readyAt(p), CALM_MS);
  for (let t = 10_000; t <= 400_000; t += 10_000) p = touch(p, t);
  assert.equal(p.firstAt, 0);
  assert.equal(readyAt(p), MAX_WAIT_MS);
  const pending = new Map([["a.md", touch(undefined, 0)], ["b.md", touch(undefined, 20_000)], ["c.md", p]]);
  assert.deepEqual(due(pending, 29_999), { ready: [], next: 30_000 });
  assert.deepEqual(due(pending, 30_000), { ready: ["a.md"], next: 50_000 });
  assert.deepEqual(due(pending, 300_000).ready.sort(), ["a.md", "b.md", "c.md"]);
  assert.deepEqual(due(new Map(), 0), { ready: [], next: null });
});

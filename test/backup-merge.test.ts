import { test } from "node:test";
import * as assert from "node:assert/strict";
import { conflictName, massDeletion, resolve } from "../src/backup/merge";

// Fusion champ par champ (BACKUP-SPEC.md §7.5) : chaque ligne du tableau des conflits, et les suppressions massives.

const mac = (n: number) => Uint8Array.of(n);
const st = (path: string, m: number | null, deleted = false) => ({ path, mac: m === null ? null : mac(m), deleted });
const base = st("a/Notes.md", 1);

test("chemin changé d'un côté, contenu de l'autre : fusion, pas de conflit", () => {
  assert.deepEqual(resolve(base, st("a/Notes.md", 2), st("b/Notes.md", 1)), { kind: "merge", path: "b/Notes.md", content: "local", send: true, note: null });
  assert.deepEqual(resolve(base, st("b/Notes.md", 1), st("a/Notes.md", 2)), { kind: "merge", path: "b/Notes.md", content: "remote", send: true, note: null });
});

test("deux déplacements : l'emplacement distant l'emporte, signalé, pas de copie", () => {
  const r = resolve(base, st("ici/Notes.md", 1), st("là/Notes.md", 1));
  assert.equal(r.kind, "merge");
  assert.equal((r as { path: string }).path, "là/Notes.md");
  assert.equal((r as { send: boolean }).send, false);
  assert.match((r as { note: string }).note, /l'autre appareil l'emporte/);
  // même déplacement des deux côtés : rien à signaler
  assert.deepEqual(resolve(base, st("x/Notes.md", 1), st("x/Notes.md", 1)), { kind: "remote" });
});

test("contenu changé des deux côtés : identique → adopté ; différent → copie de conflit", () => {
  assert.deepEqual(resolve(base, st("a/Notes.md", 7), st("a/Notes.md", 7)), { kind: "remote" });
  assert.equal(resolve(base, st("a/Notes.md", 2), st("a/Notes.md", 3)).kind, "conflict-copy");
});

test("supprimé d'un côté, modifié de l'autre : la modification l'emporte", () => {
  assert.equal(resolve(base, st("a/Notes.md", 2), st("a/Notes.md", null, true)).kind, "keep-local");
  assert.equal(resolve(base, st("b/Notes.md", 1), st("a/Notes.md", null, true)).kind, "keep-local");
  assert.equal(resolve(base, st("a/Notes.md", null, true), st("a/Notes.md", 2)).kind, "restore-remote");
  // supprimé des deux côtés, ou supprimé ailleurs sans modification ici : la suppression s'applique
  assert.deepEqual(resolve(base, st("a/Notes.md", null, true), st("a/Notes.md", null, true)), { kind: "remote" });
  assert.deepEqual(resolve(base, st("a/Notes.md", 1), st("a/Notes.md", null, true)), { kind: "remote" });
});

test("rien de changé ailleurs : la modification locale part telle quelle", () => {
  assert.deepEqual(resolve(base, st("c/Notes.md", 5), st("a/Notes.md", 1)), { kind: "merge", path: "c/Notes.md", content: "local", send: true, note: null });
});

test("nom de la copie de conflit ; seuil des suppressions massives", () => {
  assert.equal(conflictName("10 Dossiers/Dupont/Notes.md", "Portable", "2026-12-23"), "10 Dossiers/Dupont/Notes (conflit Portable 2026-12-23).md");
  assert.equal(conflictName("a/sans", "Poste: A", "2026-12-23"), "a/sans (conflit Poste- A 2026-12-23)");
  assert.equal(conflictName("a.b/c", "", "2026-12-23"), "a.b/c (conflit autre appareil 2026-12-23)");
  assert.ok(massDeletion(51, 10_000));
  assert.ok(!massDeletion(50, 10_000));
  assert.ok(massDeletion(11, 100));
  assert.ok(!massDeletion(10, 100));
  assert.ok(!massDeletion(5, 10));
});

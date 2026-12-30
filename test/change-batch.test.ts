import { test } from "node:test";
import * as assert from "node:assert/strict";
import { BatchState, MAX_WAIT_MS, QUIET_MS } from "../src/core/change-batch";
import { sortValuesChanged } from "../src/ui/case-view";
import type { TFile } from "obsidian";

// Changements regroupés : rien pendant l'indexation, un lot initial à sa fin, puis un lot par rafale.

const f = (path: string) => ({ path, name: path.split("/").pop() }) as unknown as TFile;

test("BatchState : rien pendant l'indexation, un seul lot initial à sa fin", () => {
  const s = new BatchState();
  for (let i = 0; i < 1000; i++) s.changed(f(`n${i}.md`), i);
  assert.equal(s.due(1_000_000), false, "indexation : jamais");
  s.indexed();
  assert.equal(s.due(1000), true, "fin d'indexation : tout de suite");
  const b = s.take();
  assert.equal(b.initial, true);
  assert.equal(b.files.length, 0, "rien retenu pendant l'indexation : recalcul complet");
  assert.equal(s.due(2_000_000), false, "plus rien à transmettre");
  s.indexed();
  assert.equal(s.due(2_000_000), false, "une seule fin d'indexation");
});

test("BatchState : un lot après le silence, ou au plus tard après MAX_WAIT_MS ; une note comptée une fois", () => {
  const s = new BatchState();
  s.indexed();
  s.take();
  s.changed(f("a.md"), 0);
  s.changed(f("a.md"), 100);
  assert.equal(s.due(100 + QUIET_MS - 1), false, "rafale en cours");
  assert.equal(s.due(100 + QUIET_MS), true, "silence");
  const b = s.take();
  assert.deepEqual(b.files.map((x) => x.path), ["a.md"]);
  assert.equal(b.initial, false);
  // saisie continue : lot au plus tard MAX_WAIT_MS après le premier changement
  for (let t = 0; t <= MAX_WAIT_MS; t += QUIET_MS / 2) s.changed(f("b.md"), 10_000 + t);
  assert.equal(s.due(10_000 + MAX_WAIT_MS), true);
  s.take();
  s.moved(50_000);
  assert.equal(s.due(50_000 + QUIET_MS), true);
  assert.equal(s.take().structural, true);
});

test("sortValuesChanged : retri seulement si une valeur de tri change ; notes sans effet ignorées", () => {
  const seen = new Map<string, string>();
  const dates: Record<string, string | null> = { "c1/_Correspondance.md": "2026-01-02", "x/_Piece.md": null };
  const valueOf = (x: { path: string }) => dates[x.path] ?? null;
  const files = [{ path: "c1/_Correspondance.md" }, { path: "x/_Piece.md" }];
  assert.equal(sortValuesChanged(files, seen, valueOf), true, "première valeur");
  assert.equal(sortValuesChanged(files, seen, valueOf), false, "inchangée : pas de retri");
  dates["c1/_Correspondance.md"] = "2026-01-03";
  assert.equal(sortValuesChanged(files, seen, valueOf), true, "date changée");
  assert.equal(sortValuesChanged([{ path: "x/_Piece.md" }], seen, valueOf), false, "note sans effet sur le tri");
});

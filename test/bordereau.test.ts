import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseBordereauRows, proposeNumbers } from "../src/bordereau";

// Règle 3 d'AGENTS.md : une pièce déjà communiquée garde son numéro, une nouvelle prend le suivant.

test("pièce déjà numérotée : numéro repris et verrouillé ; nouvelle : numéro suivant", () => {
  const existing = new Map([["a", 1], ["b", 2]]);
  const r = proposeNumbers(existing, ["b", "c", "a", "d"]);
  assert.deepEqual(r.get("b"), { num: 2, locked: true });
  assert.deepEqual(r.get("a"), { num: 1, locked: true });
  assert.deepEqual(r.get("c"), { num: 3, locked: false });
  assert.deepEqual(r.get("d"), { num: 4, locked: false });
});

test("numéro jamais réutilisé : on repart après le plus grand, même avec des trous", () => {
  const r = proposeNumbers(new Map([["a", 1], ["z", 7]]), ["n"]);
  assert.deepEqual(r.get("n"), { num: 8, locked: false });
});

test("premier bordereau : numérotation à partir de 1", () => {
  const r = proposeNumbers(new Map(), ["x", "y"]);
  assert.equal(r.get("x")!.num, 1);
  assert.equal(r.get("y")!.num, 2);
});

test("lecture du tableau d'un bordereau (barre du lien échappée)", () => {
  const md = [
    "| N° | Pièce | Description |",
    "|----|-------|-------------|",
    "| 01 | [[2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret de famille/_Piece\\|2018-01-25 Livret de famille]] | Livret |",
    "| 02 | [[Autre/_Piece]] | |",
    "texte libre",
  ].join("\n");
  assert.deepEqual(parseBordereauRows(md), [
    { num: 1, target: "2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret de famille/_Piece" },
    { num: 2, target: "Autre/_Piece" },
  ]);
});

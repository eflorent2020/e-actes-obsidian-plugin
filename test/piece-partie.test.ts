import { test } from "node:test";
import * as assert from "node:assert/strict";
import { partieChoices, renamedForPartie } from "../src/piece-partie";

// « Choisir la partie… » d'une pièce (src/piece-partie.ts).

test("nom du dossier de la pièce selon la partie : suffixe retiré, ajouté, rien pour « nous »", () => {
  assert.equal(renamedForPartie("2026-01-05 Facture", "nous", "adverse"), "2026-01-05 Facture (adverse)");
  assert.equal(renamedForPartie("2026-01-05 Facture (adverse)", "adverse", "nous"), "2026-01-05 Facture");
  assert.equal(renamedForPartie("Facture (adverse)", "adverse", "tiers"), "Facture (tiers)");
  assert.equal(renamedForPartie("Facture (note)", "nous", "adverse"), "Facture (note) (adverse)", "parenthèse du nom gardée");
});

test("choix : nous, adverse, puis la saisie en valeur libre", () => {
  assert.deepEqual(partieChoices("").map((c) => c.value), ["nous", "adverse", ""]);
  assert.deepEqual(partieChoices("adv").map((c) => c.value), ["adverse", "adv"]);
  assert.deepEqual(partieChoices("tiers").map((c) => c.label), ["Autre : tiers"]);
  assert.deepEqual(partieChoices("nous").map((c) => c.value), ["nous"]);
});

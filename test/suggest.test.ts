import { test } from "node:test";
import * as assert from "node:assert/strict";
import { MIN_ENUM, fold, matchValue, suggestNames } from "../src/suggest";
import { NATURES_ACTE } from "../src/schema";

// Autocomplétion commune (src/suggest.ts) : propriétés, fenêtres de création, contrôle, réglages.

test("fold / matchValue : sans casse ni accents ; valeur de la liste retrouvée telle qu'écrite", () => {
  assert.equal(fold("  Étude DUPRÉ "), "etude dupre");
  const dossiers = ["2026-014 Dupont c. Durand", "2026-015 Société Générale c. Élan"];
  assert.equal(matchValue(dossiers, "2026-015 societe generale c. elan"), "2026-015 Société Générale c. Élan");
  assert.equal(matchValue(dossiers, "2026-016"), null, "hors liste");
});

test("suggestNames : numéro ou nom de dossier, début de mot d'abord", () => {
  const dossiers = ["2026-014 Dupont c. Durand", "2026-015 Martin c. Dupuis", "2025-102 Leroy c. Dupont"];
  assert.deepEqual(suggestNames(dossiers, "2026"), ["2026-014 Dupont c. Durand", "2026-015 Martin c. Dupuis"]);
  assert.deepEqual(suggestNames(dossiers, "dupont"), ["2026-014 Dupont c. Durand", "2025-102 Leroy c. Dupont"]);
  assert.deepEqual(suggestNames(dossiers, "upui"), ["2026-015 Martin c. Dupuis"], "contenu, faute de début de mot");
});

test("seuil : les listes longues des fenêtres de création passent en autocomplétion", () => {
  assert.ok(NATURES_ACTE.length >= MIN_ENUM, "natures d'acte");
});

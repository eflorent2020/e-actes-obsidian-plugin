import { test } from "node:test";
import * as assert from "node:assert/strict";
import { pieceFilterCss, sideOf } from "../src/ui/piece-filter";

// Filtre des pièces dans l'explorateur (src/ui/piece-filter.ts).

test("côté d'une pièce : nous (ou vide), adverse, autre (valeur libre)", () => {
  assert.equal(sideOf("nous"), "nous");
  assert.equal(sideOf(""), "nous");
  assert.equal(sideOf(undefined), "nous");
  assert.equal(sideOf("Adverse"), "adverse");
  assert.equal(sideOf("tiers"), "autre");
});

test("feuille de style : pièces masquées, icône et nom du filtre ; rien sans filtre", () => {
  assert.equal(pieceFilterCss([]), "");
  const css = pieceFilterCss([{ path: "10 Dossiers/2026-001 A c. B/Pièces", side: "adverse", hidden: ["10 Dossiers/2026-001 A c. B/Pièces/Facture"] }]);
  assert.match(css, /nav-folder:has\(> \.nav-folder-title\[data-path="10 Dossiers\/2026-001 A c\. B\/Pièces\/Facture"\]\) \{ display: none; \}/);
  assert.match(css, /Pièces"\] \.nav-folder-title-content::after \{ content: "pièces adverses";/);
  assert.match(css, /::before \{\n  content: "";[\s\S]*--lcm-filter-mask/);
});

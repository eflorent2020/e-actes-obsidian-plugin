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

// Nouveau format : le bordereau est porté par la note d'acte (liste `pieces` + tableau du corps).
import { actePiecesTable, withActePieces } from "../src/bordereau";
import { CORRESPONDANCE_DE_L_ACTE } from "../src/vues-liees";

type Rows = Parameters<typeof actePiecesTable>[1];
const rows = [{ num: 1, piece: { folder: "2018-01-25 Livret", description: "Livret | famille" } }, { num: 100, piece: { folder: "Autre", description: "Autre" } }] as unknown as Rows;
const oldBase = '```base\nfilters:\n  and:\n    - \'type == "piece"\'\n    - file.hasLink(this.file)\n```';

test("tableau du bordereau de l'acte : numéros sur 2 ou 3 chiffres, barre du lien échappée, description nettoyée", () => {
  const t = actePiecesTable("2026-014 X", rows);
  assert.ok(t.includes("| 001 |") && t.includes("| 100 |"), t); // 3 chiffres car un numéro > 99
  assert.ok(t.includes("[[2026-014 X/Pièces/2018-01-25 Livret/_Piece\\|2018-01-25 Livret]]"), t);
  assert.ok(t.includes("Livret - famille"), t); // barre de la description remplacée
  assert.equal(actePiecesTable("c", []), "");
  assert.ok(actePiecesTable("c", [{ num: 2, piece: { folder: "P", description: "D" } }] as unknown as Rows).includes("| 02 |"));
});

test("withActePieces : tableau seul dans « ## Pièces » (pas de base), ancienne base retirée, annotations gardées, idempotent", () => {
  const md = `# Acte\n\n**Résumé :** x\n\n## Pièces\n${oldBase}\n\n## Correspondance\n${CORRESPONDANCE_DE_L_ACTE.block}\n`;
  const out = withActePieces(md, "2026-014 X", rows);
  assert.ok(out.includes("| 001 |"), out);
  assert.ok(!out.includes("```base\nfilters:\n  and:\n    - 'type == \"piece\"'"), out); // base des pièces retirée
  assert.ok(out.includes("**Résumé :** x") && out.includes("## Correspondance") && out.includes(CORRESPONDANCE_DE_L_ACTE.block), out);
  assert.equal(withActePieces(out, "2026-014 X", rows), out); // idempotent
  const annotated = withActePieces(`## Pièces\n${oldBase}\n\nnote manuelle\n`, "c", rows);
  assert.ok(annotated.includes("note manuelle") && !annotated.includes("```base"), annotated);
  const absent = withActePieces("# Acte\n", "c", rows);
  assert.ok(absent.includes("## Pièces") && absent.includes("| 001 |") && !absent.includes("```base"), absent);
});

import { aggregatePieceLinks } from "../src/bordereau";

test("aggregatePieceLinks : une pièce sert plusieurs actes / procédures ; liens dédoublonnés et triés", () => {
  const m = aggregatePieceLinks([
    { acte: "[[A1]]", procedure: "[[P1]]", pieces: ["piece1", "piece2"] },
    { acte: "[[A2]]", procedure: "[[P1]]", pieces: ["piece1"] },
    { acte: "[[A3]]", procedure: null, pieces: ["piece1"] },
  ]);
  assert.deepEqual(m.get("piece1"), { actes: ["[[A1]]", "[[A2]]", "[[A3]]"], procedures: ["[[P1]]"] });
  assert.deepEqual(m.get("piece2"), { actes: ["[[A1]]"], procedures: ["[[P1]]"] });
  assert.equal(m.get("absente"), undefined);
  assert.deepEqual(aggregatePieceLinks([]).size, 0);
});

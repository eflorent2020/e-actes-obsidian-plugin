import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ACTIONS_DEPART, actionSeeds } from "../src/catalogue-seeds";
import { CATALOGUES, catalogueCodes, catalogueFiles } from "../src/catalogues";
import { fakeVault } from "./helpers";

test("catalogue des actions : actions de départ par ordre alphabétique, une note par action (code = libellé)", () => {
  const codes = actionSeeds().map((a) => a.code);
  assert.equal(codes.length, ACTIONS_DEPART.length);
  assert.deepEqual(codes.slice(0, 5), ["A Faire", "A Penser", "A Préparer", "Absent", "Acheter"]);
  assert.equal(codes[codes.length - 1], "Vente");
  assert.deepEqual([...codes].sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" })), codes);
  const seeds = CATALOGUES.find((c) => c.id === "actions")!.seeds!({} as never);
  assert.equal(seeds.length, codes.length);
  assert.match(seeds.find((x) => x.name === "Rendez-vous téléphonique")!.content, /^type: action\ncode: Rendez-vous téléphonique\nlibelle: Rendez-vous téléphonique\nagenda: true/m);
});

test("catalogueFiles : notes du seul dossier du catalogue, sous-dossiers compris ; dossier absent ou vide → aucune", () => {
  const { app } = fakeVault({
    "60 Documentation/Matières/FAM.md": { fm: { code: "FAM" } },
    "60 Documentation/Matières/Civil/BAIL.md": { fm: { code: "BAIL" } },
    "60 Documentation/Matières/logo.png": {},
    "60 Documentation/Matières bis/X.md": { fm: { code: "X" } },
    "10 Dossiers/A/_Dossier.md": { fm: {} },
  });
  assert.deepEqual(catalogueFiles(app, "60 Documentation/Matières").map((f) => f.path).sort(), ["60 Documentation/Matières/Civil/BAIL.md", "60 Documentation/Matières/FAM.md"]);
  assert.deepEqual(catalogueCodes(app, "60 Documentation/Matières"), ["BAIL", "FAM"]);
  assert.deepEqual(catalogueFiles(app, "60 Documentation/Absent"), []);
  assert.deepEqual(catalogueFiles(app, ""), []);
});

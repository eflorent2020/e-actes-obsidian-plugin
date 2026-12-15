import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ACTIONS_DEPART, actionSeeds } from "../src/catalogue-seeds";
import { CATALOGUES } from "../src/catalogues";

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

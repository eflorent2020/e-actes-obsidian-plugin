import { test } from "node:test";
import * as assert from "node:assert/strict";
import { caOf, fold } from "../src/juridictions/judilibre-codes";

// Codes Judilibre des fiches de juridiction (src/juridictions/judilibre-codes.ts).

test("fold : minuscules sans accents, même longueur", () => {
  assert.equal(fold("Cour d’Appel de Nîmes"), "cour d'appel de nimes");
  assert.equal(fold("Œuvre").length, "Œuvre".length);
});

test("caOf : cour d'appel d'après la ville du siège, variantes d'écriture", () => {
  assert.equal(caOf("Lyon"), "ca_lyon");
  assert.equal(caOf("AIX-EN-PROVENCE"), "ca_aix_provence");
  assert.equal(caOf("Bourgoin-Jallieu"), null, "pas une cour d'appel");
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { procedureErrors } from "../src/procedure";
import { validate, withDefaults } from "../src/schema";

const proc = { nature: "divorce", juridiction: "", numero_rg: "", date_saisine: "2026-12-05", role_client: "", chambre: "" };

test("nouvelle procédure (et première procédure de « Nouveau dossier ») : statut par défaut, pas d'erreur", () => {
  // bug : « procedure.statut : valeur obligatoire » alors que statut prend « en cours » à la création
  assert.deepEqual(procedureErrors(proc, "2026-001 Test", false), []);
  assert.ok(procedureErrors({ ...proc, nature: "" }, "2026-001 Test", false).some((e) => e.includes("nature")));
});

test("valeurs par défaut : complètent les clés vides, ne remplacent pas une saisie", () => {
  assert.equal(withDefaults("procedure", {}).statut, "en cours");
  assert.equal(withDefaults("procedure", { statut: "" }).statut, "en cours");
  assert.equal(withDefaults("procedure", { statut: "jugée" }).statut, "jugée");
  // contrôle d'une note existante : sans withDefaults, un statut vide reste signalé
  assert.ok(validate("procedure", { ...proc, dossier: "x" }, false).some((e) => e.includes("statut")));
});

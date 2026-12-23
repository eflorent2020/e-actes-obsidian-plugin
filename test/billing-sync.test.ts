import { test } from "node:test";
import * as assert from "node:assert/strict";
import { billingBody, billingKey, problemText, publishMessage, refusalOf } from "../src/billing-sync";

// Identité de facturation publiée sur le compte : réglages « Facturation » d'abord, fiche de l'avocat ensuite.

const cabinet = { cabinetRaisonSociale: "SCP Florent", cabinetAdresse: "18 rue de la Loi", cabinetCodePostal: "75007", cabinetVille: "Paris", cabinetSiret: "732 829 320 00074", cabinetTva: "FR44732829320" };
const empty = { cabinetRaisonSociale: "", cabinetAdresse: "", cabinetCodePostal: "", cabinetVille: "", cabinetSiret: "", cabinetTva: "" };

test("réglages complets : corps prêt, SIREN tiré du SIRET, adresse sur deux lignes", () => {
  const { body, missing } = billingBody(cabinet, {});
  assert.deepEqual(missing, []);
  assert.deepEqual(body, { company: "SCP Florent", address: "18 rue de la Loi\n75007 Paris", siren: "732829320", siret: "73282932000074", vatNumber: "FR44732829320" });
});

test("la fiche de l'avocat complète ce que les réglages n'ont pas", () => {
  const fiche = { civilite: "Maître", prenom: "Jeanne", nom: "Martin", cabinet: "", adresse: "3 quai Saint-Antoine 69002 Lyon" };
  const { body } = billingBody({ ...empty, cabinetSiret: "73282932000074" }, fiche);
  assert.equal(body?.company, "Maître Jeanne Martin");
  assert.equal(body?.address, "3 quai Saint-Antoine 69002 Lyon");
  assert.equal(body?.vatNumber, null);
  assert.equal(billingBody({ ...empty, cabinetSiret: "73282932000074" }, { ...fiche, cabinet: "Cabinet Martin" }).body?.company, "Cabinet Martin");
});

test("ce qui manque est dit ; empreinte stable", () => {
  const { body, missing } = billingBody(empty, {});
  assert.equal(body, null);
  assert.equal(missing.length, 3);
  assert.match(missing[2], /SIRET/);
  assert.equal(billingBody({ ...cabinet, cabinetSiret: "732829320" }, {}).body?.siret, null); // SIREN seul : pas de SIRET
  const a = billingBody(cabinet, {}).body!;
  assert.equal(billingKey(a), billingKey({ ...a }));
  assert.notEqual(billingKey(a), billingKey({ ...a, vatNumber: null }));
});

test("raison d'un refus de l'API", () => {
  assert.equal(problemText(400, JSON.stringify({ errors: [{ field: "siren", message: "SIREN invalide" }] })), "SIREN invalide");
  assert.equal(problemText(426, JSON.stringify({ detail: "Update the e-actes plugin" })), "Update the e-actes plugin");
  assert.equal(problemText(502, "<html>"), "HTTP 502");
});

test("refus du compte et messages affichés", () => {
  assert.equal(refusalOf("forbidden", "x"), "needs-consent");
  assert.equal(refusalOf("sign_in_required", "x"), "signed-out");
  assert.deepEqual(refusalOf(null, "réseau coupé"), { error: "réseau coupé" });
  assert.match(publishMessage("needs-consent").text, /autorisé à nouveau/);
  assert.match(publishMessage("signed-out").text, /pas connecté/);
  assert.deepEqual(publishMessage({ error: "SIREN invalide" }), { text: "Non publiée : SIREN invalide.", retry: true });
});

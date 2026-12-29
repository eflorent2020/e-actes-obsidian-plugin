import { test } from "node:test";
import * as assert from "node:assert/strict";
import { cabinetFromFiche } from "../src/cabinet";
import { billingBody, billingKey, ficheFromAccount, luhn, problemText, publishMessage, refusalOf } from "../src/billing-sync";

// Identité de facturation publiée sur le compte : fiche de l'avocat par défaut (src/cabinet.ts).

const cabinet = cabinetFromFiche({ cabinet: "SCP Florent", adresse: "18 rue de la Loi", code_postal: "75007", ville: "Paris", siret: "732 829 320 00074", tva_intracommunautaire: "FR44732829320" });
const empty = cabinetFromFiche({});

test("fiche complète : corps prêt, SIREN tiré du SIRET, adresse champ par champ", () => {
  const { body, missing } = billingBody(cabinet);
  assert.deepEqual(missing, []);
  assert.deepEqual(body, {
    company: "SCP Florent",
    address: { line1: "18 rue de la Loi", line2: null, postalCode: "75007", city: "Paris", country: "FR" },
    siren: "732829320",
    siret: "73282932000074",
    vatNumber: "FR44732829320",
  });
  // plusieurs lignes de rue : la première, puis le complément
  const two = billingBody({ ...cabinet, adresse: "18 rue de la Loi\nBâtiment B\n2e étage" }).body!;
  assert.deepEqual(two.address, { line1: "18 rue de la Loi", line2: "Bâtiment B, 2e étage", postalCode: "75007", city: "Paris", country: "FR" });
  // sans ville : rien n'est envoyé
  assert.match(billingBody({ ...cabinet, ville: "" }).missing.join(), /adresse/);
});

test("ce qui manque est dit ; empreinte stable", () => {
  const { body, missing } = billingBody(empty);
  assert.equal(body, null);
  assert.equal(missing.length, 3);
  assert.match(missing[2], /siret/);
  assert.equal(billingBody({ ...cabinet, siret: "732829320" }).body?.siret, null); // SIREN seul : pas de SIRET
  const a = billingBody(cabinet).body!;
  assert.equal(billingKey(a), billingKey({ ...a }));
  assert.notEqual(billingKey(a), billingKey({ ...a, vatNumber: null }));
});

test("raison d'un refus de l'API", () => {
  assert.equal(problemText(400, JSON.stringify({ errors: [{ field: "siren", message: "SIREN invalide" }] })), "SIREN invalide");
  assert.equal(problemText(426, JSON.stringify({ detail: "Update the Alex plugin" })), "Update the Alex plugin");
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

test("SIRET mal saisi : refusé avant l'envoi, la propriété à corriger nommée", () => {
  assert.ok(luhn("529672735"));
  assert.ok(luhn("73282932000074"));
  assert.ok(!luhn("123456789"));
  assert.ok(!luhn(""));
  const bad = billingBody({ ...cabinet, siret: "12345678910123" });
  assert.equal(bad.body, null);
  assert.match(bad.missing[0], /SIREN 123456789 n'est pas valide/);
  assert.match(billingBody({ ...cabinet, siret: "73282932000075" }).missing[0], /73282932000075 n'est pas valide/);
  assert.deepEqual(billingBody({ ...cabinet, siret: "529672735" }).missing, []);
});

test("coffre neuf : la fiche de l'avocat reprend l'identité du compte", () => {
  const fiche = ficheFromAccount({
    email: "maitre@cabinet.fr",
    billing: { company: "SCP Florent", address: { line1: "18 rue de la Loi", line2: "Bâtiment B", postalCode: "75007", city: "Paris", country: "FR" }, siren: "732829320", siret: "73282932000074", vatNumber: "FR44732829320" },
  });
  assert.deepEqual(fiche, { email: "maitre@cabinet.fr", cabinet: "SCP Florent", adresse: "18 rue de la Loi\nBâtiment B", code_postal: "75007", ville: "Paris", siret: "73282932000074", tva_intracommunautaire: "FR44732829320" });
  // sans SIRET : le SIREN ; sans identité de facturation : le courriel seul
  assert.equal(ficheFromAccount({ email: "a@b.fr", billing: { company: "X", address: { line1: "1 rue", postalCode: "69002", city: "Lyon" }, siren: "732829320", siret: null } }).siret, "732829320");
  assert.deepEqual(ficheFromAccount({ email: "a@b.fr", billing: null }), { email: "a@b.fr" });
  // l'aller-retour avec billingBody garde l'adresse champ par champ
  const back = billingBody(cabinetFromFiche({ ...ficheFromAccount({ email: "", billing: { company: "SCP Florent", address: { line1: "18 rue de la Loi", postalCode: "75007", city: "Paris" }, siren: "732829320", siret: "73282932000074" } }) })).body!;
  assert.deepEqual(back.address, { line1: "18 rue de la Loi", line2: null, postalCode: "75007", city: "Paris", country: "FR" });
});

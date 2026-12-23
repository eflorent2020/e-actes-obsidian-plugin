import { test } from "node:test";
import * as assert from "node:assert/strict";
import { cabinetFromFiche } from "../src/cabinet";
import { OBSOLETE_KEYS, hasObsoleteKeys } from "../src/core/store";
import { fieldIssues, renderFrontmatter } from "../src/schema";

// Identité du cabinet : fiche de l'avocat par défaut ; anciens réglages retirés.

test("fiche de l'avocat : raison sociale, adresse, SIRET sans espace, zéros de tête rétablis", () => {
  const c = cabinetFromFiche({ civilite: "Maître", prenom: "Jeanne", nom: "Martin", adresse: " 3 quai Saint-Antoine ", code_postal: 6000, ville: "Nice", siret: "529 672 735 00012", tva_intracommunautaire: "fr 12 529672735", barreau: "Nice" });
  assert.equal(c.raisonSociale, "Maître Jeanne Martin", "sans propriété cabinet : le nom de l'avocat");
  assert.equal(c.adresse, "3 quai Saint-Antoine");
  assert.equal(c.codePostal, "06000");
  assert.equal(c.siret, "52967273500012");
  assert.equal(c.tva, "FR12529672735");
  assert.equal(cabinetFromFiche({ cabinet: "SCP Martin", nom: "Martin" }).raisonSociale, "SCP Martin");
  assert.equal(cabinetFromFiche({ siret: 52967273500012 }).siret, "52967273500012");
  assert.deepEqual(cabinetFromFiche({}), { raisonSociale: "", adresse: "", codePostal: "", ville: "", siret: "", tva: "", barreau: "", iban: "", bic: "" });
});

test("anciens réglages d'identité retirés de data.json", () => {
  assert.ok(hasObsoleteKeys({ cabinetSiret: "52967273500012" }, {}));
  assert.ok(OBSOLETE_KEYS.includes("cabinetRaisonSociale"));
});

test("schéma : propriétés de facturation sur une fiche d'avocat, facultatives, absentes ailleurs", () => {
  const avocat = renderFrontmatter("personne", { type: "personne", role: "avocat", civilite: "Maître", prenom: "Jeanne", nom: "Martin" });
  for (const k of ["code_postal:", "ville:", "siret:", "iban:", "bic:", "barreau:", "site_internet:"]) assert.ok(avocat.includes(k), k);
  const client = renderFrontmatter("personne", { type: "personne", role: "expert", nom: "X" });
  assert.ok(!client.includes("siret:"));
  assert.deepEqual(fieldIssues("personne", { role: "avocat", civilite: "Maître", prenom: "J", nom: "M", siret: "" }), []);
  assert.deepEqual(fieldIssues("personne", { role: "avocat", siret: "529 672 735 00012" }), []);
  assert.equal(fieldIssues("personne", { role: "avocat", siret: "5296727" }).length, 1);
});

test("changer d'avocat par défaut : la question dit ce qui change", async () => {
  const { lawyerChangeText } = await import("../src/settings");
  assert.match(lawyerChangeText("Me A", "", false), /^Retirer « Me A »/);
  assert.match(lawyerChangeText("Me A", "", false), /ne peuvent plus être émises/);
  assert.match(lawyerChangeText("Me A", "Me B", true), /^Remplacer « Me A » par « Me B »/);
  assert.doesNotMatch(lawyerChangeText("Me A", "Me B", true), /pas encore de fiche/);
  assert.match(lawyerChangeText("Me A", "Me C", false), /pas encore de fiche « Me C »/);
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { procedureErrors } from "../src/procedure";
import { validate, withDefaults } from "../src/schema";

const proc = { nature: "divorce", juridiction: "", numero_rg: "", date_saisine: "2026-12-05", role_client: "", chambre: "" };

test("nouvelle procédure : statut par défaut, pas d'erreur", () => {
  // bug : « procedure.statut : valeur obligatoire » alors que statut prend « en cours » à la création
  assert.deepEqual(procedureErrors(proc, "2026-001 Test"), []);
  assert.ok(procedureErrors({ ...proc, nature: "" }, "2026-001 Test").some((e) => e.includes("nature")));
});

test("valeurs par défaut : complètent les clés vides, ne remplacent pas une saisie", () => {
  assert.equal(withDefaults("procedure", {}).statut, "en cours");
  assert.equal(withDefaults("procedure", { statut: "" }).statut, "en cours");
  assert.equal(withDefaults("procedure", { statut: "jugée" }).statut, "jugée");
  // contrôle d'une note existante : sans withDefaults, un statut vide reste signalé
  assert.ok(validate("procedure", { ...proc, dossier: "x" }).some((e) => e.includes("statut")));
});

test("personne : identité obligatoire pour client/adverse seulement, facultative pour les autres rôles", () => {
  const requis = ["civilite", "prenom", "nom", "domicile_adresse_ligne1", "domicile_code_postal", "domicile_ville", "nationalite", "date_naissance", "naissance_ville"];
  const facultatifs = ["nom_naissance", "domicile_pays", "naissance_departement", "naissance_pays", "profession"];
  // client / adverse / partie adverse, fiche vide → tous les obligatoires signalés, aucun facultatif
  for (const role of ["client", "adverse", "partie adverse"]) {
    const errs = validate("personne", { role });
    for (const k of requis) assert.ok(errs.some((e) => e.includes(`personne.${k}`)), `${k} doit être obligatoire pour ${role}`);
    for (const k of facultatifs) assert.ok(!errs.some((e) => e.includes(`personne.${k}`)), `${k} ne doit pas être obligatoire`);
  }
  // autres rôles (avocat, notaire…) → identité non obligatoire
  for (const role of ["avocat", "notaire", "expert"]) {
    const errs = validate("personne", { role });
    for (const k of requis) assert.ok(!errs.some((e) => e.includes(`personne.${k}`)), `${k} non obligatoire pour ${role}`);
  }
  // fiche client remplie → plus d'erreur sur les obligatoires
  const plein = { role: "client", civilite: "Monsieur", prenom: "Jean", nom: "Dupont", domicile_adresse_ligne1: "1 rue X", domicile_code_postal: "69006", domicile_ville: "Lyon", nationalite: "française", date_naissance: "1980-01-01", naissance_ville: "Lyon" };
  const errs2 = validate("personne", plein);
  for (const k of requis) assert.ok(!errs2.some((e) => e.includes(`personne.${k}`)), `${k} rempli ne doit plus être signalé`);
  // date de naissance au mauvais format → signalée
  assert.ok(validate("personne", { ...plein, date_naissance: "01/01/1980" }).some((e) => e.includes("personne.date_naissance")));
  // civilité hors liste fermée → signalée
  assert.ok(validate("personne", { ...plein, civilite: "Docteur" }).some((e) => e.includes("personne.civilite")));
});

// ---------------------------------------------------------------- propriétés validées le 2026-12-07 (anciennement « proposées »)

import { SCHEMA, appliesTo, fieldsOf, renderFrontmatter } from "../src/schema";

test("propriétés validées : écrites dans les nouvelles notes", () => {
  const keys = (t: Parameters<typeof fieldsOf>[0]) => fieldsOf(t).map(([k]) => k);
  for (const k of ["clients_associes", "autres_adverses", "tiers", "avocat_charge", "mode_honoraires", "taux_horaire", "montant_forfait", "aj_numero", "cote_archive"]) assert.ok(keys("dossier").includes(k), k);
  for (const k of ["nature", "barreau", "formule_politesse"]) assert.ok(keys("personne").includes(k), k);
  assert.ok(keys("juridiction").includes("alias"));
  assert.ok(!keys("dossier").includes("honoraires"), "renommée mode_honoraires");
  assert.ok(!keys("dossier").includes("numdos_legacy") && !keys("personne").includes("id_redactes"), "anciennes propriétés proposées : retirées du schéma");
  const fm = renderFrontmatter("dossier", { numero_dossier: "2026-047" });
  assert.match(fm, /\nclients_associes: \[\]\n/);
  assert.match(fm, /\nmode_honoraires: *\n/);
});

test("procédure : date de saisine facultative", () => {
  assert.deepEqual(procedureErrors({ ...proc, date_saisine: "" }, "2026-014 Dupont c. Dupont").filter((e) => e.includes("date_saisine")), []);
});

test("personne : état civil et domicile seulement pour un client ou une partie adverse (onlyWhen)", () => {
  const ETAT_CIVIL = ["nom_naissance", "domicile_adresse_ligne1", "domicile_code_postal", "domicile_ville", "domicile_pays", "nationalite", "date_naissance", "naissance_ville", "naissance_departement", "naissance_pays", "profession"];
  const avocat = renderFrontmatter("personne", { role: "avocat" });
  for (const k of ETAT_CIVIL) assert.ok(!avocat.includes(`\n${k}:`), `avocat sans ${k}`);
  assert.ok(avocat.includes("\nnom:") && avocat.includes("\ncivilite:") && avocat.includes("\nbarreau:"), "identité et champs d'avocat gardés");
  const client = renderFrontmatter("personne", { role: "Client" });
  for (const k of ETAT_CIVIL) assert.ok(client.includes(`\n${k}:`), `client avec ${k}`);
  // une valeur saisie reste écrite, même sans objet
  assert.ok(renderFrontmatter("personne", { role: "expert", profession: "architecte" }).includes("\nprofession: architecte"));
  // contrôle : état civil exigé pour une partie adverse, pas pour un expert
  assert.ok(validate("personne", { role: "adverse" }).some((m) => m.includes("date_naissance")));
  assert.ok(!validate("personne", { role: "expert" }).some((m) => m.includes("date_naissance") || m.includes("domicile_ville")));
  // famille et organismes : facultatifs (jamais exigés ni écrits vides), seulement pour les parties
  const FAMILLE = ["date_mariage", "lieu_mariage", "regime_matrimonial", "numero_securite_sociale", "numero_caf", "enfant_1_prenoms", "enfant_5_prenoms"];
  for (const k of FAMILLE) {
    assert.ok(!client.includes(`\n${k}:`), `client sans ${k} vide`);
    assert.ok(appliesTo(SCHEMA.personne[k], { role: "client" }) && !appliesTo(SCHEMA.personne[k], { role: "avocat" }), `${k} réservé aux parties`);
  }
  assert.ok(!validate("personne", { role: "client" }).some((m) => FAMILLE.some((k) => m.includes(k))));
  assert.ok(renderFrontmatter("personne", { role: "client", date_mariage: "1985-06-01" }).includes("\ndate_mariage: 1985-06-01"));
  assert.ok(validate("personne", { role: "client", date_mariage: "01/06/1985" }).some((m) => m.includes("date_mariage")));
  assert.ok(appliesTo(SCHEMA.personne.nationalite, { role: "partie adverse" }) && !appliesTo(SCHEMA.personne.nationalite, { role: "notaire" }));
});

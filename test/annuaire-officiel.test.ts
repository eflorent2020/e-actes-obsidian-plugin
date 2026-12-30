import { test } from "node:test";
import * as assert from "node:assert/strict";
import { communeOf, horairesOf, normalizeDepartement, ressortOf, toOfficialCourt, villeOf } from "../src/juridictions/annuaire-officiel";

const rec = (nom: string, type: string, insee: string, communes: string[] = [], extra: Record<string, string> = {}) => ({
  id: `id-${nom}`,
  nom,
  code_insee_commune: insee,
  pivot: JSON.stringify([{ type_service_local: type, code_insee_commune: communes.length ? communes : [insee] }]),
  ...extra,
});

test("annuaire officiel : ville d'après le nom officiel", () => {
  assert.equal(villeOf("Tribunal judiciaire de Lyon"), "Lyon");
  assert.equal(villeOf("Cour d'appel d'Aix-en-Provence"), "Aix-en-Provence");
  assert.equal(villeOf("Tribunal judiciaire de Villefranche-sur-Saône"), "Villefranche-sur-Saône");
  assert.equal(villeOf("Tribunal administratif - Lyon"), "Lyon");
  assert.equal(villeOf("Conseil de prud'hommes du Havre"), "Havre");
});

test("annuaire officiel : horaires lisibles", () => {
  const p = JSON.stringify([{ nom_jour_debut: "Lundi", nom_jour_fin: "Vendredi", valeur_heure_debut_1: "08:45:00", valeur_heure_fin_1: "12:00:00", valeur_heure_debut_2: "13:30:00", valeur_heure_fin_2: "17:00:00", commentaire: "" }]);
  assert.equal(horairesOf(p), "Lundi-Vendredi 08:45-12:00, 13:30-17:00");
  assert.equal(horairesOf(null), "");
  assert.equal(horairesOf("pas du json"), "");
});

test("annuaire officiel : enregistrement → fiche (type, nom usuel, téléphone, site du ministère écarté)", () => {
  const c = toOfficialCourt(
    rec("Tribunal judiciaire de Lyon", "tgi", "69383", [], {
      telephone: JSON.stringify([{ valeur: "04 72 60 70 12" }]),
      site_internet: JSON.stringify([{ valeur: "http://www.justice.gouv.fr/" }]),
      adresse_courriel: "None",
    })
  )!;
  assert.equal(c.court, "TJ Lyon");
  assert.equal(c.type_juridiction, "tribunal judiciaire");
  assert.equal(c.telephone, "04 72 60 70 12");
  assert.equal(c.site_internet, "");
  assert.equal(c.email, "");
  assert.equal(c.communication, "RPVA");
  assert.equal(toOfficialCourt(rec("Point-justice de Bron", "point_justice", "69029")), null, "type non retenu");
});

test("annuaire officiel : cour du ressort (arrondissements de Lyon, cour administrative d'appel pour un TA)", () => {
  const ca = toOfficialCourt(rec("Cour d'appel de Lyon", "cour_appel", "69385", ["01053", "69383", "69264"]))!;
  const caa = toOfficialCourt(rec("Cour administrative d'appel - Lyon", "caa", "69383", ["69383", "69123"]))!;
  const tj = toOfficialCourt(rec("Tribunal judiciaire de Villefranche-sur-Saône", "tgi", "69264"))!;
  const ta = toOfficialCourt(rec("Tribunal administratif - Lyon", "ta", "69383"))!;
  assert.equal(ressortOf(tj, [caa, ca])?.court, "CA Lyon");
  assert.equal(ressortOf(ta, [ca, caa])?.court, "CAA Lyon");
  assert.equal(ressortOf(ca, [ca]), null, "une cour n'a pas de ressort au-dessus");
  assert.equal(communeOf("69383"), "69123");
  assert.equal(communeOf("75108"), "75056");
  assert.equal(communeOf("13210"), "13055");
  assert.equal(communeOf("01053"), "01053");
});

test("annuaire officiel : département", () => {
  assert.equal(normalizeDepartement("69"), "69");
  assert.equal(normalizeDepartement("1"), "01");
  assert.equal(normalizeDepartement("2a"), "2A");
  assert.equal(normalizeDepartement("974"), "974");
  for (const bad of ["20", "00", "96", "977", "abc", ""]) assert.equal(normalizeDepartement(bad), null, bad);
});

test("Nouvelle juridiction : synthèse de la recherche et bouton « Ajouter les fiches » (legal design)", async () => {
  const { foundSummary, addAllLabel } = await import("../src/annuaire");
  assert.equal(foundSummary(4, 0, 4), "4 juridictions trouvées : toutes nouvelles.");
  assert.equal(foundSummary(4, 1, 4), "4 juridictions trouvées : 3 nouvelles, 1 déjà dans vos fiches.");
  assert.equal(foundSummary(1, 1, 1), "1 juridiction trouvée : déjà dans vos fiches.");
  assert.equal(foundSummary(10, 0, 23), "10 juridictions trouvées (sur 23 : précisez la recherche pour voir les autres) : toutes nouvelles.");
  assert.equal(addAllLabel(4, 1), "Ajouter les 4 fiches");
  assert.equal(addAllLabel(1, 0), "Ajouter la fiche");
  assert.equal(addAllLabel(3, 3), "Compléter les 3 fiches", "tout existe : rien n'est créé");
});

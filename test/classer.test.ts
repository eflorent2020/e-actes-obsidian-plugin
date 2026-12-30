import { test } from "node:test";
import * as assert from "node:assert/strict";
import { commonPartie, defaultPartie, isTechnicalFile, partieLabel, pieceDescription, previewable } from "../src/classer";
import { pieceName } from "../src/schema";
import { linkedName } from "../src/import";





test("nom de fiche d'un lien", () => {
  assert.equal(linkedName("[[40 Personnes/Avocats/Me Martin|Me Martin]]"), "Me Martin");
  assert.equal(linkedName("[[Jean Dupont]]"), "Jean Dupont");
  assert.equal(linkedName("Greffe <g@j.fr>"), "");
});

test("assistant : fichiers techniques, description de pièce, partie, aperçu", () => {
  for (const n of ["winmail.dat", "invite.ics", "Me Martin.vcf", "smime.p7s"]) assert.ok(isTechnicalFile(n), n);
  for (const n of ["Conclusions.pdf", "contrat.p7m", "photo.jpg"]) assert.ok(!isTechnicalFile(n), n);
  assert.equal(pieceDescription("2026-11-27 Avis_d_imposition_2025.pdf"), "Avis d imposition 2025");
  assert.equal(pieceDescription("Livret de famille.PDF"), "Livret de famille");
  assert.equal(defaultPartie(true, { role: "avocat adverse" }), "adverse");
  assert.equal(defaultPartie(true, { role: "partie adverse" }), "adverse");
  assert.equal(defaultPartie(true, { role: "client" }), "nous");
  assert.equal(defaultPartie(true, null), "nous");
  assert.equal(defaultPartie(false, { role: "avocat adverse" }), "nous", "courriel envoyé : nos pièces");
  assert.ok(previewable("PDF") && previewable("jpeg") && !previewable("docx"));
});



test("partie d'une pièce : nous, adverse, ou valeur libre (« Autre… ») ; libellé et nom du dossier de la pièce", () => {
  assert.equal(partieLabel("nous"), "notre pièce");
  assert.equal(partieLabel("adverse"), "pièce adverse");
  assert.equal(partieLabel("tiers"), "pièce de : tiers");
  assert.equal(pieceName("nous", "Facture", "2026-12-30"), "2026-12-30 Facture");
  assert.equal(pieceName("adverse", "Facture"), "Facture (adverse)");
  assert.equal(pieceName("intervenant", "Facture"), "Facture (intervenant)");
});

test("commonPartie : la partie commune aux pièces cochées, null si elles diffèrent ou s'il n'y en a aucune", () => {
  assert.equal(commonPartie(["nous", "nous"]), "nous");
  assert.equal(commonPartie(["intervenant"]), "intervenant");
  assert.equal(commonPartie(["nous", "adverse"]), null);
  assert.equal(commonPartie([]), null);
});

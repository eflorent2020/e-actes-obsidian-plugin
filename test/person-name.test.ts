import { test } from "node:test";
import * as assert from "node:assert/strict";
import { formatPersonName, missingIdentity, personIdentity } from "../src/person-name";

// Assistant « Nouveau dossier » : fiches Client, Partie adverse, Avocat adverse avec majuscule initiale et nom rempli.

test("formatPersonName : majuscule initiale de chaque nom, le reste gardé tel que saisi", () => {
  assert.equal(formatPersonName("dupont"), "Dupont");
  assert.equal(formatPersonName("  jean-pierre   dupont "), "Jean-Pierre Dupont");
  assert.equal(formatPersonName("jean DUPONT"), "Jean DUPONT", "capitales gardées");
  assert.equal(formatPersonName("me martin"), "Me Martin");
  assert.equal(formatPersonName("maître martin"), "Me Martin");
  assert.equal(formatPersonName("mme claire durand"), "Mme Claire Durand");
  assert.equal(formatPersonName("jean de la tour"), "Jean de la Tour", "particule laissée telle que saisie");
  assert.equal(formatPersonName("Jean de La Tour"), "Jean de La Tour");
  assert.equal(formatPersonName("de gaulle"), "De Gaulle", "particule en tête : majuscule");
  assert.equal(formatPersonName("pierre d'artagnan"), "Pierre d'Artagnan");
  assert.equal(formatPersonName("o'neil"), "O'Neil");
  assert.equal(formatPersonName("sci les tilleuls"), "SCI les Tilleuls");
  assert.equal(formatPersonName("élodie"), "Élodie");
  assert.equal(formatPersonName(""), "");
});

test("personIdentity : civilité, prénom et nom de la fiche", () => {
  assert.deepEqual(personIdentity("dupont", "client"), { civilite: "", prenom: "", nom: "Dupont" });
  assert.deepEqual(personIdentity("jean dupont", "client"), { civilite: "", prenom: "Jean", nom: "Dupont" });
  assert.deepEqual(personIdentity("Jean-Pierre DUPONT MARTIN", "adverse"), { civilite: "", prenom: "Jean-Pierre", nom: "DUPONT MARTIN" });
  assert.deepEqual(personIdentity("mme claire durand", "adverse"), { civilite: "Madame", prenom: "Claire", nom: "Durand" });
  assert.deepEqual(personIdentity("Jean de La Tour", "client"), { civilite: "", prenom: "Jean", nom: "de La Tour" });
  assert.deepEqual(personIdentity("me martin", "avocat"), { civilite: "Maître", prenom: "", nom: "Martin" });
  assert.deepEqual(personIdentity("lunettes", "avocat"), { civilite: "Maître", prenom: "", nom: "Lunettes" }, "avocat : Maître par défaut");
  assert.deepEqual(personIdentity("sci les tilleuls", "adverse"), { civilite: "", prenom: "", nom: "SCI les Tilleuls" });
});

test("missingIdentity : seulement les propriétés vides d'une fiche existante", () => {
  const id = { civilite: "Maître", prenom: "", nom: "Lunettes" };
  assert.deepEqual(missingIdentity({ civilite: null, prenom: null, nom: "" }, id), { civilite: "Maître", nom: "Lunettes" });
  assert.deepEqual(missingIdentity({ civilite: "Madame", nom: "Lunettes-Martin" }, id), {}, "jamais écrasé");
  assert.deepEqual(missingIdentity(undefined, id), { civilite: "Maître", nom: "Lunettes" });
});

test("acte : commissaire de justice facultatif (ligne vide dans les nouveaux actes, jamais exigé), autocomplétion", async () => {
  const { renderFrontmatter, requiredKeys, SCHEMA } = await import("../src/schema");
  const { commissaireCandidates, suggestNames } = await import("../src/person-picker");
  const fm = renderFrontmatter("acte", { nature: "Assignation", partie: "nous", date: "2026-12-26" });
  assert.match(fm, /\ncommissaire_justice:\n/, "ligne présente, vide, dans un nouvel acte");
  assert.ok(!requiredKeys("acte").some(([k]) => k === "commissaire_justice"), "jamais exigé : actes existants non signalés");
  assert.ok(!renderFrontmatter("acte", {}).includes("modele:"), "les autres clés facultatives restent absentes");
  assert.ok(SCHEMA.personne.role.values?.includes("commissaire de justice"));
  assert.ok(!SCHEMA.personne.role.values?.some((v) => /huissier/i.test(v)), "pas de rôle « huissier »");
  const cards = [
    { name: "Me Élodie Martin", role: "commissaire de justice" },
    { name: "SCP Dupré et Associés", role: "Commissaire de justice" },
    { name: "Dr Expert", role: "expert" },
  ];
  assert.deepEqual(commissaireCandidates(cards), ["Me Élodie Martin", "SCP Dupré et Associés"], "seulement les commissaires");
  assert.deepEqual(commissaireCandidates([{ name: "Ancienne fiche", role: undefined }]), ["Ancienne fiche"], "aucun : tous les intervenants");
  const names = ["Me Élodie Martin", "SCP Dupré et Associés", "Étude Lamartine"];
  assert.deepEqual(suggestNames(names, "mar"), ["Me Élodie Martin", "Étude Lamartine"], "début de mot d'abord, puis contenu");
  assert.deepEqual(suggestNames(names, "dupre"), ["SCP Dupré et Associés"], "sans accents");
  assert.deepEqual(suggestNames(names, ""), names);
});

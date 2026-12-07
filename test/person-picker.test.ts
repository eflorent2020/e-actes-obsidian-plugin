import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DOSSIER_PERSON_PICKERS, candidateNames, chosenNames, linkTargetName, pickedValue } from "../src/person-picker";
import { sourceFolder } from "../src/dossier";
import { SCHEMA } from "../src/schema";
import { DEFAULT_SETTINGS } from "../src/settings";

// _Dossier.md : clients associés, autres parties adverses, tiers, avocat en charge choisis dans l'annuaire (src/person-picker.ts).

test("rubriques de l'annuaire : une par propriété, cohérentes avec le schéma", () => {
  const s = { ...DEFAULT_SETTINGS };
  assert.deepEqual(
    DOSSIER_PERSON_PICKERS.map((p) => [p.key, sourceFolder(s, p.from), p.multiple]),
    [
      ["clients_associes", "40 Personnes/Clients", true],
      ["autres_adverses", "40 Personnes/Parties adverses", true],
      ["tiers", "40 Personnes/Experts et intervenants", true],
      ["avocat_charge", "40 Personnes/Avocats", false],
    ]
  );
  for (const p of DOSSIER_PERSON_PICKERS) {
    assert.equal(SCHEMA.dossier[p.key].from, p.from, p.key);
    assert.equal(SCHEMA.dossier[p.key].kind, p.multiple ? "list" : "link", p.key);
  }
});

test("linkTargetName / chosenNames : liens (chemin, alias), texte, liste ou valeur seule, doublons", () => {
  assert.equal(linkTargetName("[[40 Personnes/Clients/Jean Dupont|Jean]]"), "Jean Dupont");
  assert.equal(linkTargetName("[[Me Martin]]"), "Me Martin");
  assert.equal(linkTargetName("Marie Dupont"), "Marie Dupont");
  assert.deepEqual(chosenNames(["[[Jean Dupont]]", "[[40 Personnes/Clients/Jean Dupont.md|J]]", "[[Paul Durand]]"]), ["Jean Dupont", "Paul Durand"]);
  assert.deepEqual(chosenNames("[[Me Martin]]"), ["Me Martin"]);
  assert.deepEqual(chosenNames(""), []);
  assert.deepEqual(chosenNames(null), []);
});

test("pickedValue : liste de liens, ou un seul lien (vide si aucun)", () => {
  assert.deepEqual(pickedValue(["Jean Dupont", "Paul Durand"], true), ["[[Jean Dupont]]", "[[Paul Durand]]"]);
  assert.deepEqual(pickedValue([], true), []);
  assert.equal(pickedValue(["Me Martin"], false), "[[Me Martin]]");
  assert.equal(pickedValue([], false), "");
});

test("candidateNames : fiches de la rubrique sans la personne déjà rattachée (client, partie adverse), triées", () => {
  assert.deepEqual(candidateNames(["Paul Durand", "Jean Dupont", "Anne Bernard", "Paul Durand"], "[[Jean Dupont]]"), ["Anne Bernard", "Paul Durand"]);
  assert.deepEqual(candidateNames(["B", "A"], undefined), ["A", "B"]);
});

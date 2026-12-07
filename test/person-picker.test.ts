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
      ["client", "40 Personnes/Clients", false],
      ["partie_adverse", "40 Personnes/Parties adverses", false],
      ["avocat_adverse", "40 Personnes/Avocats", false],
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
  // partie adverse : nom sans fiche gardé en texte simple ; avec fiche, en lien
  const isCard = (n: string) => n === "Marie Dupont";
  assert.equal(pickedValue(["Paul Sansfiche"], false, true, isCard), "Paul Sansfiche");
  assert.equal(pickedValue(["Marie Dupont"], false, true, isCard), "[[Marie Dupont]]");
  assert.equal(pickedValue(["Paul Sansfiche"], false, false, isCard), "[[Paul Sansfiche]]", "sans allowText : toujours un lien");
});

test("candidateNames : fiches de la rubrique sans la personne déjà rattachée (client, partie adverse), triées", () => {
  assert.deepEqual(candidateNames(["Paul Durand", "Jean Dupont", "Anne Bernard", "Paul Durand"], "[[Jean Dupont]]"), ["Anne Bernard", "Paul Durand"]);
  assert.deepEqual(candidateNames(["B", "A"], undefined), ["A", "B"]);
});

// ---------------------------------------------------------------- mode_honoraires : liste des réglages

import { DOSSIER_VALUE_PICKERS } from "../src/person-picker";
import { settingLines } from "../src/settings";
import { checkLinks } from "../src/checks";
import { fakeVault } from "./helpers";

test("modes d'honoraires : une valeur par ligne, lignes vides et doublons ignorés ; valeur par défaut", () => {
  assert.deepEqual(settingLines(" Horaire \n\nForfait\nHoraire\r\nAide Juridictionnelle\n"), ["Horaire", "Forfait", "Aide Juridictionnelle"]);
  assert.deepEqual(settingLines(DEFAULT_SETTINGS.modesHonoraires), ["Horaire", "Forfait", "Aide Juridictionnelle"]);
  assert.deepEqual(DOSSIER_VALUE_PICKERS.map((v) => v.key), ["mode_honoraires"]);
  assert.equal(SCHEMA.dossier.mode_honoraires.valuesSetting, "modesHonoraires");
  assert.equal(SCHEMA.dossier.montant_forfait.kind, "number");
});

test("contrôle : mode_honoraires hors de la liste des réglages signalé, avec la liste en choix ; vide ou dans la liste : rien", () => {
  const D = "10 Dossiers/2026-014 Dupont c. Dupont";
  const dossier = (mode: string) => ({ fm: { type: "dossier", numero_dossier: "2026-014", mode_honoraires: mode } });
  for (const [mode, flagged] of [["Mensuel", true], ["Forfait", false], ["", false]] as const) {
    const { app } = fakeVault({ [`${D}/_Dossier.md`]: dossier(mode) });
    const a = checkLinks(app, { ...DEFAULT_SETTINGS }).filter((x) => x.key === "mode_honoraires");
    assert.equal(a.length, flagged ? 1 : 0, mode);
    if (flagged) assert.deepEqual(a[0].choices?.map((c) => c.value), ["Horaire", "Forfait", "Aide Juridictionnelle"]);
  }
});

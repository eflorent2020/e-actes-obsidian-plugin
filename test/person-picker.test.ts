import { test } from "node:test";
import * as assert from "node:assert/strict";
import { MIN_ENUM, candidateNames, chosenNames, labelOf, linkTargetName, pickedValue, roleCandidates, suggestFields, suggestNames } from "../src/person-picker";
import { sourceFolder } from "../src/dossier";
import { SCHEMA } from "../src/schema";
import { DEFAULT_SETTINGS } from "../src/settings";

// _Dossier.md : clients associés, autres parties adverses, tiers, avocat en charge choisis dans l'annuaire (src/person-picker.ts).

test("autocomplétion déduite du schéma : personnes du dossier, mêmes rubriques et nature (liste ou lien)", () => {
  const s = { ...DEFAULT_SETTINGS };
  const persons = suggestFields("dossier").filter((f) => f.source === "notes");
  assert.deepEqual(
    persons.map((f) => [f.key, sourceFolder(s, f.from!), f.multiple]),
    [
      ["avocat_charge", "40 Personnes/Avocats", false],
      ["client", "40 Personnes/Clients", false],
      ["clients_associes", "40 Personnes/Clients", true],
      ["partie_adverse", "40 Personnes/Parties adverses", false],
      ["avocat_adverse", "40 Personnes/Avocats", false],
      ["autres_adverses", "40 Personnes/Parties adverses", true],
      ["tiers", "40 Personnes/Experts et intervenants", true],
    ]
  );
  assert.equal(persons.find((f) => f.key === "clients_associes")?.exclude, "client");
  assert.equal(persons.find((f) => f.key === "autres_adverses")?.exclude, "partie_adverse");
  assert.equal(persons.find((f) => f.key === "client")?.create, "person");
  assert.equal(persons.find((f) => f.key === "tiers")?.create, undefined, "rôle inconnu : pas de création de fiche");
});

test("autocomplétion déduite du schéma : nouveaux cas couverts sans code (juridictions, échéance, facture, commissaire de justice)", () => {
  const keys = (t: Parameters<typeof suggestFields>[0]) => suggestFields(t).map((f) => f.key);
  assert.ok(keys("procedure").includes("juridiction") && keys("procedure").includes("avocat_adverse"));
  assert.equal(suggestFields("procedure").find((f) => f.key === "juridiction")?.create, "court");
  assert.ok(keys("audience").includes("juridiction"));
  assert.ok(keys("juridiction").includes("juridiction_parente") && keys("juridiction").includes("cour_appel"));
  assert.ok(keys("echeance").includes("action"));
  assert.ok(keys("facture").includes("clients") && suggestFields("facture").find((f) => f.key === "clients")?.multiple);
  assert.ok(keys("reglement").includes("payeur") && suggestFields("reglement").find((f) => f.key === "payeur")?.allowText);
  const cj = suggestFields("acte").find((f) => f.key === "commissaire_justice")!;
  assert.deepEqual([cj.role, cj.create, cj.label], ["commissaire de justice", "person", "Commissaire de justice"]);
  assert.ok(keys("dossier").includes("matiere") && keys("dossier").includes("mode_honoraires"), "catalogue et réglage");
  assert.ok(keys("personne").includes("role"), "liste longue du schéma");
  assert.ok(!keys("echeance").includes("criticite") && !keys("correspondance").includes("sens"), `moins de ${MIN_ENUM} valeurs : pas de suggestion`);
  assert.ok(!keys("dossier").includes("dossier") && !keys("correspondance").includes("a"), "liens sans rubrique : pas de suggestion");
  assert.equal(labelOf("avocat_adverse"), "Avocat adverse");
  assert.equal(labelOf("role_client"), "Rôle du client");
});

test("suggestNames / roleCandidates : sans casse ni accents, début de mot d'abord ; fiches du rôle, sinon toutes", () => {
  const names = ["Me Élodie Martin", "SCP Dupré et Associés", "Étude Lamartine"];
  assert.deepEqual(suggestNames(names, "mar"), ["Me Élodie Martin", "Étude Lamartine"]);
  assert.deepEqual(suggestNames(names, "dupre"), ["SCP Dupré et Associés"]);
  assert.deepEqual(suggestNames(names, ""), names);
  const cards = [{ name: "B", role: "Commissaire de justice" }, { name: "A", role: "commissaire de justice" }, { name: "C", role: "expert" }];
  assert.deepEqual(roleCandidates(cards, "commissaire de justice"), ["A", "B"]);
  assert.deepEqual(roleCandidates([{ name: "X", role: undefined }], "commissaire de justice"), ["X"]);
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

import { settingLines } from "../src/settings";
import { checkLinks } from "../src/checks";
import { fakeVault } from "./helpers";

test("modes d'honoraires : une valeur par ligne, lignes vides et doublons ignorés ; valeur par défaut", () => {
  assert.deepEqual(settingLines(" Horaire \n\nForfait\nHoraire\r\nAide Juridictionnelle\n"), ["Horaire", "Forfait", "Aide Juridictionnelle"]);
  assert.deepEqual(settingLines(DEFAULT_SETTINGS.modesHonoraires), ["Horaire", "Forfait", "Aide Juridictionnelle"]);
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

test("montant_forfait : obligatoire seulement au forfait (casse ignorée) ; ordre des propriétés du dossier", () => {
  const D = "10 Dossiers/2026-014 Dupont c. Dupont";
  const issues = (fm: Record<string, unknown>) => {
    const { app } = fakeVault({ [`${D}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-014", ...fm } } });
    return checkLinks(app, { ...DEFAULT_SETTINGS }).filter((a) => a.key === "montant_forfait" || (a.key === "cles" && a.message.includes("montant_forfait")));
  };
  assert.equal(issues({ mode_honoraires: "Forfait", montant_forfait: null }).length, 1, "forfait sans montant");
  assert.equal(issues({ mode_honoraires: "forfait", montant_forfait: "" }).length, 1, "casse ignorée");
  assert.equal(issues({ mode_honoraires: "Forfait" }).length, 1, "clé absente au forfait : signalée");
  assert.equal(issues({ mode_honoraires: "Forfait", montant_forfait: 2000 }).length, 0);
  assert.equal(issues({ mode_honoraires: "Horaire" }).length, 0, "autre mode : ni obligatoire ni exigée");
  assert.deepEqual(
    Object.keys(SCHEMA.dossier).slice(0, 4),
    ["numero_dossier", "matiere", "statut", "intitule"],
    "matière et statut sous le numéro"
  );
  assert.deepEqual(
    Object.keys(SCHEMA.dossier).slice(4, 11),
    ["avocat_charge", "client", "clients_associes", "partie_adverse", "avocat_adverse", "autres_adverses", "tiers"],
    "personnes regroupées : avocat en charge, client, partie adverse, avocat adverse, autres adverses, tiers"
  );
  const keys = Object.keys(SCHEMA.dossier);
  assert.equal(keys.indexOf("montant_forfait"), keys.indexOf("mode_honoraires") + 1, "montant_forfait à côté du mode");
  assert.equal(keys[keys.length - 1], "cote_archive", "cote_archive en dernier");
});

test("aj_numero : obligatoire seulement à l'aide juridictionnelle (casse ignorée)", () => {
  const D = "10 Dossiers/2026-014 Dupont c. Dupont";
  const issues = (fm: Record<string, unknown>) => {
    const { app } = fakeVault({ [`${D}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-014", ...fm } } });
    return checkLinks(app, { ...DEFAULT_SETTINGS }).filter((a) => a.key === "aj_numero" || (a.key === "cles" && a.message.includes("aj_numero")));
  };
  assert.equal(issues({ mode_honoraires: "Aide Juridictionnelle", aj_numero: "" }).length, 1, "AJ sans numéro");
  assert.equal(issues({ mode_honoraires: "aide juridictionnelle" }).length, 1, "clé absente, casse ignorée");
  assert.equal(issues({ mode_honoraires: "Aide Juridictionnelle", aj_numero: "2026/001234" }).length, 0);
  assert.equal(issues({ mode_honoraires: "Forfait", montant_forfait: 2000 }).length, 0, "autre mode : ni obligatoire ni exigée");
});

test("taux_horaire : obligatoire seulement à l'heure (casse ignorée)", () => {
  const D = "10 Dossiers/2026-014 Dupont c. Dupont";
  const issues = (fm: Record<string, unknown>) => {
    const { app } = fakeVault({ [`${D}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-014", ...fm } } });
    return checkLinks(app, { ...DEFAULT_SETTINGS }).filter((a) => a.key === "taux_horaire" || (a.key === "cles" && a.message.includes("taux_horaire")));
  };
  assert.equal(issues({ mode_honoraires: "Horaire", taux_horaire: null }).length, 1, "horaire sans taux");
  assert.equal(issues({ mode_honoraires: "horaire" }).length, 1, "clé absente, casse ignorée");
  assert.equal(issues({ mode_honoraires: "Horaire", taux_horaire: 200 }).length, 0);
  assert.equal(issues({ mode_honoraires: "Forfait", montant_forfait: 2000 }).length, 0, "autre mode : ni obligatoire ni exigé");
});

// ---------------------------------------------------------------- matière : catalogue ; propriétés numériques

import { propertyTypesToSet, schemaProperties } from "../src/vault-init";

test("matiere : prise dans le catalogue des matières (code ou nom de la note) ; hors catalogue → signalée avec les codes en choix", () => {
  const D = "10 Dossiers/2026-014 Dupont c. Dupont";
  const cat = {
    "60 Documentation/Matières/divorce.md": { fm: { type: "matiere", code: "divorce" } },
    "60 Documentation/Matières/garde.md": { fm: { type: "matiere" } }, // sans code : le nom de la note
  };
  const issues = (matiere: string) => {
    const { app } = fakeVault({ ...cat, [`${D}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-014", matiere } } });
    return checkLinks(app, { ...DEFAULT_SETTINGS }).filter((a) => a.key === "matiere");
  };
  assert.equal(issues("divorce").length, 0);
  assert.equal(issues("garde").length, 0);
  assert.equal(issues("").length, 0, "vide : pas d'anomalie de valeur");
  const bad = issues("divorse");
  assert.equal(bad.length, 1);
  assert.match(bad[0].message, /n'est pas dans le catalogue/);
  assert.deepEqual(bad[0].choices?.map((c) => c.value), ["divorce", "garde"]);
  assert.equal(SCHEMA.dossier.matiere.valuesCatalogue, "matieres");
  assert.equal(SCHEMA.dossier.matiere.values, undefined, "plus de liste figée dans le schéma");
  const values = suggestFields("dossier").filter((f) => f.source === "values").map((v) => v.key);
  assert.ok(values.includes("matiere") && values.includes("mode_honoraires"), "catalogue des matières et réglage « Modes d'honoraires »");
});

test("propriétés numériques du schéma : type « nombre » dans Obsidian, seulement celles qui ne l'ont pas", () => {
  assert.deepEqual(schemaProperties("number"), [
    "delai_paiement_jours", "duree", "facture_total_ht", "montant", "montant_debours", "montant_forfait", "montant_ht", "montant_ttc", "montant_tva",
    "non_facture_h", "non_facture_ht", "numero", "regle", "regle_total", "relances", "reste_du", "taux_horaire", "taux_tva",
  ]);
  const current: Record<string, string> = { duree: "number", numero: "text" };
  assert.deepEqual(propertyTypesToSet("number", (k) => current[k]).slice(0, 3), ["delai_paiement_jours", "facture_total_ht", "montant"]);
  assert.ok(propertyTypesToSet("number", (k) => current[k]).includes("numero") && !propertyTypesToSet("number", (k) => current[k]).includes("duree"));
});

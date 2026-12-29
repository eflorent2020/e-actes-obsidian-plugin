import { test } from "node:test";
import * as assert from "node:assert/strict";
import { actionFromFrontmatter, uniqueActions } from "../src/agenda";
import { actionOfValue, echeanceNameForAction, filterActions } from "../src/action-picker";
import { catalogueFileName } from "../src/catalogues";

const notes: [Record<string, unknown> | undefined, string][] = [
  [{ type: "action", code: "AUD", libelle: "AUDIENCE", agenda: true }, "AUD"],
  [{ type: "action", code: "CCLS S/INJ", libelle: "MEE Nos conclusions sur injonction", agenda: true }, "CCLS S-INJ"],
  [{ type: "action", code: "CCLS", libelle: "nos conclusions en réponse", agenda: true }, "CCLS"],
  [{ type: "action", code: "COURRIEL", libelle: "COURRIEL", agenda: false }, "COURRIEL"],
  [{ type: "action", libelle: "sans code : nom de la note" }, "DIVERS"],
  [{ type: "action", code: "aud", libelle: "doublon (casse) ignoré" }, "aud"],
  [{ type: "documentation" }, "Autre note"],
  [undefined, "Sans propriétés"],
];
const catalogue = () => uniqueActions(notes.map(([fm, name]) => actionFromFrontmatter(fm, name)));

test("catalogue des actions : lecture des notes", () => {
  const a = catalogue();
  assert.deepEqual(a.map((x) => x.code), ["AUD", "CCLS", "CCLS S/INJ", "COURRIEL", "DIVERS"]);
  assert.equal(a.find((x) => x.code === "CCLS S/INJ")!.libelle, "MEE Nos conclusions sur injonction"); // code ≠ nom de fichier
  assert.equal(a.find((x) => x.code === "COURRIEL")!.agenda, false);
  assert.equal(a.find((x) => x.code === "DIVERS")!.agenda, false);
  assert.equal(a.find((x) => x.code === "AUD")!.agenda, true);
});

test("catalogue des actions : recherche sur code et libellé", () => {
  const a = catalogue();
  assert.deepEqual(filterActions(a, "injonction").map((x) => x.code), ["CCLS S/INJ"]);
  assert.equal(filterActions(a, "c")[0].code, "CCLS"); // code qui commence par la saisie, action d'agenda d'abord
  assert.equal(filterActions(a, "").length, 5);
});

test("catalogue des actions : nom de fichier d'une nouvelle action", () => {
  assert.equal(catalogueFileName("CCLS S/INJ"), "CCLS S-INJ");
  assert.equal(catalogueFileName('A FAIRE - A PENSER"'), "A FAIRE - A PENSER-");
  assert.equal(catalogueFileName("APPEL ?"), "APPEL -");
  assert.equal(catalogueFileName("FIN. "), "FIN"); // pas de point ni d'espace final (Windows)
  assert.equal(catalogueFileName("///"), "---");
  assert.equal(catalogueFileName(" . "), "element");
});

test("échéance renommée d'après son action : libellé, sinon code ; caractères interdits retirés", () => {
  assert.equal(echeanceNameForAction({ code: "CONCL", libelle: "Conclusions", agenda: true }), "Conclusions");
  assert.equal(echeanceNameForAction({ code: "RELANCE", libelle: " ", agenda: false }), "RELANCE");
  assert.ok(!/[\\/:]/.test(echeanceNameForAction({ code: "X", libelle: "Appel / opposition : délai", agenda: true })));
});

test("action désignée par la valeur de « action » : lien du catalogue (avec ou sans .md) ou code", () => {
  const cat = [{ code: "APENSER", libelle: "A Penser", agenda: true, path: "60 Documentation/Actions/A Penser.md" }];
  assert.equal(actionOfValue(cat, "[[60 Documentation/Actions/A Penser.md|A Penser]]")?.code, "APENSER");
  assert.equal(actionOfValue(cat, "[[60 Documentation/Actions/A Penser|APENSER]]")?.code, "APENSER");
  assert.equal(actionOfValue(cat, "APENSER")?.code, "APENSER");
  assert.equal(actionOfValue(cat, "texte libre"), null);
  assert.equal(actionOfValue(cat, ""), null);
});

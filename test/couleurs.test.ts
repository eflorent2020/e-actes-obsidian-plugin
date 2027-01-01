import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ACTION_COULEURS, PALETTE, SWATCH_FORMULA, defaultActionColor, isColor, rgbOf, withColorColumn } from "../src/couleurs";
import { ACTIONS_DEPART, actionSeeds } from "../src/catalogue-seeds";
import { fieldIssues } from "../src/schema";
import { itemColor } from "../src/agenda-calendar";
import { agendaItem } from "./helpers";

// Couleurs des actions (src/couleurs.ts) : palette, couleurs de départ, colonne d'Actions.base, calendrier.

test("couleurs de départ : chaque action du catalogue a une couleur de la palette ; familles REDACTES", () => {
  for (const code of ACTIONS_DEPART) assert.ok(ACTION_COULEURS[code], code);
  assert.deepEqual(Object.keys(ACTION_COULEURS).sort(), [...ACTIONS_DEPART].sort());
  assert.equal(defaultActionColor("Délibérer"), PALETTE.rose);
  assert.equal(defaultActionColor("rendez-vous expertise"), PALETTE.vert); // casse ignorée
  assert.equal(defaultActionColor("Absent"), PALETTE.noir);
  assert.equal(defaultActionColor("Signifier"), PALETTE.violet);
  assert.equal(defaultActionColor("Inconnue"), null);
  for (const s of actionSeeds()) assert.equal(s.couleur, defaultActionColor(s.code), s.code);
});

test("isColor / rgbOf : #rrggbb seulement", () => {
  assert.ok(isColor("#e03131") && isColor(" #E03131 "));
  for (const v of ["e03131", "#e031", "#e03131ff", "rouge", 12, null]) assert.ok(!isColor(v), String(v));
  assert.equal(rgbOf("#e03131"), "224, 49, 49");
  assert.equal(rgbOf("rouge"), null);
});

test("schéma : couleur d'une action au format #rrggbb", () => {
  const base = { type: "action", code: "X", libelle: "X", agenda: true };
  assert.deepEqual(fieldIssues("action", { ...base, couleur: "#2f9e44" }), []);
  assert.deepEqual(fieldIssues("action", base), []); // facultative
  assert.equal(fieldIssues("action", { ...base, couleur: "vert" })[0]?.key, "couleur");
});

test("withColorColumn : formule, libellé, colonne après le code dans chaque vue ; une seule fois", () => {
  const doc = {
    formulas: { code_lien: "file.asLink(code)" },
    properties: { "formula.code_lien": { displayName: "Code" } },
    views: [
      { type: "table", name: "Toutes", order: ["formula.code_lien", "libelle", "agenda"] },
      { type: "table", name: "Autre", order: ["libelle"] },
    ],
  };
  const next = withColorColumn(doc)!;
  assert.equal((next.formulas as Record<string, string>).pastille, SWATCH_FORMULA);
  assert.deepEqual((next.properties as Record<string, unknown>)["formula.pastille"], { displayName: "Couleur" });
  assert.deepEqual((next.views as { order: string[] }[]).map((v) => v.order), [["formula.code_lien", "formula.pastille", "libelle", "agenda"], ["libelle"]]);
  assert.equal(withColorColumn(next), null);
  assert.equal(withColorColumn({}), null);
});

test("itemColor (calendrier) : audience en rouge, couleur de l'action (casse ignorée), sinon null", () => {
  const colors = new Map([["dépôt", "#7048e8"], ["bad", "vert"]]);
  assert.equal(itemColor(agendaItem({ kind: "audience" }), colors), PALETTE.rouge);
  assert.equal(itemColor(agendaItem({ nature: "Dépôt" }), colors), "#7048e8");
  assert.equal(itemColor(agendaItem({ nature: "Inconnue" }), colors), null);
  assert.equal(itemColor(agendaItem({ nature: "" }), colors), null);
  assert.equal(itemColor(agendaItem({ nature: "bad" }), colors), null);
});

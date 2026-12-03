import { test } from "node:test";
import * as assert from "node:assert/strict";
import { caseOfPath, inFolder, linkText, parseDelais } from "../src/agenda";
import { DEFAULT_SETTINGS } from "../src/settings";
import delaisMd from "../src/vault-init/templates/Délais.md";

test("texte d'un lien", () => {
  assert.equal(linkText("[[Dossiers/2026-014/_Dossier|2026-014]]"), "2026-014");
  assert.equal(linkText("[[Me Martin]]"), "Me Martin");
  assert.equal(linkText("[[a/b/Note]]"), "Note");
  assert.equal(linkText("texte"), "texte");
  assert.equal(linkText(null), "");
});

test("dossier d'un chemin", () => {
  const s = { ...DEFAULT_SETTINGS };
  assert.equal(caseOfPath("10 Dossiers/2026-014 Dupont c. Dupont/Agenda/x.md", s), "2026-014 Dupont c. Dupont");
  assert.equal(caseOfPath("10 Dossiers/fichier.md", s), null);
  assert.equal(caseOfPath("20 Tableaux de bord/Agenda.base", s), null);
  assert.ok(inFolder("10 Dossiers/a", "10 Dossiers"));
  assert.ok(!inFolder("10 Dossiers bis/a", "10 Dossiers"));
});

test("catalogue des délais fourni : lignes lues, en-tête ignoré", () => {
  const d = parseDelais(delaisMd);
  assert.ok(d.length >= 8);
  assert.ok(!d.some((x) => x.code === "Code"));
  const appel = d.find((x) => x.code === "appel")!;
  assert.deepEqual([appel.duree, appel.unite, appel.criticite], [1, "mois", "fatale"]);
});

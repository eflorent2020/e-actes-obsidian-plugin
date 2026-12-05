import { test } from "node:test";
import * as assert from "node:assert/strict";
import { currentFilter, withFilter } from "../src/agenda-filter";

const OFFICE = "30 Agenda Cabinet";
const base = () => ({
  filters: { and: ['type == "echeance" || type == "audience"', 'file.inFolder("10 Dossiers") || file.inFolder("30 Agenda Cabinet")'] },
  views: [{ type: "table", name: "En retard", filters: { and: ['type == "echeance"'] } }],
});

test("agenda : sans filtre ajouté → « tous »", () => {
  assert.equal(currentFilter(base(), OFFICE), "tous");
});

test("agenda : choisir un filtre ajoute UNE condition générale, remplace la précédente", () => {
  const e = withFilter(base(), "echeances", OFFICE);
  assert.equal(currentFilter(e, OFFICE), "echeances");
  assert.equal((e.filters as { and: string[] }).and.length, 3);
  const c = withFilter(e, "cabinet", OFFICE);
  assert.equal(currentFilter(c, OFFICE), "cabinet");
  assert.deepEqual((c.filters as { and: string[] }).and.slice(2), ['file.inFolder("30 Agenda Cabinet")']);
  const t = withFilter(c, "tous", OFFICE);
  assert.deepEqual(t.filters, base().filters);
});

test("agenda : les filtres des vues ne sont pas touchés", () => {
  const v = withFilter(withFilter(base(), "audiences", OFFICE), "tous", OFFICE);
  assert.deepEqual(v.views, base().views);
});

test("agenda : espaces ignorés pour reconnaître le filtre (fichier réécrit par Obsidian)", () => {
  const b = { filters: { and: ['type=="audience"'] } };
  assert.equal(currentFilter(b, OFFICE), "audiences");
  assert.deepEqual((withFilter(b, "tous", OFFICE).filters as { and: string[] }).and, []);
});

test("agenda : filtres généraux absents ou d'une autre forme", () => {
  assert.deepEqual(withFilter({}, "echeances", OFFICE).filters, { and: ['type == "echeance"'] });
  assert.deepEqual(withFilter({ filters: 'type == "x"' }, "audiences", OFFICE).filters, { and: ['type == "x"', 'type == "audience"'] });
});

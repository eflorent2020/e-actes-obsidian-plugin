import { test } from "node:test";
import * as assert from "node:assert/strict";
import { courtBody } from "../src/annuaire";
import { renderFrontmatter, validate } from "../src/schema";

test("fiche de juridiction : corps (informations pratiques, usages, procédures, audiences à venir)", () => {
  const b = courtBody("TJ Lyon");
  for (const h of ["# TJ Lyon", "## Informations pratiques", "## Magistrats et usages", "## Procédures", "## Audiences à venir"]) assert.ok(b.includes(h), h);
  assert.match(b, /'statut == "à venir"'/);
});

test("fiche de juridiction : nouvelles propriétés écrites, formats contrôlés", () => {
  const fm = renderFrontmatter("juridiction", { type_juridiction: "tribunal judiciaire", cour_appel: "[[CA Lyon]]" });
  for (const k of ["type_juridiction", "formation", "juridiction_parente", "cour_appel", "code_postal", "code_insee", "site_internet", "horaires", "communication", "id_annuaire", "code_judilibre", "mis_a_jour_le"]) assert.match(fm, new RegExp(`^${k}:`, "m"), k);
  assert.deepEqual(validate("juridiction", { code_postal: "69003", code_insee: "69383", code_judilibre: "tj69123" }), []);
  assert.ok(validate("juridiction", { code_postal: "6903" }).some((e) => e.includes("code_postal")));
  assert.ok(validate("juridiction", { code_insee: "2A004" }).length === 0, "Corse");
});

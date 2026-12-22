import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DOSSIERS_LIES, PROCEDURES_LIEES, linkedViewSection, withLinkedView, AUDIENCES_A_VENIR } from "../src/vues-liees";
import { CATALOGUES, withCatalogueViews } from "../src/catalogues";
import { courtBody, personBody } from "../src/annuaire";

const IMPORTED = `---
type: personne
role: client
---

# Alphazain

> Fiche reprise de REDACTES (code ALPHAZAIN) : nom complet et coordonnées à compléter.

## Dossiers
- [[2000-031 Accueil/_Dossier|2000-031 Accueil]]
- [[2019-001 Givord c. Fechette/_Dossier|2019-001 Givord c. Fechette]]
`;

test("vue liée : bloc base (filtre sur la note courante, type, colonnes)", () => {
  const b = DOSSIERS_LIES.block;
  assert.ok(b.startsWith("```base\n") && b.endsWith("\n```"));
  assert.ok(b.includes(`- 'type == "dossier"'`) && b.includes("- file.hasLink(this.file)"));
  assert.ok(b.includes('dossier: "file.asLink(if(intitule, numero_dossier + \\" \\" + intitule, numero_dossier))"'));
  assert.ok(PROCEDURES_LIEES.block.includes(`'type == "procedure"'`));
});

test("vue liée : liste figée de l'import remplacée, reste de la note intact, idempotent", () => {
  const out = withLinkedView(IMPORTED, DOSSIERS_LIES);
  assert.ok(out.includes("> Fiche reprise de REDACTES (code ALPHAZAIN)"));
  assert.ok(!out.includes("[[2000-031 Accueil/_Dossier"));
  assert.ok(out.endsWith(linkedViewSection(DOSSIERS_LIES)));
  assert.equal(withLinkedView(out, DOSSIERS_LIES), out);
});

test("vue liée : annotation à la main gardée sous le bloc, sections suivantes conservées", () => {
  const md = "# Me Martin\n\n## Dossiers\n- [[2026-014 Dupont c. Dupont/_Dossier|2026-014 Dupont c. Dupont]] (pour Marie Dupont)\n\n## Notes\nTexte.\n";
  const out = withLinkedView(md, DOSSIERS_LIES);
  assert.ok(out.includes("```\n\n- [[2026-014 Dupont c. Dupont/_Dossier|2026-014 Dupont c. Dupont]] (pour Marie Dupont)\n\n## Notes\nTexte.\n"));
  assert.equal(withLinkedView(out, DOSSIERS_LIES), out);
});

test("vue liée : section absente ajoutée à la fin ; ancien titre remplacé (juridictions)", () => {
  const jaf = "# JAF Lyon\n\n## Dossiers en cours\n- [[2026-014 Dupont c. Dupont/_Dossier|2026-014 Dupont c. Dupont]]";
  const courts = CATALOGUES.find((c) => c.id === "juridictions")!;
  const out = withCatalogueViews(jaf, courts);
  assert.ok(out.startsWith(jaf)); // section écrite à la main non touchée (titre différent)
  assert.ok(out.includes(linkedViewSection(PROCEDURES_LIEES)) && out.endsWith(linkedViewSection(AUDIENCES_A_VENIR)));
  const imported = "# TJ Lyon\n\n## Magistrats et usages\n\n## Dossiers\n- [[2019-001 Givord c. Fechette/_Dossier|2019-001 Givord c. Fechette]]\n";
  const o2 = withCatalogueViews(imported, courts);
  assert.ok(!o2.includes("## Dossiers") && o2.includes("## Procédures\n```base"));
  assert.equal(withCatalogueViews(o2, courts), o2);
});

test("fiches créées par le plugin : vues liées déjà en place", () => {
  assert.ok(personBody("Jean Dupont").endsWith(linkedViewSection(DOSSIERS_LIES)));
  assert.ok(courtBody("TJ Lyon").includes(linkedViewSection(PROCEDURES_LIEES)));
  assert.ok(courtBody("TJ Lyon").endsWith(linkedViewSection(AUDIENCES_A_VENIR)));
  const courts = CATALOGUES.find((c) => c.id === "juridictions")!;
  assert.equal(withCatalogueViews(courtBody("TJ Lyon"), courts), courtBody("TJ Lyon"), "fiche neuve : rien à ajouter");
  const persons = CATALOGUES.find((c) => c.id === "personnes-client")!;
  assert.equal(withCatalogueViews(personBody("Jean Dupont"), persons), personBody("Jean Dupont"));
});

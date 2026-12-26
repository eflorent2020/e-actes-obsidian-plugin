import { test } from "node:test";
import * as assert from "node:assert/strict";
import { CNB_MODELES } from "../src/vault-init/modeles-cnb";
import { NATURES_ACTE } from "../src/schema";
import {
  MODEL_NOTES,
  acteValues,
  audienceValues,
  avocatAdverseValues,
  avocatChargeValues,
  identityValues,
  oneLineAddress,
  placeholdersIn,
  procedureValues,
  templateBody,
  withPrefix,
} from "../src/modeles";

// Modèles d'actes du CNB (dossier CNB/<année>/<acte>/ : modèle + _Notes.md) et nouvelles variables de la baguette.

const KNOWN = new Set([
  ...Object.keys(identityValues({})),
  ...Object.keys(withPrefix(identityValues({}), "adverse_")),
  ...Object.keys(avocatAdverseValues({})),
  ...Object.keys(avocatChargeValues({})),
  ...Object.keys(procedureValues({}, null)),
  ...Object.keys(audienceValues([], "2026-01-01")),
  ...Object.keys(acteValues({}, null)),
]);

test("modèles du CNB : un dossier par modèle (modèle + _Notes.md), toutes les variables connues de la baguette", () => {
  const models = CNB_MODELES.filter((f) => !f.rel.endsWith(`/${MODEL_NOTES}`));
  assert.ok(models.length >= 25);
  for (const m of models) {
    const dir = m.rel.slice(0, m.rel.lastIndexOf("/"));
    assert.match(m.rel, /^CNB\/\d{4}\/[^/]+\/[^/]+\.md$/, "CNB/<année>/<acte>/<acte>.md");
    assert.equal(m.rel, `${dir}/${dir.split("/").pop()}.md`, "le modèle porte le nom de son dossier");
    assert.ok(CNB_MODELES.some((f) => f.rel === `${dir}/${MODEL_NOTES}`), "sa note _Notes.md à côté");
    const unknown = placeholdersIn(templateBody(m.content)).filter((k) => !KNOWN.has(k));
    assert.deepEqual(unknown, [], `variables inconnues de la baguette dans ${m.rel}`);
    assert.doesNotMatch(m.content, /\[VILLE\]|\[CHAMBRE\]|\[adresse complète\]/, "blancs connus du coffre remplacés");
    assert.match(m.content, /^---\ntype: documentation\nnature: [^\n]+\ntags: \[CNB\]\n---\n/);
    const nature = /^nature: (.+)$/m.exec(m.content)?.[1] ?? "";
    assert.ok((NATURES_ACTE as readonly string[]).includes(nature), `nature connue : ${nature}`);
    assert.doesNotMatch(m.content, /⟦C⟧/, "marqueur de conversion oublié");
    assert.ok(`60 Documentation/Modèles/Actes/${m.rel}`.length <= 215, `chemin trop long pour Windows : ${m.rel}`);
  }
  for (const n of CNB_MODELES.filter((f) => f.rel.endsWith(`/${MODEL_NOTES}`))) {
    assert.match(n.content, /Conseil national des barreaux/, "source citée");
    if (n.rel.startsWith("CNB/2020/")) assert.match(n.content, /commissaire de justice/, "avertissement : huissier devenu commissaire de justice");
    assert.match(n.content, /## Notes du cabinet/);
  }
});

test("variables : procédure et juridiction, prochaine audience, acte et commissaire de justice, avocat, personne morale", () => {
  assert.equal(oneLineAddress("67 rue Servient", "69003", "Lyon"), "67 rue Servient, 69003 Lyon");
  assert.equal(oneLineAddress("", "", "Lyon"), "Lyon");
  assert.deepEqual(procedureValues({ chambre: "", numero_rg: "26/01234" }, { name: "TJ Lyon", fm: { adresse: "67 rue Servient", code_postal: "69003", ville: "Lyon", formation: "Référés" } }), {
    juridiction: "TJ Lyon",
    juridiction_ville: "Lyon",
    juridiction_adresse: "67 rue Servient, 69003 Lyon",
    chambre: "Référés",
    numero_rg: "26/01234",
  });
  const aud = audienceValues(
    [
      { date: "2026-03-10", heure: "09:00", statut: "à venir" },
      { date: "2026-02-01", heure: "14:00", statut: "renvoyée" },
      { date: "2026-02-15", heure: "10:30", salle: "Salle 3", statut: "à venir" },
      { date: "2025-12-01", statut: "tenue" },
    ],
    "2026-01-05"
  );
  assert.equal(aud.audience_heure, "10:30", "la plus proche à venir, hors renvoyée");
  assert.equal(aud.audience_salle, "Salle 3");
  assert.match(aud.audience_date, /15 février 2026/);
  assert.deepEqual(audienceValues([], "2026-01-05"), { audience_date: "", audience_heure: "", audience_salle: "" });
  const acte = acteValues({ date: "2026-12-26" }, { name: "Me Élodie Martin", fm: { adresse: "1 place Bellecour", code_postal: "69002", ville: "Lyon" } });
  assert.match(acte.date_acte, /26 décembre 2026/);
  assert.equal(acte.commissaire_justice, "Me Élodie Martin");
  assert.equal(acte.commissaire_justice_adresse, "1 place Bellecour, 69002 Lyon");
  const av = avocatChargeValues({ prenom: "Jean", nom: "Martin", barreau: "Lyon", cabinet: "SELARL Martin", adresse: "2 rue X", code_postal: "69001", ville: "Lyon", vestiaire: "T 123" });
  assert.deepEqual([av.avocat, av.avocat_structure, av.avocat_adresse, av.avocat_vestiaire], ["Jean Martin", "SELARL Martin", "2 rue X, 69001 Lyon", "T 123"]);
  const pm = identityValues({ nom: "Les Tilleuls", forme_juridique: "SCI", rcs_ville: "Lyon", representant: "gérant", siren: "123456789" });
  assert.deepEqual([pm.forme_juridique, pm.nom, pm.rcs_ville, pm.representant, pm.siren], ["SCI", "Les Tilleuls", "Lyon", "gérant", "123456789"]);
});

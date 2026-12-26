import { test } from "node:test";
import * as assert from "node:assert/strict";
import { avocatAdverseValues, avocatChargeValues, familleValues, frontmatterBlock, identityValues, resolvePlaceholders, templateBody, withPrefix, withTemplateBody } from "../src/modeles";
import { ACTES_DU_MODELE, MODELES_LIES, linkedViewSection, stripLinkedView } from "../src/vues-liees";
import { SCHEMA, renderFrontmatter, requiredKeys } from "../src/schema";

// Modèles d'actes (src/modeles.ts) : le corps d'un acte est remplacé par le corps du modèle,
// frontmatter conservé verbatim ; {{prenom}} {{nom}} viennent de la fiche client du dossier.

const ACTE = `---
type: acte
dossier: "[[2025-022 Briche - Divorce/_Dossier|2025-022]]"
nature: requête
partie: nous
numero: 2
date: 2026-12-06
tags: []
---

Ancien contenu.
`;

const MODELE = `---
type: documentation
tags: []
---

<center> <h2>ASSIGNATION EN DIVORCE</h2></center>

Monsieur {{prenom}} {{nom}}, né le 15 novembre 1959 à BETHUNE.
`;

test("frontmatterBlock : bloc repris verbatim (--- compris) ; absent → chaîne vide", () => {
  assert.equal(frontmatterBlock(ACTE), ACTE.slice(0, ACTE.indexOf("---\n\n") + 4));
  assert.equal(frontmatterBlock("# Titre\n\ntexte\n"), "");
  assert.equal(frontmatterBlock(""), "");
});

test("templateBody : frontmatter et lignes vides de tête retirés, un seul saut de ligne final", () => {
  assert.equal(templateBody(MODELE), "<center> <h2>ASSIGNATION EN DIVORCE</h2></center>\n\nMonsieur {{prenom}} {{nom}}, né le 15 novembre 1959 à BETHUNE.\n");
  assert.equal(templateBody("Texte sans frontmatter\n\n"), "Texte sans frontmatter\n");
  // espacements internes du corps conservés
  assert.equal(templateBody("---\ntype: documentation\n---\n\nL1  \n\n  \nL2\n"), "L1  \n\n  \nL2\n");
});

test("resolvePlaceholders : {{prenom}} {{nom}} remplacés, espaces internes tolérés, occurrences multiples", () => {
  const r = resolvePlaceholders("Monsieur {{prenom}} {{nom}} ({{ prenom }} {{nom}})", { prenom: "Frédéric", nom: "BRICHE" });
  assert.equal(r.text, "Monsieur Frédéric BRICHE (Frédéric BRICHE)");
  assert.deepEqual(r.unresolved, []);
});

test("resolvePlaceholders : variable inconnue ou sans valeur laissée en place et signalée (dédoublonnée)", () => {
  const r = resolvePlaceholders("{{prenom}} {{nom}} {{date_naissance}} {{nom}}", { prenom: "Frédéric", nom: "" });
  assert.equal(r.text, "Frédéric {{nom}} {{date_naissance}} {{nom}}");
  assert.deepEqual(r.unresolved, ["nom", "date_naissance"]);
});

test("withTemplateBody : frontmatter de l'acte conservé verbatim, corps remplacé, une ligne vide entre les deux", () => {
  const r = withTemplateBody(ACTE, MODELE, { prenom: "Frédéric", nom: "BRICHE" });
  const fm = frontmatterBlock(ACTE).replace(/\s*$/, "");
  assert.ok(r.text.startsWith(fm + "\n\n<center>"), r.text.slice(0, 120));
  assert.ok(r.text.includes("Monsieur Frédéric BRICHE, né le 15 novembre 1959 à BETHUNE."));
  assert.ok(!r.text.includes("Ancien contenu."));
  assert.ok(!r.text.includes("type: documentation")); // le frontmatter du modèle n'est pas copié
  assert.ok(r.text.endsWith("\n") && !r.text.endsWith("\n\n"));
  assert.deepEqual(r.unresolved, []);
});

test("withTemplateBody : fiche client incomplète → variables laissées en place et signalées", () => {
  const r = withTemplateBody(ACTE, MODELE, { prenom: "Frederic", nom: "" });
  assert.ok(r.text.includes("Monsieur Frederic {{nom}},"));
  assert.deepEqual(r.unresolved, ["nom"]);
});

test("withTemplateBody : note sans frontmatter → corps du modèle seul", () => {
  const r = withTemplateBody("Ancien contenu.\n", MODELE, { prenom: "Frédéric", nom: "BRICHE" });
  assert.ok(r.text.startsWith("<center>"));
  assert.ok(!r.text.includes("Ancien contenu."));
});

// Identités des deux fiches du dossier 2025-022 (valeurs des frontmatter).
const BRICHE = {
  civilite: "Monsieur",
  prenom: "Frédéric",
  nom: "BRICHE",
  date_naissance: "1959-11-15",
  naissance_ville: "BETHUNE",
  naissance_departement: "PAS-DE-CALAIS",
  nationalite: "française",
  profession: "Retraité",
  domicile_adresse_ligne1: "14 rue des remparts d'Ainay",
  domicile_code_postal: "69002",
  domicile_ville: "LYON",
};
const FERNANDO = {
  civilite: "Madame",
  prenom: "Sabrina",
  nom: "FERNANDO",
  date_naissance: "1955-11-27",
  naissance_ville: "SINGAPOUR",
  naissance_pays: "SINGAPOUR",
  nationalite: "singapourienne",
  profession: "Sans profession",
  domicile_adresse_ligne1: "15 rue des rampart d'Ainay",
  domicile_code_postal: "69002",
  domicile_ville: "LYON",
};

test("identityValues : identité complète du client (accord « né le », région = département)", () => {
  assert.deepEqual(identityValues(BRICHE), {
    civilite: "Monsieur",
    prenom: "Frédéric",
    nom: "BRICHE",
    ne_le: "né le",
    date_naissance: "15 novembre 1959",
    naissance_ville: "BETHUNE",
    naissance_region: "PAS-DE-CALAIS",
    nationalite: "française",
    profession: "Retraité",
    domicile_adresse_ligne1: "14 rue des remparts d'Ainay",
    domicile_code_postal: "69002",
    domicile_ville: "LYON",
    forme_juridique: "",
    rcs_ville: "",
    representant: "",
    siren: "",
    date_mariage: "",
    lieu_mariage: "",
    regime_matrimonial: "",
    numero_securite_sociale: "",
    numero_caf: "",
    enfant_1_prenoms: "",
    enfant_2_prenoms: "",
    enfant_3_prenoms: "",
    enfant_4_prenoms: "",
    enfant_5_prenoms: "",
  });
});

test("identityValues : partie adverse (accord « née le », région = pays à défaut de département)", () => {
  const v = identityValues(FERNANDO);
  assert.equal(v.ne_le, "née le");
  assert.equal(v.date_naissance, "27 novembre 1955");
  assert.equal(v.naissance_region, "SINGAPOUR");
  assert.equal(v.nationalite, "singapourienne");
});

test("identityValues : champs nettoyés ; absents ou invalides → vides ; fiche null → tout vide", () => {
  const v = identityValues({ prenom: " Frédéric ", nom: "BRICHE", date_naissance: "15/11/1959" });
  assert.equal(v.prenom, "Frédéric");
  assert.equal(v.civilite, "");
  assert.equal(v.ne_le, ""); // pas de civilité → pas d'accord
  assert.equal(v.date_naissance, ""); // format non ISO
  const vide = identityValues(null);
  assert.equal(Object.values(vide).length, 26, "22 + personne morale (forme, RCS, représentant, SIREN)");
  assert.ok(Object.values(vide).every((x) => x === ""));
});

test("withPrefix : clés préfixées (adverse_), valeurs inchangées", () => {
  assert.deepEqual(withPrefix({ prenom: "Sabrina", nom: "FERNANDO" }, "adverse_"), { adverse_prenom: "Sabrina", adverse_nom: "FERNANDO" });
});

test("assignation : les deux phrases d'identité imprimées depuis les deux fiches", () => {
  const phrase = (p: string) =>
    `{{${p}civilite}} {{${p}prenom}} {{${p}nom}}, {{${p}ne_le}} {{${p}date_naissance}} à {{${p}naissance_ville}} ({{${p}naissance_region}}), de nationalité {{${p}nationalite}}, {{${p}profession}}, demeurant {{${p}domicile_adresse_ligne1}} à {{${p}domicile_code_postal}} {{${p}domicile_ville}}.`;
  const modele = `---\ntype: documentation\nnature: assignation\n---\n\n${phrase("")}\n\n${phrase("adverse_")}\n`;
  const values = { ...identityValues(BRICHE), ...withPrefix(identityValues(FERNANDO), "adverse_") };
  const r = withTemplateBody(ACTE, modele, values);
  assert.ok(
    r.text.includes("Monsieur Frédéric BRICHE, né le 15 novembre 1959 à BETHUNE (PAS-DE-CALAIS), de nationalité française, Retraité, demeurant 14 rue des remparts d'Ainay à 69002 LYON."),
    r.text
  );
  assert.ok(
    r.text.includes("Madame Sabrina FERNANDO, née le 27 novembre 1955 à SINGAPOUR (SINGAPOUR), de nationalité singapourienne, Sans profession, demeurant 15 rue des rampart d'Ainay à 69002 LYON."),
    r.text
  );
  assert.deepEqual(r.unresolved, []);
});

test("withTemplateBody : {{civilite}} {{date_naissance}} imprimés depuis la fiche client", () => {
  const modele = "---\ntype: documentation\nnature: assignation\n---\n\n{{civilite}} {{prenom}} {{nom}}, né le {{date_naissance}} à BETHUNE (PAS-DE-CALAIS).\n";
  const values = identityValues({ civilite: "Monsieur", prenom: "Frédéric", nom: "BRICHE", date_naissance: "1959-11-15" });
  const r = withTemplateBody(ACTE, modele, values);
  assert.ok(r.text.includes("Monsieur Frédéric BRICHE, né le 15 novembre 1959 à BETHUNE (PAS-DE-CALAIS)."), r.text);
  assert.deepEqual(r.unresolved, []);
  // fiche sans date : la variable reste en place et est signalée
  const r2 = withTemplateBody(ACTE, modele, identityValues({ civilite: "Monsieur", prenom: "Frédéric", nom: "BRICHE" }));
  assert.ok(r2.text.includes("né le {{date_naissance}} à BETHUNE"));
  assert.deepEqual(r2.unresolved, ["date_naissance"]);
});

// Lien acte ↔ modèle (comme matières ↔ actes types) : le modèle affiche ses actes (« Actes liés », vue liée) ;
// cette section ne doit JAMAIS être copiée dans le corps de l'acte généré.
const MODELE_AVEC_VUE = `${MODELE}\n${linkedViewSection(ACTES_DU_MODELE)}`;

test("templateBody : la section « Actes liés » du modèle est retirée (jamais copiée dans l'acte)", () => {
  const b = templateBody(MODELE_AVEC_VUE);
  assert.ok(b.includes("ASSIGNATION EN DIVORCE"));
  assert.ok(!b.includes("## Actes liés") && !b.includes("```base"));
  const r = withTemplateBody(ACTE, MODELE_AVEC_VUE, { prenom: "Frédéric", nom: "BRICHE" });
  assert.ok(!r.text.includes("```base") && !r.text.includes("file.hasLink"));
  assert.ok(r.text.includes("Monsieur Frédéric BRICHE"));
});

test("stripLinkedView : section absente → texte inchangé ; section au milieu → seul son contenu retiré", () => {
  assert.equal(stripLinkedView("L1\n\nL2\n", ACTES_DU_MODELE), "L1\n\nL2\n");
  const md = `Avant\n\n${linkedViewSection(ACTES_DU_MODELE)}\n## Suite\n\nAprès\n`;
  const out = stripLinkedView(md, ACTES_DU_MODELE);
  assert.ok(out.includes("Avant") && out.includes("## Suite") && out.includes("Après"));
  assert.ok(!out.includes("```base") && !out.includes("## Actes liés"));
});

test("vue « Actes liés » : actes citant le modèle (file.hasLink), nom du dossier d'acte en lien", () => {
  assert.equal(ACTES_DU_MODELE.heading, "Actes liés");
  const b = ACTES_DU_MODELE.block;
  assert.ok(b.includes('type == "acte"') && b.includes("file.hasLink(this.file)"));
  assert.ok(b.includes("file.asLink(file.folder"));
});

test("schéma acte : modele facultatif (absent des clés exigées), écrit seulement s'il a une valeur", () => {
  assert.ok(!requiredKeys("acte").some(([k]) => k === "modele"));
  assert.equal(SCHEMA.acte.modele.from, "modeles");
  const fm = renderFrontmatter("acte", { nature: "conclusions", partie: "nous", date: "2026-12-08" });
  assert.ok(!fm.includes("modele:"));
  const fm2 = renderFrontmatter("acte", { modele: "[[60 Documentation/Modèles/Actes/Assignation|Assignation]]" });
  assert.ok(fm2.includes('modele: "[[60 Documentation/Modèles/Actes/Assignation|Assignation]]"'));
});

test("lien modèle ↔ acte type : vue « Modèles » sur l'acte type, acte_type facultatif sur le modèle", () => {
  assert.equal(MODELES_LIES.heading, "Modèles");
  const b = MODELES_LIES.block;
  assert.ok(b.includes('type == "documentation"') && b.includes("file.hasLink(this.file)"));
  // propriété facultative du schéma documentation : pas exigée des notes existantes, écrite seulement si remplie
  assert.ok(!requiredKeys("documentation").some(([k]) => k === "acte_type"));
  assert.equal(SCHEMA.documentation.acte_type.from, "actes");
  assert.ok(!renderFrontmatter("documentation", {}).includes("acte_type:"));
  const fm = renderFrontmatter("documentation", { acte_type: "[[60 Documentation/Actes/Assignation en divorce|Assignation en divorce]]" });
  assert.ok(fm.includes('acte_type: "[[60 Documentation/Actes/Assignation en divorce|Assignation en divorce]]"'));
});

test("familleValues : mariage en toutes lettres, régime, organismes, prénoms des enfants 1 à 5 ; absents → vides", () => {
  const v = familleValues({
    date_mariage: "1985-06-01",
    lieu_mariage: " LYON 2e ",
    regime_matrimonial: "communauté réduite aux acquêts",
    numero_securite_sociale: "1 59 11 62 119 001 23",
    numero_caf: "1234567",
    enfant_1_prenoms: "Paul, Marie",
    enfant_5_prenoms: "Léa",
  });
  assert.equal(v.date_mariage, "1er juin 1985");
  assert.equal(v.lieu_mariage, "LYON 2e");
  assert.equal(v.regime_matrimonial, "communauté réduite aux acquêts");
  assert.equal(v.numero_securite_sociale, "1 59 11 62 119 001 23");
  assert.equal(v.numero_caf, "1234567");
  assert.equal(v.enfant_1_prenoms, "Paul, Marie");
  assert.equal(v.enfant_2_prenoms, "");
  assert.equal(v.enfant_5_prenoms, "Léa");
  assert.equal(familleValues({ date_mariage: "01/06/1985" }).date_mariage, ""); // format non ISO
  // repris par identityValues, préfixables pour la partie adverse
  assert.equal(withPrefix(identityValues({ numero_caf: "42" }), "adverse_").adverse_numero_caf, "42");
});

test("avocatAdverseValues : « Prénom NOM » et barreau de la fiche ; fiche absente → vides", () => {
  assert.deepEqual(avocatAdverseValues({ civilite: "Maître", prenom: "Paul", nom: "MARTIN", barreau: " Lyon " }), { avocat_adverse: "Paul MARTIN", avocat_adverse_barreau: "Lyon" });
  assert.deepEqual(avocatAdverseValues(null), { avocat_adverse: "", avocat_adverse_barreau: "" });
  const r = resolvePlaceholders("Maître {{avocat_adverse}} du barreau de {{avocat_adverse_barreau}}", avocatAdverseValues({ prenom: "Paul", nom: "MARTIN" }));
  assert.equal(r.text, "Maître Paul MARTIN du barreau de {{avocat_adverse_barreau}}");
  assert.deepEqual(r.unresolved, ["avocat_adverse_barreau"]);
});

test("avocatChargeValues : avocat du cabinet « Prénom NOM » et barreau ; fiche absente → vides", () => {
  assert.deepEqual(avocatChargeValues({ civilite: "Maître", prenom: "Anne", nom: "DURAND", barreau: "Lyon" }), { avocat: "Anne DURAND", avocat_barreau: "Lyon", avocat_structure: "", avocat_adresse: "", avocat_vestiaire: "" });
  assert.deepEqual(avocatChargeValues(undefined), { avocat: "", avocat_barreau: "", avocat_structure: "", avocat_adresse: "", avocat_vestiaire: "" });
});

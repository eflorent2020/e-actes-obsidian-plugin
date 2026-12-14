import { test } from "node:test";
import * as assert from "node:assert/strict";
import { HttpFn, HttpRequest, PisteClient } from "../src/mcp/piste";
import * as jl from "../src/mcp/judilibre";
import { buildFiche, resolveDecisionId } from "../src/jurisprudence/fiche";
// réponses RÉELLES de Judilibre (scripts/smoke-piste.mjs --record)
import decisionCodes from "./fixtures/piste/judilibre-decision-codes.json";
import citant from "./fixtures/piste/judilibre-citant-article.json";
import search from "./fixtures/piste/judilibre-search.json";

/** Faux PISTE : réponses successives aux appels d'API (hors jeton). */
function fake(responses: unknown[]) {
  const seen: HttpRequest[] = [];
  const http: HttpFn = async (req) => {
    if (req.url.includes("/oauth/token")) return { status: 200, text: JSON.stringify({ access_token: "t", expires_in: 3600 }), header: () => null };
    seen.push(req);
    return { status: 200, text: JSON.stringify(responses[seen.length - 1] ?? {}), header: () => null };
  };
  return { client: new PisteClient(() => ({ clientId: "i", clientSecret: "s" }), http), seen };
}

const param = (url: string, k: string) => new URL(url).searchParams.getAll(k);

test("jurisprudence : expression d'un article telle qu'écrite dans les visas", () => {
  assert.equal(jl.articlePhrase("L452-1", "Code de la sécurité sociale"), "L. 452-1 du code de la sécurité sociale");
  assert.equal(jl.articlePhrase("L. 1132-1", "Code du travail"), "L. 1132-1 du code du travail");
  assert.equal(jl.articlePhrase("1240", "Code civil"), "1240 du code civil");
  assert.equal(jl.articlePhrase("r4624-42", "Code du travail"), "R. 4624-42 du code du travail");
  assert.equal(jl.siege("ca_aix_provence"), "Aix-Provence");
});

test("jurisprudence : décisions au visa d'un article (expression exacte, zone visa, récentes d'abord) — réponse réelle", async () => {
  const f = fake([citant]);
  const txt = await jl.citantArticle(f.client, { article: "L452-1", code: "Code de la sécurité sociale", publication: ["b"] });
  const url = f.seen[0].url;
  assert.deepEqual(param(url, "query"), ["L. 452-1 du code de la sécurité sociale"]);
  assert.deepEqual([param(url, "field"), param(url, "operator"), param(url, "sort"), param(url, "order"), param(url, "publication")], [["visa"], ["exact"], ["date"], ["desc"], ["b"]]);
  assert.match(txt, /^Décisions de la Cour de cassation rendues au visa de « L\. 452-1 du code de la sécurité sociale »/);
  assert.match(txt, /93 décision\(s\) Judilibre/);
  assert.match(txt, /Cass\. 2e civ\., 20\d\d-/);
});

test("jurisprudence : question de droit — publiées pertinentes puis récentes, sans doublon", async () => {
  const a = { id: "a", jurisdiction: "cc", chamber: "civ2", number: "11-11.111", decision_date: "2012-01-01", publication: ["b"] };
  const b = { id: "b", jurisdiction: "cc", chamber: "civ2", number: "22-22.222", decision_date: "2025-01-01" };
  const f = fake([{ total: 40, results: [a] }, { total: 900, results: [b, a] }]);
  const txt = await jl.surQuestion(f.client, { question: "faute inexcusable rechute", chambre: ["civ2"] });
  assert.deepEqual(param(f.seen[0].url, "publication"), ["b"]);
  assert.deepEqual(param(f.seen[0].url, "sort"), ["scorepub"]);
  assert.deepEqual([param(f.seen[1].url, "sort"), param(f.seen[1].url, "order")], [["date"], ["desc"]]);
  assert.equal(param(f.seen[1].url, "publication").length, 0, "récentes : publiées ou non");
  assert.match(txt, /## Décisions publiées au Bulletin les plus pertinentes \(40 au total\)\n\n1\. Cass\. 2e civ\., 2012-01-01, n° 11-11\.111/);
  const recent = txt.split("## Décisions les plus récentes")[1];
  assert.match(recent, /22-22\.222/);
  assert.doesNotMatch(recent, /11-11\.111/, "doublon retiré");
});

test("fiche : décision retrouvée par pourvoi, ECLI, RG ou identifiant ; homonymes refusés", async () => {
  assert.equal(await resolveDecisionId(fake([]).client, "5FCA5DB8BE79AE407B0AF0AE"), "5fca5db8be79ae407b0af0ae", "identifiant : sans appel");
  const f = fake([search]);
  assert.equal(await resolveDecisionId(f.client, "n° 18-19080"), "5fca5db8be79ae407b0af0ae");
  assert.deepEqual([param(f.seen[0].url, "query"), param(f.seen[0].url, "jurisdiction")], [["18-19.080"], ["cc"]]);
  const rg = fake([{ results: [{ id: "x", numbers: ["21/01234"] }] }]);
  assert.equal(await resolveDecisionId(rg.client, "21/01234"), "x");
  assert.deepEqual(param(rg.seen[0].url, "jurisdiction"), ["ca"]);
  await assert.rejects(resolveDecisionId(fake([{ results: [] }]).client, "99-99.999"), /Aucune décision/);
  await assert.rejects(resolveDecisionId(fake([{ results: [{ id: "1", numbers: ["21/01234"] }, { id: "2", numbers: ["21/01234"] }] }]).client, "21/01234"), /2 décisions/);
  await assert.rejects(resolveDecisionId(fake([]).client, "Dupont"), /numéro de pourvoi/);
});

test("fiche : propriétés et corps à partir d'une décision réelle (références non résolues)", () => {
  const fiche = buildFiche(decisionCodes as jl.Decision, "Utile pour les rechutes.");
  assert.equal(fiche.code, "Cass. 2e civ., 2020-01-23, n° 18-19.080");
  assert.deepEqual(
    { j: fiche.values.juridiction, c: fiche.values.chambre, d: fiche.values.date, n: fiche.values.numero, s: fiche.values.solution, p: fiche.values.publication, id: fiche.values.source_id },
    { j: "Cour de cassation", c: "2e civ.", d: "2020-01-23", n: "18-19.080", s: "rejet", p: "Bulletin", id: "5fca5db8be79ae407b0af0ae" }
  );
  assert.equal(fiche.values.lien, "https://www.courdecassation.fr/decision/5fca5db8be79ae407b0af0ae");
  assert.match(fiche.body, /^# Cass\. 2e civ\., 2020-01-23, n° 18-19\.080\n\n> \[!abstract\] Sommaire\n> /);
  assert.match(fiche.body, /- \*\*Textes appliqués\*\* : Article L\. 431-2 et L\. 441-2 du code de la sécurité sociale\./);
  assert.doesNotMatch(fiche.body, /<a |href=/);
  assert.match(fiche.body, /## Notes du cabinet\n\nUtile pour les rechutes\.\n\n## Texte intégral\n\n> \[!quote\]- Texte intégral/);
  assert.ok(fiche.body.split("## Texte intégral")[1].split("\n").slice(2).filter(Boolean).every((l) => l.startsWith(">")), "tout le texte dans le bloc repliable");
});

import { SKILLS, SKILL_MARK, skillAction } from "../src/vault-init/skills";

test("skills : créée, mise à jour si elle porte la marque, jamais réécrite si le cabinet l'a modifiée", () => {
  const editor = SKILLS["critique-conclusions"];
  assert.match(editor, /^---\nname: critique-conclusions\ndescription: .+\n---\n/, "frontmatter de skill");
  assert.ok(editor.includes(SKILL_MARK));
  assert.equal(skillAction(null, editor), "cree");
  assert.equal(skillAction(editor, editor), "inchange");
  assert.equal(skillAction(`${editor}\nancienne version`, editor), "mis-a-jour");
  assert.equal(skillAction("---\nname: critique-conclusions\n---\nma version", editor), "personnalise");
  for (const t of ["verifier_references", "jurisprudence_question", "judilibre_citant_article", "creer_fiche_jurisprudence", "60 Documentation/Jurisprudence/"]) assert.ok(editor.includes(t), t);
});

import { ficheMarkdownLink, isDecisionId } from "../src/jurisprudence/fiche";
import { renderReport } from "../src/references/report";
import { extractReferences } from "../src/references/parse";
import { verifyReferences } from "../src/references/verify";

test("fiche depuis le rapport : lien vers la fiche existante, sinon lien obsidian:// qui la crée", () => {
  assert.equal(ficheMarkdownLink("Mon coffre", "5fca5db8be79ae407b0af0ae", null), "[créer la fiche](obsidian://e-actes-fiche?vault=Mon%20coffre&id=5fca5db8be79ae407b0af0ae)");
  assert.equal(ficheMarkdownLink("v", "x", "60 Documentation/Jurisprudence/Cass. 2e civ., 2020-01-23, n° 18-19.080.md"), "[[60 Documentation/Jurisprudence/Cass. 2e civ., 2020-01-23, n° 18-19.080\\|fiche]]", "barre échappée (tableau)");
  assert.ok(isDecisionId("5fca5db8be79ae407b0af0ae"));
  for (const bad of ["", "../x", "5fca5db8be79ae407b0af0a", 12, undefined]) assert.equal(isDecisionId(bad), false, String(bad));
});

test("fiche depuis le rapport : la vérification garde l'identifiant ; colonne Source avec le lien de fiche", async () => {
  const f = fake([search]);
  const verdicts = await verifyReferences(f.client, extractReferences("Cass. 2e civ., 23 janv. 2020, n° 18-19.080"), { date: "2026-12-14", pause: async () => undefined });
  assert.equal(verdicts[0].status, "ok");
  assert.equal(verdicts[0].decisionId, "5fca5db8be79ae407b0af0ae");
  const md = renderReport(verdicts, { source: "s", date: "d", dateOrigin: "o", checkedAt: "c", ficheLink: (id) => ficheMarkdownLink("v", id, null) });
  assert.match(md, /\| \[ouvrir\]\(https:\/\/www\.courdecassation\.fr\/decision\/5fca5db8be79ae407b0af0ae\)<br>\[créer la fiche\]\(obsidian:\/\/e-actes-fiche\?vault=v&id=5fca5db8be79ae407b0af0ae\) \|/);
  assert.doesNotMatch(renderReport(verdicts, { source: "s", date: "d", dateOrigin: "o", checkedAt: "c" }), /créer la fiche/, "sans ficheLink (outil MCP sans coffre) : pas de lien");
});

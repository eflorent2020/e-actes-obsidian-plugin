import { test } from "node:test";
import * as assert from "node:assert/strict";
import agents from "../src/vault-init/templates/AGENTS.md";
import bacASable from "../src/vault-init/templates/AGENTS-bac-a-sable.md";
import { editorContent } from "../src/vault-init/agents";
import { SKILLS } from "../src/vault-init/skills";

const OUTILS = ["bodacc_entreprise", "bodacc_rechercher", "bodacc_procedures_collectives", "bodacc_retablissement_personnel", "bodacc_annonce", "bodacc_referentiel"];

test("AGENTS.md : outils BODACC présentés, interrogation libre dérogeant aux règles 5 et 6 et à Plaud", () => {
  for (const t of OUTILS) assert.ok(agents.includes(t), t);
  assert.match(agents, /## BODACC/);
  assert.match(agents, /Interrogation libre : dérogation aux règles 5 et 6, à la section « Enregistreur Plaud » et aux skills/);
  assert.match(agents, /\*\*Dérogation : les outils `bodacc_\*` du serveur `Alex` s'interrogent librement\*\*/, "règle 6");
  assert.match(agents, /Vers les outils Légifrance et Judilibre, n'envoie jamais de nom/, "règle 5 : interdiction limitée à Légifrance et Judilibre");
  assert.match(agents, /Exception : les outils `bodacc_\*`, d'interrogation libre/, "section Plaud");
  assert.match(agents, /R\.622-24/, "délai de déclaration des créances");
});

test("AGENTS bac à sable et skills : la même dérogation BODACC", () => {
  assert.match(bacASable, /\*\*Dérogation : les outils `bodacc_\*`/);
  for (const t of OUTILS) assert.ok(bacASable.includes(t), t);
  for (const s of ["raisonnement-juridique", "critique-conclusions", "controler-projet", "dictee-correspondance"])
    assert.match(SKILLS[s], /bodacc_\*/, s);
});

test("AGENTS : une réponse demandée s'écrit en correspondance sortante (skill repondre-courriel), jamais seulement dans la conversation", async () => {
  const { editorContent } = await import("../src/vault-init/agents");
  for (const t of [agents, editorContent(true)]) {
    assert.match(t, /repondre-courriel/);
    assert.match(t, /jamais seulement dans la conversation/);
  }
});

test("AGENTS bac à sable : consigne BODACC selon l'état du relais (inactif : jamais d'appel avec un jeton)", () => {
  const off = editorContent(true, false, false);
  const on = editorContent(true, false, true);
  assert.match(off, /Le relais BODACC est désactivé : n'appelle jamais ces outils avec un jeton/);
  assert.match(off, /Recherches BODACC\n\s*depuis le bac à sable/);
  assert.doesNotMatch(off, /remplace les jetons par les vrais noms/);
  assert.match(on, /le relais BODACC du plugin remplace les jetons par les vrais noms/);
  assert.doesNotMatch(on, /désactivé/);
  for (const t of [off, on]) assert.doesNotMatch(t, /\{\{/);
});

test("relais BODACC : actif par défaut, activé une fois d'office sur un coffre existant, puis choix respecté", async () => {
  const { relaisParDefaut, DEFAULT_STATE } = await import("../src/core/store");
  const { DEFAULT_SETTINGS } = await import("../src/settings");
  assert.equal(DEFAULT_SETTINGS.relaisBodacc, true);
  const s = { ...DEFAULT_SETTINGS, relaisBodacc: false };
  const st = { ...DEFAULT_STATE };
  assert.equal(relaisParDefaut(s, st), true, "coffre d'avant : activé une fois");
  assert.equal(s.relaisBodacc, true);
  s.relaisBodacc = false; // le cabinet le désactive ensuite
  assert.equal(relaisParDefaut(s, st), false);
  assert.equal(s.relaisBodacc, false, "choix respecté");
});

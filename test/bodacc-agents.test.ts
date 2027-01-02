import { test } from "node:test";
import * as assert from "node:assert/strict";
import agents from "../src/vault-init/templates/AGENTS.md";
import bacASable from "../src/vault-init/templates/AGENTS-bac-a-sable.md";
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

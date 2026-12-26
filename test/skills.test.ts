import { test } from "node:test";
import * as assert from "node:assert/strict";
import critique from "../src/vault-init/templates/skills/critique-conclusions.md";
import { SKILL_MARK, contentHash, legacyIntact, seedDecision, skillAction, skillPath, skillsFolder, syncPlan } from "../src/vault-init/skills";
import { DEFAULT_SETTINGS } from "../src/settings";
import { mergeSharedSettings, sharedSettingsJson } from "../src/shared-settings";

// Skills éditables dans 60 Documentation/Agent/Skills, copiées pour Claude Code et OpenCode.

test("skillsFolder : sous la documentation, à côté des catalogues", () => {
  assert.equal(skillsFolder("60 Documentation/Délais"), "60 Documentation/Agent/Skills");
  assert.equal(skillPath("60 Documentation/Agent/Skills", "critique-conclusions"), "60 Documentation/Agent/Skills/critique-conclusions/SKILL.md");
});

test("skillAction : créée, inchangée, mise à jour si intacte, conservée si modifiée par le cabinet", () => {
  const v1 = "---\nname: x\n---\nversion 1\n";
  const v2 = "---\nname: x\n---\nversion 2\n";
  assert.equal(skillAction(null, v2, undefined), "cree");
  assert.equal(skillAction(v2, v2, undefined), "inchange");
  assert.equal(skillAction(v2.replace(/\n/g, "\r\n"), v2, undefined), "inchange", "fins de ligne Windows");
  assert.equal(skillAction(v1, v2, contentHash(v1)), "mis-a-jour", "intacte : nouvelle version du plugin");
  assert.equal(skillAction(v1 + "ajout du cabinet\n", v2, contentHash(v1)), "personnalise");
  assert.equal(skillAction(v1, v2, undefined), "personnalise", "empreinte inconnue : prudence");
});

test("syncPlan : copie des sources nouvelles ou modifiées, retrait des copies orphelines, jamais les autres skills", () => {
  const sources = new Map([["a", "h1"], ["b", "h2"], ["c", "h3"], ["d", "h4"]]);
  const targets = new Map([
    ["a", { kind: "copie" as const, hash: "h1" }], // à jour
    ["b", { kind: "copie" as const, hash: "ancien" }], // source modifiée
    ["d", { kind: "autre" as const }], // lien de Copilot ou skill du cabinet
    ["e", { kind: "copie" as const, hash: "h5" }], // source supprimée ou renommée
    ["f", { kind: "autre" as const }],
  ]);
  assert.deepEqual(syncPlan(sources, targets), { copy: ["b", "c"], remove: ["e"], skipped: ["d"] });
  assert.deepEqual(syncPlan(new Map(), new Map()), { copy: [], remove: [], skipped: [] });
});

test("skill du plugin : format des skills (nom = dossier), pour Claude Code et OpenCode, sans l'ancienne marque", () => {
  assert.match(critique, /^---\nname: critique-conclusions\n/);
  assert.match(critique, /\nmetadata:\n  copilot-enabled-agents: opencode, claude\n---\n/);
  assert.equal(legacyIntact(critique), false, "la marque désigne désormais les anciennes copies de .claude/skills/");
  assert.equal(legacyIntact(`x\n${SKILL_MARK}, réécrite… -->`), true);
});

test("seedDecision : skill du plugin supprimée par le cabinet mémorisée, jamais recréée, sauf si le cabinet la remet", () => {
  assert.equal(seedDecision(false, false, false), "normal", "jamais écrite (coffre neuf, nouvelle skill) : créée");
  assert.equal(seedDecision(false, false, true), "marquer-supprimee", "écrite puis absente : supprimée par le cabinet");
  assert.equal(seedDecision(false, true, false), "supprimee", "mémorisée : pas recréée (autre poste, sans empreinte)");
  assert.equal(seedDecision(true, true, false), "retablie", "remise par le cabinet");
  assert.equal(seedDecision(true, false, true), "normal");
});

test("skillsRemoved : partagé entre les postes (tableau de textes)", () => {
  const s = { ...DEFAULT_SETTINGS, skillsRemoved: ["critique-conclusions"] };
  const other = { ...DEFAULT_SETTINGS };
  assert.deepEqual(mergeSharedSettings(other, sharedSettingsJson(s)).includes("skillsRemoved"), true);
  assert.deepEqual(other.skillsRemoved, ["critique-conclusions"]);
  const bad = JSON.stringify({ version: 1, settings: { skillsRemoved: [1, 2] } });
  assert.equal(mergeSharedSettings({ ...DEFAULT_SETTINGS }, bad).includes("skillsRemoved"), false, "nombres refusés");
});

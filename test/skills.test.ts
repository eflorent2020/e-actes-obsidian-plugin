import { test } from "node:test";
import * as assert from "node:assert/strict";
import critique from "../src/vault-init/templates/skills/critique-conclusions.md";
import { AGENT_SKILL_DIRS, SKILLS, SKILL_MARK, contentHash, legacyIntact, seedDecision, skillAction, skillPath, skillsFolder, syncPlan } from "../src/vault-init/skills";
import { DEFAULT_SETTINGS } from "../src/settings";
import { mergeSharedSettings, sharedSettingsJson } from "../src/shared-settings";

// Skills éditables dans 60 Documentation/Agent/Skills, copiées pour Claude Code et OpenCode.

test("AGENT_SKILL_DIRS : copie chez Claude Code ET OpenCode (Copilot 4.2 ne propose une skill à un agent que si elle est dans son dossier)", () => {
  assert.deepEqual(AGENT_SKILL_DIRS, [".claude/skills", ".opencode/skills"]);
});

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

test("skills du plugin : format valide pour Copilot / Claude Code / OpenCode, bac à sable, licence des skills adaptées", () => {
  for (const [name, content] of Object.entries(SKILLS)) {
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(content)?.[1] ?? "";
    assert.match(name, /^[a-z0-9]+(-[a-z0-9]+)*$/, name);
    assert.equal(/^name: (.+)$/m.exec(fm)?.[1], name, `${name} : name = dossier`);
    const description = /^description: (.+)$/m.exec(fm)?.[1] ?? "";
    assert.ok(description.length > 50 && description.length <= 1024, `${name} : description (${description.length})`);
    assert.doesNotMatch(description, /: | #/, `${name} : description YAML valide (pas de « : » ni de « # » en scalaire nu)`);
    assert.match(fm, /copilot-enabled-agents: opencode, claude/, name);
    assert.equal(legacyIntact(content), false, name);
  }
  for (const name of ["analyser-pieces", "construire-chronologie", "preparer-entretien-client", "controler-projet"]) {
    const c = SKILLS[name];
    assert.match(c, /Copyright \(c\) 2026 Gauthier Huguenin/, `${name} : licence MIT`);
    assert.match(c, /15 Bac à sable/, `${name} : bac à sable`);
    assert.match(c, /Dé-anonymiser/, `${name} : restitution`);
    assert.match(c, /à l'identique/, `${name} : jetons`);
    assert.doesNotMatch(c, /\{\{|P-xxx|registre-faits\.md|assets\//, `${name} : plus de références au pack d'origine`);
  }
});

test("skill dictee-correspondance : dictée reprise exactement, une correspondance par enregistrement à classer, outils Plaud réels", () => {
  const c = SKILLS["dictee-correspondance"];
  for (const t of ["list_files", "get_transcript", "next_cursor", "complete: true", "00 A classer/Dictées/", "type: correspondance", "sens: sortant", "## Objet", "## Message", "dictee:", "dossier_suggere", "Classer dans un dossier"])
    assert.ok(c.includes(t), t);
  assert.match(c, /EXACTEMENT/);
  assert.match(c, /ne permet pas de supprimer/, "suppression : impossible par MCP, dit clairement");
  assert.match(c, /15 Bac à sable/, "jamais dans le bac à sable");
});

test("skill raisonnement-juridique : outils Alex réels, version applicable, licence MIT d'Amaury Fouret, bac à sable", () => {
  const c = SKILLS["raisonnement-juridique"];
  for (const t of ["legifrance_rechercher", "legifrance_consulter", "judilibre_rechercher", "jurisprudence_question", "judilibre_citant_article", "judilibre_decision", "15 Bac à sable", "Dé-anonymiser", "à l'identique", "règle 6"])
    assert.ok(c.includes(t), t);
  assert.match(c, /version alors applicable/);
  assert.match(c, /Copyright \(c\) 2025 Amaury Fouret/);
  assert.doesNotMatch(c, /judilibre_search|recuperer_article|rechercher_code|recherche_journal_officiel|web_search/, "outils du projet d'origine retirés");
});

test("skills sans doublon : une seule méthode des sources (raisonnement-juridique), domaines séparés, toutes dans le bac à sable", () => {
  const methode = /assemblée plénière > chambre mixte|Formations solennelles|chambre: \["pl", "mi"\]/;
  const avec = Object.entries(SKILLS).filter(([, c]) => methode.test(c)).map(([n]) => n);
  assert.deepEqual(avec, ["raisonnement-juridique"], "hiérarchie des décisions écrite une seule fois");
  for (const n of ["critique-conclusions", "controler-projet"]) assert.match(SKILLS[n], /raisonnement-juridique/, `${n} renvoie à la méthode`);
  assert.match(SKILLS["controler-projet"], /acte de procédure[\s\S]*critique-conclusions/, "actes de procédure : critique-conclusions");
  assert.match(SKILLS["critique-conclusions"], /controler-projet/, "courriers et notes : controler-projet");
  assert.doesNotMatch(SKILLS["controler-projet"], /trame d'écritures/);
  for (const [n, c] of Object.entries(SKILLS)) if (n !== "dictee-correspondance") assert.match(c, /15 Bac à sable/, `${n} : copie anonymisée`);
  assert.match(SKILLS["critique-conclusions"], /Jamais dans le vrai dossier/);
});

test("skills preparer-audience et point-client : s'appuient sur les autres sans les refaire, rien n'est envoyé", () => {
  const a = SKILLS["preparer-audience"];
  for (const t of ["analyser-pieces", "construire-chronologie", "raisonnement-juridique", "critique-conclusions", "règle 3", "Dé-anonymiser", "type: audience"]) assert.ok(a.includes(t), t);
  const p = SKILLS["point-client"];
  for (const t of ["type: correspondance", "sens: sortant", "## Objet", "## Message", "envoye: false", "règle 10", "dictee-correspondance", "Dé-anonymiser"]) assert.ok(p.includes(t), t);
  assert.match(p, /pas de jargon/);
  assert.match(p, /chances[\s\S]*de succès/, "aucune appréciation des chances de succès");
});

test("modèles d'actes : la note _Notes.md à côté d'un modèle n'est jamais proposée comme modèle", async () => {
  const { MODEL_NOTES } = await import("../src/modeles");
  assert.equal(MODEL_NOTES, "_Notes.md");
});

test("skill repondre-courriel : brouillon de correspondance sortante dans la copie, jamais seulement dans la conversation, jamais envoyé", () => {
  const c = SKILLS["repondre-courriel"];
  for (const t of ["type: correspondance", "sens: sortant", "envoye: false", "en_reponse_a:", "## Objet", "## Message", "RE: ", "15 Bac à sable", "Dé-anonymiser", "à l'identique", "règle 10", "point-client", "dictee-correspondance"])
    assert.ok(c.includes(t), t);
  assert.match(c, /Jamais seulement dans la conversation/);
  assert.match(c, /\[\[Correspondance\/<nom du dossier d'origine>\/_Correspondance\|/, "lien relatif : juste après la restitution");
  assert.doesNotMatch(c, /envoye: true\n/, "jamais envoyé");
});

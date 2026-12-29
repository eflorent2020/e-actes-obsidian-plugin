import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "../src/settings";
import { mergeDenyRules, sandboxAllowRules, sandboxDenyRules } from "../src/vault-init/claude-permissions";
import { opencodeSandboxRules } from "../src/vault-init/opencode-config";
import { editorContent } from "../src/vault-init/agents";

test("restriction de l'assistant : tous les dossiers sauf 15 Bac à sable et 60 Documentation, plus .obsidian ; Bash et web permis", () => {
  const rules = sandboxDenyRules({ ...DEFAULT_SETTINGS, claudianCaseNotes: false }); // Notes : test suivant
  for (const f of ["00 A classer", "10 Dossiers", "20 Tableaux de bord", "30 Agenda Cabinet", "40 Personnes", "50 Juridictions", "70 Archives"]) {
    assert.ok(rules.includes(`Read(./${f}/**)`), f);
    assert.ok(rules.includes(`Edit(./${f}/**)`), f);
  }
  assert.ok(!rules.some((r) => r.includes("15 Bac à sable") || r.includes("60 Documentation")), "bac à sable et documentation accessibles");
  for (const r of ["Read(./.agenda.ics)", "Read(./.obsidian/**)", "Edit(./.obsidian/**)"]) assert.ok(rules.includes(r), r);
  for (const r of ["Bash", "WebFetch", "WebSearch"]) assert.ok(!rules.includes(r), `${r} permis (choix du cabinet)`);
  assert.equal(new Set(rules).size, rules.length, "sans doublon");
});

test("restriction de l'assistant : règles du cabinet conservées, celles du plugin posées puis retirées proprement", () => {
  const rules = ["Bash", "Read(./10 Dossiers/**)"];
  const mine = JSON.stringify({ model: "opus", permissions: { allow: ["Read(./x)"], deny: ["Read(./secret)"] } });
  const on = JSON.parse(mergeDenyRules(mine, rules, [])!);
  assert.equal(on.model, "opus");
  assert.deepEqual(on.permissions.allow, ["Read(./x)"]);
  assert.deepEqual(on.permissions.deny, ["Read(./secret)", "Bash", "Read(./10 Dossiers/**)"]);
  assert.equal(mergeDenyRules(JSON.stringify(on), rules, rules), null, "déjà en place : rien à écrire");
  const off = JSON.parse(mergeDenyRules(JSON.stringify(on), [], rules)!);
  assert.deepEqual(off.permissions.deny, ["Read(./secret)"], "seules les règles du plugin retirées");
  const fresh = JSON.parse(mergeDenyRules(null, rules, [])!);
  assert.deepEqual(fresh, { permissions: { deny: rules } });
  assert.deepEqual(JSON.parse(mergeDenyRules(JSON.stringify(fresh), [], rules)!), {}, "fichier du plugin vidé");
  assert.equal(mergeDenyRules(null, [], []), null, "désactivé sans fichier : rien créé");
  const kept = JSON.parse(mergeDenyRules(JSON.stringify({ permissions: { deny: ["Bash"] } }), [], ["Bash"])!);
  assert.deepEqual(kept, {}, "une règle identique à celle du plugin est retirée avec elle");
  assert.throws(() => mergeDenyRules("[1]", rules, []), /pas un objet JSON/);
  assert.throws(() => mergeDenyRules("{pas du json", rules, []));
});

test("restriction de l'assistant : AGENTS.md remplacé par la version bac à sable (pas ajoutée à la suite)", () => {
  assert.doesNotMatch(editorContent(false), /Assistant restreint au bac à sable/);
  const on = editorContent(true);
  assert.match(on, /^# AGENTS\.md — Assistant restreint au bac à sable/);
  assert.match(on, /N.utilise jamais Bash/);
  assert.match(on, /## Règles impératives/, "règles impératives reprises");
  assert.match(on, /## Les copies anonymisées/);
  assert.match(on, /^6\. \*\*Ne jamais supprimer/m, "règles numérotées de 1 à 6");
  assert.doesNotMatch(on, /## Facturation|## Classement depuis 00 A classer|# AGENTS\.md — Coffre de gestion/, "le reste n'est pas repris");
});

test("restriction de l'assistant : activée par défaut pour un nouveau coffre", () => {
  assert.equal(DEFAULT_SETTINGS.claudianSandboxOnly, true);
});

test("restriction de l'assistant : Notes des dossiers ouvertes (exception vérifiée avec Claude Code), réglage désactivable", () => {
  const on = sandboxDenyRules({ ...DEFAULT_SETTINGS, claudianCaseNotes: true });
  for (const r of ["Read(10 Dossiers/*/*)", "Read(!10 Dossiers/*/Notes)", "Edit(10 Dossiers/*/*)", "Edit(!10 Dossiers/*/Notes)"]) assert.ok(on.includes(r), r);
  assert.ok(!on.includes("Read(./10 Dossiers/**)"), "un refus de tout l'arbre empêcherait l'exception");
  assert.ok(on.indexOf("Read(10 Dossiers/*/*)") < on.indexOf("Read(!10 Dossiers/*/Notes)"), "exception après la règle");
  assert.ok(on.includes("Read(./70 Archives/**)"), "les autres dossiers restent fermés");
  const off = sandboxDenyRules({ ...DEFAULT_SETTINGS, claudianCaseNotes: false });
  assert.ok(off.includes("Read(./10 Dossiers/**)") && !off.some((r) => r.includes("Notes")));
  assert.match(editorContent(true, true), /Notes des dossiers[\s\S]*NON anonymisées|PAS anonymisées/);
  assert.doesNotMatch(editorContent(true, false), /Notes des dossiers|\{\{/);
  assert.doesNotMatch(editorContent(true, true), /\{\{/);
});

test("restriction de l'assistant : écriture permise sans demande dans le bac à sable, la documentation et les Notes", () => {
  const allow = sandboxAllowRules(DEFAULT_SETTINGS);
  assert.ok(allow.includes("Edit(./15 Bac à sable/**)") && allow.includes("Write(./60 Documentation/**)"));
  assert.ok(allow.includes("Edit(10 Dossiers/*/Notes/**)"), "Notes des dossiers (réglage actif par défaut)");
  assert.ok(allow.includes("WebSearch") && allow.includes("mcp__alex__*"));
  assert.ok(!allow.some((r) => /^(Bash|WebFetch)/.test(r)), "Bash et WebFetch restent soumis à demande");
  assert.ok(!sandboxAllowRules({ ...DEFAULT_SETTINGS, claudianCaseNotes: false }).some((r) => r.includes("Notes")));
  const deny = sandboxDenyRules(DEFAULT_SETTINGS);
  assert.ok(!allow.some((a) => deny.includes(a)), "aucune règle à la fois permise et refusée");
});

test("enregistreur Plaud : seul 00 A classer/Dictées ouvert (Claude Code et OpenCode), le reste de « A classer » refusé", () => {
  const off = sandboxDenyRules(DEFAULT_SETTINGS);
  assert.ok(off.includes("Read(./00 A classer/**)") && off.includes("Edit(./00 A classer/**)"), "sans Plaud : tout refusé");
  const on = sandboxDenyRules({ ...DEFAULT_SETTINGS, plaudMcp: true });
  for (const r of ["Read(00 A classer/*)", "Read(!00 A classer/Dictées)", "Edit(00 A classer/*)", "Edit(!00 A classer/Dictées)"]) assert.ok(on.includes(r), r);
  assert.ok(!on.includes("Read(./00 A classer/**)"), "un refus de tout l'arbre empêcherait l'exception");
  assert.ok(on.indexOf("Read(00 A classer/*)") < on.indexOf("Read(!00 A classer/Dictées)"));
  const allow = sandboxAllowRules({ ...DEFAULT_SETTINGS, plaudMcp: true });
  assert.ok(allow.includes("Write(./00 A classer/Dictées/**)") && !sandboxAllowRules(DEFAULT_SETTINGS).some((r) => r.includes("Dictées")));
  const oc = opencodeSandboxRules({ ...DEFAULT_SETTINGS, plaudMcp: true });
  const deny = oc.findIndex((r) => r.resource === "00 A classer/*" && r.action === "read" && r.effect === "deny");
  const open = oc.findIndex((r) => r.resource === "00 A classer/Dictées/*" && r.action === "read" && r.effect === "allow");
  assert.ok(deny >= 0 && open > deny, "OpenCode : la dernière règle l'emporte");
  assert.ok(!opencodeSandboxRules(DEFAULT_SETTINGS).some((r) => r.resource.includes("Dictées")));
});

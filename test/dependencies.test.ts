import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  COPILOT_DEP,
  DEPENDENCIES,
  TEMPLATER_DEP,
  actionFor,
  actionLabel,
  dependencyState,
  installPlan,
  stateLabel,
  storeUri,
} from "../src/dependencies";

test("dépendances : identifiants des manifestes et dépôts GitHub", () => {
  assert.equal(COPILOT_DEP.id, "copilot");
  assert.equal(COPILOT_DEP.repo, "logancyang/obsidian-copilot");
  assert.equal(TEMPLATER_DEP.id, "templater-obsidian");
  assert.equal(TEMPLATER_DEP.repo, "SilentVoid13/Templater");
  assert.deepEqual(DEPENDENCIES.map((d) => d.id), ["copilot", "templater-obsidian"]);
});

test("état d'une dépendance : installé / activé", () => {
  assert.equal(dependencyState(true, true), "ready");
  assert.equal(dependencyState(true, false), "disabled");
  assert.equal(dependencyState(false, false), "missing");
  // activé sans manifeste (dossier du plugin supprimé, identifiant resté dans community-plugins.json) : manquant
  assert.equal(dependencyState(false, true), "missing");
});

test("action proposée selon l'état", () => {
  assert.equal(actionFor("missing"), "install");
  assert.equal(actionFor("disabled"), "enable");
  assert.equal(actionFor("ready"), "none");
});

test("plan d'installation : seulement les dépendances non opérationnelles", () => {
  const rows = [
    { dep: COPILOT_DEP, state: "missing" as const },
    { dep: TEMPLATER_DEP, state: "ready" as const },
  ];
  assert.deepEqual(installPlan(rows), [{ dep: COPILOT_DEP, action: "install" }]);
  assert.deepEqual(installPlan([{ dep: COPILOT_DEP, state: "disabled" }]), [{ dep: COPILOT_DEP, action: "enable" }]);
  assert.deepEqual(installPlan([{ dep: COPILOT_DEP, state: "ready" }, { dep: TEMPLATER_DEP, state: "ready" }]), []);
});

test("libellés d'état et d'action (fenêtre et notices)", () => {
  assert.equal(stateLabel("ready"), "activé");
  assert.equal(stateLabel("disabled"), "installé mais désactivé");
  assert.equal(stateLabel("missing"), "non installé");
  assert.equal(actionLabel("ready"), "aucune");
  assert.equal(actionLabel("disabled"), "activer");
  assert.equal(actionLabel("missing"), "ouvrir sa page dans la boutique (installer et activer)", "pas d'installation par le plugin (Developer policies)");
});

test("URL : dernière release, manifeste du tag (pas HEAD), boutique", () => {
  assert.equal(storeUri("copilot"), "obsidian://show-plugin?id=copilot");
});

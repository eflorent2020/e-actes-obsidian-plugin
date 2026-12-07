import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  CLAUDIAN_DEP,
  DEPENDENCIES,
  TEMPLATER_DEP,
  actionFor,
  actionLabel,
  dependencyState,
  installPlan,
  latestReleaseApi,
  manifestUrl,
  stateLabel,
  storeUri,
} from "../src/dependencies";

test("dépendances : identifiants des manifestes et dépôts GitHub", () => {
  assert.equal(CLAUDIAN_DEP.id, "realclaudian");
  assert.equal(CLAUDIAN_DEP.repo, "YishenTu/claudian");
  assert.equal(TEMPLATER_DEP.id, "templater-obsidian");
  assert.equal(TEMPLATER_DEP.repo, "SilentVoid13/Templater");
  assert.deepEqual(DEPENDENCIES.map((d) => d.id), ["realclaudian", "templater-obsidian"]);
});

test("état d'une dépendance : installé / activé", () => {
  assert.equal(dependencyState(true, true), "ready");
  assert.equal(dependencyState(true, false), "disabled");
  assert.equal(dependencyState(false, false), "missing");
  // activé sans manifeste (chargement en cours) : opérationnel quand même
  assert.equal(dependencyState(false, true), "ready");
});

test("action proposée selon l'état", () => {
  assert.equal(actionFor("missing"), "install");
  assert.equal(actionFor("disabled"), "enable");
  assert.equal(actionFor("ready"), "none");
});

test("plan d'installation : seulement les dépendances non opérationnelles", () => {
  const rows = [
    { dep: CLAUDIAN_DEP, state: "missing" as const },
    { dep: TEMPLATER_DEP, state: "ready" as const },
  ];
  assert.deepEqual(installPlan(rows), [{ dep: CLAUDIAN_DEP, action: "install" }]);
  assert.deepEqual(installPlan([{ dep: CLAUDIAN_DEP, state: "disabled" }]), [{ dep: CLAUDIAN_DEP, action: "enable" }]);
  assert.deepEqual(installPlan([{ dep: CLAUDIAN_DEP, state: "ready" }, { dep: TEMPLATER_DEP, state: "ready" }]), []);
});

test("libellés d'état et d'action (fenêtre et notices)", () => {
  assert.equal(stateLabel("ready"), "activé");
  assert.equal(stateLabel("disabled"), "installé mais désactivé");
  assert.equal(stateLabel("missing"), "non installé");
  assert.equal(actionLabel("ready"), "aucune");
  assert.equal(actionLabel("disabled"), "activer");
  assert.equal(actionLabel("missing"), "installer et activer");
});

test("URL : dernière release, manifeste du tag (pas HEAD), boutique", () => {
  assert.equal(latestReleaseApi("YishenTu/claudian"), "https://api.github.com/repos/YishenTu/claudian/releases/latest");
  assert.equal(manifestUrl("SilentVoid13/Templater", "2.9.1"), "https://raw.githubusercontent.com/SilentVoid13/Templater/2.9.1/manifest.json");
  assert.equal(storeUri("realclaudian"), "obsidian://show-plugin?id=realclaudian");
});

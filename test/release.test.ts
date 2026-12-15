import { test } from "node:test";
import * as assert from "node:assert/strict";
import { nextVersion } from "../scripts/version-bump.mjs";
import { versionProblems } from "../scripts/check-version.mjs";

test("release : version suivante (patch, minor, major, beta, explicite)", () => {
  assert.equal(nextVersion("0.1.0", "patch"), "0.1.1");
  assert.equal(nextVersion("0.1.0", "minor"), "0.2.0");
  assert.equal(nextVersion("0.9.3", "major"), "1.0.0");
  assert.equal(nextVersion("0.1.0", "beta"), "0.1.1-beta.1");
  assert.equal(nextVersion("0.1.1-beta.1", "beta"), "0.1.1-beta.2");
  assert.equal(nextVersion("0.2.0-beta.3", "patch"), "0.2.0", "fin de bêta : même numéro, sans suffixe");
  assert.equal(nextVersion("0.1.0", "2.0.0-beta.1"), "2.0.0-beta.1");
  assert.equal(nextVersion("0.0.1", "current"), "0.0.1", "version déjà déclarée");
  assert.throws(() => nextVersion("0.1.0", "v1.0.0"), /inconnue/);
  assert.throws(() => nextVersion("v0.1", "patch"), /invalide/);
});

test("release : cohérence des fichiers de version (tag sans « v », versions.json, lockfile)", () => {
  const ok = { pkg: { version: "0.2.0" }, lock: { version: "0.2.0", packages: { "": { version: "0.2.0" } } }, manifest: { version: "0.2.0", minAppVersion: "1.9.0" }, versions: { "0.1.0": "1.9.0", "0.2.0": "1.9.0" } };
  assert.deepEqual(versionProblems(ok), []);
  assert.deepEqual(versionProblems(ok, "0.2.0"), []);
  assert.match(versionProblems(ok, "0.3.0")[0], /attendue 0\.3\.0/);
  assert.match(versionProblems({ ...ok, pkg: { version: "0.1.0" } })[0], /package\.json/);
  assert.match(versionProblems({ ...ok, versions: { "0.1.0": "1.9.0" } })[0], /versions\.json/);
  assert.match(versionProblems({ ...ok, lock: { version: "0.1.0" } })[0], /package-lock/);
  assert.match(versionProblems({ ...ok, manifest: { version: "v0.2.0", minAppVersion: "1.9.0" }, pkg: { version: "v0.2.0" }, lock: null, versions: { "v0.2.0": "1.9.0" } })[0], /sans « v »/);
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { normalizeHash } from "../src/piece-duplicates";

test("doublons de pièces : empreinte comparable (préfixe, casse, vide)", () => {
  assert.equal(normalizeHash("sha256:ABCdef"), "sha256:abcdef");
  assert.equal(normalizeHash("  abcdef \n"), "sha256:abcdef");
  assert.equal(normalizeHash("SHA256:00ff"), "sha256:00ff");
  for (const v of ["", "  ", null, undefined]) assert.equal(normalizeHash(v), "");
});

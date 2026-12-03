import { test } from "node:test";
import * as assert from "node:assert/strict";
import { rotatableMime, rotatedSize } from "../src/image-rotate";

test("formats d'image pivotables", () => {
  assert.equal(rotatableMime("JPG"), "image/jpeg");
  assert.equal(rotatableMime("png"), "image/png");
  assert.equal(rotatableMime("webp"), "image/webp");
  assert.equal(rotatableMime("pdf"), null);
});

test("quart de tour : largeur et hauteur échangées", () => {
  assert.deepEqual(rotatedSize(800, 600), { width: 600, height: 800 });
});

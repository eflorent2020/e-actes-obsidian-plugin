import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { patchStellaWasm } from "../scripts/esbuild-stella-wasm.mjs";
import { stellaPipeline } from "../src/anonymisation/stella";

// le moteur testé ici est celui du BUNDLE (scripts/run-tests.mjs applique le même plugin esbuild que main.js) :
// WebAssembly et dictionnaires intégrés, sans fichier voisin

test("moteur intégré : le remplacement s'applique à la version installée, et refuse un code inattendu", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "node_modules/@stll/anonymize-wasm/dist/wasm.mjs"), "utf8");
  const out: string = patchStellaWasm(src);
  assert.match(out, /^import \* as __eActesGlue from "\.\/native\/index\.js";/);
  assert.ok(out.includes('new URL("file:///e-actes-moteur-integre/native/")'));
  assert.ok(out.includes("moteur intégré : pas de fichier"));
  assert.throws(() => patchStellaWasm(src.replace("const loadWasmBinding = async () => {", "const loadWasmBinding = async (x) => {")), /version changée/);
});

test("moteur intégré : anonymisation en français et archive chiffrée restituée (sans node_modules à l'exécution)", async () => {
  const p = await stellaPipeline("fr");
  const r = p.redactText("Monsieur Jean-Pierre Dupont, né le 12 mars 1975 à Lyon, demeurant 14 rue Victor Hugo 69002 Lyon.");
  const found = r.resolvedEntities.map((e) => `${e.label}:${e.text}`);
  assert.ok(found.includes("person:Monsieur Jean-Pierre Dupont"), found.join(" | "));
  const session = p.createRedactionSession("T1");
  const plan = session.planTextBatchWithCallerDetections({ inputs: [{ fullText: "Maître Sophie Garnier plaide.", detections: [] }] });
  plan.commit();
  const key = new Uint8Array(32).fill(7);
  const back = p.restoreEncryptedRedactionSession({ archive: session.toEncryptedArchive(key), key, expectedSessionId: "T1" });
  assert.equal(back.toPlaintextJson(), session.toPlaintextJson(), "même dictionnaire après chiffrement / déchiffrement");
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { BUNDLED_SCRIPTS, bundledScript } from "../src/core/bundled-scripts";

// Scripts externes intégrés à main.js et écrits dans le dossier du plugin : une installation n'en reçoit aucun.

test("scripts intégrés : octets exacts des fichiers du dépôt", () => {
  for (const [rel, content] of Object.entries(BUNDLED_SCRIPTS))
    assert.ok(Buffer.from(content).equals(fs.readFileSync(path.join(process.cwd(), rel))), rel);
  assert.ok(Object.keys(BUNDLED_SCRIPTS).includes("scripts/windows/outlook-envoi.ps1"));
});

test("bundledScript : écrit s'il manque, réécrit s'il diffère, garde s'il est identique ; inconnu : chemin seul", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alex-scripts-"));
  const rel = "scripts/windows/outlook-envoi.ps1";
  const p = bundledScript(dir, rel);
  assert.equal(p, path.join(dir, "scripts", "windows", "outlook-envoi.ps1"));
  assert.ok(Buffer.from(BUNDLED_SCRIPTS[rel]).equals(fs.readFileSync(p)), "écrit");
  fs.writeFileSync(p, "ancienne version");
  bundledScript(dir, rel);
  assert.ok(Buffer.from(BUNDLED_SCRIPTS[rel]).equals(fs.readFileSync(p)), "réécrit");
  const mtime = fs.statSync(p).mtimeMs;
  bundledScript(dir, rel);
  assert.equal(fs.statSync(p).mtimeMs, mtime, "identique : pas réécrit");
  assert.equal(bundledScript(dir, "scripts/autre.ps1"), path.join(dir, "scripts", "autre.ps1"));
  assert.ok(!fs.existsSync(path.join(dir, "scripts", "autre.ps1")));
  fs.rmSync(dir, { recursive: true, force: true });
});

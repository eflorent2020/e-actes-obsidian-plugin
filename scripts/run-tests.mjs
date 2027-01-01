#!/usr/bin/env node
/**
 * Tests des fonctions pures du plugin (dossier test/, `npm test`).
 * Chaque test/*.test.ts est empaqueté par esbuild (le module « obsidian » est remplacé par test/obsidian-stub.ts,
 * les modèles .base / .md sont lus comme texte, comme pour main.js), puis exécuté par le lanceur de tests de Node.
 */
import esbuild from "esbuild";
import { stellaWasm } from "./esbuild-stella-wasm.mjs";
import { relais } from "./esbuild-relais.mjs";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testDir = path.join(root, "test");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "lcm-tests-"));
const entries = fs.readdirSync(testDir).filter((f) => f.endsWith(".test.ts")).map((f) => path.join(testDir, f));

await esbuild.build({
  entryPoints: entries,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  outdir: out,
  alias: { obsidian: path.join(testDir, "obsidian-stub.ts") },
  loader: { ".base": "text", ".md": "text", ".wasm": "binary", ".docx": "binary", ".ps1": "binary", ".applescript": "binary" },
  plugins: [stellaWasm, relais], // moteur d'anonymisation intégré, comme main.js
  logLevel: "error",
});

const files = fs.readdirSync(out).filter((f) => f.endsWith(".js")).map((f) => path.join(out, f));
const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
fs.rmSync(out, { recursive: true, force: true });
process.exit(r.status ?? 1);

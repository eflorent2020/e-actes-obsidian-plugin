#!/usr/bin/env node
/**
 * Fichiers d'une release GitHub (workflow release, après `npm run build`), dans release/ :
 *   main.js, manifest.json, styles.css   fichiers lus par la boutique d'Obsidian (et par BRAT)
 *   alex-plugin-<v>.zip                       installation hors boutique : dossier Alex/ à copier dans
 *                                         <coffre>/.obsidian/plugins/ (les 3 fichiers, LICENSE, THIRD-PARTY-NOTICES.md)
 * Le moteur d'anonymisation (@stll/anonymize-wasm) est intégré à main.js (scripts/esbuild-stella-wasm.mjs) : un seul
 * plugin pour tous les systèmes, boutique comprise. Outil requis : zip.
 */
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { buildNotices } from "./third-party-notices.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "release");
const v = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).version;
const FILES = ["main.js", "manifest.json", "styles.css"];

for (const f of FILES) if (!fs.existsSync(path.join(root, f))) throw new Error(`${f} manquant : lancer npm run build`);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of FILES) fs.copyFileSync(path.join(root, f), path.join(out, f));

const stage = fs.mkdtempSync(path.join(os.tmpdir(), "alex-release-"));
try {
  const dir = path.join(stage, "alex");
  fs.mkdirSync(dir);
  for (const f of [...FILES, "LICENSE"]) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  fs.writeFileSync(path.join(dir, "THIRD-PARTY-NOTICES.md"), buildNotices());
  execFileSync("zip", ["-qr", path.join(out, `alex-plugin-${v}.zip`), "alex"], { cwd: stage, stdio: ["ignore", "ignore", "inherit"] });
  console.log(`release/alex-plugin-${v}.zip`);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}

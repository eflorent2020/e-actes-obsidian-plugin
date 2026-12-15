#!/usr/bin/env node
/**
 * Fichiers d'une release GitHub (workflow release, après `npm run build`), dans release/ :
 *   main.js, manifest.json, styles.css     fichiers lus par la boutique d'Obsidian (et par BRAT)
 *   e-actes-<v>.zip                         installation hors boutique, sans l'anonymisation
 *   e-actes-<v>-<système>.zip               installation hors boutique AVEC l'anonymisation : @stll/anonymize, ses
 *                                           dictionnaires et son moteur natif pour ce système, dans node_modules/
 * Chaque zip contient un dossier e-actes/ à copier dans <coffre>/.obsidian/plugins/.
 *
 * @stll/anonymize ne peut pas être inclus dans main.js : moteur natif (Rust, N-API) propre à chaque système,
 * dictionnaires lus sur disque (src/anonymisation/stella.ts). Les paquets sont pris sur le registre npm (`npm pack`,
 * intégrité vérifiée par npm), aux versions de package-lock.json. Outils requis : npm, tar, zip.
 */
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "release");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
const v = manifest.version;
const FILES = ["main.js", "manifest.json", "styles.css"];
/** Moteurs natifs publiés par @stll/anonymize : suffixe du zip → paquet npm. */
const PLATFORMS = {
  windows: "@stll/anonymize-win32-x64-msvc",
  "macos-arm64": "@stll/anonymize-darwin-arm64",
  "macos-x64": "@stll/anonymize-darwin-x64",
  "linux-x64": "@stll/anonymize-linux-x64-gnu",
  "linux-arm64": "@stll/anonymize-linux-arm64-gnu",
};

const lockVersion = (name) => {
  const p = lock.packages?.[`node_modules/${name}`];
  if (!p?.version) throw new Error(`${name} absent de package-lock.json`);
  return p.version;
};

for (const f of FILES) if (!fs.existsSync(path.join(root, f))) throw new Error(`${f} manquant : lancer npm run build`);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of FILES) fs.copyFileSync(path.join(root, f), path.join(out, f));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e-actes-release-"));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "inherit"] }).toString().trim();

/** Paquet npm extrait dans <stage>/e-actes/node_modules/<nom>/ (tarball « package/ »). */
function addPackage(stage, name, version) {
  const tgz = run("npm", ["pack", `${name}@${version}`, "--silent", "--pack-destination", tmp], root).split("\n").pop();
  const dest = path.join(stage, "e-actes", "node_modules", ...name.split("/"));
  fs.mkdirSync(dest, { recursive: true });
  run("tar", ["-xzf", path.join(tmp, tgz), "-C", dest, "--strip-components=1"], root);
}

/** Zip d'un dossier e-actes/ : les fichiers du plugin, plus les paquets donnés. */
function zip(name, packages) {
  const stage = fs.mkdtempSync(path.join(tmp, "stage-"));
  fs.mkdirSync(path.join(stage, "e-actes"));
  for (const f of FILES) fs.copyFileSync(path.join(root, f), path.join(stage, "e-actes", f));
  for (const [pkg, ver] of packages) addPackage(stage, pkg, ver);
  run("zip", ["-qr", path.join(out, name), "e-actes"], stage);
  console.log(`release/${name}`);
}

try {
  zip(`e-actes-${v}.zip`, []);
  const stella = [
    ["@stll/anonymize", lockVersion("@stll/anonymize")],
    ["@stll/anonymize-data", lockVersion("@stll/anonymize-data")],
  ];
  for (const [suffix, native] of Object.entries(PLATFORMS)) zip(`e-actes-${v}-${suffix}.zip`, [...stella, [native, stella[0][1]]]);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

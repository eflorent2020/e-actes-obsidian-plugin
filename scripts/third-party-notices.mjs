#!/usr/bin/env node
/**
 * THIRD-PARTY-NOTICES.md : licences des dépendances de PRODUCTION intégrées à main.js (MIT, Apache-2.0…), avec les
 * fichiers NOTICE et ATTRIBUTION qui les accompagnent (stella : données GeoNames CC BY 4.0, CSO CC BY 4.0, ONS OGL v3
 * dans les dictionnaires d'anonymisation : attribution exigée). Généré depuis package-lock.json et node_modules ;
 * régénéré par scripts/package-release.mjs (zip de release) et `npm run notices` (copie du dépôt).
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LICENSE_FILES = /^(licen[cs]e|copying)(\.(md|txt))?$/i;
const EXTRA_FILES = /^(notice|attribution)(\.(md|txt))?$/i;

/** Contenu de THIRD-PARTY-NOTICES.md. */
export function buildNotices() {
  const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  const pkgs = Object.entries(lock.packages ?? {})
    .filter(([p, info]) => p.startsWith("node_modules/") && !info.dev && !info.optional)
    .map(([p, info]) => ({ dir: path.join(root, p), name: p.replace(/^.*node_modules\//, ""), version: info.version, license: info.license ?? "voir le fichier de licence" }))
    .filter((x) => fs.existsSync(x.dir))
    .sort((a, b) => a.name.localeCompare(b.name));
  const out = [
    "# Third-party notices",
    "",
    "alex-app.fr (AGPL-3.0) bundles the following third-party packages in `main.js`. Their licenses, notices and",
    "attributions are reproduced below. Generated from `package-lock.json` by `scripts/third-party-notices.mjs`.",
    "",
    "| Package | Version | License |",
    "|---|---|---|",
    ...pkgs.map((x) => `| ${x.name} | ${x.version} | ${x.license} |`),
    "",
  ];
  for (const x of pkgs) {
    const files = fs.readdirSync(x.dir).filter((f) => LICENSE_FILES.test(f) || EXTRA_FILES.test(f)).sort();
    if (!files.length) continue;
    out.push(`## ${x.name} ${x.version}`, "");
    for (const f of files) out.push(`### ${f}`, "", "```text", fs.readFileSync(path.join(x.dir, f), "utf8").trim(), "```", "");
  }
  out.push(...EMBEDDED);
  return out.join("\n");
}

/** Données tierces recopiées dans les sources (pas de paquet npm). */
const MIT = [
  "Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated",
  "documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the",
  "rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit",
  "persons to whom the Software is furnished to do so, subject to the following conditions:",
  "",
  "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the",
  "Software.",
  "",
  "THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE",
  "WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR",
  "COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR",
  "OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.",
];
const EMBEDDED = [
  "## BIP-39 French wordlist",
  "",
  "Embedded in `src/backup/crypto/wordlist-fr.ts` (recovery phrase of the backup). Source:",
  "https://github.com/bitcoin/bips/blob/master/bip-0039/french.txt — BIP-39, license MIT.",
  "",
  "```text",
  "Copyright (c) 2013 Marek Palatinus, Pavol Rusnak, Aaron Voisine, Sean Bowe",
  "",
  ...MIT,
  "```",
  "",
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dest = path.join(root, process.argv[2] ?? "THIRD-PARTY-NOTICES.md");
  fs.writeFileSync(dest, buildNotices());
  console.log(path.relative(root, dest));
}

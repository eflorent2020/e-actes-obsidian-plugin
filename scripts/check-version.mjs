#!/usr/bin/env node
/**
 * Cohérence des versions (CI et release) : même version dans package.json, package-lock.json et manifest.json ;
 * versions.json la déclare avec le minAppVersion du manifeste ; format X.Y.Z ou X.Y.Z-beta.N (tag sans « v », exigé
 * par Obsidian). `node scripts/check-version.mjs [version attendue]` : la version doit aussi être celle-ci (release).
 * Code de sortie 1 et message en cas d'écart.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

/** Lancé directement (pas importé par les tests) : seul cas où le dossier du plugin est calculé. */
const isMain = !!import.meta.url && process.argv[1] === fileURLToPath(import.meta.url);
const root = isMain ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..") : "";
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));

/** Écarts entre les fichiers de version (liste vide : cohérent). (fonction pure, testée : test/release.test.ts) */
export function versionProblems({ pkg, lock, manifest, versions }, expected) {
  const v = manifest.version;
  const problems = [];
  if (!/^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(v ?? "")) problems.push(`manifest.json : version « ${v} » invalide (X.Y.Z ou X.Y.Z-beta.N, sans « v »)`);
  if (pkg.version !== v) problems.push(`package.json (${pkg.version}) ≠ manifest.json (${v})`);
  if (lock && (lock.version !== v || (lock.packages?.[""] && lock.packages[""].version !== v))) problems.push(`package-lock.json ≠ manifest.json (${v}) : lancer npm install`);
  if (!manifest.minAppVersion) problems.push("manifest.json : minAppVersion manquant");
  if (!versions || versions[v] !== manifest.minAppVersion) problems.push(`versions.json : « ${v} »: « ${manifest.minAppVersion} » attendu`);
  if (expected && expected !== v) problems.push(`version attendue ${expected}, trouvée ${v}`);
  return problems;
}

if (isMain) {
  const exists = (f) => fs.existsSync(path.join(root, f));
  const problems = versionProblems(
    { pkg: read("package.json"), lock: exists("package-lock.json") ? read("package-lock.json") : null, manifest: read("manifest.json"), versions: exists("versions.json") ? read("versions.json") : null },
    process.argv[2]
  );
  if (problems.length) {
    console.error(`Versions incohérentes :\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`Version ${read("manifest.json").version} cohérente.`);
}

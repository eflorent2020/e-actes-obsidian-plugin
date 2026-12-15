#!/usr/bin/env node
/**
 * Nouvelle version du plugin : package.json, package-lock.json, manifest.json et versions.json (version → minAppVersion
 * d'Obsidian, lu par la boutique d'Obsidian). Utilisé par le workflow release-start (.github/workflows/) ; aussi en local.
 *
 *   node scripts/version-bump.mjs patch|minor|major   0.1.0 → 0.1.1 | 0.2.0 | 1.0.0
 *   node scripts/version-bump.mjs beta                0.1.0 → 0.1.1-beta.1 ; 0.1.1-beta.1 → 0.1.1-beta.2
 *   node scripts/version-bump.mjs 1.2.3[-beta.4]      version explicite
 *   node scripts/version-bump.mjs current             version actuelle inchangée (publier la version déjà déclarée)
 *
 * Affiche la nouvelle version (seule ligne sur la sortie standard). Pas de tag ni de commit : le workflow s'en charge.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

/** Lancé directement (pas importé par les tests) : seul cas où le dossier du plugin est calculé. */
const isMain = !!import.meta.url && process.argv[1] === fileURLToPath(import.meta.url);
const root = isMain ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..") : "";
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
const write = (f, d) => fs.writeFileSync(path.join(root, f), `${JSON.stringify(d, null, 2)}\n`);
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/;

/** Version suivante. (fonction pure, testée : test/release.test.ts) */
export function nextVersion(current, bump) {
  const m = SEMVER.exec(current);
  if (!m) throw new Error(`version actuelle invalide : ${current}`);
  const [maj, min, pat, beta] = [+m[1], +m[2], +m[3], m[4] === undefined ? null : +m[4]];
  if (SEMVER.test(bump)) return bump;
  if (bump === "current") return current;
  switch (bump) {
    case "major":
      return `${maj + 1}.0.0`;
    case "minor":
      return `${maj}.${min + 1}.0`;
    case "patch":
      return beta === null ? `${maj}.${min}.${pat + 1}` : `${maj}.${min}.${pat}`; // 0.2.0-beta.3 → 0.2.0
    case "beta":
      return beta === null ? `${maj}.${min}.${pat + 1}-beta.1` : `${maj}.${min}.${pat}-beta.${beta + 1}`;
    default:
      throw new Error(`montée de version inconnue : ${bump} (patch, minor, major, beta, current ou X.Y.Z)`);
  }
}

if (isMain) {
  const pkg = read("package.json");
  const version = nextVersion(pkg.version, process.argv[2] ?? "");
  pkg.version = version;
  write("package.json", pkg);
  const lock = read("package-lock.json");
  lock.version = version;
  if (lock.packages?.[""]) lock.packages[""].version = version;
  write("package-lock.json", lock);
  const manifest = read("manifest.json");
  manifest.version = version;
  write("manifest.json", manifest);
  const versions = fs.existsSync(path.join(root, "versions.json")) ? read("versions.json") : {};
  versions[version] = manifest.minAppVersion;
  write("versions.json", versions);
  console.log(version);
}

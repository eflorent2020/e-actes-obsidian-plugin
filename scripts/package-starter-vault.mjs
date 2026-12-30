#!/usr/bin/env node
/**
 * Coffres de départ à télécharger (workflow release, après package-release.mjs), en deux variantes :
 *   release/alex-coffre-<v>.zip             le coffre standard
 *   release/alex-coffre-accessible-<v>.zip  le même, avec les plugins d'accessibilité (« variants »: ["accessible"]
 *                                           dans starter-vault.json : Accessibility Enhancer)
 * (et alex-coffre.zip, alex-coffre-accessible.zip : noms stables pour le lien « dernière release » du site).
 *
 * Le contenu du coffre est À LA RACINE du zip, sans dossier englobant : « Extraire tout » de Windows et l'utilitaire
 * d'archives de macOS créent eux-mêmes un dossier au nom du zip (`alex-coffre`, pas `alex-coffre/alex-coffre`).
 * La racine a toujours deux éléments : avec `.obsidian` seul, macOS l'extrairait tel quel (dossier caché, sans
 * dossier englobant) ; `00 A classer/` (vide, créé de toute façon par le plugin au premier démarrage) l'en empêche.
 * En ligne de commande : `unzip alex-coffre.zip -d alex-coffre`.
 *
 *   (racine du zip)
 *     00 A classer/                      vide
 *     .obsidian/community-plugins.json   Alex, Templater, Print, Copilot (et Accessibility Enhancer) activés
 *     .obsidian/plugins/alex/         main.js, manifest.json, styles.css (tout juste construits)
 *     .obsidian/plugins/<id>/            plugins tiers de starter-vault.json (releases GitHub, sha256 vérifié), chacun
 *                                        avec sa licence (LICENSE : texte complet, lien vers le code source exact)
 *
 * Rien d'autre à la racine du coffre : les instructions sont sur alex-app.fr (/installation) ; les licences des plugins tiers,
 * que leur redistribution impose (AGPL, MIT), sont dans le dossier de chacun, hors de la vue du coffre.
 *
 * Rien d'autre : au premier démarrage, le plugin crée la structure du coffre (src/vault-init) et lance la
 * configuration initiale. Aucun secret ; seuls réglages : ceux d'un plugin tiers qui déclare `data` dans
 * starter-vault.json (Copilot : agent OpenCode, mode Auto, modèles gratuits masqués), écrits tels quels dans son data.json.
 *
 * Options :
 *   --cache <dossier>       fichiers tiers lus dans <dossier>/<id>/ (sinon téléchargés), toujours vérifiés
 *   --print-hashes <id>     télécharge le tag de starter-vault.json pour ce plugin et affiche les empreintes
 * Outil requis : zip.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "release");
const config = JSON.parse(fs.readFileSync(path.join(root, "starter-vault.json"), "utf8"));
const OWN_FILES = ["main.js", "manifest.json", "styles.css"];
const VAULT = "alex-coffre";
/** Second élément de la racine du zip (voir l'en-tête) : le dossier « À classer » de la structure du coffre. */
const INBOX = "00 A classer";
/** Les variantes : leur nom d'archive et les plugins tiers qu'elles prennent. */
const VARIANTS = [
  { zip: VAULT, variant: null },
  { zip: `${VAULT}-accessible`, variant: "accessible" },
];
const pluginsOf = (variant) => config.plugins.filter((p) => !p.variants || p.variants.includes(variant));

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};

/** Contenu d'un fichier d'une release GitHub (ou du cache local) ; téléchargé une seule fois pour les variantes. */
const fetched = new Map();
async function fetchFile(url, cached) {
  if (cached && fs.existsSync(cached)) return fs.readFileSync(cached);
  if (!fetched.has(url)) {
    const r = await fetch(url, { redirect: "follow" });
    if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
    fetched.set(url, Buffer.from(await r.arrayBuffer()));
  }
  return fetched.get(url);
}

const assetUrl = (p, name) => `https://github.com/${p.repo}/releases/download/${p.tag}/${name}`;
const licenseUrl = (p) => `https://raw.githubusercontent.com/${p.repo}/${p.tag}/${p.license.path}`;

/** Fichier vérifié : l'empreinte doit être celle de starter-vault.json. */
async function verified(url, expected, cached) {
  const data = await fetchFile(url, cached);
  const got = sha256(data);
  if (got !== expected) throw new Error(`empreinte inattendue pour ${url}\n  attendue ${expected}\n  obtenue  ${got}`);
  return data;
}

async function printHashes(id) {
  const p = config.plugins.find((x) => x.id === id);
  if (!p) throw new Error(`plugin inconnu dans starter-vault.json : ${id}`);
  for (const name of OWN_FILES) console.log(`${name}  ${sha256(await fetchFile(assetUrl(p, name)))}`);
  console.log(`${p.license.path}  ${sha256(await fetchFile(licenseUrl(p)))}`);
}

/** Licence d'un plugin tiers, posée dans son dossier : texte complet, version et code source exact. */
function licenseFile(p, license) {
  return [
    `${p.name} ${p.tag} (${p.spdx}) — plugin Obsidian \`${p.id}\`, inclus sans modification (fichiers de la release GitHub ${p.tag}).`,
    `Code source correspondant : https://github.com/${p.repo}/tree/${p.tag}`,
    "",
    license.toString("utf8").trimEnd(),
    "",
  ].join("\n");
}

async function build() {
  const version = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")).version;
  for (const f of OWN_FILES) if (!fs.existsSync(path.join(root, f))) throw new Error(`${f} manquant : lancer npm run build`);
  for (const v of VARIANTS) await buildVariant(version, v);
}

async function buildVariant(version, { zip: name, variant }) {
  const plugins = pluginsOf(variant);
  const cache = arg("--cache");
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "alex-coffre-"));
  try {
    const vault = path.join(stage, VAULT);
    const pluginsDir = path.join(vault, ".obsidian", "plugins");
    // Alex : fichiers construits, licence et notices (comme le zip d'installation)
    const own = path.join(pluginsDir, "alex");
    fs.mkdirSync(own, { recursive: true });
    for (const f of [...OWN_FILES, "LICENSE"]) fs.copyFileSync(path.join(root, f), path.join(own, f));
    const ownNotices = path.join(root, "THIRD-PARTY-NOTICES.md");
    if (fs.existsSync(ownNotices)) fs.copyFileSync(ownNotices, path.join(own, "THIRD-PARTY-NOTICES.md"));
    // plugins tiers : versions fixées, empreintes vérifiées
    for (const p of plugins) {
      const dir = path.join(pluginsDir, p.id);
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, hash] of Object.entries(p.files)) {
        fs.writeFileSync(path.join(dir, name), await verified(assetUrl(p, name), hash, cache && path.join(cache, p.id, name)));
      }
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
      if (manifest.id !== p.id || manifest.version !== p.tag) throw new Error(`${p.id} : manifeste ${manifest.id} ${manifest.version}, attendu ${p.id} ${p.tag}`);
      const license = await verified(licenseUrl(p), p.license.sha256, cache && path.join(cache, p.id, "LICENSE"));
      fs.writeFileSync(path.join(dir, "LICENSE"), licenseFile(p, license));
      if (p.data) fs.writeFileSync(path.join(dir, "data.json"), JSON.stringify(p.data, null, 2) + "\n");
    }
    fs.writeFileSync(path.join(vault, ".obsidian", "community-plugins.json"), JSON.stringify(["alex", ...plugins.map((p) => p.id)], null, 2) + "\n");

    fs.mkdirSync(out, { recursive: true });
    const zip = path.join(out, `${name}-${version}.zip`);
    fs.rmSync(zip, { force: true });
    fs.mkdirSync(path.join(vault, INBOX), { recursive: true });
    execFileSync("zip", ["-qr", zip, INBOX, ".obsidian"], { cwd: vault, stdio: ["ignore", "ignore", "inherit"] });
    fs.copyFileSync(zip, path.join(out, `${name}.zip`));
    check(zip, plugins);
    console.log(path.relative(root, zip));
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

/** Réglages de départ refusés s'ils ressemblent à un secret (clé, jeton, mot de passe). */
const SECRET_KEY = /key|token|secret|password|license/i;
function assertNoSecret(v, where) {
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
    if (SECRET_KEY.test(k)) throw new Error(`${where} : réglage « ${k} » refusé dans le coffre de départ (secret ?)`);
    assertNoSecret(x, `${where}.${k}`);
  }
}

/** Contenu du zip : les fichiers attendus, rien de plus (data.json : seulement les réglages déclarés, sans secret). */
function check(zip, plugins) {
  const entries = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).split("\n").filter(Boolean);
  const listed = entries.filter((l) => !l.endsWith("/"));
  // racine du zip : exactement le dossier « À classer » et .obsidian (aucun dossier englobant)
  const tops = [...new Set(entries.map((l) => l.split("/")[0]))].sort();
  if (JSON.stringify(tops) !== JSON.stringify([".obsidian", INBOX].sort())) throw new Error(`racine du zip inattendue : ${tops.join(", ")}`);
  const expected = [
    ".obsidian/community-plugins.json",
    ...OWN_FILES.map((f) => `.obsidian/plugins/alex/${f}`),
    ...plugins.flatMap((p) => [...Object.keys(p.files), "LICENSE"].map((f) => `.obsidian/plugins/${p.id}/${f}`)),
  ];
  const presets = plugins.filter((p) => p.data).map((p) => `.obsidian/plugins/${p.id}/data.json`);
  for (const p of plugins) if (p.data) assertNoSecret(p.data, p.id);
  expected.push(...presets);
  const missing = expected.filter((e) => !listed.includes(e));
  if (missing.length) throw new Error(`zip incomplet : ${missing.join(", ")}`);
  const forbidden = listed.filter((l) => /(^|\/)data\.json$/.test(l) && !presets.includes(l));
  if (forbidden.length) throw new Error(`le zip ne doit contenir aucun réglage : ${forbidden.join(", ")}`);
}

const id = arg("--print-hashes");
await (id ? printHashes(id) : build()).catch((e) => {
  console.error(e.message);
  process.exit(1);
});

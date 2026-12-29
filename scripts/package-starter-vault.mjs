#!/usr/bin/env node
/**
 * Coffres de départ à télécharger (workflow release, après package-release.mjs), en deux variantes :
 *   release/alex-coffre-<v>.zip             le coffre standard
 *   release/alex-coffre-accessible-<v>.zip  le même, avec les plugins d'accessibilité (« variants »: ["accessible"]
 *                                           dans starter-vault.json : Accessibility Enhancer)
 * (et alex-coffre.zip, alex-coffre-accessible.zip : noms stables pour le lien « dernière release » du site).
 * Le dossier décompressé s'appelle alex-coffre dans les deux cas.
 *
 *   alex-coffre/
 *     .obsidian/community-plugins.json   Alex, Templater, Print, Copilot (et Accessibility Enhancer) activés
 *     .obsidian/plugins/alex/         main.js, manifest.json, styles.css (tout juste construits)
 *     .obsidian/plugins/<id>/            plugins tiers de starter-vault.json (releases GitHub, sha256 vérifié)
 *     LISEZ-MOI.txt                      trois étapes, où ranger le dossier
 *     THIRD-PARTY-NOTICES.md             licences des plugins tiers (texte complet, lien vers le code source exact)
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

function readme(version, plugins, variant) {
  return `alex-app.fr — coffre de départ (version ${version})
=========================================================

1. Installez Obsidian : https://obsidian.md (gratuit).
2. Décompressez ce dossier à un emplacement QUI N'EST PAS synchronisé par OneDrive, Dropbox, iCloud ou Google Drive
   (la sauvegarde chiffrée d'alex-app.fr s'en charge). Par exemple :
     Windows : C:\\Alex\\Cabinet        macOS : ~/Alex/Cabinet        Linux : ~/Alex/Cabinet
   Attention : sous Windows, le dossier « Documents » est souvent synchronisé par OneDrive.
3. Dans Obsidian : « Ouvrir un dossier comme coffre », choisissez ce dossier, puis cliquez sur
   « Faire confiance à l'auteur et activer les plugins ».

alex-app.fr crée alors l'arborescence du cabinet et lance la configuration initiale.
Déjà une sauvegarde alex-app.fr (nouveau poste, poste remplacé) ? Répondez « restauration » à la première question.

Plugins inclus : alex-app.fr ${version}, ${plugins.map((p) => `${p.name} ${p.tag}`).join(", ")}.
Ils se mettent ensuite à jour depuis Obsidian (Réglages → Plugins communautaires).
L'assistant (Copilot) est réglé pour un modèle compatible OpenAI, comme Mistral Large, avec la clé API du cabinet
(agent OpenCode, que Copilot télécharge à la première ouverture ; mode Auto ; modèles gratuits d'OpenCode masqués).
Vous préférez Claude ? L'étape « Assistant IA » de la configuration initiale permet de choisir Claude Code.
${variant === "accessible" ? `
Version accessible : Accessibility Enhancer complète l'interface d'Obsidian pour le clavier et les lecteurs d'écran
(navigation au clavier, rôles et noms des éléments, focus visible, annonces, animations réduites). Chaque
amélioration se règle dans Réglages → Accessibility Enhancer.
` : ""}`;
}

function notices(plugins, licenses) {
  const parts = plugins.map((p, i) =>
    [
      `## ${p.name} ${p.tag} (${p.spdx})`,
      "",
      `Plugin Obsidian \`${p.id}\`, inclus sans modification (fichiers de la release GitHub ${p.tag}).`,
      `Code source correspondant : https://github.com/${p.repo}/tree/${p.tag}`,
      "",
      "```",
      licenses[i].toString("utf8").trimEnd(),
      "```",
    ].join("\n")
  );
  return `# Composants tiers du coffre de départ alex-app.fr\n\nLes licences d'alex-app.fr et de ses propres composants sont dans .obsidian/plugins/alex/.\n\n${parts.join("\n\n")}\n`;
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
    const licenses = [];
    for (const p of plugins) {
      const dir = path.join(pluginsDir, p.id);
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, hash] of Object.entries(p.files)) {
        fs.writeFileSync(path.join(dir, name), await verified(assetUrl(p, name), hash, cache && path.join(cache, p.id, name)));
      }
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
      if (manifest.id !== p.id || manifest.version !== p.tag) throw new Error(`${p.id} : manifeste ${manifest.id} ${manifest.version}, attendu ${p.id} ${p.tag}`);
      licenses.push(await verified(licenseUrl(p), p.license.sha256, cache && path.join(cache, p.id, "LICENSE")));
      if (p.data) fs.writeFileSync(path.join(dir, "data.json"), JSON.stringify(p.data, null, 2) + "\n");
    }
    fs.writeFileSync(path.join(vault, ".obsidian", "community-plugins.json"), JSON.stringify(["alex", ...plugins.map((p) => p.id)], null, 2) + "\n");
    fs.writeFileSync(path.join(vault, "LISEZ-MOI.txt"), readme(version, plugins, variant));
    fs.writeFileSync(path.join(vault, "THIRD-PARTY-NOTICES.md"), notices(plugins, licenses));

    fs.mkdirSync(out, { recursive: true });
    const zip = path.join(out, `${name}-${version}.zip`);
    fs.rmSync(zip, { force: true });
    execFileSync("zip", ["-qr", zip, VAULT], { cwd: stage, stdio: ["ignore", "ignore", "inherit"] });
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
  const listed = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).split("\n").filter((l) => l && !l.endsWith("/"));
  const expected = [
    `${VAULT}/.obsidian/community-plugins.json`,
    `${VAULT}/LISEZ-MOI.txt`,
    `${VAULT}/THIRD-PARTY-NOTICES.md`,
    ...OWN_FILES.map((f) => `${VAULT}/.obsidian/plugins/alex/${f}`),
    ...plugins.flatMap((p) => Object.keys(p.files).map((f) => `${VAULT}/.obsidian/plugins/${p.id}/${f}`)),
  ];
  const presets = plugins.filter((p) => p.data).map((p) => `${VAULT}/.obsidian/plugins/${p.id}/data.json`);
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

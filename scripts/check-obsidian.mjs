#!/usr/bin/env node
/**
 * Vérifie que le code d'Obsidian contient encore les éléments internes dont dépend le plugin
 * (liste : scripts/obsidian-internals.json). À lancer après une mise à jour d'Obsidian :
 *
 *   npm run check-obsidian                     version installée la plus récente (détectée)
 *   npm run check-obsidian -- --all            toutes les versions trouvées sur ce poste
 *   npm run check-obsidian -- --latest         dernière version publiée (téléchargée depuis GitHub, avant de mettre à jour)
 *   npm run check-obsidian -- --version 1.15.1 une version publiée précise (téléchargée)
 *   npm run check-obsidian -- C:\chemin\obsidian-1.15.1.asar
 *
 * Code de sortie : 0 = tout est présent, 1 = au moins un élément absent, 2 = Obsidian introuvable.
 * Limite : détecte une disparition (nom absent), pas un changement de comportement ; la vérification au démarrage
 * du plugin (commande « Diagnostic de l'interface ») teste, elle, la version réellement lancée.
 * Aucune donnée du coffre n'est envoyée : --latest / --version ne font que télécharger l'archive publique d'Obsidian.
 */
import fs from "fs";
import os from "os";
import path from "path";
import zlib from "zlib";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { items } = JSON.parse(fs.readFileSync(path.join(here, "obsidian-internals.json"), "utf8"));

// ---------------------------------------------------------------- archive asar (format Electron, sans dépendance)

/** Contenu d'un fichier à la racine d'une archive asar (ex. package.json), ou null. */
function readAsarEntry(buf, name) {
  try {
    const headerSize = buf.readUInt32LE(4); // taille du « pickle » d'en-tête
    const jsonLen = buf.readUInt32LE(12);
    const header = JSON.parse(buf.subarray(16, 16 + jsonLen).toString("utf8"));
    const e = header.files?.[name];
    if (!e || e.unpacked) return null;
    const start = 8 + headerSize + Number(e.offset);
    return buf.subarray(start, start + e.size).toString("utf8");
  } catch {
    return null;
  }
}

function versionOf(buf, file) {
  const pkg = readAsarEntry(buf, "package.json");
  if (pkg) {
    try {
      return JSON.parse(pkg).version ?? "?";
    } catch {
      /* ignore */
    }
  }
  return /(\d+\.\d+\.\d+)/.exec(path.basename(file))?.[1] ?? "?";
}

const cmpVer = (a, b) => {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

// ---------------------------------------------------------------- emplacements d'Obsidian

/** Archives candidates : mises à jour (dossier de données d'Obsidian) et installation. */
function candidates() {
  const home = os.homedir();
  const env = process.env;
  const dataDirs = [
    env.APPDATA && path.join(env.APPDATA, "obsidian"), // Windows
    path.join(home, ".config", "obsidian"), // Linux
    path.join(home, ".var", "app", "md.obsidian.Obsidian", "config", "obsidian"), // Flatpak
    path.join(home, "snap", "obsidian", "current", ".config", "obsidian"), // Snap
    path.join(home, "Library", "Application Support", "obsidian"), // macOS
  ].filter(Boolean);
  const installed = [
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs", "Obsidian", "resources", "obsidian.asar"),
    env.ProgramFiles && path.join(env.ProgramFiles, "Obsidian", "resources", "obsidian.asar"),
    "/opt/Obsidian/resources/obsidian.asar",
    "/usr/lib/obsidian/obsidian.asar",
    "/var/lib/flatpak/app/md.obsidian.Obsidian/current/active/files/main/resources/obsidian.asar",
    "/snap/obsidian/current/resources/obsidian.asar",
    "/Applications/Obsidian.app/Contents/Resources/obsidian.asar",
  ].filter(Boolean);
  const out = [];
  for (const d of dataDirs) {
    try {
      for (const f of fs.readdirSync(d)) if (/^obsidian-[\d.]+\.asar$/.test(f)) out.push(path.join(d, f));
    } catch {
      /* dossier absent */
    }
  }
  for (const f of installed) if (fs.existsSync(f)) out.push(f);
  return out;
}

async function download(version) {
  let tag = version ? `v${version.replace(/^v/, "")}` : null;
  if (!tag) {
    const r = await fetch("https://api.github.com/repos/obsidianmd/obsidian-releases/releases/latest", { headers: { "User-Agent": "fallkasten-check" } });
    if (!r.ok) throw new Error(`GitHub : ${r.status}`);
    tag = (await r.json()).tag_name;
  }
  const v = tag.replace(/^v/, "");
  const url = `https://github.com/obsidianmd/obsidian-releases/releases/download/${tag}/obsidian-${v}.asar.gz`;
  const r = await fetch(url, { headers: { "User-Agent": "fallkasten-check" } });
  if (!r.ok) throw new Error(`Téléchargement ${url} : ${r.status}`);
  return { label: `${url} (téléchargé)`, buf: zlib.gunzipSync(Buffer.from(await r.arrayBuffer())), version: v };
}

// ---------------------------------------------------------------- vérification

function check(label, buf, version) {
  console.log(`\nObsidian ${version} — ${label}`);
  let missing = 0;
  for (const it of items) {
    const ok = buf.includes(Buffer.from(it.needle, "utf8"));
    if (!ok) missing++;
    console.log(`  ${ok ? "OK      " : "ABSENT  "} ${it.needle.padEnd(32)} ${ok ? "" : `→ ${it.feature} (${it.where})`}`);
  }
  console.log(missing ? `  ${missing} élément(s) absent(s) : fonctions du plugin à adapter.` : "  Tout est présent.");
  return missing;
}

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const vIdx = args.indexOf("--version");
const explicit = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--version");

let targets = [];
try {
  if (flag("--latest") || vIdx >= 0) {
    targets.push(await download(vIdx >= 0 ? args[vIdx + 1] : null));
  } else {
    const files = explicit.length ? explicit : candidates();
    targets = files.map((f) => {
      const buf = fs.readFileSync(f);
      return { label: f, buf, version: versionOf(buf, f) };
    });
    targets.sort((a, b) => cmpVer(b.version, a.version));
    if (!flag("--all") && !explicit.length) targets = targets.slice(0, 1);
  }
} catch (e) {
  console.error(`Erreur : ${e.message}`);
  process.exit(2);
}

if (!targets.length) {
  console.error("Obsidian introuvable sur ce poste. Indiquer le chemin d'une archive obsidian*.asar, ou utiliser --latest.");
  process.exit(2);
}
let total = 0;
for (const t of targets) total += check(t.label, t.buf, t.version);
process.exit(total ? 1 : 0);

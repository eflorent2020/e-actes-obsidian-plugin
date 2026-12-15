#!/usr/bin/env node
/**
 * Vérifie que les fichiers cités dans les commentaires du code et dans la documentation existent
 * (ex. « voir DESIGN.md », « ui/explorer-api.ts », « scripts/windows/word-pdf.ps1 »).
 * Lancé par `npm run build` : une référence morte bloque le build. Sans dépendance.
 *
 * Cherché : fichiers de documentation (.md en capitales : DESIGN.md, GUIDE_UTILISATEUR.md…), et chemins src/…,
 * test/…, scripts/… ou relatifs à src/ (ui/…, export/…, core/…, actions/…, sync/…, vault-init/…) se terminant par
 * .ts / .mjs / .json / .ps1 / .applescript.
 * Dans le code (.ts, .mjs), seuls les COMMENTAIRES sont lus : les chaînes sont des données (noms de notes d'exemple…).
 * Ignoré : notes du coffre (« Correspondances.md », noms en casse mixte), motifs avec * ou {, fichiers d'IGNORE.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const vaultRoot = path.resolve(root, "../../..");

/** Fichiers cités volontairement sans exister ici (exemples, fichiers d'un autre dépôt). */
/** Fichiers générés (non lus) : THIRD-PARTY-NOTICES.md reproduit les licences des dépendances, qui citent leurs propres fichiers. */
const GENERATED = new Set(["THIRD-PARTY-NOTICES.md"]);
const IGNORE = new Set(["OCR.md", "CLAUDE.md", "AGENTS.md", "SKILL.md", "data.json", "journal.log", "main.js", "manifest.json", "package.json", "types.json", "app.json", "document.xml", "styles.xml"]);
const SRC_DIRS = ["ui", "export", "core", "actions", "sync", "vault-init"];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|mjs|md)$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Commentaires d'un fichier de code (// … et /* … *\/), hors chaînes de caractères. */
export function commentsOf(code) {
  const out = [];
  const re = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
  for (let m = re.exec(code); m; m = re.exec(code)) if (m[0].startsWith("/")) out.push(m[0]);
  return out.join("\n");
}

/** Fichiers cités dans un texte. */
export function references(text) {
  const refs = new Set();
  const md = /(?<![\w./-])([A-Z][A-Z0-9_]+\.md)\b/g;
  const code = /(?<![\w./-])((?:src|test|scripts|ui|export|core|actions|sync|vault-init)\/[\w./-]+\.(?:ts|mjs|json|ps1|applescript))\b/g;
  for (const re of [md, code]) for (let m = re.exec(text); m; m = re.exec(text)) refs.add(m[1]);
  return [...refs].filter((r) => !/[*{]/.test(r) && !IGNORE.has(path.basename(r)));
}

function exists(ref, from) {
  const candidates = [path.join(root, ref), path.join(path.dirname(from), ref), path.join(vaultRoot, ref)];
  if (SRC_DIRS.some((d) => ref.startsWith(d + "/"))) candidates.push(path.join(root, "src", ref));
  return candidates.some((c) => fs.existsSync(c));
}

const files = [...walk(path.join(root, "src")), ...walk(path.join(root, "test")), ...walk(path.join(root, "scripts")), ...fs.readdirSync(root).filter((f) => f.endsWith(".md") && !GENERATED.has(f)).map((f) => path.join(root, f))];
const missing = [];
for (const f of files) {
  const raw = fs.readFileSync(f, "utf8");
  const text = f.endsWith(".md") ? raw : commentsOf(raw);
  for (const ref of references(text)) if (!exists(ref, f)) missing.push(`${path.relative(root, f)} → ${ref}`);
}
if (missing.length) {
  console.error(`Références vers des fichiers absents (${missing.length}) :\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
console.log(`Références de la documentation : ${files.length} fichiers vérifiés, aucune référence morte.`);

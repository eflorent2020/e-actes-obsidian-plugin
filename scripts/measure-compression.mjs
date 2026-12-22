#!/usr/bin/env node
/**
 * Mesure, sur un coffre réel, ce que la compression ferait gagner à la sauvegarde (BACKUP-SPEC.md, à venir).
 * Lecture seule ; rien ne sort de la machine ; n'affiche que des totaux par type de fichier, jamais un nom.
 *
 *   node scripts/measure-compression.mjs <dossier du coffre>
 *
 * Fichiers et dossiers cachés (nom commençant par « . ») ignorés, comme .obsidian/ et .trash/ par la sauvegarde.
 * Pour chaque fichier : Brotli (qualité 5) et, si Node le permet, zstd (niveau 3), sur le contenu entier.
 * « Politique » : ce que garderait la règle proposée (compressé seulement si le gain dépasse 10 %).
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";

const root = process.argv[2];
if (!root || !fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
  console.error("usage : node scripts/measure-compression.mjs <dossier du coffre>");
  process.exit(2);
}

const MIN_GAIN = 0.1;
const hasZstd = typeof zlib.zstdCompressSync === "function";
const brotli = (b) => zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: b.length } }).length;
const zstd = (b) => (hasZstd ? zlib.zstdCompressSync(b, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 3 } }).length : NaN);

/** Fichiers non cachés, récursivement. */
function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile()) yield p;
  }
}

const byType = new Map();
const t0 = Date.now();
let errors = 0;
for (const file of walk(root)) {
  const ext = (path.extname(file).slice(1) || "(sans extension)").toLowerCase();
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch {
    errors++;
    continue;
  }
  const s = byType.get(ext) ?? { files: 0, size: 0, br: 0, zs: 0, policy: 0, kept: 0 };
  const br = buf.length ? brotli(buf) : 0;
  const zs = buf.length ? zstd(buf) : 0;
  const best = Math.min(br, Number.isNaN(zs) ? br : zs);
  const keep = buf.length > 0 && best <= buf.length * (1 - MIN_GAIN);
  s.files++;
  s.size += buf.length;
  s.br += br;
  s.zs += zs;
  s.policy += keep ? best : buf.length;
  s.kept += keep ? 1 : 0;
  byType.set(ext, s);
}

const mo = (n) => (n / 1048576).toFixed(1).padStart(9);
const pct = (a, b) => (b ? `${((1 - a / b) * 100).toFixed(0)} %` : "—").padStart(6);
const rows = [...byType.entries()].sort((a, b) => b[1].size - a[1].size);
const tot = rows.reduce((t, [, s]) => ({ files: t.files + s.files, size: t.size + s.size, br: t.br + s.br, zs: t.zs + s.zs, policy: t.policy + s.policy, kept: t.kept + s.kept }), { files: 0, size: 0, br: 0, zs: 0, policy: 0, kept: 0 });

console.log(`Type            Fichiers    Mio   Brotli   ${hasZstd ? "zstd  " : ""} Politique (compressés)`);
for (const [ext, s] of [...rows, ["TOTAL", tot]]) {
  console.log(`${ext.padEnd(14)} ${String(s.files).padStart(9)} ${mo(s.size)} ${pct(s.br, s.size)}  ${hasZstd ? pct(s.zs, s.size) + "  " : ""}${pct(s.policy, s.size)} (${s.kept})`);
}
console.log(`\nMio = taille d'origine ; pourcentages = gain. Politique : Brotli ou zstd, gardé si gain > ${MIN_GAIN * 100} %.`);
console.log(`${tot.files} fichiers, ${mo(tot.size).trim()} Mio → ${mo(tot.policy).trim()} Mio avec la politique ; ${errors} illisible(s) ; ${((Date.now() - t0) / 1000).toFixed(0)} s.`);

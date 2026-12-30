/**
 * Programme OpenCode, téléchargé par le plugin quand il manque (assistant de configuration, réglages) : la même
 * distribution que celle de Copilot (paquets npm officiels `@opencode/cli-<système>-<processeur>`, intégrité sha512
 * vérifiée), installée à l'emplacement de l'installateur officiel d'OpenCode (~/.opencode/bin), puis indiquée à
 * Copilot (Paramètres → Copilot → Agents → OpenCode : « custom »). Copilot sait aussi le télécharger lui-même
 * (~/.obsidian-copilot/opencode/<version>/bin) : ces copies sont reconnues (managedOpencodePaths).
 * Application de bureau seulement (Node).
 */

export interface OpencodeTarget {
  platform: "linux" | "darwin" | "windows";
  arch: "x64" | "arm64";
  /** Linux : bibliothèque C musl (Alpine…) plutôt que glibc. */
  musl?: boolean;
  /** x64 : le processeur a les instructions AVX2 (sinon : version « baseline »). */
  avx2?: boolean;
}

export const OPENCODE_REGISTRY = "https://registry.npmjs.org";
/** Dossier des téléchargements de Copilot, dans le dossier personnel. */
export const COPILOT_DATA_DIR = ".obsidian-copilot";

/** Paquets npm à essayer, du plus précis au plus général (même ordre que Copilot). (fonction pure, testée) */
export function opencodePackages(t: OpencodeTarget): string[] {
  const base = `@opencode/cli-${t.platform}-${t.arch}`;
  const out: string[] = [];
  if (t.platform === "linux" && t.musl && t.arch === "x64" && t.avx2 === false) out.push(`${base}-baseline-musl`);
  if (t.platform === "linux" && t.musl) out.push(`${base}-musl`);
  if (t.arch === "x64" && t.avx2 === false) out.push(`${base}-baseline`);
  out.push(base);
  return out;
}

const semverParts = (v: string): number[] => v.split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);

/** Comparaison de versions « 2.10.1 » > « 2.9.0 ». (fonction pure, testée) */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [semverParts(a), semverParts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/**
 * Copies d'OpenCode téléchargées par Copilot (~/.obsidian-copilot/opencode/<version>/bin/opencode), de la plus
 * récente à la plus ancienne ; `versions` : sous-dossiers trouvés. (fonction pure, testée)
 */
export function managedOpencodePaths(home: string, versions: string[], win: boolean): string[] {
  const sep = win ? "\\" : "/";
  const name = win ? "opencode.exe" : "opencode";
  return versions
    .filter((v) => /^\d+\.\d+\.\d+/.test(v))
    .sort((a, b) => compareVersions(b, a))
    .map((v) => [home, COPILOT_DATA_DIR, "opencode", v, "bin", name].join(sep));
}

/**
 * Contenu d'un fichier d'une archive tar (format ustar, celui de npm), ou null s'il n'y est pas. (fonction pure,
 * testée)
 */
export function tarEntry(tar: Uint8Array, wanted: string): Uint8Array | null {
  const text = (from: number, len: number) => {
    let end = from;
    while (end < from + len && tar[end] !== 0) end++;
    return new TextDecoder().decode(tar.subarray(from, end));
  };
  let off = 0;
  while (off + 512 <= tar.length) {
    const name = text(off, 100);
    if (!name) return null; // blocs de fin
    const size = parseInt(text(off + 124, 12).trim() || "0", 8);
    const prefix = text(off + 257, 6).startsWith("ustar") ? text(off + 345, 155) : "";
    const full = prefix ? `${prefix}/${name}` : name;
    const type = String.fromCharCode(tar[off + 156] || 48);
    if (full === wanted && (type === "0" || type === "\0")) return tar.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return null;
}

/**
 * Source et version d'une copie d'OpenCode d'après son chemin : copie de Copilot
 * (~/.obsidian-copilot/opencode/<version>/bin) → « managed » ; autre → « custom », version de `--version`
 * (`reported`). (fonction pure, testée)
 */
export function opencodeBinaryOf(path: string, reported: string): { version: string; source: "managed" | "custom" } {
  const managed = path.match(/[\\/]\.obsidian-copilot[\\/]opencode[\\/](\d+\.\d+\.\d+[^\\/]*)[\\/]bin[\\/]opencode(\.exe)?$/);
  if (managed) return { version: managed[1], source: "managed" };
  return { version: reported.match(/(\d+\.\d+\.\d+[\w.-]*)/)?.[1] ?? "", source: "custom" };
}

/**
 * Cible OpenCode d'après le système (`process.platform`), le processeur (`process.arch`), la bibliothèque C (Linux :
 * glibc ou non) et /proc/cpuinfo (Linux x64 : AVX2 ; null si illisible) ; null si non prise en charge. (fonction
 * pure, testée)
 */
export function opencodeTarget(platform: string, arch: string, glibc: boolean, cpuinfo: string | null): OpencodeTarget | null {
  const os = ({ win32: "windows", darwin: "darwin", linux: "linux" } as const)[platform as "win32" | "darwin" | "linux"];
  if (!os || (arch !== "x64" && arch !== "arm64")) return null;
  if (os !== "linux") return { platform: os, arch };
  const t: OpencodeTarget = { platform: os, arch, musl: !glibc };
  if (arch === "x64" && cpuinfo !== null) t.avx2 = /\bavx2\b/.test(cpuinfo);
  return t;
}

/** Cible OpenCode de ce poste (opencodeTarget) ; null si non prise en charge. */
function currentTarget(): OpencodeTarget | null {
  const report = (process as unknown as { report?: { getReport?: () => { header?: { glibcVersionRuntime?: string } } } }).report;
  let cpuinfo: string | null = null;
  try {
    if (process.platform === "linux") cpuinfo = (require("fs") as typeof import("fs")).readFileSync("/proc/cpuinfo", "utf8");
  } catch {
    /* inconnu : version courante */
  }
  return opencodeTarget(process.platform, process.arch, !!report?.getReport?.().header?.glibcVersionRuntime, cpuinfo);
}

export interface OpencodeInstalled {
  path: string;
  version: string;
}

/** Dernière version publiée du premier paquet npm de la cible : version, archive et son empreinte sha512. */
export async function npmDist(target: OpencodeTarget): Promise<{ version: string; tarball: string; integrity: string }> {
  for (const pkg of opencodePackages(target)) {
    const r = await fetch(`${OPENCODE_REGISTRY}/${pkg.replace("/", "%2F")}/latest`);
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(`registre npm : ${r.status}`);
    const json = (await r.json()) as { version?: string; dist?: { tarball?: string; integrity?: string } };
    const { tarball = "", integrity = "" } = json.dist ?? {};
    if (tarball && integrity.startsWith("sha512-")) return { version: json.version ?? "", tarball, integrity };
  }
  throw new Error("paquet OpenCode introuvable pour ce poste");
}

/** Archive téléchargée (`progress` : part reçue, 0 à 1) ; erreur si son empreinte n'est pas `integrity`. */
export async function downloadVerified(url: string, integrity: string, progress?: (done: number) => void): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`téléchargement : ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const hash = (require("crypto") as typeof import("crypto")).createHash("sha512");
  const chunks: Uint8Array[] = [];
  let done = 0;
  const reader = res.body.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    chunks.push(r.value);
    hash.update(r.value);
    done += r.value.length;
    if (total) progress?.(done / total);
  }
  if (`sha512-${hash.digest("base64")}` !== integrity) throw new Error("archive altérée (empreinte sha512 différente) : réessayez");
  return Buffer.concat(chunks);
}

/**
 * Télécharge la dernière version d'OpenCode pour ce poste et l'installe dans ~/.opencode/bin (remplacée si elle y
 * est déjà). `progress` : part téléchargée (0 à 1), si la taille est connue. Lève une erreur en cas d'échec (rien
 * n'est laissé à moitié : fichier temporaire, puis renommage).
 */
export async function downloadOpencode(progress?: (done: number) => void): Promise<OpencodeInstalled> {
  const fs = require("fs") as typeof import("fs");
  const path = require("path") as typeof import("path");
  const target = currentTarget();
  if (!target) throw new Error(`système non pris en charge par OpenCode (${process.platform} ${process.arch})`);
  const dist = await npmDist(target);
  const tgz = await downloadVerified(dist.tarball, dist.integrity, progress);
  const exe = target.platform === "windows" ? "opencode.exe" : "opencode";
  const bin = tarEntry((require("zlib") as typeof import("zlib")).gunzipSync(tgz), `package/bin/${exe}`);
  if (!bin) throw new Error("programme absent de l'archive OpenCode");
  const dir = path.join((require("os") as typeof import("os")).homedir(), ".opencode", "bin");
  await fs.promises.mkdir(dir, { recursive: true });
  const dest = path.join(dir, exe);
  const tmp = `${dest}.tmp-${Date.now()}`;
  await fs.promises.writeFile(tmp, bin, { mode: 0o755 });
  await fs.promises.rename(tmp, dest);
  return { path: dest, version: dist.version };
}

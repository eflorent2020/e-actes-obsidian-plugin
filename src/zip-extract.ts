/**
 * Décompression LOCALE d'une archive .zip reçue (fichier du Bureau importé dans « 00 A classer », pièce jointe d'un
 * courriel importé ou déposé comme pièce) : ses fichiers sont traités comme s'ils étaient arrivés un par un
 * (une pièce à classer chacun, ou une pièce jointe chacun). Arborescence aplatie (nom du fichier seul), fichiers
 * système ignorés, archives imbriquées décompressées à leur tour (ZIP_MAX_DEPTH). Garde-fous contre les archives
 * piégées : nombre de fichiers et taille décompressée bornés. Archive illisible (chiffrée, abîmée) ou vide : l'appelant
 * garde le .zip tel quel.
 */

/** Fichier tiré d'une archive. */
export interface ZipEntry {
  name: string;
  content: Uint8Array;
}

/** Fichiers au plus par archive (archives imbriquées comprises). */
export const ZIP_MAX_FILES = 500;
/** Taille décompressée totale au plus. */
export const ZIP_MAX_BYTES = 500 * 1048576;
/** Profondeur d'archives imbriquées décompressées. */
const ZIP_MAX_DEPTH = 2;

// ------------------------------------------------------------------ pure helpers (tested)

/** Le fichier est-il une archive .zip (d'après son nom) ? (fonction pure, testée) */
export function isZipName(name: string): boolean {
  return /\.zip$/i.test(name.trim());
}

/**
 * Nom à garder pour une entrée de l'archive (chemin « a/b/c.pdf » → « c.pdf ») ; null pour un dossier, un fichier
 * système (__MACOSX, .DS_Store, Thumbs.db, desktop.ini, fichier caché ou temporaire). (fonction pure, testée)
 */
export function zipEntryName(path: string): string | null {
  const parts = path.replace(/\\/g, "/").split("/");
  const name = parts[parts.length - 1].trim();
  if (!name || parts.some((p) => p === "__MACOSX")) return null;
  if (/^\./.test(name) || /^~\$/.test(name) || /^(thumbs\.db|desktop\.ini)$/i.test(name) || /\.(tmp|part|crdownload)$/i.test(name)) return null;
  return name;
}

// ------------------------------------------------------------------ lecture

/** Taille décompressée annoncée par l'archive (répertoire central), si jszip l'expose. */
const announcedSize = (f: unknown): number => (f as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;

/**
 * Fichiers d'une archive .zip, archives imbriquées décompressées. Lève une Error si l'archive est illisible
 * ou dépasse les garde-fous.
 */
export async function unzipEntries(data: ArrayBuffer | Uint8Array, depth = 0, budget = { files: 0, bytes: 0 }): Promise<ZipEntry[]> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(data);
  const out: ZipEntry[] = [];
  for (const f of Object.values(zip.files)) {
    const name = f.dir ? null : zipEntryName(f.name);
    if (!name) continue;
    if (++budget.files > ZIP_MAX_FILES) throw new Error(`archive trop grande (plus de ${ZIP_MAX_FILES} fichiers)`);
    if (budget.bytes + announcedSize(f) > ZIP_MAX_BYTES) throw new Error("archive trop grande une fois décompressée");
    const content = await f.async("uint8array");
    budget.bytes += content.length;
    if (budget.bytes > ZIP_MAX_BYTES) throw new Error("archive trop grande une fois décompressée");
    out.push(...(await nestedOrSelf(name, content, depth, budget)));
  }
  return out;
}

/** Archive imbriquée décompressée (si lisible), sinon le fichier lui-même. */
async function nestedOrSelf(name: string, content: Uint8Array, depth: number, budget: { files: number; bytes: number }): Promise<ZipEntry[]> {
  if (!isZipName(name) || depth >= ZIP_MAX_DEPTH) return [{ name, content }];
  const inner = await unzipEntries(content, depth + 1, budget).catch(() => null);
  return inner?.length ? inner : [{ name, content }];
}

/**
 * Fichiers à écrire à la place d'un fichier reçu : le contenu d'une archive .zip lisible et non vide, sinon le
 * fichier lui-même. `onError` : archive gardée telle quelle, raison.
 */
export async function expandZip(name: string, content: Uint8Array, onError?: (reason: string) => void): Promise<ZipEntry[]> {
  if (!isZipName(name)) return [{ name, content }];
  try {
    const entries = await unzipEntries(content);
    return entries.length ? entries : [{ name, content }];
  } catch (e) {
    onError?.((e as Error).message);
    return [{ name, content }];
  }
}

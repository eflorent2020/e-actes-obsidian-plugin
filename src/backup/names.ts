/**
 * Noms normalisés à l'enregistrement (BACKUP-SPEC.md §7.5, « Règles de chemin ») : un nom non conforme est renommé
 * par le plugin avant de partir, pour qu'un coffre reste reproductible sur Windows, macOS et Linux.
 *
 * - accents : forme composée NFC (macOS écrit souvent la forme décomposée) ;
 * - caractères interdits sous Windows (`< > : " \ | ? *`, caractères de contrôle) : remplacés par `-` ;
 * - point ou espace final : retirés ;
 * - noms réservés (`CON`, `PRN`, `AUX`, `NUL`, `COM1` à `COM9`, `LPT1` à `LPT9`, avec ou sans extension) : suffixés de `_`.
 * Fonctions pures, testées.
 */

const FORBIDDEN = /[<>:"\\|?*\u0000-\u001f]/g;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
/** Longueur maximale d'un chemin (marge sous la limite historique de Windows). */
export const MAX_PATH = 240;

/** Un segment (nom de fichier ou de dossier) conforme. */
export function normalizeSegment(segment: string): string {
  let s = segment.normalize("NFC").replace(FORBIDDEN, "-").replace(/[. ]+$/, "");
  if (!s) s = "-";
  const m = RESERVED.exec(s);
  if (m) s = `${m[1]}_${m[2] ?? ""}`;
  return s;
}

/** Le chemin conforme (segments séparés par `/`), ou le même s'il l'est déjà. */
export const normalizePathName = (path: string): string => path.split("/").map(normalizeSegment).join("/");

/** Deux chemins égaux à la casse près sont le même fichier sous Windows et macOS : clé de comparaison. */
export const caseKey = (path: string): string => path.normalize("NFC").toLowerCase();

/**
 * Premier nom libre pour `wanted` : lui-même, sinon ` (2)`, ` (3)`… avant l'extension. `taken` compare à la casse
 * près (caseKey).
 */
export function freeName(wanted: string, taken: (path: string) => boolean): string {
  if (!taken(wanted)) return wanted;
  const slash = wanted.lastIndexOf("/");
  const dot = wanted.lastIndexOf(".");
  const cut = dot > slash + 1 ? dot : wanted.length;
  for (let i = 2; ; i++) {
    const candidate = `${wanted.slice(0, cut)} (${i})${wanted.slice(cut)}`;
    if (!taken(candidate)) return candidate;
  }
}

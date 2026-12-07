/**
 * Nom du fichier exporté : `<nom du dossier d'acte> (projet).docx|.pdf`, dans le dossier de l'acte.
 * Le suffixe « (projet) » empêche toute collision avec le fichier propre de l'acte (`<nom du dossier d'acte>.pdf`,
 * la version déposée / signifiée), qui n'est jamais une cible de l'export (AGENTS.md règle 1).
 */

export const DRAFT_SUFFIX = " (projet)";
/** Longueur maximale d'un chemin complet sous Windows. */
export const MAX_PATH = 259;

export type ExportFormat = "docx" | "pdf";

/**
 * Chemin (dans le coffre) du fichier exporté. Si le chemin complet (`baseLen` = longueur du chemin du coffre + 1)
 * dépasse MAX_PATH, le nom de l'acte est raccourci (la date en tête est gardée). (fonction pure, testée)
 */
export function exportPath(acteFolder: string, acteName: string, format: ExportFormat, baseLen = 0): string {
  const tail = `${DRAFT_SUFFIX}.${format}`;
  const room = MAX_PATH - baseLen - acteFolder.length - 1 - tail.length;
  const name = acteName.length <= room ? acteName : acteName.slice(0, Math.max(10, room)).replace(/[\s.]+$/, "");
  return `${acteFolder}/${name}${tail}`;
}

/** Le chemin est-il un export (et non le fichier propre de l'acte) ? Garde-fou avant toute écriture. (fonction pure, testée) */
export function isDraftPath(path: string): boolean {
  return /\(projet\)\.(docx|pdf)$/.test(path);
}

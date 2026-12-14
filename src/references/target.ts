import { ACTES_DIR, ACTE_NOTE, PIECES_DIR, PIECE_NOTE } from "../schema";

/**
 * Note dont on vérifie les références, dans une copie anonymisée du bac à sable (seul endroit permis) : la note d'un
 * ACTE (`Actes/<acte>/_Acte.md`, du dossier ou d'une procédure) ou d'une PIÈCE (`Pièces/<pièce>/_Piece.md`, texte
 * reconnu par l'OCR). Fonctions pures, testées (test/references.test.ts).
 */

export interface VerifyTarget {
  kind: "acte" | "piece";
  /** Chemin de la note, relatif à la racine de la copie. */
  note: string;
  /** Nom du dossier de l'acte ou de la pièce (titre du rapport). */
  name: string;
}

/**
 * Acte ou pièce désigné par un chemin relatif à la racine de la copie (le dossier lui-même ou un fichier qu'il
 * contient), ou null. Le dernier « Actes/ » ou « Pièces/ » du chemin fait foi.
 */
export function verifyTarget(rel: string): VerifyTarget | null {
  const parts = rel.split("/").filter(Boolean);
  for (let i = parts.length - 2; i >= 0; i--) {
    if (parts[i] === ACTES_DIR) return { kind: "acte", note: [...parts.slice(0, i + 2), ACTE_NOTE].join("/"), name: parts[i + 1] };
    if (parts[i] === PIECES_DIR) return { kind: "piece", note: [...parts.slice(0, i + 2), PIECE_NOTE].join("/"), name: parts[i + 1] };
  }
  return null;
}

/** Date de référence d'après les propriétés : `date` (acte), sinon `date_document` (pièce, date et heure). */
export function referenceDate(fm: Record<string, unknown> | undefined, kind: VerifyTarget["kind"]): { date: string; origin: string } | null {
  const raw = kind === "acte" ? fm?.date : fm?.date_document ?? fm?.date;
  const d = typeof raw === "string" ? raw.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? { date: d, origin: kind === "acte" ? "date de l'acte" : "date de la pièce" } : null;
}

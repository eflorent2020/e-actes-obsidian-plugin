import { ACTES_DIR, ACTE_NOTE, PIECES_DIR, PIECE_NOTE } from "../schema";

/** Sous-dossier des notes d'un dossier (et d'une copie anonymisée). */
export const NOTES_DIR = "Notes";

/**
 * Note dont on vérifie les références, dans une copie anonymisée du bac à sable (seul endroit permis) : la note d'un
 * ACTE (`Actes/<acte>/_Acte.md`, du dossier ou d'une procédure) ou d'une PIÈCE (`Pièces/<pièce>/_Piece.md`, texte
 * reconnu par l'OCR) ; ou une NOTE du sous-dossier Notes/ (d'une copie, ou d'un dossier de 10 Dossiers : voir
 * src/references/index.ts). Fonctions pures, testées (test/references.test.ts).
 */

export interface VerifyTarget {
  kind: "acte" | "piece" | "note";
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
    // note Markdown de Notes/ (le fichier lui-même ; pas le dossier Notes)
    if (parts[i] === NOTES_DIR && /\.md$/i.test(parts[parts.length - 1])) return { kind: "note", note: parts.join("/"), name: parts[parts.length - 1].replace(/\.md$/i, "") };
    if (parts[i] === ACTES_DIR) return { kind: "acte", note: [...parts.slice(0, i + 2), ACTE_NOTE].join("/"), name: parts[i + 1] };
    if (parts[i] === PIECES_DIR) return { kind: "piece", note: [...parts.slice(0, i + 2), PIECE_NOTE].join("/"), name: parts[i + 1] };
  }
  return null;
}

/**
 * Date de référence d'après les propriétés : `date` (acte), `date_document` (pièce, date et heure), `date` ou date en
 * tête du nom (note « AAAA-MM-JJ Objet »). (fonction pure, testée)
 */
export function referenceDate(fm: Record<string, unknown> | undefined, kind: VerifyTarget["kind"], name = ""): { date: string; origin: string } | null {
  const raw = kind === "acte" ? fm?.date : kind === "piece" ? fm?.date_document ?? fm?.date : fm?.date || name.slice(0, 10);
  const d = typeof raw === "string" ? raw.slice(0, 10) : "";
  const origin = kind === "acte" ? "date de l'acte" : kind === "piece" ? "date de la pièce" : "date de la note";
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? { date: d, origin } : null;
}

/** « l'acte » / « la pièce » / « la note », et autres libellés selon la cible. */
export const TARGET_LABELS: Record<VerifyTarget["kind"], { titre: string; le: string; ce: string; modifie: string }> = {
  acte: { titre: "Acte", le: "l'acte", ce: "cet acte", modifie: "modifié" },
  piece: { titre: "Pièce", le: "la pièce", ce: "cette pièce (texte reconnu par l'OCR)", modifie: "modifiée" },
  note: { titre: "Note", le: "la note", ce: "cette note", modifie: "modifiée" },
};

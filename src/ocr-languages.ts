/** Langues de l'OCR (module sans dépendance : importé par les réglages et par ocr.ts). */

/**
 * Langues annoncées par GET /v1/capabilities (`languages`, défaut `fr`). Toutes les langues latines partagent le même
 * modèle (un document mixte FR/EN passe avec n'importe laquelle) ; `en` utilise un modèle sans les accents français.
 */
export const OCR_LANGUAGES: readonly { code: string; label: string }[] = [
  { code: "fr", label: "Français" },
  { code: "en", label: "Anglais (sans accents français)" },
  { code: "de", label: "Allemand" },
  { code: "es", label: "Espagnol" },
  { code: "it", label: "Italien" },
  { code: "pt", label: "Portugais" },
  { code: "nl", label: "Néerlandais" },
];
export const OCR_DEFAULT_LANGUAGE = "fr";

/** Code de langue accepté par l'API, `fr` à défaut (réglage absent ou inconnu). (fonction pure, testée) */
export function ocrLanguageOf(v: unknown): string {
  return typeof v === "string" && OCR_LANGUAGES.some((l) => l.code === v) ? v : OCR_DEFAULT_LANGUAGE;
}

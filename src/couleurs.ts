/**
 * Couleurs des actions (propriété `couleur` des notes du catalogue 60 Documentation/Actions/, type de propriété
 * « Couleur » : ui/color-property.ts) : valeur `#rrggbb`, affichée dans le calendrier de l'agenda et dans Actions.base.
 *
 * Palette du cabinet, reprise des familles de couleurs de l'agenda REDACTES (champ COULAK de ACTION.xml) :
 * audiences en rouge, délibérés en rose, actes de procédure et mise en état en violet, rendez-vous et expertises en
 * vert, absences en noir ; complétée pour les autres familles (tâches en bleu, argent en orange, divers en gris).
 * (fonctions pures, testées)
 */

export const PALETTE = {
  rouge: "#e03131",
  rose: "#e64980",
  violet: "#7048e8",
  vert: "#2f9e44",
  noir: "#343a40",
  bleu: "#1971c2",
  orange: "#f08c00",
  gris: "#868e96",
} as const;
export type CouleurNom = keyof typeof PALETTE;

/** Couleur des audiences (notes `type: audience`, qui n'ont pas d'action) : rouge, comme dans REDACTES. */
export const AUDIENCE_COULEUR = PALETTE.rouge;

/** Couleur de départ de chaque action du catalogue (catalogue-seeds.ts), par famille. */
export const ACTION_COULEURS: Record<string, CouleurNom> = {
  // tâches et suivi
  "A Faire": "bleu",
  "A Penser": "bleu",
  "Écrire": "bleu",
  "Étude": "bleu",
  "Rappel": "bleu",
  // actes de procédure, mise en état (REDACTES : violet)
  "A Préparer": "violet",
  "Assigner": "violet",
  "Quid": "violet",
  "Dépôt": "violet",
  "Dire": "violet",
  "Mise au rôle": "violet",
  "Notifier": "violet",
  "Publier": "violet",
  "Saisie": "violet",
  "Signifier": "violet",
  "Sommation de communiquer": "violet",
  // délibéré (REDACTES : rose)
  "Délibérer": "rose",
  // rendez-vous, expertises, appels (REDACTES : vert)
  "Appeler": "vert",
  "Rendez-vous": "vert",
  "Rendez-vous Expertise": "vert",
  "Rendez-vous téléphonique": "vert",
  "Rendez-vous Extérieur": "vert",
  // présence du cabinet (REDACTES : noir)
  "Absent": "noir",
  "Permanence": "noir",
  // facturation, frais, règlements
  "Facture": "orange",
  "Frais": "orange",
  "Suivre Règlement": "orange",
  "Suivre Règlement AJ": "orange",
  "Commission": "orange",
  // divers
  "Acheter": "gris",
  "Vente": "gris",
  "Sortir dossier": "gris",
};

/** Couleur de départ d'une action (code du catalogue, casse ignorée), ou null si l'action n'est pas connue. */
export function defaultActionColor(code: string): string | null {
  const key = Object.keys(ACTION_COULEURS).find((k) => k.localeCompare(code.trim(), "fr", { sensitivity: "base" }) === 0);
  return key ? PALETTE[ACTION_COULEURS[key]] : null;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Valeur de couleur valide (`#rrggbb`). */
export const isColor = (v: unknown): v is string => typeof v === "string" && HEX.test(v.trim());

/** `#rrggbb` → « r, g, b » (pour rgba() en CSS), ou null. */
export function rgbOf(hex: string): string | null {
  if (!isColor(hex)) return null;
  const n = parseInt(hex.trim().slice(1), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

/** Formule Bases de la pastille de couleur d'une action (classe fk-swatch, styles.css). */
export const SWATCH_FORMULA = 'if(couleur, html("<span class=fk-swatch style=background-color:" + couleur + "></span>"), "")';

/**
 * Actions.base (objet YAML) avec la colonne « Couleur » (formule `pastille`) après le code dans chaque vue qui affiche
 * le code ; null si elle y est déjà ou si le fichier n'a pas la forme attendue. (fonction pure, testée)
 */
export function withColorColumn(doc: Record<string, unknown>): Record<string, unknown> | null {
  const views = doc.views;
  const formulas = (doc.formulas ?? {}) as Record<string, unknown>;
  if (!Array.isArray(views) || "pastille" in formulas) return null;
  const properties = (doc.properties ?? {}) as Record<string, unknown>;
  return {
    ...doc,
    formulas: { ...formulas, pastille: SWATCH_FORMULA },
    properties: { ...properties, "formula.pastille": { displayName: "Couleur" } },
    views: views.map((v) => {
      const order = (v as { order?: unknown })?.order;
      if (!Array.isArray(order) || !order.includes("formula.code_lien")) return v;
      const i = order.indexOf("formula.code_lien") + 1;
      return { ...(v as object), order: [...order.slice(0, i), "formula.pastille", ...order.slice(i)] };
    }),
  };
}

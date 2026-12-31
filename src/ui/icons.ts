import { addIcon } from "obsidian";

/**
 * Icônes propres au plugin (addIcon : contenu SVG dans un repère 0–100). Icônes génériques de type de fichier —
 * page cornée + pastille colorée — et non les logos de Microsoft ou d'Adobe (marques déposées).
 * Le contour suit la couleur du thème (currentColor) ; la pastille garde sa couleur en clair comme en sombre.
 * Baguette des modèles d'actes : celle de Lucide (wand-2) avec bout et étincelles jaunes, assortie aux deux autres.
 */

export const ICON_WORD = "fk-file-word";
export const ICON_PDF = "fk-file-pdf";
export const ICON_WAND = "fk-wand";

const PAGE =
  `<path d="M26 4H64L86 26V96H26Z" fill="none" stroke="currentColor" stroke-width="7" stroke-linejoin="round"/>` +
  `<path d="M64 4V26H86" fill="none" stroke="currentColor" stroke-width="7" stroke-linejoin="round"/>`;

const WORD =
  PAGE +
  `<rect x="2" y="38" width="66" height="50" rx="8" fill="#2B579A"/>` +
  `<path d="M14 50L23 77L35 57L47 77L56 50" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`;

const PDF =
  PAGE +
  `<rect x="0" y="38" width="80" height="50" rx="8" fill="#D93025"/>` +
  `<text x="40" y="75" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="33" letter-spacing="-1" fill="#fff">PDF</text>`;

/** Baguette (dessin de wand-2 de Lucide, repère 24 mis à l'échelle) : manche au thème, bout et étincelles jaunes. */
const YELLOW = "#FFC400";
const WAND =
  `<g transform="scale(4.1667)" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
  `<path stroke="currentColor" stroke-width="2" d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/>` +
  // bout de la baguette (au-delà de l'entaille) rempli de jaune
  `<path fill="${YELLOW}" stroke="${YELLOW}" stroke-width="1.2" d="M15 8 L19.5 3.5 L20.5 4.5 L16 9 Z"/>` +
  `<path stroke="currentColor" stroke-width="2" d="m14 7 3 3"/>` +
  `<path stroke="${YELLOW}" stroke-width="2.8" d="M5 5.5v5M19 13.5v5M10 1.5v3M7.5 8h-5M21.5 16h-5M11.5 3h-3"/></g>`;

/** Déclare les icônes (une fois, au chargement du plugin). */
export function registerIcons(): void {
  addIcon(ICON_WORD, WORD);
  addIcon(ICON_PDF, PDF);
  addIcon(ICON_WAND, WAND);
}

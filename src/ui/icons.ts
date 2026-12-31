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
/** Emblème d'alex-app.fr (assets/banner.svg : tiroir de dossiers et balance), plugin actif / en pause. */
export const ICON_ALEX_ON = "fk-alex-on";
export const ICON_ALEX_OFF = "fk-alex-off";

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

/**
 * Emblème simplifié pour 16–24 px : deux fiches qui dépassent d'un tiroir, une balance sur le tiroir. Actif : tiroir plein
 * à la couleur d'accent de la marque (classe lcm-brand-fill, styles.css : bronze clair en thème sombre), balance sombre
 * dans les deux thèmes, comme sur la bannière. En pause : même dessin au trait (couleur du thème), barré.
 */
const SCALE = (color: string) =>
  `<g fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="M50 52V80M38 80H62M30 55H70"/><path d="M30 55L22 70H38Z"/><path d="M70 55L62 70H78Z"/></g>` +
  `<circle cx="50" cy="52" r="4.5" fill="${color}"/>`;
/** Deux fiches décalées qui dépassent du tiroir (celle de derrière : seuls ses bords visibles). */
const SHEET =
  `<g fill="none" stroke="currentColor" stroke-width="6.5" stroke-linejoin="round">` +
  `<path d="M36 15V7H88V33"/><rect x="18" y="15" width="58" height="22" rx="4"/></g>`;
const ALEX_ON =
  SHEET + `<rect class="lcm-brand-fill" x="6" y="30" width="88" height="66" rx="11" fill="#8a5a2b"/>` + SCALE("#1f2a37");
const ALEX_OFF =
  SHEET +
  `<rect x="9.5" y="33.5" width="81" height="59" rx="9" fill="none" stroke="currentColor" stroke-width="7"/>` +
  SCALE("currentColor") +
  // trait de fond (couleur du ruban) qui détache la barre du dessin ; var() seulement dans style
  `<path d="M6 6L94 94" style="stroke: var(--ribbon-background, var(--background-secondary))" stroke-width="14" stroke-linecap="round"/>` +
  `<path d="M6 6L94 94" stroke="currentColor" stroke-width="7" stroke-linecap="round"/>`;

/** Déclare les icônes (une fois, au chargement du plugin). */
export function registerIcons(): void {
  addIcon(ICON_WORD, WORD);
  addIcon(ICON_PDF, PDF);
  addIcon(ICON_WAND, WAND);
  addIcon(ICON_ALEX_ON, ALEX_ON);
  addIcon(ICON_ALEX_OFF, ALEX_OFF);
}

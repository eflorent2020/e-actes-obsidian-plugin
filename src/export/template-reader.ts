/**
 * Lecture d'un modèle Word (WordprocessingML) : ce que docx-fill.ts (remplissage) et pdf-html.ts (rendu simplifié)
 * ont tous deux besoin de connaître — dernière sectPr (mise en page), styles, valeurs par défaut du document.
 * Lecture par expressions régulières sur un XML produit par Word : suffisant pour ces quelques éléments.
 * Logique pure, testée (test/export.test.ts).
 */

/** Un style de styles.xml. */
export interface StyleBlock {
  id: string;
  /** Nom interne en minuscules (« heading 1 », « title ») — toujours en anglais, contrairement à l'identifiant. */
  name: string;
  /** Contenu XML du style (pPr, rPr, numPr…). */
  body: string;
}

/** Styles de styles.xml, dans l'ordre. (fonction pure, testée) */
export function styleBlocks(stylesXml: string): StyleBlock[] {
  const out: StyleBlock[] = [];
  const re = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g;
  for (let m = re.exec(stylesXml); m; m = re.exec(stylesXml)) {
    const id = /w:styleId="([^"]*)"/.exec(m[1])?.[1];
    if (id) out.push({ id, name: (/<w:name\s+w:val="([^"]*)"/.exec(m[2])?.[1] ?? "").toLowerCase(), body: m[2] });
  }
  return out;
}

/** Valeurs par défaut du document (<w:docDefaults>), ou "". */
export function docDefaults(stylesXml: string): string {
  return /<w:docDefaults>([\s\S]*?)<\/w:docDefaults>/.exec(stylesXml)?.[1] ?? "";
}

/** Dernière sectPr, enfant direct de <w:body> (juste avant </w:body>), ou "". (fonction pure, testée) */
export function finalSectPr(documentXml: string): string {
  const m = /(<w:sectPr\b(?:(?!<w:sectPr\b)[\s\S])*?<\/w:sectPr>|<w:sectPr\b[^>]*\/>)\s*<\/w:body>/.exec(documentXml);
  return m ? m[1] : "";
}

/** Mise en page en twips (1/1440 de pouce). */
export interface PageGeometry {
  width: number;
  height: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Distance du bord à l'en-tête / au pied. */
  header: number;
  footer: number;
}

/** A4, marges 2,5 cm, en-tête / pied à 1,25 cm. */
export const DEFAULT_GEOMETRY: PageGeometry = { width: 11906, height: 16838, top: 1417, bottom: 1417, left: 1417, right: 1417, header: 709, footer: 709 };

/** Format et marges d'une sectPr ; valeurs par défaut pour ce qui manque. (fonction pure, testée) */
export function pageGeometry(sectPr: string): PageGeometry {
  const size = /<w:pgSz\b[^>]*>/.exec(sectPr)?.[0] ?? "";
  const mar = /<w:pgMar\b[^>]*>/.exec(sectPr)?.[0] ?? "";
  const attr = (el: string, name: string, d: number) => Number(new RegExp(`w:${name}="(-?\\d+)"`).exec(el)?.[1] ?? d);
  const D = DEFAULT_GEOMETRY;
  return {
    width: attr(size, "w", D.width),
    height: attr(size, "h", D.height),
    top: Math.abs(attr(mar, "top", D.top)),
    bottom: Math.abs(attr(mar, "bottom", D.bottom)),
    left: attr(mar, "left", D.left),
    right: attr(mar, "right", D.right),
    header: attr(mar, "header", D.header),
    footer: attr(mar, "footer", D.footer),
  };
}

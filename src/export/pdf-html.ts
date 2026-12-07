import JSZip from "jszip";
import type { ActeDocument, Block, Run } from "./model";

/**
 * PDF « simplifié » (dernier recours, sans Word ni LibreOffice) : l'acte (représentation intermédiaire) est mis en
 * page en HTML d'après le modèle Word, puis imprimé en PDF par Electron (pdf-electron.ts).
 * Repris du modèle : format et marges (dernière sectPr), en-tête de PREMIÈRE page (papier à en-tête, en haut de la
 * page 1), en-tête des pages suivantes et pied de page (boîtes de marge CSS `@page`, « Page X sur Y » compris),
 * police et taille par défaut, couleur / taille / gras des styles Title et Heading 1–3.
 * Rendu proche du Word, pas identique : signalé à l'utilisateur avant export. Voir NOTE_EXPORT_DESIGN.md §2.5.
 * Logique pure, testée (test/export.test.ts).
 */

/** Morceau d'un paragraphe d'en-tête / pied : texte, ou champ Word (PAGE, NUMPAGES…). */
export type HfToken = { text: string } | { field: string };

export interface StyleLook {
  color?: string;
  sizePt?: number;
  bold?: boolean;
  italic?: boolean;
  caps?: boolean;
  smallCaps?: boolean;
}

export interface TemplateLayout {
  /** Dimensions en pouces. */
  page: { width: number; height: number };
  margins: { top: number; bottom: number; left: number; right: number; header: number; footer: number };
  /** En-tête de la première page (papier à en-tête) ; [] si aucun. */
  firstHeader: HfToken[][];
  /** En-tête des pages suivantes. */
  header: HfToken[][];
  footer: HfToken[][];
  font: string;
  fontSizePt: number;
  justify: boolean;
  styles: { title: StyleLook; h1: StyleLook; h2: StyleLook; h3: StyleLook };
}

const TWIP = 1440; // twips par pouce

export const DEFAULT_LAYOUT: TemplateLayout = {
  page: { width: 11906 / TWIP, height: 16838 / TWIP },
  margins: { top: 1417 / TWIP, bottom: 1417 / TWIP, left: 1417 / TWIP, right: 1417 / TWIP, header: 709 / TWIP, footer: 709 / TWIP },
  firstHeader: [],
  header: [],
  footer: [[{ text: "Page " }, { field: "PAGE" }, { text: " sur " }, { field: "NUMPAGES" }]],
  font: "Times New Roman",
  fontSizePt: 12,
  justify: true,
  styles: { title: { bold: true, sizePt: 14, caps: true }, h1: { bold: true, sizePt: 13 }, h2: { bold: true }, h3: { bold: true } },
};

// ---------------------------------------------------------------- lecture du modèle (fonctions pures, testées)

const num = (re: RegExp, s: string): number | undefined => {
  const m = re.exec(s);
  return m ? Number(m[1]) : undefined;
};

/**
 * Paragraphes d'un en-tête / pied (header*.xml, footer*.xml) : texte et champs ; le résultat affiché d'un champ
 * (« 1 » de « Page 1 sur 1 ») est remplacé par le champ lui-même. (fonction pure, testée)
 */
export function headerFooterTokens(xml: string): HfToken[][] {
  const paragraphs: HfToken[][] = [];
  const pRe = /<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g;
  for (let p = pRe.exec(xml); p; p = pRe.exec(xml)) {
    const tokens: HfToken[] = [];
    let state: "text" | "instr" | "result" = "text";
    let instr = "";
    const re = /<w:fldSimple\b[^>]*w:instr="([^"]*)"[^>]*?(?:\/>|>[\s\S]*?<\/w:fldSimple>)|<w:fldChar\b[^>]*w:fldCharType="(\w+)"|<w:instrText\b[^>]*>([^<]*)<|<w:t\b[^>]*>([^<]*)<|<w:(tab|br)\b/g;
    const body = p[1] ?? "";
    for (let m = re.exec(body); m; m = re.exec(body)) {
      if (m[1] !== undefined) tokens.push({ field: m[1].trim().split(/\s+/)[0].toUpperCase() });
      else if (m[2] === "begin") (state = "instr"), (instr = "");
      else if (m[2] === "separate") (state = "result"), tokens.push({ field: instr.trim().split(/\s+/)[0].toUpperCase() });
      else if (m[2] === "end") state = "text";
      else if (m[3] !== undefined && state === "instr") instr += m[3];
      else if (m[4] !== undefined && state === "text") tokens.push({ text: unescapeXml(m[4]) });
      else if (m[5] && state === "text") tokens.push({ text: " " });
    }
    if (tokens.some((t) => ("text" in t ? t.text.trim() : true))) paragraphs.push(tokens);
  }
  return paragraphs;
}

function unescapeXml(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

/** Apparence d'un style (par son nom interne) : couleur, taille, gras… — sans l'héritage basedOn. (fonction pure, testée) */
export function styleLook(stylesXml: string, name: string): StyleLook {
  const re = /<w:style\b[^>]*>([\s\S]*?)<\/w:style>/g;
  for (let m = re.exec(stylesXml); m; m = re.exec(stylesXml)) {
    const n = /<w:name\s+w:val="([^"]*)"/.exec(m[1])?.[1];
    if (n?.toLowerCase() !== name) continue;
    const rpr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(m[1])?.[1] ?? "";
    const on = (tag: string) => new RegExp(`<w:${tag}(?:\\s+w:val="(?:true|1|on)")?\\s*/>`).test(rpr);
    const color = /<w:color\s+w:val="([0-9A-Fa-f]{6})"/.exec(rpr)?.[1];
    const sz = num(/<w:sz\s+w:val="(\d+)"/, rpr);
    return {
      ...(color ? { color: `#${color}` } : {}),
      ...(sz ? { sizePt: sz / 2 } : {}),
      ...(on("b") ? { bold: true } : {}),
      ...(on("i") ? { italic: true } : {}),
      ...(on("caps") ? { caps: true } : {}),
      ...(on("smallCaps") ? { smallCaps: true } : {}),
    };
  }
  return {};
}

/** Police par défaut : docDefaults, ou police « mineure » du thème si docDefaults renvoie au thème. (fonction pure, testée) */
export function defaultFont(stylesXml: string, themeXml: string): string {
  const defaults = /<w:docDefaults>([\s\S]*?)<\/w:docDefaults>/.exec(stylesXml)?.[1] ?? "";
  const ascii = /<w:rFonts\b[^>]*w:ascii="([^"]+)"/.exec(defaults)?.[1];
  if (ascii) return ascii;
  const major = /w:asciiTheme="major/.test(defaults);
  const block = new RegExp(`<a:${major ? "major" : "minor"}Font>([\\s\\S]*?)</a:${major ? "major" : "minor"}Font>`).exec(themeXml)?.[1] ?? "";
  return /<a:latin\s+typeface="([^"]+)"/.exec(block)?.[1] ?? DEFAULT_LAYOUT.font;
}

/** Mise en page lue dans le modèle Word ; valeurs par défaut pour ce qui manque. (fonction pure, testée) */
export async function templateLayout(template: Uint8Array | ArrayBuffer): Promise<TemplateLayout> {
  const zip = await JSZip.loadAsync(template);
  const read = async (p: string) => (zip.file(p) ? zip.file(p)!.async("string") : "");
  const doc = await read("word/document.xml");
  const styles = await read("word/styles.xml");
  const rels = await read("word/_rels/document.xml.rels");
  const sect = /<w:sectPr\b(?:(?!<w:sectPr\b)[\s\S])*?<\/w:sectPr>\s*<\/w:body>/.exec(doc)?.[0] ?? "";
  const twips = (re: RegExp, d: number) => (num(re, sect) ?? d * TWIP) / TWIP;
  const D = DEFAULT_LAYOUT;

  const part = async (kind: "header" | "footer", type: string): Promise<HfToken[][] | null> => {
    const id = new RegExp(`<w:${kind}Reference\\b[^>]*w:type="${type}"[^>]*r:id="([^"]+)"|<w:${kind}Reference\\b[^>]*r:id="([^"]+)"[^>]*w:type="${type}"`).exec(sect);
    const rid = id?.[1] ?? id?.[2];
    const target = rid && new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"|<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels);
    const path = target && (target[1] ?? target[2]);
    return path ? headerFooterTokens(await read(`word/${path.replace(/^\/?word\//, "")}`)) : null;
  };
  const titlePg = /<w:titlePg(?:\s+w:val="(?:true|1|on)")?\s*\/>/.test(sect);
  const header = (await part("header", "default")) ?? [];
  const footer = (await part("footer", "default")) ?? (sect ? [] : D.footer);
  const normal = /<w:style\b[^>]*w:styleId="Normal"[^>]*>([\s\S]*?)<\/w:style>/.exec(styles)?.[1] ?? "";
  const defaults = /<w:docDefaults>([\s\S]*?)<\/w:docDefaults>/.exec(styles)?.[1] ?? "";

  return {
    page: { width: twips(/<w:pgSz\b[^>]*w:w="(\d+)"/, D.page.width), height: twips(/<w:pgSz\b[^>]*w:h="(\d+)"/, D.page.height) },
    margins: {
      top: twips(/<w:pgMar\b[^>]*w:top="(\d+)"/, D.margins.top),
      bottom: twips(/<w:pgMar\b[^>]*w:bottom="(\d+)"/, D.margins.bottom),
      left: twips(/<w:pgMar\b[^>]*w:left="(\d+)"/, D.margins.left),
      right: twips(/<w:pgMar\b[^>]*w:right="(\d+)"/, D.margins.right),
      header: twips(/<w:pgMar\b[^>]*w:header="(\d+)"/, D.margins.header),
      footer: twips(/<w:pgMar\b[^>]*w:footer="(\d+)"/, D.margins.footer),
    },
    firstHeader: titlePg ? (await part("header", "first")) ?? [] : header,
    header,
    footer,
    font: defaultFont(styles, await read("word/theme/theme1.xml")),
    fontSizePt: (num(/<w:sz\s+w:val="(\d+)"/, defaults) ?? D.fontSizePt * 2) / 2,
    // alignement du style Normal, sinon celui des valeurs par défaut du document
    justify: /<w:jc\b/.test(normal) ? /<w:jc\s+w:val="both"/.test(normal) : /<w:jc\s+w:val="both"/.test(defaults),
    styles: { title: styleLook(styles, "title"), h1: styleLook(styles, "heading 1"), h2: styleLook(styles, "heading 2"), h3: styleLook(styles, "heading 3") },
  };
}

// ---------------------------------------------------------------- HTML (fonctions pures, testées)

/** Texte échappé pour le HTML. (fonction pure, testée) */
export function htmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Texte d'un paragraphe d'en-tête / pied pour une boîte de marge CSS : chaîne CSS + compteurs de pages. (fonction pure, testée) */
export function cssContent(paragraphs: HfToken[][]): string {
  const cssStr = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const parts: string[] = [];
  paragraphs.forEach((p, i) => {
    if (i > 0) parts.push('"\\A"');
    for (const t of p) {
      if ("text" in t) parts.push(cssStr(t.text));
      else if (t.field === "PAGE") parts.push("counter(page)");
      else if (t.field === "NUMPAGES" || t.field === "SECTIONPAGES") parts.push("counter(pages)");
    }
  });
  return parts.length ? parts.join(" ") : "none";
}

const lookCss = (l: StyleLook): string =>
  [
    l.color ? `color:${l.color}` : "",
    l.sizePt ? `font-size:${l.sizePt}pt` : "",
    l.bold === false ? "font-weight:normal" : "font-weight:bold",
    l.italic ? "font-style:italic" : "",
    l.caps ? "text-transform:uppercase" : "",
    l.smallCaps ? "font-variant:small-caps" : "",
  ]
    .filter(Boolean)
    .join(";");

function runHtml(r: Run): string {
  if (r.br) return "<br>";
  let h = htmlEscape(r.text);
  if (r.code) h = `<code>${h}</code>`;
  if (r.superscript) h = `<sup>${h}</sup>`;
  if (r.subscript) h = `<sub>${h}</sub>`;
  if (r.strike) h = `<s>${h}</s>`;
  if (r.underline) h = `<u>${h}</u>`;
  if (r.italic) h = `<em>${h}</em>`;
  if (r.bold) h = `<strong>${h}</strong>`;
  if (r.href) h = `<a href="${htmlEscape(r.href)}">${h}</a>`;
  return h;
}

const runsHtml = (runs: Run[]) => runs.map(runHtml).join("") || "&nbsp;";
const alignAttr = (a?: string) => (a ? ` style="text-align:${a}"` : "");

function blockHtml(b: Block): string {
  switch (b.kind) {
    case "title":
      return `<h1 class="title"${alignAttr(b.align)}>${runsHtml(b.runs)}</h1>`;
    case "heading": {
      const level = Math.min(b.level, 3);
      return `<h${level + 1} class="h${level}"${alignAttr(b.align)}>${runsHtml(b.runs)}</h${level + 1}>`;
    }
    case "paragraph":
      return `<p${alignAttr(b.align)}>${runsHtml(b.runs)}</p>`;
    case "list": {
      const tag = b.ordered ? "ol" : "ul";
      const start = b.ordered && b.start && b.start > 1 ? ` start="${b.start}"` : "";
      return `<${tag}${start}>${b.items.map((it) => `<li>${it.map(blockHtml).join("")}</li>`).join("")}</${tag}>`;
    }
    case "table": {
      const head = b.header.length ? `<thead><tr>${b.header.map((c) => `<th>${runsHtml(c)}</th>`).join("")}</tr></thead>` : "";
      return `<table>${head}<tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${runsHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    }
    case "quote":
      return `<blockquote>${b.blocks.map(blockHtml).join("")}</blockquote>`;
    case "pagebreak":
      return `<div class="pagebreak"></div>`;
    case "rule":
      return "<hr>";
  }
}

/** En-tête de première page (papier à en-tête), en haut de la page 1 : premier paragraphe en vedette. */
function letterheadHtml(l: TemplateLayout): string {
  if (!l.firstHeader.length) return "";
  const line = (p: HfToken[]) => htmlEscape(p.map((t) => ("text" in t ? t.text : "")).join("").trim());
  const [first, ...rest] = l.firstHeader;
  return `<header class="letterhead"><div class="firm">${line(first)}</div>${rest.map((p) => `<div>${line(p)}</div>`).join("")}</header>`;
}

/** Polices libres aux mêmes métriques que les polices Office (même longueur de ligne si l'originale manque). */
const METRIC_TWINS: Record<string, string> = {
  cambria: "Caladea",
  calibri: "Carlito",
  arial: "Liberation Sans",
  "times new roman": "Liberation Serif",
  "courier new": "Liberation Mono",
};

/** Pile CSS de polices : police du modèle, sa jumelle libre, puis un repli générique. (fonction pure, testée) */
export function fontStack(font: string): string {
  const clean = font.replace(/["\\]/g, "");
  const twin = METRIC_TWINS[clean.toLowerCase()];
  return [clean, twin, "Times New Roman", "serif"].filter((f, i, a) => f && a.indexOf(f) === i).map((f) => (f === "serif" ? f : `"${f}"`)).join(", ");
}

/** Document HTML imprimable de l'acte, mis en page d'après le modèle. (fonction pure, testée) */
export function acteHtml(doc: ActeDocument, l: TemplateLayout): string {
  const m = l.margins;
  const inch = (n: number) => `${n.toFixed(3)}in`;
  const box = "font-size:7.5pt;color:#555;white-space:pre-line;";
  // page 1 : le papier à en-tête est dans le corps (riche), la marge haute se réduit à la distance de l'en-tête
  const firstTop = l.firstHeader.length ? m.header : m.top;
  const css = `
@page { size: ${inch(l.page.width)} ${inch(l.page.height)}; margin: ${inch(m.top)} ${inch(m.right)} ${inch(m.bottom)} ${inch(m.left)};
  @top-left { content: ${cssContent(l.header)}; ${box} vertical-align: top; padding-top: ${inch(m.header)}; }
  @bottom-left { content: ${cssContent(l.footer)}; ${box} vertical-align: bottom; padding-bottom: ${inch(m.footer)}; } }
@page :first { margin-top: ${inch(firstTop)}; @top-left { content: none; } }
html { font-family: ${fontStack(l.font)}; font-size: ${l.fontSizePt}pt; line-height: 1.3; color: #000; }
body { margin: 0; ${l.justify ? "text-align: justify;" : ""} }
p { margin: 0 0 6pt; orphans: 2; widows: 2; }
h1, h2, h3, h4 { margin: 12pt 0 6pt; break-after: avoid; text-align: left; }
h1.title { text-align: center; margin: 6pt 0 12pt; ${lookCss({ sizePt: 16, ...l.styles.title })} }
h2.h1 { ${lookCss(l.styles.h1)} } h3.h2 { ${lookCss(l.styles.h2)} } h4.h3 { ${lookCss(l.styles.h3)} }
ul, ol { margin: 0 0 6pt; padding-left: 0.3in; } li > p { margin-bottom: 2pt; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0; break-inside: auto; }
th, td { border: 0.5pt solid #000; padding: 2pt 4pt; text-align: left; vertical-align: top; } th { font-weight: bold; }
tr { break-inside: avoid; } thead { display: table-header-group; }
blockquote { margin: 0 0 6pt 0.4in; }
code { font-family: Consolas, "Courier New", monospace; font-size: 0.9em; }
hr { border: 0; border-top: 0.75pt solid #000; } a { color: #0563C1; }
.pagebreak { break-after: page; }
header.letterhead { margin-bottom: 14pt; padding-bottom: 6pt; border-bottom: 0.5pt solid #999; font-size: 8pt; color: #444; text-align: left; }
header.letterhead .firm { font-size: 14pt; font-weight: bold; font-variant: small-caps; color: ${l.styles.title.color ?? "#1F3864"}; margin-bottom: 2pt; }
`;
  return (
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${htmlEscape(doc.meta.title)}</title><style>${css}</style></head>` +
    `<body>${letterheadHtml(l)}${doc.blocks.map(blockHtml).join("")}</body></html>`
  );
}

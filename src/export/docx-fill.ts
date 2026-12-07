import JSZip from "jszip";
import type { ActeDocument, Align, Block, Run } from "./model";

/**
 * Remplissage d'un modèle Word du cabinet (Modèles/Présentations/*.docx|.dotx) avec un acte.
 * Voir NOTE_EXPORT_DESIGN.md §2.0 et §2.5.
 *
 * Le modèle apporte TOUT ce qui n'est pas le contenu : en-têtes (première page / suivantes), pieds de page,
 * « Page X sur Y », marges, styles, numérotation, thème. On ne garde rien de son corps d'exemple : tout ce qui est
 * dans <w:body> est remplacé, sauf la dernière <w:sectPr> (mise en page + références des en-têtes / pieds).
 * Les styles sont retrouvés par leur NOM interne (« heading 1 », « Title »…), toujours en anglais, et non par leur
 * identifiant, qui est traduit dans un modèle créé avec un Word français (« Titre1 »).
 *
 * Logique pure (octets → octets), testée : test/export.test.ts.
 */

export interface FillResult {
  bytes: Uint8Array;
  /** Styles absents du modèle (remplacés par un style voisin), pour le journal. */
  warnings: string[];
}

const DOC_MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
const DOTX_MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml";
const HYPERLINK_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink";

// ---------------------------------------------------------------- lecture du modèle (fonctions pures, testées)

export interface TemplateStyles {
  /** nom interne en minuscules (« heading 1 ») → identifiant (« Heading1 » ou « Titre1 »). */
  byName: Map<string, string>;
  /** identifiant de style de paragraphe → numérotation (numId, ilvl) portée par le style. */
  numbering: Map<string, { numId: string; ilvl: number }>;
}

/** Styles du modèle (styles.xml). (fonction pure, testée) */
export function readStyles(stylesXml: string): TemplateStyles {
  const byName = new Map<string, string>();
  const numbering = new Map<string, { numId: string; ilvl: number }>();
  const re = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g;
  for (let m = re.exec(stylesXml); m; m = re.exec(stylesXml)) {
    const id = /w:styleId="([^"]*)"/.exec(m[1])?.[1];
    const name = /<w:name\s+w:val="([^"]*)"/.exec(m[2])?.[1];
    if (!id) continue;
    if (name) byName.set(name.toLowerCase(), id);
    const numId = /<w:numId\s+w:val="(\d+)"/.exec(m[2])?.[1];
    if (numId && numId !== "0") numbering.set(id, { numId, ilvl: Number(/<w:ilvl\s+w:val="(\d+)"/.exec(m[2])?.[1] ?? "0") });
  }
  return { byName, numbering };
}

/** Largeur utile de la page en twips (pgSz − marges), d'après la dernière sectPr ; A4 2,5 cm à défaut. (fonction pure, testée) */
export function textWidth(sectPr: string): number {
  const w = Number(/<w:pgSz\b[^>]*w:w="(\d+)"/.exec(sectPr)?.[1] ?? 11906);
  const l = Number(/<w:pgMar\b[^>]*w:left="(\d+)"/.exec(sectPr)?.[1] ?? 1417);
  const r = Number(/<w:pgMar\b[^>]*w:right="(\d+)"/.exec(sectPr)?.[1] ?? 1417);
  return Math.max(2000, w - l - r);
}

/** Dernière sectPr, enfant direct de <w:body> (juste avant </w:body>), ou "". (fonction pure, testée) */
export function finalSectPr(documentXml: string): string {
  const m = /(<w:sectPr\b(?:(?!<w:sectPr\b)[\s\S])*?<\/w:sectPr>|<w:sectPr\b[^>]*\/>)\s*<\/w:body>/.exec(documentXml);
  return m ? m[1] : "";
}

/** Corps du document remplacé (la dernière sectPr est conservée). (fonction pure, testée) */
export function replaceBody(documentXml: string, bodyXml: string): string {
  const open = /<w:body(\s[^>]*)?>/.exec(documentXml);
  const close = documentXml.lastIndexOf("</w:body>");
  if (!open || close < 0) throw new Error("Modèle Word invalide : pas de <w:body>.");
  const start = open.index + open[0].length;
  return documentXml.slice(0, start) + bodyXml + finalSectPr(documentXml) + documentXml.slice(close);
}

// ---------------------------------------------------------------- écriture XML

/** Texte échappé pour le XML ; caractères interdits en XML 1.0 retirés. (fonction pure, testée) */
export function xmlEscape(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const JC: Record<Align, string> = { left: "left", center: "center", right: "right", justify: "both" };

/** État d'écriture : styles du modèle, liens et numérotations à ajouter au paquet. */
class Writer {
  readonly warnings: string[] = [];
  readonly rels: { id: string; target: string }[] = [];
  readonly nums: { numId: string; abstractId: string; ilvl: number; start: number }[] = [];
  private nextNum: number;
  private warned = new Set<string>();

  constructor(private styles: TemplateStyles, private abstractOf: Map<string, string>, maxNumId: number, readonly width: number) {
    this.nextNum = maxNumId + 1;
  }

  /** Identifiant du premier style trouvé parmi les noms donnés ; null si aucun (signalé une fois). */
  style(...names: string[]): string | null {
    for (const n of names) {
      const id = this.styles.byName.get(n);
      if (id) return id;
    }
    if (!this.warned.has(names[0])) {
      this.warned.add(names[0]);
      this.warnings.push(`style « ${names[0]} » absent du modèle`);
    }
    return null;
  }

  /** Style de tableau « Table Grid » s'il existe (pas d'avertissement sinon : les bordures sont explicites). */
  tableGrid(): string | null {
    return this.styles.byName.get("table grid") ?? null;
  }

  hyperlink(target: string): string {
    const id = `rIdFk${this.rels.length + 1}`;
    this.rels.push({ id, target });
    return id;
  }

  /** Nouvelle numérotation (liste numérotée qui repart de `start`) fondée sur celle du style ; null si impossible. */
  restartNumbering(styleId: string, start: number): { numId: string; ilvl: number } | null {
    const base = this.styles.numbering.get(styleId);
    const abstractId = base && this.abstractOf.get(base.numId);
    if (!base || !abstractId) return null;
    const numId = String(this.nextNum++);
    this.nums.push({ numId, abstractId, ilvl: base.ilvl, start });
    return { numId, ilvl: base.ilvl };
  }
}

function runProps(r: Run, w: Writer): string {
  const p: string[] = [];
  if (r.href) {
    const s = w.style("hyperlink");
    if (s) p.push(`<w:rStyle w:val="${s}"/>`);
  }
  if (r.code) p.push(`<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>`);
  if (r.bold) p.push("<w:b/>");
  if (r.italic) p.push("<w:i/>");
  if (r.strike) p.push("<w:strike/>");
  if (r.href && !w.style("hyperlink")) p.push(`<w:color w:val="0563C1"/>`);
  if (r.underline || r.href) p.push(`<w:u w:val="single"/>`);
  if (r.superscript) p.push(`<w:vertAlign w:val="superscript"/>`);
  else if (r.subscript) p.push(`<w:vertAlign w:val="subscript"/>`);
  return p.length ? `<w:rPr>${p.join("")}</w:rPr>` : "";
}

function runXml(r: Run, w: Writer, extra: Partial<Run> = {}): string {
  if (r.br) return "<w:r><w:br/></w:r>";
  const run = { ...r, ...extra };
  const xml = `<w:r>${runProps(run, w)}<w:t xml:space="preserve">${xmlEscape(r.text)}</w:t></w:r>`;
  return r.href ? `<w:hyperlink r:id="${w.hyperlink(r.href)}" w:history="1">${xml}</w:hyperlink>` : xml;
}

const runsXml = (runs: Run[], w: Writer, extra?: Partial<Run>) => runs.map((r) => runXml(r, w, extra)).join("");

interface ParaOpts {
  style?: string | null;
  num?: { numId: string; ilvl: number };
  indent?: number;
  align?: Align;
  border?: boolean;
}

/** <w:p> ; les propriétés suivent l'ordre imposé par le schéma OOXML (pStyle, numPr, pBdr, ind, jc). */
function paragraphXml(content: string, o: ParaOpts = {}): string {
  const p: string[] = [];
  if (o.style) p.push(`<w:pStyle w:val="${o.style}"/>`);
  if (o.num) p.push(`<w:numPr><w:ilvl w:val="${o.num.ilvl}"/><w:numId w:val="${o.num.numId}"/></w:numPr>`);
  if (o.border) p.push(`<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>`);
  if (o.indent) p.push(`<w:ind w:left="${o.indent}"/>`);
  if (o.align) p.push(`<w:jc w:val="${JC[o.align]}"/>`);
  return `<w:p>${p.length ? `<w:pPr>${p.join("")}</w:pPr>` : ""}${content}</w:p>`;
}

// ---------------------------------------------------------------- blocs → XML

function titleXml(b: Extract<Block, { kind: "title" }>, w: Writer): string {
  const style = w.style("title", "heading 1");
  return paragraphXml(runsXml(b.runs, w, style ? {} : { bold: true }), { style, align: b.align });
}

function headingXml(b: Extract<Block, { kind: "heading" }>, w: Writer): string {
  const names = [`heading ${b.level}`, ...[1, 2, 3, 4, 5, 6].filter((l) => l < b.level).reverse().map((l) => `heading ${l}`)];
  const style = w.style(...names);
  return paragraphXml(runsXml(b.runs, w, style ? {} : { bold: true }), { style, align: b.align });
}

/** Style de liste du modèle selon le type et la profondeur (« List Number 2 »…), ou null. */
function listStyle(ordered: boolean, depth: number, w: Writer): string | null {
  const base = ordered ? "list number" : "list bullet";
  const names = [depth > 1 ? `${base} ${Math.min(depth, 5)}` : base, base];
  return w.style(...names);
}

interface ListCtx {
  style: string | null;
  num?: { numId: string; ilvl: number };
  depth: number;
  quoteIndent: number;
}

/** Première ligne d'un élément : porte la puce / le numéro (écrit dans le texte si le modèle n'a pas le style). */
function listItemFirstLine(runs: Run[], marker: string, w: Writer, c: ListCtx): string {
  const lead = c.style ? [] : [{ text: marker }];
  const indent = c.style ? c.quoteIndent || undefined : 360 * c.depth + c.quoteIndent;
  return paragraphXml(runsXml([...lead, ...runs], w), { style: c.style, num: c.num, indent });
}

function listItemXml(item: Block[], marker: string, w: Writer, c: ListCtx): string {
  return item
    .map((child, j) => {
      if (child.kind === "list") return listXml(child, w, c.depth + 1, c.quoteIndent);
      if (j === 0 && child.kind === "paragraph") return listItemFirstLine(child.runs, marker, w, c);
      return blockXml(child, w, { depth: c.depth, quoteIndent: c.quoteIndent + 360 * c.depth });
    })
    .join("");
}

function listXml(b: Extract<Block, { kind: "list" }>, w: Writer, depth: number, quoteIndent: number): string {
  const style = listStyle(b.ordered, depth, w);
  const num = style && b.ordered ? w.restartNumbering(style, b.start ?? 1) ?? undefined : undefined;
  const c: ListCtx = { style, num, depth, quoteIndent };
  return b.items.map((item, i) => listItemXml(item, b.ordered ? `${(b.start ?? 1) + i}. ` : "• ", w, c)).join("");
}

const CELL_BORDERS = ["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join("");

function tableXml(b: Extract<Block, { kind: "table" }>, w: Writer): string {
  const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length), 1);
  const colW = Math.floor(w.width / cols);
  const grid = Array.from({ length: cols }, () => `<w:gridCol w:w="${colW}"/>`).join("");
  const style = w.tableGrid();
  const cell = (runs: Run[] | undefined, bold: boolean) =>
    `<w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/></w:tcPr>${paragraphXml(runsXml(runs ?? [], w, bold ? { bold: true } : {}))}</w:tc>`;
  const row = (cells: Run[][], head: boolean) =>
    `<w:tr>${head ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${Array.from({ length: cols }, (_, i) => cell(cells[i], head)).join("")}</w:tr>`;
  const rows = [...(b.header.length ? [row(b.header, true)] : []), ...b.rows.map((r) => row(r, false))].join("");
  return (
    `<w:tbl><w:tblPr>${style ? `<w:tblStyle w:val="${style}"/>` : ""}<w:tblW w:w="${colW * cols}" w:type="dxa"/>` +
    `<w:tblBorders>${CELL_BORDERS}</w:tblBorders><w:tblLook w:val="04A0"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>` +
    paragraphXml("") // Word exige un paragraphe entre deux tableaux et avant la sectPr
  );
}

interface BlockCtx {
  depth: number;
  quoteIndent: number;
}

function blockXml(b: Block, w: Writer, c: BlockCtx = { depth: 0, quoteIndent: 0 }): string {
  switch (b.kind) {
    case "title":
      return titleXml(b, w);
    case "heading":
      return headingXml(b, w);
    case "paragraph":
      return paragraphXml(runsXml(b.runs, w), { align: b.align, indent: c.quoteIndent || undefined });
    case "list":
      return listXml(b, w, c.depth + 1, c.quoteIndent);
    case "table":
      return tableXml(b, w);
    case "quote":
      return b.blocks.map((x) => blockXml(x, w, { ...c, quoteIndent: c.quoteIndent + 567 })).join("");
    case "pagebreak":
      return paragraphXml(`<w:r><w:br w:type="page"/></w:r>`);
    case "rule":
      return paragraphXml("", { border: true });
  }
}

/** Corps XML de l'acte. (fonction pure, testée via fillTemplate) */
function bodyXml(doc: ActeDocument, w: Writer): string {
  const xml = doc.blocks.map((b) => blockXml(b, w)).join("");
  return xml || paragraphXml("");
}

// ---------------------------------------------------------------- parties du paquet

/** numId → abstractNumId (numbering.xml), et plus grand numId. */
function readNumbering(numberingXml: string): { abstractOf: Map<string, string>; maxNumId: number } {
  const abstractOf = new Map<string, string>();
  let maxNumId = 0;
  const re = /<w:num\s+w:numId="(\d+)"[^>]*>[\s\S]*?<w:abstractNumId\s+w:val="(\d+)"/g;
  for (let m = re.exec(numberingXml); m; m = re.exec(numberingXml)) {
    abstractOf.set(m[1], m[2]);
    maxNumId = Math.max(maxNumId, Number(m[1]));
  }
  return { abstractOf, maxNumId };
}

function withNums(numberingXml: string, nums: Writer["nums"]): string {
  if (!nums.length) return numberingXml;
  const add = nums
    .map((n) => `<w:num w:numId="${n.numId}"><w:abstractNumId w:val="${n.abstractId}"/><w:lvlOverride w:ilvl="${n.ilvl}"><w:startOverride w:val="${n.start}"/></w:lvlOverride></w:num>`)
    .join("");
  // les <w:num> suivent les <w:abstractNum> ; <w:numIdMacAtCleanup> éventuel reste le dernier
  const at = numberingXml.search(/<w:numIdMacAtCleanup\b|<\/w:numbering>/);
  return numberingXml.slice(0, at) + add + numberingXml.slice(at);
}

function withRels(relsXml: string, rels: Writer["rels"]): string {
  if (!rels.length) return relsXml;
  const add = rels.map((r) => `<Relationship Id="${r.id}" Type="${HYPERLINK_REL}" Target="${xmlEscape(r.target)}" TargetMode="External"/>`).join("");
  return relsXml.replace("</Relationships>", `${add}</Relationships>`);
}

/** Propriétés du fichier (titre, sujet, dates) ; le reste (auteur du modèle…) est conservé. (fonction pure, testée) */
export function withCoreProps(coreXml: string, meta: ActeDocument["meta"], now: Date): string {
  const iso = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const set = (xml: string, tagName: string, value: string, attrs = "") => {
    const re = new RegExp(`<${tagName}\\b[^>]*?(/>|>[\\s\\S]*?</${tagName}>)`);
    const el = `<${tagName}${attrs}>${xmlEscape(value)}</${tagName}>`;
    return re.test(xml) ? xml.replace(re, el) : xml.replace("</cp:coreProperties>", `${el}</cp:coreProperties>`);
  };
  let xml = set(coreXml, "dc:title", meta.title);
  xml = set(xml, "dc:subject", meta.subject ?? "");
  xml = set(xml, "dcterms:created", iso, ` xsi:type="dcterms:W3CDTF"`);
  xml = set(xml, "dcterms:modified", iso, ` xsi:type="dcterms:W3CDTF"`);
  return xml;
}

/** Aperçu du modèle (vignette de la page d'exemple) retiré : il ne correspond plus au contenu. */
async function dropThumbnail(zip: JSZip): Promise<void> {
  const rels = zip.file("_rels/.rels");
  if (!rels) return;
  const xml = await rels.async("string");
  const m = /<Relationship\b[^>]*relationships\/metadata\/thumbnail"[^>]*\/>/.exec(xml);
  if (!m) return;
  const target = /Target="\/?([^"]+)"/.exec(m[0])?.[1];
  if (target) zip.remove(target);
  zip.file("_rels/.rels", xml.replace(m[0], ""));
}

async function readText(zip: JSZip, path: string): Promise<string | null> {
  const f = zip.file(path);
  return f ? f.async("string") : null;
}

/**
 * Modèle (.docx ou .dotx) + acte → .docx. `now` est injecté (tests reproductibles).
 * (fonction pure, testée)
 */
export async function fillTemplate(template: Uint8Array | ArrayBuffer, doc: ActeDocument, now: Date = new Date()): Promise<FillResult> {
  const zip = await JSZip.loadAsync(template);
  const documentXml = await readText(zip, "word/document.xml");
  if (!documentXml) throw new Error("Modèle Word invalide : word/document.xml absent (fichier .docx attendu).");
  const stylesXml = (await readText(zip, "word/styles.xml")) ?? "";
  const numberingXml = await readText(zip, "word/numbering.xml");
  const { abstractOf, maxNumId } = readNumbering(numberingXml ?? "");

  const w = new Writer(readStyles(stylesXml), abstractOf, maxNumId, textWidth(finalSectPr(documentXml)));
  zip.file("word/document.xml", replaceBody(documentXml, bodyXml(doc, w)));
  if (numberingXml) zip.file("word/numbering.xml", withNums(numberingXml, w.nums));

  const relsXml = await readText(zip, "word/_rels/document.xml.rels");
  if (relsXml) zip.file("word/_rels/document.xml.rels", withRels(relsXml, w.rels));

  const types = await readText(zip, "[Content_Types].xml");
  if (types) zip.file("[Content_Types].xml", types.split(DOTX_MAIN).join(DOC_MAIN)); // .dotx → .docx

  const core = await readText(zip, "docProps/core.xml");
  if (core) zip.file("docProps/core.xml", withCoreProps(core, doc.meta, now));
  await dropThumbnail(zip);

  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  return { bytes, warnings: w.warnings };
}

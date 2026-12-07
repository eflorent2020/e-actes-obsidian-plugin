import type { ActeDocument, Align, Block, Run } from "./model";

/**
 * DOM rendu par Obsidian (MarkdownRenderer.render) → représentation intermédiaire (model.ts).
 * Écrit contre une interface de nœud minimale (WalkNode) : les tests passent des arbres construits à la main,
 * sans jsdom. Voir DESIGN.md, « Export des actes ».
 *
 * Règles : liens internes du coffre → texte ; liens externes → hyperliens ; images ignorées (signalées) ;
 * `<center>`, `align="…"`, `style="text-align:…"` → alignement ; premier titre centré → style « Title ».
 * Les éléments d'interface d'Obsidian (indicateurs de repli, bouton copier…) sont ignorés.
 */

export interface WalkNode {
  /** 1 = élément, 3 = texte (comme le DOM). */
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<WalkNode>;
  getAttribute?(name: string): string | null;
}

type Marks = Omit<Run, "text" | "br">;

interface Ctx {
  align?: Align;
  ignored: string[];
}

const BLOCK_TAGS = new Set([
  "P", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "TABLE", "BLOCKQUOTE", "PRE", "HR",
  "DIV", "CENTER", "SECTION", "ARTICLE", "HEADER", "FOOTER", "DETAILS", "FIGURE", "LI",
]);

/** Éléments d'interface ajoutés par Obsidian au rendu, sans contenu d'acte. */
const UI_CLASSES = /\b(heading-collapse-indicator|list-collapse-indicator|collapse-indicator|copy-code-button|list-bullet|frontmatter|metadata-container|edit-block-button|markdown-embed-link|embed-title)\b/;

const INLINE_MARKS: Record<string, Marks> = {
  STRONG: { bold: true }, B: { bold: true },
  EM: { italic: true }, I: { italic: true },
  U: { underline: true }, INS: { underline: true },
  S: { strike: true }, DEL: { strike: true }, STRIKE: { strike: true },
  SUP: { superscript: true }, SUB: { subscript: true },
  CODE: { code: true }, KBD: { code: true },
};

const attr = (n: WalkNode, name: string): string | null => (n.getAttribute ? n.getAttribute(name) : null);
const tag = (n: WalkNode): string => n.nodeName.toUpperCase();
const children = (n: WalkNode): WalkNode[] => Array.prototype.slice.call(n.childNodes) as WalkNode[];

function isUiChrome(n: WalkNode): boolean {
  return n.nodeType === 1 && UI_CLASSES.test(attr(n, "class") ?? "");
}

function isBlock(n: WalkNode): boolean {
  return n.nodeType === 1 && BLOCK_TAGS.has(tag(n));
}

/** Alignement porté par l'élément lui-même (sinon celui du parent). (fonction pure, testée) */
export function alignOf(n: WalkNode, inherited?: Align): Align | undefined {
  if (tag(n) === "CENTER") return "center";
  const style = /text-align\s*:\s*(left|center|right|justify)/i.exec(attr(n, "style") ?? "");
  const value = (style?.[1] ?? attr(n, "align") ?? "").toLowerCase();
  return value === "left" || value === "center" || value === "right" || value === "justify" ? value : inherited;
}

function isPageBreak(n: WalkNode): boolean {
  return /page-break-(after|before)\s*:\s*always|break-(after|before)\s*:\s*page/i.test(attr(n, "style") ?? "");
}

// ---------------------------------------------------------------- texte (inline)

function externalHref(n: WalkNode): string | undefined {
  const href = attr(n, "href") ?? "";
  const internal = /\binternal-link\b/.test(attr(n, "class") ?? "");
  return !internal && /^(https?:|mailto:)/i.test(href) ? href : undefined;
}

function inlineElement(n: WalkNode, marks: Marks, ctx: Ctx, out: Run[]): void {
  const t = tag(n);
  if (t === "BR") {
    out.push({ text: "", br: true });
  } else if (t === "IMG") {
    ctx.ignored.push(`image ${attr(n, "alt") || attr(n, "src") || ""}`.trim());
  } else if (t === "INPUT") {
    if (attr(n, "type") === "checkbox") out.push({ ...marks, text: attr(n, "checked") !== null ? "☒ " : "☐ " });
  } else {
    const href = t === "A" ? externalHref(n) : undefined;
    const next: Marks = { ...marks, ...INLINE_MARKS[t], ...(href ? { href } : {}) };
    for (const c of children(n)) inlineNode(c, next, ctx, out);
  }
}

function inlineNode(n: WalkNode, marks: Marks, ctx: Ctx, out: Run[]): void {
  if (n.nodeType === 3) out.push({ ...marks, text: n.textContent ?? "" });
  else if (n.nodeType === 1 && !isUiChrome(n)) inlineElement(n, marks, ctx, out);
}

const sameMarks = (a: Run, b: Run): boolean =>
  !a.br && !b.br && a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.strike === b.strike &&
  a.superscript === b.superscript && a.subscript === b.subscript && a.code === b.code && a.href === b.href;

/**
 * Normalise les espaces comme un navigateur (blancs → une espace, insécables gardés), fusionne les runs de même
 * mise en forme, retire les blancs en début / fin de ligne et les runs vides. (fonction pure, testée)
 */
export function normalizeRuns(runs: Run[]): Run[] {
  const merged = mergeRuns(runs);
  merged.forEach((r, i) => trimRun(merged, i));
  const kept = merged.filter((r) => r.br || r.text.length > 0);
  while (kept.length && kept[kept.length - 1].br) kept.pop();
  return kept;
}

/** Blancs réduits à une espace (sauf code) ; runs consécutifs de même mise en forme fusionnés. */
function mergeRuns(runs: Run[]): Run[] {
  const merged: Run[] = [];
  for (const r of runs) {
    const text = r.br || r.code ? r.text : r.text.replace(/[ \t\r\n]+/g, " ");
    const last = merged[merged.length - 1];
    if (last && sameMarks(last, r)) last.text += text;
    else merged.push({ ...r, text });
  }
  return merged;
}

/** Espaces retirées en début / fin de ligne, et en double entre deux runs. */
function trimRun(runs: Run[], i: number): void {
  const r = runs[i];
  if (r.br || r.code) return;
  const prev = runs[i - 1];
  const next = runs[i + 1];
  const atStart = !prev || !!prev.br;
  if (atStart || / $/.test(prev.text)) r.text = r.text.replace(/^ +/, "");
  if (!next || next.br) r.text = r.text.replace(/ +$/, "");
}

/** Paragraphe « vide » : seulement des blancs ou des insécables (blanc voulu). */
function isBlankText(runs: Run[]): boolean {
  return runs.every((r) => r.br || r.text.replace(/[\s ]/g, "") === "");
}

function runsOf(nodes: WalkNode[], ctx: Ctx, marks: Marks = {}): Run[] {
  const out: Run[] = [];
  for (const n of nodes) inlineNode(n, marks, ctx, out);
  return normalizeRuns(out);
}

// ---------------------------------------------------------------- blocs

function headingBlock(n: WalkNode, ctx: Ctx, align?: Align): Block {
  const level = Number(tag(n).slice(1)) as 1 | 2 | 3 | 4 | 5 | 6;
  return { kind: "heading", level, runs: runsOf(children(n), ctx), ...(align ? { align } : {}) };
}

function paragraphBlock(nodes: WalkNode[], ctx: Ctx, align?: Align): Block {
  const runs = runsOf(nodes, ctx);
  return { kind: "paragraph", runs: isBlankText(runs) ? [] : runs, ...(align ? { align } : {}) };
}

function listBlock(n: WalkNode, ctx: Ctx): Block {
  const ordered = tag(n) === "OL";
  const start = Number(attr(n, "start") ?? "1");
  const items = children(n)
    .filter((c) => c.nodeType === 1 && tag(c) === "LI")
    .map((li) => blocksOf(children(li), { ...ctx, align: undefined }));
  return { kind: "list", ordered, ...(ordered && start > 1 ? { start } : {}), items };
}

function rowsOf(n: WalkNode): WalkNode[] {
  const rows: WalkNode[] = [];
  for (const c of children(n)) {
    if (c.nodeType !== 1) continue;
    if (tag(c) === "TR") rows.push(c);
    else if (/^(THEAD|TBODY|TFOOT)$/.test(tag(c))) rows.push(...rowsOf(c));
  }
  return rows;
}

function tableBlock(n: WalkNode, ctx: Ctx): Block {
  const rows = rowsOf(n).map((tr) => {
    const cells = children(tr).filter((c) => c.nodeType === 1 && /^(TH|TD)$/.test(tag(c)));
    return { head: cells.length > 0 && cells.every((c) => tag(c) === "TH"), cells: cells.map((c) => runsOf(children(c), ctx)) };
  });
  const hasHeader = rows.length > 0 && rows[0].head;
  return { kind: "table", header: hasHeader ? rows[0].cells : [], rows: rows.slice(hasHeader ? 1 : 0).map((r) => r.cells) };
}

function preBlocks(n: WalkNode): Block[] {
  const lines = (n.textContent ?? "").replace(/\n$/, "").split("\n");
  return lines.map((l) => ({ kind: "paragraph", runs: l ? [{ text: l, code: true }] : [] }));
}

/** Un élément de bloc → zéro, un ou plusieurs blocs. */
function blockElement(n: WalkNode, ctx: Ctx, out: Block[]): void {
  const t = tag(n);
  const align = alignOf(n, ctx.align);
  if (/^H[1-6]$/.test(t)) out.push(headingBlock(n, ctx, align));
  else if (t === "P") out.push(paragraphBlock(children(n), ctx, align));
  else if (t === "UL" || t === "OL") out.push(listBlock(n, ctx));
  else if (t === "TABLE") out.push(tableBlock(n, ctx));
  else if (t === "BLOCKQUOTE") out.push({ kind: "quote", blocks: blocksOf(children(n), { ...ctx, align }) });
  else if (t === "PRE") out.push(...preBlocks(n));
  else if (t === "HR") out.push({ kind: "rule" });
  else if (isPageBreak(n)) out.push({ kind: "pagebreak" });
  else out.push(...blocksOf(children(n), { ...ctx, align })); // conteneurs (div, center, section, li…)
}

/** Suite de nœuds → blocs ; le texte et les éléments en ligne consécutifs forment un paragraphe. */
function blocksOf(nodes: WalkNode[], ctx: Ctx): Block[] {
  const out: Block[] = [];
  let inline: WalkNode[] = [];
  const flush = () => {
    const runs = runsOf(inline, ctx);
    if (!isBlankText(runs)) out.push({ kind: "paragraph", runs, ...(ctx.align ? { align: ctx.align } : {}) });
    inline = [];
  };
  for (const n of nodes) {
    if (isUiChrome(n) || (n.nodeType !== 1 && n.nodeType !== 3)) continue;
    if (isBlock(n)) {
      flush();
      blockElement(n, ctx, out);
    } else {
      inline.push(n);
    }
  }
  flush();
  return out;
}

/** Le premier titre centré de l'acte devient le titre du document (style « Title » du modèle). (fonction pure, testée) */
export function promoteTitle(blocks: Block[]): Block[] {
  const i = blocks.findIndex((b) => b.kind === "heading" && b.align === "center");
  if (i < 0) return blocks;
  const h = blocks[i] as Extract<Block, { kind: "heading" }>;
  const out = blocks.slice();
  out[i] = { kind: "title", runs: h.runs, align: "center" };
  return out;
}

/** Blocs vides en tête et en fin de document retirés. */
function trimBlankEdges(blocks: Block[]): Block[] {
  const blank = (b: Block) => b.kind === "paragraph" && b.runs.length === 0;
  let a = 0;
  let z = blocks.length;
  while (a < z && blank(blocks[a])) a++;
  while (z > a && blank(blocks[z - 1])) z--;
  return blocks.slice(a, z);
}

/** Racine du rendu → document. (fonction pure, testée) */
export function walkActe(root: WalkNode, meta: ActeDocument["meta"]): ActeDocument {
  const ctx: Ctx = { ignored: [] };
  const blocks = promoteTitle(trimBlankEdges(blocksOf(children(root), ctx)));
  return { meta, blocks, ignored: ctx.ignored };
}

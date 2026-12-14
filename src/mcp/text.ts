/**
 * Mise en forme du texte renvoyé à l'assistant par le serveur MCP (src/mcp/index.ts) : HTML retiré, découpage des
 * textes longs en tranches. Fonctions pures, testées.
 */

/** Taille maximale d'une tranche de texte renvoyée en une fois (caractères). */
export const MAX_CHUNK = 20000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ecirc: "ê", ocirc: "ô", ucirc: "û", icirc: "î", acirc: "â", oelig: "œ", rsquo: "’", lsquo: "‘", hellip: "…", ndash: "–", mdash: "—", deg: "°" };

/** Texte brut à partir d'un fragment HTML (balises retirées, entités décodées, blancs normalisés). */
export function stripHtml(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|li|tr|h[1-6]|blockquote)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Extrait de recherche : surlignage (<em>, <mark>) rendu en **gras**, le reste du HTML retiré. */
export function highlight(html: string): string {
  return stripHtml(html.replace(/<\s*(em|mark)\s*>/gi, "**").replace(/<\/\s*(em|mark)\s*>/gi, "**"));
}

/**
 * Tranche d'un texte long à partir de `start` (caractères). Coupe de préférence à une fin de ligne et indique
 * comment demander la suite (paramètre `debut`).
 */
export function chunk(text: string, start = 0, max = MAX_CHUNK): string {
  const from = Math.max(0, Math.min(Math.floor(start) || 0, text.length));
  if (from === 0 && text.length <= max) return text;
  let to = Math.min(text.length, from + max);
  if (to < text.length) {
    const nl = text.lastIndexOf("\n", to);
    if (nl > from + max / 2) to = nl + 1;
  }
  const head = from > 0 ? `[… suite, caractères ${from} à ${to} sur ${text.length}]\n` : "";
  const tail = to < text.length ? `\n[… texte tronqué : ${text.length - to} caractères restants. Pour la suite, rappeler l'outil avec debut=${to}.]` : "";
  return head + text.slice(from, to) + tail;
}

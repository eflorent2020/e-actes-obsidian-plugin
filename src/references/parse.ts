import { CHAMBRES, CODES, COURS_APPEL, MOIS } from "./codes";

/**
 * Repérage des références juridiques citées dans un texte (conclusions, assignation, note) : articles de codes et
 * décisions (Cour de cassation, cours d'appel, Conseil d'État). Fait LOCALEMENT : seules les références repérées
 * partent ensuite vers PISTE (src/references/verify.ts), jamais le texte (secret professionnel).
 *
 * Formats reconnus (exemples dans test/references.test.ts) :
 *  - articles : « art. 1240 C. civ. », « article L. 1132-1 du code du travail », « articles 1103 et 1104 du code
 *    civil », « art. 700 CPC », « C. civ., art. 1240 », alinéas et « et suivants » ignorés ;
 *  - Cour de cassation : numéro de pourvoi « n° 18-19.080 » (chambre et date lues autour : « Cass. 2e civ., 23 janv.
 *    2020 », « Civ. 1re, 12/05/2021 », « Soc. », « Com. », « Crim. », « Ass. plén. », « Ch. mixte »), ECLI ;
 *  - cours d'appel : « CA Lyon, 12 janv. 2023, n° 21/01234 » (la cour est nécessaire) ;
 *  - Conseil d'État : « CE, 10 févr. 2020, n° 423456 ».
 * Le texte est « replié » (minuscules, sans accents, même longueur) pour la recherche ; les extraits affichés
 * viennent du texte d'origine. Fonctions pures, testées.
 */

export interface ArticleRef {
  kind: "article";
  /** Extrait cité (texte d'origine). */
  raw: string;
  /** Numéro au format Légifrance : « 1240 », « L1132-1 », « R4624-42 ». */
  num: string;
  /** Nom officiel du code, ou null si le texte n'est pas identifié (loi, décret, code inconnu). */
  code: string | null;
  /** Nombre de citations dans le texte. */
  count: number;
}

export interface DecisionRef {
  kind: "decision";
  raw: string;
  court: "cc" | "ca" | "ce";
  /** Pourvoi « NN-NN.NNN », RG « NN/NNNNN » ou numéro du Conseil d'État. */
  number?: string;
  ecli?: string;
  /** Chambre de la Cour de cassation (code Judilibre : civ1, soc…). */
  chamber?: string;
  /** Date citée, AAAA-MM-JJ. */
  date?: string;
  /** Cour d'appel (code Judilibre : ca_lyon…). */
  location?: string;
  count: number;
}

export type Reference = ArticleRef | DecisionRef;

// ------------------------------------------------------------------ texte replié

const FOLD: Record<string, string> = { à: "a", â: "a", ä: "a", é: "e", è: "e", ê: "e", ë: "e", î: "i", ï: "i", ô: "o", ö: "o", ù: "u", û: "u", ü: "u", ç: "c", œ: "o", æ: "a", "’": "'", " ": " ", " ": " " };

/** Minuscules, sans accents, apostrophes et espaces normalisées ; MÊME LONGUEUR que le texte (positions communes). */
export function fold(text: string): string {
  let out = "";
  for (const ch of text) {
    const lower = ch.toLowerCase();
    const f = FOLD[lower] ?? lower;
    out += f.length === ch.length ? f : ch.length === 1 ? f[0] : f.padEnd(ch.length, " ");
  }
  return out;
}

/** Motif d'un nom ou d'une abréviation (points facultatifs, espaces souples, pas collé à une lettre). */
function aliasPattern(alias: string): string {
  const body = fold(alias)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\\\./g, "\\.?")
    .replace(/ /g, "\\s*");
  return `(?<![a-z])${body}(?![a-z])`;
}

/** Codes : [motif, nom officiel], les plus longs d'abord (« code de procédure civile » avant « code civil »). */
const CODE_PATTERNS: [RegExp, RegExp, string][] = Object.entries(CODES)
  .flatMap(([name, aliases]) => aliases.map((a) => [a, name] as const))
  .sort((a, b) => b[0].length - a[0].length)
  .map(([a, name]) => [new RegExp(`^${aliasPattern(a)}`), new RegExp(`${aliasPattern(a)}\\s*,?\\s*$`), name]);

// ------------------------------------------------------------------ articles

const NUM = String.raw`(?:(?:l\.?\s?o|[lrda])\.?\s?\*?\s?)?\d+(?:-\d+)*(?:\s?(?:bis|ter|quater|quinquies|sexies))?`;
const ARTICLE = new RegExp(String.raw`(?<![a-z])(?:articles?|art\.|art(?=\s+(?:[lrda]\.?\s?)?\d))\s*(${NUM}(?:\s*(?:,|et|ou|a)\s*${NUM})*)`, "g");
const ONE_NUM = new RegExp(NUM, "g");
/** Ce qui peut séparer les numéros du code : alinéas, « 1° », « I », « et suivants », « du », « de la »… */
const FILLER = /^(?:\s*,?\s*(?:al(?:inea)?s?\.?\s*\d+(?:\s*(?:,|et)\s*\d+)*|\d+\s*°|\(?[ivx]+\)?(?=[\s,])|et\s+s(?:ui)?v(?:ants?|\.)?|s\.))*\s*,?\s*(?:du|de\s+la|de\s+l'|des|de)?\s*/;

/** « l. 1132-1 » → « L1132-1 » (format des numéros d'article de Légifrance). */
export function articleNum(folded: string): string {
  return folded.replace(/[\s.*]/g, "").replace(/^(lo|[lrda])(?=\d)/, (p) => p.toUpperCase());
}

/** Code cité juste après les numéros, sinon juste avant « art. » (« C. civ., art. 1240 »). */
function codeAround(f: string, start: number, end: number): string | null {
  const after = f.slice(end, end + 120);
  const rest = after.slice((FILLER.exec(after)?.[0] ?? "").length);
  for (const [head] of CODE_PATTERNS) if (head.test(rest)) return CODE_PATTERNS.find((c) => c[0] === head)![2];
  const before = f.slice(Math.max(0, start - 60), start);
  for (const [, tail, name] of CODE_PATTERNS) if (tail.test(before)) return name;
  return null;
}

function articles(text: string, f: string): ArticleRef[] {
  const out: ArticleRef[] = [];
  for (const m of f.matchAll(ARTICLE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const code = codeAround(f, start, end);
    const raw = text.slice(start, end).trim();
    for (const n of m[1].matchAll(ONE_NUM)) out.push({ kind: "article", raw, num: articleNum(n[0]), code, count: 1 });
  }
  return out;
}

// ------------------------------------------------------------------ décisions

const POURVOI = /(?<![\d/.-])(\d{2})-(\d{2})\.?(\d{3})(?![\d.]\d|\/)/g;
const ECLI = /ecli:fr:([a-z]+):(\d{4}):[a-z0-9.]+/g;
const RG = /(?<![\d/])(\d{2})\/(\d{4,5})(?![\d/])/g;
const CE = /(?<![a-z])(?:ce|cons\.\s*etat|conseil d'etat)(?![a-z])[^;\n()]{0,100}?n°\s*(\d{5,6})(?!\d)/g;
const DATE_TEXT = /(?<!\d)(\d{1,2})(?:er)?\s+(janv(?:ier)?|fevr(?:ier)?|mars|avr(?:il)?|mai|juin|juil(?:let)?|aout|sept(?:embre)?|oct(?:obre)?|nov(?:embre)?|dec(?:embre)?)\.?\s+(\d{4})/;
const DATE_NUM = /(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/;
const COURT_START = /(?<![a-z])(?:cass|cour de cassation|civ|com|soc|crim|ass|ch|ca|cour d'appel|ce|cons|conseil d'etat)(?![a-z])/;
const BOUNDARY = /[;\n()[\]«»]/g;

/** Début de la citation qui contient la position `at` : dernière ponctuation forte, au plus 160 caractères avant. */
function segmentStart(f: string, at: number, floor: number): number {
  const base = Math.max(floor, at - 160);
  let s = base;
  for (const m of f.slice(base, at).matchAll(BOUNDARY)) s = base + (m.index ?? 0) + 1;
  return s;
}

const pad = (n: string) => n.padStart(2, "0");

/** Date citée dans un extrait replié, AAAA-MM-JJ. (fonction pure, testée) */
export function citedDate(seg: string): string | undefined {
  const t = DATE_TEXT.exec(seg);
  if (t) return `${t[3]}-${MOIS[t[2]]}-${pad(t[1])}`;
  const n = DATE_NUM.exec(seg);
  return n ? `${n[3]}-${pad(n[2])}-${pad(n[1])}` : undefined;
}

const chamberOf = (seg: string) => CHAMBRES.find(([, re]) => re.test(seg))?.[0];

/** Cour d'appel nommée dans l'extrait (« CA Lyon », « cour d'appel de Lyon »). */
function locationOf(seg: string): string | undefined {
  const m = /(?<![a-z])(?:ca|cour d'appel(?:\s+de|\s+d'))\s*([a-z' -]{3,40})/.exec(seg);
  if (!m) return undefined;
  const city = m[1];
  return Object.entries(COURS_APPEL).find(([, names]) => names.some((n) => city.startsWith(n)))?.[0];
}

interface Anchor {
  at: number;
  end: number;
  type: "pourvoi" | "ecli" | "rg" | "ce";
  value: string;
}

function anchors(text: string, f: string): Anchor[] {
  const out: Anchor[] = [];
  for (const m of f.matchAll(POURVOI)) out.push({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, type: "pourvoi", value: `${m[1]}-${m[2]}.${m[3]}` });
  for (const m of f.matchAll(ECLI)) out.push({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, type: "ecli", value: text.slice(m.index, (m.index ?? 0) + m[0].length).toUpperCase() });
  for (const m of f.matchAll(RG)) out.push({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, type: "rg", value: `${m[1]}/${m[2]}` });
  for (const m of f.matchAll(CE)) {
    const end = (m.index ?? 0) + m[0].length;
    out.push({ at: end - m[1].length, end, type: "ce", value: m[1] });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Décision d'une ancre, d'après l'extrait qui la précède ; null si l'ancre n'est pas une citation (RG sans cour). */
function decisionOf(text: string, f: string, a: Anchor, segStart: number): DecisionRef | null {
  const seg = f.slice(segStart, a.end);
  const court0 = COURT_START.exec(seg);
  const raw = text.slice(court0 ? segStart + (court0.index ?? 0) : a.at, a.end).trim();
  const date = citedDate(seg);
  if (a.type === "pourvoi") return { kind: "decision", raw, court: "cc", number: a.value, chamber: chamberOf(seg), date, count: 1 };
  if (a.type === "ce") return { kind: "decision", raw, court: "ce", number: a.value, date, count: 1 };
  if (a.type === "ecli") {
    const court = /^ECLI:FR:CCASS:/.test(a.value) ? "cc" : /^ECLI:FR:CA/.test(a.value) ? "ca" : "ce";
    return { kind: "decision", raw, court, ecli: a.value, chamber: court === "cc" ? chamberOf(seg) : undefined, date, count: 1 };
  }
  const location = locationOf(seg);
  return location ? { kind: "decision", raw, court: "ca", number: a.value, location, date, count: 1 } : null;
}

function decisions(text: string, f: string): DecisionRef[] {
  const out: DecisionRef[] = [];
  let floor = 0;
  let last: { ref: DecisionRef; seg: number } | null = null;
  for (const a of anchors(text, f)) {
    const seg = segmentStart(f, a.at, floor);
    // ECLI d'une décision déjà citée par son numéro, dans la même citation : rattaché, pas une nouvelle référence
    if (a.type === "ecli" && last && last.seg === segmentStart(f, a.at, 0) && !last.ref.ecli && last.ref.court === "cc") {
      last.ref.ecli = a.value;
      last.ref.raw = text.slice(text.indexOf(last.ref.raw), a.end).trim();
      floor = a.end;
      continue;
    }
    const ref = decisionOf(text, f, a, seg);
    if (!ref) continue;
    out.push(ref);
    last = { ref, seg: segmentStart(f, a.at, 0) };
    floor = a.end;
  }
  return out;
}

// ------------------------------------------------------------------ ensemble

const keyOf = (r: Reference) => (r.kind === "article" ? `a|${r.code}|${r.num}` : `d|${r.court}|${r.number ?? ""}|${r.ecli ?? ""}|${r.location ?? ""}`);

/** Références citées dans un texte, sans doublon (compteur `count`), dans l'ordre d'apparition. (fonction pure, testée) */
export function extractReferences(text: string): Reference[] {
  const f = fold(text);
  const all: Reference[] = [...articles(text, f), ...decisions(text, f)];
  const byKey = new Map<string, Reference>();
  for (const r of all) {
    const k = keyOf(r);
    const prev = byKey.get(k);
    if (!prev) byKey.set(k, r);
    else {
      prev.count++;
      // une citation plus complète (chambre, date) l'emporte pour la comparaison
      if (prev.kind === "decision" && r.kind === "decision") {
        prev.chamber ??= r.chamber;
        prev.date ??= r.date;
      }
    }
  }
  return [...byKey.values()];
}

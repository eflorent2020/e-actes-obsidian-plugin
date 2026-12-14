import { Params, clampInt } from "./args";
import type { PisteClient } from "./piste";
import { chunk, highlight, stripHtml } from "./text";

/**
 * API Judilibre (Cour de cassation) via PISTE : décisions de la Cour de cassation, des cours d'appel, des tribunaux
 * judiciaires et de commerce. Paramètres des outils, requêtes, mise en forme. Documentation : https://piste.gouv.fr
 * (API « JUDILIBRE », v1.0).
 */

export const JUDILIBRE_PATH = "/cassation/judilibre/v1.0";
const API = "Judilibre";

export const JURIDICTIONS = ["cc", "ca", "tj", "tcom"] as const;
export const OPERATEURS = ["and", "or", "exact"] as const;
export const TRIS = ["scorepub", "score", "date"] as const;
export const ORDRES = ["desc", "asc"] as const;
/** Zones de la décision interrogeables (taxonomie « field ») ; visa = textes appliqués. */
export const ZONES = ["text", "visa", "summary", "themes", "motivations", "moyens", "dispositif", "expose", "introduction", "annexes"] as const;
export const TAXONOMIES = ["chamber", "type", "solution", "publication", "formation", "location", "jurisdiction", "theme", "field", "zones"] as const;

/** Abréviation des juridictions (codes de la recherche). */
const JURIDICTION_ABREGE: Record<string, string> = { cc: "Cass.", ca: "CA", tj: "TJ", tcom: "T. com." };
/** Abréviation usuelle des chambres de la Cour de cassation (codes Judilibre). */
export const CHAMBRE_ABREGE: Record<string, string> = { civ1: "1re civ.", civ2: "2e civ.", civ3: "3e civ.", comm: "com.", soc: "soc.", cr: "crim.", mi: "ch. mixte", pl: "ass. plén." };

// ------------------------------------------------------------------ paramètres des outils (schéma + contrôles)

export const SEARCH_PARAMS: Params = {
  recherche: { type: "string", required: true, description: "Mots recherchés, ou numéro de pourvoi (ex. « 13-11.789 »)." },
  juridiction: { type: "array", enum: JURIDICTIONS, description: "cc : Cour de cassation (défaut) ; ca : cours d'appel ; tj : tribunaux judiciaires ; tcom : tribunaux de commerce." },
  chambre: { type: "array", description: "Chambres de la Cour de cassation : civ1, civ2, civ3, comm, soc, cr, mi (mixte), pl (plénière)… (judilibre_taxonomie id=chamber)." },
  type: { type: "array", description: "Type de décision : arret, qpc, avis, ordonnance, saisie…" },
  publication: { type: "array", description: "Niveau de publication : b (Bulletin), r (Rapport), l (Lettre de chambre), c (communiqué), n (non publié)." },
  solution: { type: "array", description: "cassation, rejet, annulation, irrecevabilite, qpc, avis, non-lieu…" },
  date_debut: { type: "string", date: true },
  date_fin: { type: "string", date: true },
  operateur: { type: "string", enum: OPERATEURS, description: "and (défaut) : tous les mots ; or : un des mots ; exact : expression exacte." },
  zone: { type: "array", enum: ZONES, description: "Zones interrogées (défaut : tout le texte). visa : textes appliqués ; summary : sommaire ; motivations ; moyens ; dispositif." },
  tri: { type: "string", enum: TRIS, description: "scorepub (défaut) : pertinence pondérée par la publication ; score ; date." },
  ordre: { type: "string", enum: ORDRES },
  page: { type: "integer", minimum: 0, description: "Page (à partir de 0)." },
  taille: { type: "integer", minimum: 1, maximum: 50, description: "Résultats par page (défaut 10)." },
};

export interface JudilibreSearch {
  recherche: string;
  juridiction?: (typeof JURIDICTIONS)[number][];
  chambre?: string[];
  type?: string[];
  publication?: string[];
  solution?: string[];
  date_debut?: string;
  date_fin?: string;
  operateur?: (typeof OPERATEURS)[number];
  zone?: (typeof ZONES)[number][];
  tri?: (typeof TRIS)[number];
  ordre?: (typeof ORDRES)[number];
  page?: number;
  taille?: number;
}

export const DECISION_PARAMS: Params = {
  id: { type: "string", required: true, description: "Identifiant Judilibre, ex. 6079c56a9ba5988459c57490." },
  debut: { type: "integer", minimum: 0, description: "Position de début (caractères) pour lire la suite." },
};

export const TAXONOMY_PARAMS: Params = {
  id: { type: "string", required: true, enum: TAXONOMIES, description: "Nom de la taxonomie." },
  contexte: { type: "string", enum: JURIDICTIONS, description: "Juridiction pour laquelle lister les valeurs (défaut cc)." },
};

// ------------------------------------------------------------------ réponses de l'API (champs lus seulement)

/** Décision (résultat de recherche ou /decision) ; dans /decision, juridiction et chambre sont des libellés. */
export interface Decision {
  id?: string;
  jurisdiction?: string;
  chamber?: string;
  location?: string;
  number?: string;
  /** Tous les numéros (pourvois joints, RG). */
  numbers?: string[];
  ecli?: string;
  decision_date?: string;
  type?: string;
  solution?: string;
  formation?: string;
  publication?: string[];
  summary?: string;
  themes?: string[];
  visa?: ({ title?: string } | string)[];
  text?: string;
  highlights?: { text?: string[] };
}
export interface SearchResponse {
  total?: number;
  page?: number;
  next_page?: string | null;
  results?: Decision[];
}
export interface TaxonomyResponse {
  result?: Record<string, unknown> | unknown[];
}

// ------------------------------------------------------------------ requêtes

/** Paramètres de GET /search (déjà contrôlés par parseArgs). (fonction pure, testée) */
export function searchQuery(p: JudilibreSearch): Record<string, unknown> {
  return {
    query: p.recherche,
    jurisdiction: p.juridiction?.length ? p.juridiction : ["cc"],
    chamber: p.chambre,
    type: p.type,
    publication: p.publication,
    solution: p.solution,
    date_start: p.date_debut,
    date_end: p.date_fin,
    field: p.zone,
    operator: p.operateur ?? "and",
    sort: p.tri ?? "scorepub",
    order: p.ordre ?? "desc",
    page: clampInt(p.page, 0, 10000, 0),
    page_size: clampInt(p.taille, 1, 50, 10),
  };
}

/**
 * Expression d'un article telle qu'écrite dans les décisions : « L. 452-1 du code de la sécurité sociale »,
 * « 1240 du code civil ». (fonction pure, testée)
 */
export function articlePhrase(num: string, code: string): string {
  const n = num.trim().replace(/^(LO|[LRDA])\.?\s*(?=\d)/i, (p) => `${p.replace(/[.\s]/g, "").toUpperCase()}. `);
  return `${n} du ${code.trim().replace(/^Code/i, "code")}`;
}

// ------------------------------------------------------------------ mise en forme

/** Siège d'une juridiction à partir de son code Judilibre : « ca_aix_provence » → « Aix-Provence ». (fonction pure, testée) */
export function siege(location: string): string {
  if (/^tj[0-9a-z]+$/i.test(location)) return ""; // tribunaux judiciaires : code sans nom (« tj69123 »)
  return location
    .replace(/^(ca|tj|tcom)_/, "")
    .split("_")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join("-");
}

/**
 * Référence courte : « Cass. soc., 2014-10-08, n° 13-11.789 » (codes de la recherche), ou « Cour de cassation,
 * Chambre sociale, 2014-10-08, n° 13-11.789 » (libellés résolus de /decision). (fonction pure, testée)
 */
export function reference(d: Decision): string {
  const abrege = d.jurisdiction ? JURIDICTION_ABREGE[d.jurisdiction] : undefined;
  const parts = abrege
    ? [[abrege, d.jurisdiction === "cc" && d.chamber ? CHAMBRE_ABREGE[d.chamber] ?? d.chamber : "", d.location ? siege(d.location) : ""].filter(Boolean).join(" ")]
    : [d.jurisdiction, /\s/.test(d.chamber ?? "") ? d.chamber : "", d.location];
  return [...parts, d.decision_date, d.number ? `n° ${d.number}` : ""].filter(Boolean).join(", ");
}

/** Ligne « type · solution · formation · publication : … ». */
function infoLine(d: Decision, withFormation: boolean): string {
  const publication = d.publication?.length ? `publication : ${d.publication.join(", ")}` : "";
  return [d.type, d.solution, withFormation ? d.formation : "", publication].filter(Boolean).join(" · ");
}

const idLine = (d: Decision) => `id : ${d.id ?? ""}${d.ecli ? ` · ${d.ecli}` : ""}`;

/** Un résultat de recherche : référence, identifiant, sommaire, 3 extraits surlignés. (fonction pure, testée) */
export function formatResult(d: Decision, index: number): string[] {
  const out = [`\n${index}. ${reference(d)}`, `   ${idLine(d)}`];
  const info = infoLine(d, false);
  if (info) out.push(`   ${info}`);
  if (d.summary) out.push(`   Sommaire : ${stripHtml(d.summary).slice(0, 800)}`);
  const hl = d.highlights?.text ?? [];
  if (hl.length) out.push(`   Extraits : ${hl.slice(0, 3).map(highlight).join(" … ")}`);
  return out;
}

/** Résultats de /search en texte lisible. (fonction pure, testée) */
export function formatSearch(r: SearchResponse): string {
  const results = r.results ?? [];
  const out = [`${r.total ?? results.length} décision(s) Judilibre${results.length ? ` (page ${r.page ?? 0})` : ""}.`];
  results.forEach((d, i) => out.push(...formatResult(d, i + 1)));
  if (r.next_page) out.push(`\nPage suivante : page=${(r.page ?? 0) + 1}.`);
  return out.join("\n");
}

/** Décision complète (/decision) en texte lisible. (fonction pure, testée) */
export function formatDecision(d: Decision): string {
  const out = [reference(d), idLine(d)];
  const info = infoLine(d, true);
  if (info) out.push(info);
  if (d.summary) out.push(`\nSommaire : ${stripHtml(d.summary)}`);
  if (d.themes?.length) out.push(`Thèmes : ${d.themes.map(stripHtml).join(" ; ")}`);
  // le visa contient des liens HTML vers Légifrance (réponse réelle : test/fixtures/piste/judilibre-decision.json)
  const visa = (d.visa ?? []).map((v) => stripHtml(typeof v === "string" ? v : v.title ?? "")).filter(Boolean);
  if (visa.length) out.push(`Visa : ${visa.join(" ; ")}`);
  out.push("", stripHtml(d.text ?? "") || "(texte non disponible)");
  return out.join("\n");
}

/** Taxonomie en liste « clé : libellé ». (fonction pure, testée) */
export function formatTaxonomy(id: string, r: TaxonomyResponse | null): string {
  const res = r?.result ?? r;
  if (res && typeof res === "object" && !Array.isArray(res))
    return `Taxonomie « ${id} » :\n${Object.entries(res).map(([k, v]) => `- ${k} : ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n")}`;
  return `Taxonomie « ${id} » :\n${JSON.stringify(res, null, 1)}`;
}

// ------------------------------------------------------------------ appels

export async function rechercher(client: PisteClient, p: JudilibreSearch): Promise<string> {
  const r = (await client.call(API, "GET", `${JUDILIBRE_PATH}/search`, { query: searchQuery(p) })) as SearchResponse | null;
  return formatSearch(r ?? {});
}

export async function decision(client: PisteClient, p: { id: string; debut?: number }): Promise<string> {
  if (!/^[0-9a-f]{24}$/i.test(p.id)) throw new Error(`Identifiant Judilibre invalide : « ${p.id} » (24 caractères hexadécimaux, champ « id » des résultats de recherche).`);
  const r = (await client.call(API, "GET", `${JUDILIBRE_PATH}/decision`, { query: { id: p.id, resolve_references: true } })) as Decision | null;
  return chunk(formatDecision(r ?? {}), p.debut ?? 0);
}

/** Décisions rendues au visa d'un article (zone « textes appliqués », expression exacte), les plus récentes d'abord. */
export async function citantArticle(client: PisteClient, p: { article: string; code: string; chambre?: string[]; publication?: string[]; date_debut?: string; page?: number; taille?: number }): Promise<string> {
  const phrase = articlePhrase(p.article, p.code);
  const query = searchQuery({ recherche: phrase, zone: ["visa"], operateur: "exact", tri: "date", ordre: "desc", chambre: p.chambre, publication: p.publication, date_debut: p.date_debut, page: p.page, taille: p.taille });
  const r = (await client.call(API, "GET", `${JUDILIBRE_PATH}/search`, { query })) as SearchResponse | null;
  return `Décisions de la Cour de cassation rendues au visa de « ${phrase} » (les plus récentes d'abord).\n${formatSearch(r ?? {})}`;
}

/**
 * Jurisprudence sur une question de droit : les décisions publiées les plus pertinentes, puis les plus récentes
 * (pour repérer une évolution ou un revirement). Deux appels ; doublons retirés.
 */
export async function surQuestion(client: PisteClient, p: { question: string; chambre?: string[]; date_debut?: string; taille?: number }): Promise<string> {
  const taille = clampInt(p.taille, 1, 20, 5);
  const base = { recherche: p.question, chambre: p.chambre, date_debut: p.date_debut, taille };
  const pertinentes = ((await client.call(API, "GET", `${JUDILIBRE_PATH}/search`, { query: searchQuery({ ...base, publication: ["b"], tri: "scorepub" }) })) ?? {}) as SearchResponse;
  const recentes = ((await client.call(API, "GET", `${JUDILIBRE_PATH}/search`, { query: searchQuery({ ...base, tri: "date", ordre: "desc" }) })) ?? {}) as SearchResponse;
  const seen = new Set((pertinentes.results ?? []).map((d) => d.id));
  const nouvelles = (recentes.results ?? []).filter((d) => !seen.has(d.id));
  const block = (title: string, list: Decision[]) => [`## ${title}`, ...(list.length ? list.flatMap((d, i) => formatResult(d, i + 1)) : ["(aucune)"])].join("\n");
  return [
    `Jurisprudence de la Cour de cassation sur : « ${p.question} ».`,
    block(`Décisions publiées au Bulletin les plus pertinentes (${pertinentes.total ?? 0} au total)`, pertinentes.results ?? []),
    block("Décisions les plus récentes (publiées ou non), hors doublons", nouvelles),
    "Lire une décision : judilibre_decision. Vérifier qu'une solution ancienne n'a pas été abandonnée : comparer avec les plus récentes.",
  ].join("\n\n");
}

/** Tribunaux judiciaires connus de Judilibre : code (« tj69123 ») → libellé (« Tribunal judiciaire de Lyon »). */
export async function tribunauxJudiciaires(client: PisteClient): Promise<Record<string, unknown>> {
  const r = (await client.call(API, "GET", `${JUDILIBRE_PATH}/taxonomy`, { query: { id: "location", context_value: "tj" } })) as TaxonomyResponse | null;
  const res = r?.result;
  return res && typeof res === "object" && !Array.isArray(res) ? res : {};
}

/**
 * Jurisprudence des juridictions d'une ville (cour d'appel et / ou tribunal judiciaire, codes Judilibre) sur une
 * question de droit : un appel par juridiction, les plus pertinentes d'abord.
 */
export async function locale(client: PisteClient, p: { question: string; ville: string; ca?: string | null; tj?: string | null; date_debut?: string; taille?: number }): Promise<string> {
  const taille = clampInt(p.taille, 1, 20, 5);
  const blocks: string[] = [];
  for (const [juridiction, location, label] of [
    ["ca", p.ca, "Cour d'appel de"],
    ["tj", p.tj, "Tribunal judiciaire de"],
  ] as const) {
    if (!location) continue;
    const query = { ...searchQuery({ recherche: p.question, juridiction: [juridiction], tri: "score", date_debut: p.date_debut, taille }), location };
    const r = ((await client.call(API, "GET", `${JUDILIBRE_PATH}/search`, { query })) ?? {}) as SearchResponse;
    const list = r.results ?? [];
    const ville = p.ville.replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
    blocks.push([`## ${label} ${ville} (${r.total ?? list.length} décision(s))`, ...(list.length ? list.flatMap((d, i) => formatResult(d, i + 1)) : ["(aucune)"])].join("\n"));
  }
  if (!blocks.length) return `Aucune cour d'appel ni aucun tribunal judiciaire de Judilibre ne correspond à « ${p.ville} » : préciser la ville (propriété « ville » de la fiche de juridiction).`;
  return [
    `Jurisprudence locale (${p.ville}) sur : « ${p.question} ». La couverture des cours d'appel et des tribunaux judiciaires dans Judilibre est partielle : l'absence de résultat ne prouve rien.`,
    ...blocks,
    "Lire une décision : judilibre_decision.",
  ].join("\n\n");
}

/** Taxonomie : valeurs possibles d'un filtre (chamber, type, solution, publication, location, theme…). */
export async function taxonomie(client: PisteClient, p: { id: string; contexte?: string }): Promise<string> {
  const r = (await client.call(API, "GET", `${JUDILIBRE_PATH}/taxonomy`, { query: { id: p.id, context_value: p.contexte } })) as TaxonomyResponse | null;
  return formatTaxonomy(p.id, r);
}

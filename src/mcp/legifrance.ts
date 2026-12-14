import { Params, clampInt } from "./args";
import type { PisteClient } from "./piste";
import { chunk, highlight, stripHtml } from "./text";

/**
 * API Légifrance (DILA) via PISTE : paramètres des outils, requêtes et mise en forme des réponses pour l'assistant.
 * Documentation : https://piste.gouv.fr (API « Légifrance », lf-engine-app). Inspiré de
 * github.com/jmtanguy/droit-francais-mcp (MIT).
 */

export const LEGIFRANCE_PATH = "/dila/legifrance/lf-engine-app";
const API = "Légifrance";

/** Fonds documentaires interrogeables par /search. */
export const FONDS = ["ALL", "CODE_ETAT", "CODE_DATE", "LODA_ETAT", "LODA_DATE", "JORF", "JURI", "CETAT", "JUFI", "CONSTIT", "KALI", "CNIL", "CIRC", "ACCO"] as const;
export const CHAMPS = ["ALL", "TITLE", "TABLE", "NUM_ARTICLE", "ARTICLE", "TEXTE", "NUM", "NOR", "NUM_AFFAIRE", "ABSTRATS", "RESUMES", "VISA", "MOTIF", "DISPOSITIF"] as const;
export const TYPES_RECHERCHE = ["TOUS_LES_MOTS_DANS_UN_CHAMP", "UN_DES_MOTS", "EXACTE", "AUCUN_DES_MOTS"] as const;

/** Facette de date selon le fonds (les fonds absents n'acceptent pas de filtre de date). */
const DATE_FACET: Partial<Record<string, string>> = {
  JORF: "DATE_PUBLICATION",
  LODA_DATE: "DATE_PUBLICATION",
  LODA_ETAT: "DATE_PUBLICATION",
  JURI: "DATE_DECISION",
  CETAT: "DATE_DECISION",
  JUFI: "DATE_DECISION",
  CONSTIT: "DATE_DECISION",
  KALI: "DATE_SIGNATURE",
  CIRC: "DATE_SIGNATURE",
  ACCO: "DATE_SIGNATURE",
};
/** Fonds où « en vigueur seulement » a un sens. */
const LEGAL_STATUS_FONDS = new Set(["CODE_ETAT", "CODE_DATE", "LODA_ETAT", "LODA_DATE", "JORF"]);

// ------------------------------------------------------------------ paramètres des outils (schéma + contrôles)

export const SEARCH_PARAMS: Params = {
  recherche: { type: "string", required: true, description: "Mots recherchés, ou numéro d'article avec champ=NUM_ARTICLE." },
  fond: {
    type: "string",
    enum: FONDS,
    description:
      "Fonds documentaire (défaut ALL). CODE_ETAT : codes en vigueur ; LODA_ETAT : lois et décrets ; JORF : Journal officiel ; JURI : jurisprudence judiciaire ; CETAT : administrative ; CONSTIT ; KALI : conventions collectives ; CNIL ; CIRC : circulaires.",
  },
  champ: { type: "string", enum: CHAMPS, description: "Champ interrogé (défaut ALL). NUM_ARTICLE : numéro d'article ; TITLE : titre ; NUM_AFFAIRE : numéro d'affaire." },
  type_recherche: { type: "string", enum: TYPES_RECHERCHE, description: "Défaut TOUS_LES_MOTS_DANS_UN_CHAMP ; EXACTE : expression exacte." },
  code: { type: "string", description: "Nom exact du code (fonds CODE_ETAT ou CODE_DATE), ex. « Code civil », « Code du travail », « Code de procédure civile »." },
  date_debut: { type: "string", date: true },
  date_fin: { type: "string", date: true },
  en_vigueur: { type: "boolean", description: "Textes en vigueur seulement (défaut true ; codes, lois, JORF)." },
  page: { type: "integer", minimum: 1, description: "Page (à partir de 1)." },
  taille: { type: "integer", minimum: 1, maximum: 50, description: "Résultats par page (défaut 10)." },
};

export interface LegifranceSearch {
  recherche: string;
  fond?: (typeof FONDS)[number];
  champ?: (typeof CHAMPS)[number];
  type_recherche?: (typeof TYPES_RECHERCHE)[number];
  code?: string;
  date_debut?: string;
  date_fin?: string;
  en_vigueur?: boolean;
  page?: number;
  taille?: number;
}

export const CONSULT_PARAMS: Params = {
  id: { type: "string", required: true, description: "Identifiant Légifrance, ex. LEGIARTI000032041571." },
  date: { type: "string", date: true, description: "Version du texte à cette date (défaut : aujourd'hui ; codes et lois)." },
  debut: { type: "integer", minimum: 0, description: "Position de début (caractères) pour lire la suite d'un texte tronqué." },
};

export interface LegifranceConsult {
  id: string;
  date?: string;
  debut?: number;
}

// ------------------------------------------------------------------ réponses de l'API (champs lus seulement)

export interface Extract {
  id?: string;
  num?: string;
  legalStatus?: string;
  dateVersion?: string | number;
  values?: string[];
}
interface SearchResult {
  titles?: { id?: string; cid?: string; title?: string }[];
  title?: string;
  nature?: string;
  date?: string | number;
  etat?: string;
  sections?: { title?: string; extracts?: Extract[] }[];
  extracts?: Extract[];
}
export interface SearchResponse {
  totalResultNumber?: number;
  results?: SearchResult[];
}
export interface Article {
  id?: string;
  cid?: string;
  num?: string;
  etat?: string;
  texte?: string;
  texteHtml?: string;
  dateDebut?: string | number;
  dateFin?: string | number;
  textTitles?: { titre?: string; title?: string }[];
}
/** Texte, section de code ou décision : arborescence de sections et d'articles. */
export interface TreeNode {
  title?: string;
  titre?: string;
  id?: string;
  cid?: string;
  nature?: string;
  etat?: string;
  num?: string;
  numeroAffaire?: string;
  juridiction?: string;
  formation?: string;
  solution?: string;
  dateTexte?: string | number;
  dateDecision?: string | number;
  texte?: string;
  texteHtml?: string;
  content?: string;
  sections?: TreeNode[];
  articles?: TreeNode[];
}
export interface ConsultResponse extends TreeNode {
  article?: Article;
  text?: TreeNode;
}

// ------------------------------------------------------------------ requêtes

/** Filtres de /search : code, en vigueur, dates selon le fonds ; avertissements pour les filtres ignorés. (fonction pure, testée) */
export function searchFilters(p: LegifranceSearch, fond: string): { filtres: Record<string, unknown>[]; warnings: string[] } {
  const filtres: Record<string, unknown>[] = [];
  const warnings: string[] = [];
  if (p.code) {
    if (fond === "CODE_ETAT" || fond === "CODE_DATE") filtres.push({ facette: "TEXT_NOM_CODE", valeurs: [p.code] });
    else warnings.push(`Filtre « code » ignoré : il ne s'applique qu'aux fonds CODE_ETAT et CODE_DATE (fonds demandé : ${fond}).`);
  }
  if (p.en_vigueur !== false && LEGAL_STATUS_FONDS.has(fond)) filtres.push({ facette: "ARTICLE_LEGAL_STATUS", valeurs: ["VIGUEUR"] });
  if (p.date_debut || p.date_fin) {
    const facette = DATE_FACET[fond];
    const dates = { ...(p.date_debut ? { start: p.date_debut } : {}), ...(p.date_fin ? { end: p.date_fin } : {}) };
    if (facette) filtres.push({ facette, dates });
    else warnings.push(`Filtre de dates ignoré : non disponible pour le fonds ${fond}.`);
  }
  return { filtres, warnings };
}

/** Corps JSON de POST /search (paramètres déjà contrôlés par parseArgs). (fonction pure, testée) */
export function searchBody(p: LegifranceSearch): { body: Record<string, unknown>; warnings: string[] } {
  const fond = p.fond ?? "ALL";
  const { filtres, warnings } = searchFilters(p, fond);
  const critere = { valeur: p.recherche, typeRecherche: p.type_recherche ?? "TOUS_LES_MOTS_DANS_UN_CHAMP", operateur: "ET" };
  const body = {
    fond,
    recherche: {
      champs: [{ typeChamp: p.champ ?? "ALL", criteres: [critere], operateur: "ET" }],
      filtres,
      pageNumber: clampInt(p.page, 1, 10000, 1),
      pageSize: clampInt(p.taille, 1, 50, 10),
      operateur: "ET",
      sort: "PERTINENCE",
      typePagination: "DEFAUT",
    },
  };
  return { body, warnings };
}

/**
 * Corps de POST /search pour retrouver UN article d'un code : version en vigueur à `date` (fonds CODE_DATE, filtre
 * DATE_VERSION), ou version actuelle (CODE_ETAT) si `date` est null. (fonction pure, testée)
 */
export function articleSearchBody(code: string, num: string, date: string | null): Record<string, unknown> {
  const filtres: Record<string, unknown>[] = [{ facette: "TEXT_NOM_CODE", valeurs: [code] }];
  if (date) filtres.push({ facette: "DATE_VERSION", singleDate: Date.parse(`${date}T12:00:00Z`) });
  return {
    fond: date ? "CODE_DATE" : "CODE_ETAT",
    recherche: {
      champs: [{ typeChamp: "NUM_ARTICLE", criteres: [{ valeur: num, typeRecherche: "EXACTE", operateur: "ET" }], operateur: "ET" }],
      filtres,
      pageNumber: 1,
      pageSize: 10,
      operateur: "ET",
      sort: "PERTINENCE",
      typePagination: "ARTICLE",
    },
  };
}

/** Extraits (articles) de tous les résultats d'une recherche. */
export function searchExtracts(r: SearchResponse): (Extract & { textTitle?: string })[] {
  return (r.results ?? []).flatMap((res) => {
    const textTitle = res.titles?.[0]?.title;
    return [...(res.sections ?? []).flatMap((s) => s.extracts ?? []), ...(res.extracts ?? [])].map((e) => ({ ...e, textTitle }));
  });
}

/** Adresse publique d'un document Légifrance. */
export function legifranceUrl(id: string): string {
  if (id.startsWith("LEGIARTI")) return `https://www.legifrance.gouv.fr/codes/article_lc/${id}`;
  if (id.startsWith("CETATEXT")) return `https://www.legifrance.gouv.fr/ceta/id/${id}`;
  if (id.startsWith("JURITEXT")) return `https://www.legifrance.gouv.fr/juri/id/${id}`;
  return `https://www.legifrance.gouv.fr/search/all?query=${encodeURIComponent(id)}`;
}

/** Route de consultation selon le préfixe de l'identifiant (suffixe « _… » retiré). (fonction pure, testée) */
export function consultRoute(rawId: string, date: string): { path: string; body: Record<string, unknown> } {
  const id = rawId.trim().split("_")[0];
  if (!/^[A-Z]{4,}\d+$/.test(id)) throw new Error(`Identifiant Légifrance invalide : « ${rawId} » (ex. LEGIARTI000032041571, LEGITEXT000006070721, JURITEXT000046214330).`);
  const prefix = id.replace(/\d+$/, "");
  const route = CONSULT_ROUTES[prefix];
  if (!route) throw new Error(`Type d'identifiant non pris en charge : ${prefix}.`);
  return { path: route[0], body: route[1](id, date) };
}

const CONSULT_ROUTES: Record<string, [string, (id: string, date: string) => Record<string, unknown>]> = {
  LEGIARTI: ["/consult/getArticle", (id) => ({ id })],
  LEGISCTA: ["/consult/legiPart", (id, date) => ({ textId: id, date, searchedString: "" })],
  LEGITEXT: ["/consult/legiPart", (id, date) => ({ textId: id, date })],
  JURITEXT: ["/consult/juri", (id) => ({ textId: id })],
  CETATEXT: ["/consult/juri", (id) => ({ textId: id })],
  CONSTEXT: ["/consult/juri", (id) => ({ textId: id })],
  JUFITEXT: ["/consult/juri", (id) => ({ textId: id })],
  CNILTEXT: ["/consult/cnil", (id) => ({ textId: id })],
  KALITEXT: ["/consult/kaliText", (id) => ({ id })],
  KALIARTI: ["/consult/kaliArticle", (id) => ({ id })],
  ACCOTEXT: ["/consult/acco", (id) => ({ id })],
  JORFTEXT: ["/consult/jorf", (id) => ({ textCid: id })],
  JORFARTI: ["/consult/jorf", (id) => ({ textCid: id })],
};

// ------------------------------------------------------------------ mise en forme

/** Date Légifrance (ISO ou millisecondes) → AAAA-MM-JJ. */
const fmtDate = (v: string | number): string => (typeof v === "number" ? new Date(v).toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Un résultat de /search : titre, identifiant, jusqu'à 5 extraits surlignés. (fonction pure, testée) */
export function formatResult(res: SearchResult, index: number): string[] {
  const t = res.titles?.[0] ?? {};
  const head = [stripHtml(t.title ?? res.title ?? "(sans titre)"), res.nature, res.date !== undefined ? fmtDate(res.date) : "", res.etat].filter(Boolean);
  const out = [`\n${index}. ${head.join(" — ")}`];
  if (t.id || t.cid) out.push(`   id : ${t.id ?? ""}${t.cid && t.cid !== t.id ? ` (cid ${t.cid})` : ""}`);
  const extracts = [...(res.sections ?? []).flatMap((s) => s.extracts ?? []), ...(res.extracts ?? [])];
  for (const e of extracts.slice(0, 5)) {
    const label = [e.num ? `Art. ${e.num}` : "", e.legalStatus, e.id].filter(Boolean).join(" · ");
    const text = (e.values ?? []).map(highlight).join(" … ");
    out.push(`   - ${label}${text ? ` : ${text.slice(0, 600)}` : ""}`);
  }
  return out;
}

/** Résultats de /search en texte lisible. (fonction pure, testée) */
export function formatSearch(r: SearchResponse, warnings: string[] = []): string {
  const results = r.results ?? [];
  const out = [...warnings.map((w) => `⚠ ${w}`), `${r.totalResultNumber ?? results.length} résultat(s) Légifrance.`];
  results.forEach((res, i) => out.push(...formatResult(res, i + 1)));
  return out.join("\n");
}

/** Article (/consult/getArticle). (fonction pure, testée) */
export function formatArticle(a: Article): string {
  const titre = a.textTitles?.map((t) => t.titre ?? t.title).find(Boolean);
  const fin = a.dateFin !== undefined && !fmtDate(a.dateFin).startsWith("2999") ? ` au ${fmtDate(a.dateFin)}` : "";
  const vigueur = a.dateDebut !== undefined ? `en vigueur du ${fmtDate(a.dateDebut)}${fin}` : "";
  const head = [`Article ${a.num ?? ""}`.trim(), titre, a.etat, vigueur].filter(Boolean);
  return `${head.join(" — ")}\nid : ${a.id ?? ""}${a.cid ? ` (cid ${a.cid})` : ""}\n\n${stripHtml(a.texteHtml ?? a.texte ?? "")}`;
}

const TREE_FIELDS = ["id", "cid", "nature", "etat", "num", "numeroAffaire", "juridiction", "formation", "solution", "dateTexte", "dateDecision"] as const;

/** Article d'une arborescence : en-tête + texte. */
function articleLines(a: TreeNode): string[] {
  const etat = a.etat && a.etat !== "VIGUEUR" ? ` (${a.etat})` : "";
  const text = a.content ?? a.texteHtml ?? a.texte;
  return [`\nArticle ${a.num ?? ""}${etat} — ${a.id ?? ""}`, ...(text ? [stripHtml(text)] : [])];
}

/** Section et sa descendance (titres en ##, ###…). */
function sectionLines(s: TreeNode, depth: number): string[] {
  const out = s.title ? [`\n${"#".repeat(Math.min(6, depth + 1))} ${stripHtml(s.title)}`] : [];
  for (const a of s.articles ?? []) out.push(...articleLines(a));
  for (const sub of s.sections ?? []) out.push(...sectionLines(sub, depth + 1));
  return out;
}

/** Texte, section de code ou décision (/consult/legiPart, /juri, /jorf…). (fonction pure, testée) */
export function formatTree(d: TreeNode): string {
  const out: string[] = [];
  const title = d.title ?? d.titre;
  if (title) out.push(stripHtml(title));
  for (const k of TREE_FIELDS) {
    const v = d[k];
    if (v !== undefined && v !== "") out.push(`${k} : ${typeof v === "number" ? fmtDate(v) : v}`);
  }
  const body = d.texteHtml ?? d.texte;
  if (body) out.push("", stripHtml(body));
  for (const s of d.sections ?? []) out.push(...sectionLines(s, 1));
  for (const a of d.articles ?? []) out.push(...articleLines(a));
  return out.join("\n").trim();
}

/** Réponse de consultation, quelle que soit la route. (fonction pure, testée) */
export function formatConsult(r: ConsultResponse): string {
  return r.article ? formatArticle(r.article) : formatTree(r.text ? { ...r.text, title: r.text.title ?? r.text.titre ?? r.title } : r);
}

// ------------------------------------------------------------------ appels

export async function rechercher(client: PisteClient, p: LegifranceSearch): Promise<string> {
  const { body, warnings } = searchBody(p);
  const r = (await client.call(API, "POST", `${LEGIFRANCE_PATH}/search`, { json: body })) as SearchResponse | null;
  return formatSearch(r ?? {}, warnings);
}

export async function consulter(client: PisteClient, p: LegifranceConsult, today: string): Promise<string> {
  const { path, body } = consultRoute(p.id, p.date ?? today);
  const r = (await client.call(API, "POST", `${LEGIFRANCE_PATH}${path}`, { json: body })) as ConsultResponse | null;
  return chunk(formatConsult(r ?? {}) || "Document vide.", p.debut ?? 0);
}

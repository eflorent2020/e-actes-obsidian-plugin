import { PisteClient, PisteError } from "../mcp/piste";
import * as lf from "../mcp/legifrance";
import * as jl from "../mcp/judilibre";
import type { ArticleRef, DecisionRef, Reference } from "./parse";

/**
 * Vérification des références repérées (src/references/parse.ts) auprès de Légifrance et Judilibre. Seules les
 * références partent (numéro d'article et code, numéro de décision), jamais le texte. Appels un par un, espacés ;
 * réponses mises en cache par PisteClient ; arrêt au premier dépassement de quota (les suivantes : non vérifiées).
 * Sans « obsidian » : testé sous Node avec un faux PISTE.
 */

export type Status = "ok" | "warn" | "error" | "skipped";

export interface Verdict {
  ref: Reference;
  status: Status;
  /** Ce qui a été trouvé (texte court), s'il y a lieu. */
  found?: string;
  /** Écarts et remarques (chambre, date, abrogation…). */
  notes: string[];
  url?: string;
  /** Identifiant de la décision trouvée (Judilibre, ou CETATEXT du Conseil d'État) : fiche de jurisprudence (src/jurisprudence/). */
  decisionId?: string;
}

export interface VerifyOptions {
  /** Date de référence (AAAA-MM-JJ) : version des articles applicable à cette date. */
  date: string;
  onProgress?: (done: number, total: number) => void;
  /** Pause entre deux appels réels (ms) ; injectée pour les tests. */
  pause?: (ms: number) => Promise<void>;
}

const PAUSE_MS = 300;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const LEGIFRANCE = "Légifrance";
const JUDILIBRE = "Judilibre";


/** « L1132-1 » et « L. 1132-1 » sont le même numéro. */
const sameNum = (a: string | undefined, b: string) => (a ?? "").replace(/[\s.]/g, "").toLowerCase() === b.replace(/[\s.]/g, "").toLowerCase();

async function verifyArticle(client: PisteClient, ref: ArticleRef, date: string): Promise<Verdict> {
  if (!ref.code) return { ref, status: "skipped", notes: ["Texte non identifié (loi, décret, convention ou code non reconnu) : à vérifier à la main."] };
  const notes: string[] = [];
  const search = async (d: string | null) =>
    lf.searchExtracts(((await client.call(LEGIFRANCE, "POST", `${lf.LEGIFRANCE_PATH}/search`, { json: lf.articleSearchBody(ref.code!, ref.num, d) })) ?? {}) as lf.SearchResponse);
  let extracts: lf.Extract[];
  try {
    extracts = await search(date);
  } catch (e) {
    if (!(e instanceof PisteError) || e.status !== 400) throw e;
    // recherche datée refusée : version actuelle seulement
    notes.push(`Version au ${date} indisponible : contrôle sur la version actuelle.`);
    extracts = await search(null);
  }
  const art = extracts.find((x) => sameNum(x.num, ref.num));
  if (!art) return { ref, status: "error", notes: [...notes, `Article introuvable dans le ${ref.code} (version au ${date}).`] };
  const statut = art.legalStatus ?? "";
  if (statut && statut !== "VIGUEUR") notes.push(`Statut indiqué par Légifrance : ${statut.toLowerCase()} (vérifier la version applicable).`);
  return {
    ref,
    status: notes.length ? "warn" : "ok",
    found: `${ref.code}, art. ${art.num ?? ref.num}${statut ? ` — ${statut.toLowerCase()}` : ""}`,
    notes,
    url: art.id ? lf.legifranceUrl(art.id) : undefined,
  };
}

/** Écarts entre la citation et la décision trouvée (chambre, date). (fonction pure, testée) */
export function decisionGaps(ref: DecisionRef, d: jl.Decision): string[] {
  const gaps: string[] = [];
  const label = (c: string) => jl.CHAMBRE_ABREGE[c] ?? c;
  if (ref.chamber && d.chamber && ref.chamber !== d.chamber) gaps.push(`Chambre citée : ${label(ref.chamber)} ; Judilibre : ${label(d.chamber)}`.replace(/\.?$/, "."));
  if (ref.date && d.decision_date && ref.date !== d.decision_date) gaps.push(`Date citée : ${ref.date} ; Judilibre : ${d.decision_date}.`);
  return gaps;
}

/** Décision trouvée : référence, solution, publication. */
function describe(d: jl.Decision): string {
  const publication = d.publication?.length ? (d.publication.includes("b") ? "publié au Bulletin" : `publication : ${d.publication.join(", ")}`) : "inédit";
  return [jl.reference(d), d.solution, publication].filter(Boolean).join(" — ");
}

async function verifyJudilibre(client: PisteClient, ref: DecisionRef): Promise<Verdict> {
  const ca = ref.court === "ca";
  const query = {
    ...jl.searchQuery({ recherche: ref.number ?? ref.ecli ?? "", juridiction: [ca ? "ca" : "cc"], taille: ca ? 50 : 10 }),
    location: ca ? ref.location : undefined,
    date_start: ca ? ref.date : undefined,
    date_end: ca ? ref.date : undefined,
  };
  const r = ((await client.call(JUDILIBRE, "GET", `${jl.JUDILIBRE_PATH}/search`, { query })) ?? {}) as jl.SearchResponse;
  const hits = (r.results ?? []).filter((d) => (ref.number ? (d.numbers ?? [d.number]).includes(ref.number) : d.ecli === ref.ecli));
  if (!hits.length) {
    const why = ca ? "Aucun arrêt de cette cour avec ce numéro et cette date dans Judilibre (les arrêts d'appel anciens peuvent y manquer)." : "Aucune décision de la Cour de cassation avec ce numéro dans Judilibre.";
    return { ref, status: ca ? "warn" : "error", notes: [why] };
  }
  const d = hits[0];
  const notes = decisionGaps(ref, d);
  if (hits.length > 1) notes.push(`${hits.length} décisions portent ce numéro : la première est retenue.`);
  return { ref, status: notes.length ? "warn" : "ok", found: describe(d), notes, url: d.id ? `https://www.courdecassation.fr/decision/${d.id}` : undefined, decisionId: d.id };
}

async function verifyConseilEtat(client: PisteClient, ref: DecisionRef): Promise<Verdict> {
  if (!ref.number) return { ref, status: "skipped", notes: ["Décision administrative citée par son seul ECLI : à vérifier à la main."] };
  const { body } = lf.searchBody({ recherche: ref.number, fond: "CETAT", champ: "NUM_AFFAIRE", taille: 5 });
  const r = ((await client.call(LEGIFRANCE, "POST", `${lf.LEGIFRANCE_PATH}/search`, { json: body })) ?? {}) as lf.SearchResponse;
  const res = (r.results ?? []).find((x) => (x.titles?.[0]?.title ?? "").includes(ref.number!));
  if (!res) return { ref, status: "warn", notes: ["Aucune décision du Conseil d'État avec ce numéro dans Légifrance."] };
  const t = res.titles?.[0] ?? {};
  return { ref, status: "ok", found: t.title, notes: [], url: t.id ? lf.legifranceUrl(t.id) : undefined, decisionId: t.id };
}

/** API interrogée pour une référence (quotas distincts). */
const apiOf = (ref: Reference) => (ref.kind === "article" || ref.court === "ce" ? LEGIFRANCE : JUDILIBRE);

function verifyOne(client: PisteClient, ref: Reference, date: string): Promise<Verdict> {
  if (ref.kind === "article") return verifyArticle(client, ref, date);
  return ref.court === "ce" ? verifyConseilEtat(client, ref) : verifyJudilibre(client, ref);
}

/** Vérifie toutes les références, dans l'ordre. Ne lève pas d'exception : chaque échec devient un verdict. */
export async function verifyReferences(client: PisteClient, refs: Reference[], opts: VerifyOptions): Promise<Verdict[]> {
  const pause = opts.pause ?? sleep;
  const out: Verdict[] = [];
  // arrêt PAR API : un quota Légifrance épuisé n'empêche pas de vérifier les décisions dans Judilibre
  const stopped = new Map<string, string>();
  for (const ref of refs) {
    const api = apiOf(ref);
    const stop = stopped.get(api);
    if (stop) {
      out.push({ ref, status: "skipped", notes: [stop] });
      continue;
    }
    const before = client.apiCalls;
    try {
      out.push(await verifyOne(client, ref, opts.date));
    } catch (e) {
      const msg = (e as Error).message;
      if (e instanceof PisteError && (e.status === 429 || e.status === 401 || e.status === 403 || e.status === undefined)) stopped.set(api, `Non vérifiée : ${msg}`);
      out.push({ ref, status: "skipped", notes: [`Non vérifiée : ${msg}`] });
    }
    opts.onProgress?.(out.length, refs.length);
    if (client.apiCalls > before) await pause(PAUSE_MS); // pas de pause pour une réponse en cache
  }
  return out;
}

/** Nombre maximal d'appels PISTE pour ces références (articles identifiés et décisions vérifiables). */
export function estimatedCalls(refs: Reference[]): number {
  return refs.filter((r) => (r.kind === "article" ? !!r.code : !(r.court === "ce" && !r.number))).length;
}

import type { PisteClient } from "../mcp/piste";
import * as jl from "../mcp/judilibre";
import { stripHtml } from "../mcp/text";
import * as lf from "../mcp/legifrance";

/**
 * Fiche de jurisprudence (type `jurisprudence`, 60 Documentation/Jurisprudence/) : décision Judilibre retrouvée par son
 * identifiant, son numéro de pourvoi, son ECLI ou son RG, ou décision du Conseil d'État retrouvée dans Légifrance par
 * son numéro (fonds CETAT), puis mise en forme (propriétés + corps). Sans « obsidian » :
 * testé sous Node (test/jurisprudence.test.ts). Création dans le coffre : src/jurisprudence/index.ts.
 */

const API = "Judilibre";
const HEX_ID = /^[0-9a-f]{24}$/i;
const POURVOI = /^(\d{2})-?(\d{2})\.?(\d{3})$/;
const RG = /^\d{2}\/\d{4,5}$/;

const JURIDICTION_LABEL: Record<string, string> = { cc: "Cour de cassation", ca: "Cour d'appel", tj: "Tribunal judiciaire", tcom: "Tribunal de commerce" };
const PUBLICATION_LABEL: Record<string, string> = { b: "Bulletin", r: "Rapport", l: "Lettre de chambre", c: "Communiqué", n: "Non publié" };

/** Identifiant Judilibre d'une décision désignée par son id, son pourvoi, son ECLI ou son RG. Lève une erreur lisible. */
export async function resolveDecisionId(client: PisteClient, input: string): Promise<string> {
  const v = input.trim();
  if (HEX_ID.test(v)) return v.toLowerCase();
  const pourvoi = POURVOI.exec(v.replace(/^n°\s*/i, ""));
  const ecli = /^ECLI:/i.test(v) ? v.toUpperCase() : null;
  const rg = RG.test(v) ? v : null;
  if (!pourvoi && !ecli && !rg) throw new Error(`« ${input} » : indiquer un numéro de pourvoi (18-19.080), un ECLI, un RG de cour d'appel (21/01234) ou l'identifiant Judilibre.`);
  const number = pourvoi ? `${pourvoi[1]}-${pourvoi[2]}.${pourvoi[3]}` : rg;
  const juridiction = rg || (ecli && /^ECLI:FR:CA/.test(ecli)) ? ["ca"] : ["cc"];
  const query = jl.searchQuery({ recherche: number ?? ecli ?? v, juridiction: juridiction as jl.JudilibreSearch["juridiction"], taille: 50 });
  const r = ((await client.call(API, "GET", `${jl.JUDILIBRE_PATH}/search`, { query })) ?? {}) as jl.SearchResponse;
  const hits = (r.results ?? []).filter((d) => (number ? (d.numbers ?? [d.number]).includes(number) : d.ecli === ecli));
  if (!hits.length) throw new Error(`Aucune décision « ${input} » dans Judilibre.`);
  if (hits.length > 1) throw new Error(`${hits.length} décisions portent le numéro « ${input} » (${hits.map((d) => jl.reference(d)).join(" ; ")}) : indiquer l'identifiant Judilibre.`);
  return hits[0].id!;
}

/** Décision complète, références NON résolues (codes : chambre « civ2 », publication « b »…). */
export async function fetchDecision(client: PisteClient, id: string): Promise<jl.Decision> {
  const d = (await client.call(API, "GET", `${jl.JUDILIBRE_PATH}/decision`, { query: { id, resolve_references: false } })) as jl.Decision | null;
  if (!d?.id) throw new Error(`Décision « ${id} » introuvable dans Judilibre.`);
  return d;
}

export interface Fiche {
  /** Référence courte, propriété `code` et nom de la note : « Cass. 2e civ., 2020-01-23, n° 18-19.080 ». */
  code: string;
  /** Propriétés (schéma `jurisprudence`), sans `matieres` ni `tags`. */
  values: Record<string, unknown>;
  body: string;
}

export const decisionUrl = (id: string) => `https://www.courdecassation.fr/decision/${id}`;

/** Action Obsidian (obsidian://e-actes-fiche?…) qui crée puis ouvre la fiche d'une décision (src/jurisprudence/index.ts). */
export const FICHE_ACTION = "e-actes-fiche";

/** Identifiant d'une décision : Judilibre (24 caractères hexadécimaux) ou Légifrance du Conseil d'État (CETATEXT…). */
export const isDecisionId = (id: unknown): id is string => typeof id === "string" && (HEX_ID.test(id) || /^CETATEXT\d{6,}$/.test(id));

/**
 * Liens Markdown vers la fiche d'une décision, pour un tableau (barre du wikilink échappée) : la fiche si elle
 * existe (`existing` : son chemin), sinon le lien obsidian:// qui la crée. (fonction pure, testée)
 */
export function ficheMarkdownLink(vault: string, id: string, existing: string | null): string {
  if (existing) return `[[${existing.replace(/\.md$/, "")}\\|fiche]]`;
  return `[créer la fiche](obsidian://${FICHE_ACTION}?vault=${encodeURIComponent(vault)}&id=${id})`;
}

/** Texte en bloc de citation repliable (callout Obsidian). */
const callout = (kind: string, title: string, text: string) => [`> [!${kind}]- ${title}`, ...text.split("\n").map((l) => `> ${l}`)].join("\n");

/** Corps d'une fiche : titre, sommaire, faits marquants, notes du cabinet, texte intégral replié. */
function ficheBody(code: string, sommaire: string, facts: string[], commentaire: string, texte: string, source: string): string {
  const body = [
    `# ${code}`,
    "",
    sommaire ? `${callout("abstract", "Sommaire", sommaire).replace("]-", "]")}\n` : "",
    ...facts.filter(Boolean),
    "",
    "## Notes du cabinet",
    "",
    commentaire.trim(),
    "",
    "## Texte intégral",
    "",
    callout("quote", `Texte intégral (${source})`, texte || "(texte non disponible)"),
    "",
  ].join("\n");
  return body.replace(/\n{3,}/g, "\n\n");
}

/** Fiche d'une décision (références non résolues) ; `commentaire` va dans « Notes du cabinet ». (fonction pure, testée) */
export function buildFiche(d: jl.Decision, commentaire = ""): Fiche {
  const code = jl.reference(d);
  const juridiction = d.jurisdiction === "ca" && d.location ? `Cour d'appel de ${jl.siege(d.location)}` : JURIDICTION_LABEL[d.jurisdiction ?? ""] ?? d.jurisdiction ?? "";
  const chambre = d.jurisdiction === "cc" && d.chamber ? jl.CHAMBRE_ABREGE[d.chamber] ?? d.chamber : d.chamber ?? "";
  const publication = (d.publication ?? []).map((p) => PUBLICATION_LABEL[p] ?? p).join(", ");
  const visa = (d.visa ?? []).map((v) => stripHtml(typeof v === "string" ? v : v.title ?? "")).filter(Boolean);
  const values = {
    code,
    juridiction,
    chambre,
    date: d.decision_date ?? "",
    numero: d.number ?? "",
    ecli: d.ecli ?? "",
    solution: d.solution ?? "",
    publication,
    source_id: d.id ?? "",
    lien: d.id ? decisionUrl(d.id) : "",
  };
  const facts = [
    `- **Solution** : ${d.solution ?? "—"}${publication ? ` · **Publication** : ${publication}` : ""}${d.formation ? ` · **Formation** : ${d.formation}` : ""}`,
    visa.length ? `- **Textes appliqués** : ${visa.join(" ; ")}` : "",
    d.themes?.length ? `- **Thèmes** : ${d.themes.map(stripHtml).join(" ; ")}` : "",
    d.id ? `- [Décision sur le site de la Cour de cassation](${decisionUrl(d.id)})` : "",
  ];
  return { code, values, body: ficheBody(code, d.summary ? stripHtml(d.summary) : "", facts, commentaire, stripHtml(d.text ?? ""), "Judilibre, pseudonymisé") };
}

// ------------------------------------------------------------------ Conseil d'État (Légifrance, fonds CETAT)

/** Décision administrative de /consult/juri (champs lus seulement ; structure d'après la documentation de l'API). */
export interface JuriText {
  id?: string;
  cid?: string;
  titre?: string;
  texte?: string;
  texteHtml?: string;
  dateTexte?: string | number;
  numeroAffaire?: string[] | string;
  formation?: string;
  juridiction?: string;
  solution?: string;
  ecli?: string;
  publiRecueil?: string;
  sommaire?: { resumePrincipal?: string; resume?: string }[];
}

/** Saisie désignant une décision du Conseil d'État : « CE 423456 », « n° 423456 », « 423456 », CETATEXT… */
export function ceInput(input: string): { id?: string; number?: string } | null {
  const v = input.trim();
  if (/^CETATEXT\d{6,}$/i.test(v)) return { id: v.toUpperCase() };
  const m = /^(?:(?:CE|conseil d.?[eé]tat)\s*,?\s*)?(?:n°\s*)?(\d{5,6})$/i.exec(v);
  return m ? { number: m[1] } : null;
}

const lfDate = (v: string | number | undefined) => (v === undefined ? "" : typeof v === "number" ? new Date(v).toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Identifiant Légifrance (CETATEXT…) d'une décision du Conseil d'État désignée par son numéro. */
export async function resolveCeId(client: PisteClient, input: string): Promise<string> {
  const ce = ceInput(input);
  if (!ce) throw new Error(`« ${input} » : numéro de décision du Conseil d'État attendu (ex. 423456).`);
  if (ce.id) return ce.id;
  const { body } = lf.searchBody({ recherche: ce.number!, fond: "CETAT", champ: "NUM_AFFAIRE", taille: 10 });
  const r = ((await client.call("Légifrance", "POST", `${lf.LEGIFRANCE_PATH}/search`, { json: body })) ?? {}) as lf.SearchResponse;
  const hits = (r.results ?? []).map((x) => x.titles?.[0]).filter((t): t is { id?: string; title?: string } => !!t?.id && (t.title ?? "").includes(ce.number!));
  if (!hits.length) throw new Error(`Aucune décision du Conseil d'État n° ${ce.number} dans Légifrance.`);
  if (hits.length > 1) throw new Error(`${hits.length} décisions portent le n° ${ce.number} (${hits.map((t) => t.title).join(" ; ")}) : indiquer l'identifiant CETATEXT.`);
  return hits[0].id!;
}

export async function fetchCe(client: PisteClient, id: string): Promise<JuriText> {
  const r = (await client.call("Légifrance", "POST", `${lf.LEGIFRANCE_PATH}/consult/juri`, { json: { textId: id } })) as { text?: JuriText } | null;
  if (!r?.text) throw new Error(`Décision « ${id} » introuvable dans Légifrance.`);
  return { id, ...r.text };
}

/** Fiche d'une décision du Conseil d'État (Légifrance). (fonction pure, testée) */
export function buildFicheCe(t: JuriText, commentaire = ""): Fiche {
  const numero = (Array.isArray(t.numeroAffaire) ? t.numeroAffaire : t.numeroAffaire ? [t.numeroAffaire] : [])[0] ?? "";
  const date = lfDate(t.dateTexte);
  const code = ["CE", t.formation, date, numero ? `n° ${numero}` : ""].filter(Boolean).join(", ");
  const sommaire = (t.sommaire ?? []).map((x) => stripHtml(x.resumePrincipal ?? x.resume ?? "")).filter(Boolean).join("\n\n");
  const url = t.id ? lf.legifranceUrl(t.id) : "";
  const values = {
    code,
    juridiction: t.juridiction || "Conseil d'État",
    chambre: t.formation ?? "",
    date,
    numero,
    ecli: t.ecli ?? "",
    solution: t.solution ?? "",
    publication: t.publiRecueil ?? "",
    source_id: t.id ?? "",
    lien: url,
  };
  const facts = [
    `- **Solution** : ${t.solution || "—"}${t.publiRecueil ? ` · **Publication** : ${t.publiRecueil}` : ""}${t.formation ? ` · **Formation** : ${t.formation}` : ""}`,
    url ? `- [Décision sur Légifrance](${url})` : "",
  ];
  return { code, values, body: ficheBody(code, sommaire, facts, commentaire, stripHtml(t.texteHtml ?? t.texte ?? ""), "Légifrance") };
}

/** Source et identifiant d'une décision saisie : Conseil d'État (Légifrance) ou Judilibre. */
export async function resolveSource(client: PisteClient, input: string): Promise<{ source: "legifrance" | "judilibre"; id: string }> {
  return ceInput(input) ? { source: "legifrance", id: await resolveCeId(client, input) } : { source: "judilibre", id: await resolveDecisionId(client, input) };
}

/** Fiche de la décision `id` de la source donnée. */
export async function loadFiche(client: PisteClient, source: "legifrance" | "judilibre", id: string, commentaire = ""): Promise<Fiche> {
  return source === "legifrance" ? buildFicheCe(await fetchCe(client, id), commentaire) : buildFiche(await fetchDecision(client, id), commentaire);
}

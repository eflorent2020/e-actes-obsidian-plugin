import type { PisteClient } from "../mcp/piste";
import * as jl from "../mcp/judilibre";
import { stripHtml } from "../mcp/text";

/**
 * Fiche de jurisprudence (type `jurisprudence`, 60 Documentation/Jurisprudence/) : décision Judilibre retrouvée par son
 * identifiant, son numéro de pourvoi, son ECLI ou son RG, puis mise en forme (propriétés + corps). Sans « obsidian » :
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

/** Identifiant Judilibre valide (24 caractères hexadécimaux). */
export const isDecisionId = (id: unknown): id is string => typeof id === "string" && HEX_ID.test(id);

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
  ].filter(Boolean);
  const body = [
    `# ${code}`,
    "",
    d.summary ? `${callout("abstract", "Sommaire", stripHtml(d.summary)).replace("]-", "]")}\n` : "",
    ...facts,
    "",
    "## Notes du cabinet",
    "",
    commentaire.trim(),
    "",
    "## Texte intégral",
    "",
    callout("quote", "Texte intégral (Judilibre, pseudonymisé)", stripHtml(d.text ?? "") || "(texte non disponible)"),
    "",
  ].join("\n");
  return { code, values, body: body.replace(/\n{3,}/g, "\n\n") };
}

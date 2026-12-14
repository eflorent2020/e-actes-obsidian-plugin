import { COURS_APPEL } from "../references/codes";
import { fold } from "../references/parse";

/**
 * Jurisprudence « locale » : juridictions de la ville de la procédure, en codes Judilibre (taxonomie « location »).
 * La ville vient de la propriété `ville` de la fiche de juridiction, sinon de son nom (« JAF Lyon », « Cour d'Appel de
 * Lyon », « TGI Bourgoin Jallieu »). Cour d'appel : si la ville en est le siège (COURS_APPEL) ; tribunal judiciaire :
 * d'après la taxonomie Judilibre des tribunaux judiciaires (codes « tj47001 », sans rapport avec le nom).
 * Limite : pas de table des ressorts (un tribunal ne mène pas à la cour d'appel d'une autre ville).
 * Fonctions pures, testées (test/jurisprudence.test.ts).
 */

/** Désignations de juridiction retirées pour trouver la ville (texte replié). */
const PREFIXES =
  /^(?:cour d'?\s*appel|cour appel|ca|tribunal judiciaire|tribunal de grande instance|tribunal d'instance|tribunal de commerce|tribunal de proximite|tgi|tj|ti|tc|tcom|jaf|jex|jld|juge aux affaires familiales|juge de l'execution|juge des contentieux de la protection|jcp|cph|conseil de prud'?hommes|1ere|1re|premiere|chambre|ch\.?|de|du|des|d'|la|le|l')\s+/;

/** Ville d'une juridiction : propriété `ville`, sinon son nom sans désignation ni chambre. (fonction pure, testée) */
export function cityOf(name: string, ville?: string): string {
  if (ville && ville.trim()) return ville.trim();
  let f = fold(name).replace(/\s+-\s+.*$/, "").replace(/[,(].*$/, "").trim();
  for (let prev = ""; prev !== f; ) {
    prev = f;
    f = f.replace(PREFIXES, "").trim();
  }
  return f;
}

/** Forme comparable d'un nom de ville : repliée, tirets et apostrophes en espaces, « saint » abrégé. */
const cityKey = (s: string) =>
  fold(s)
    .replace(/[-'’]/g, " ")
    .replace(/\bst\b/g, "saint")
    .replace(/\s+/g, " ")
    .trim();

/** Cour d'appel dont la ville est le siège (code « ca_lyon »), ou null. (fonction pure, testée) */
export function caOf(city: string): string | null {
  const k = cityKey(city);
  return Object.entries(COURS_APPEL).find(([, names]) => names.some((n) => cityKey(n) === k))?.[0] ?? null;
}

/**
 * Tribunal judiciaire de la ville (code « tj69123 »), d'après la taxonomie Judilibre `{ code: « Tribunal judiciaire
 * de Lyon » }`, ou null. (fonction pure, testée)
 */
export function tjOf(city: string, taxonomy: Record<string, unknown>): string | null {
  const k = cityKey(city);
  if (!k) return null;
  for (const [code, label] of Object.entries(taxonomy)) {
    const town = cityKey(String(label).replace(/^Tribunal judiciaire d(?:e |')/i, ""));
    if (town === k) return code;
  }
  return null;
}

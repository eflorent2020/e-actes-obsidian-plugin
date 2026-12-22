/**
 * Codes Judilibre des juridictions (propriété `code_judilibre` des fiches, src/juridictions/import.ts) : cour d'appel
 * déduite de sa ville (siège). Sans « obsidian » ; fonctions pures, testées (test/judilibre-codes.test.ts).
 * Repris de l'ancien module de vérification des références (supprimé avec l'accès direct à PISTE).
 */

const FOLD: Record<string, string> = { à: "a", â: "a", ä: "a", é: "e", è: "e", ê: "e", ë: "e", î: "i", ï: "i", ô: "o", ö: "o", ù: "u", û: "u", ü: "u", ç: "c", œ: "o", æ: "a", "’": "'", "\u00a0": " ", "\u202f": " " };

/** Minuscules, sans accents, apostrophes et espaces normalisées ; même longueur que le texte. (fonction pure, testée) */
export function fold(text: string): string {
  let out = "";
  for (const ch of text) {
    const lower = ch.toLowerCase();
    const f = FOLD[lower] ?? lower;
    out += f.length === ch.length ? f : ch.length === 1 ? f[0] : f.padEnd(ch.length, " ");
  }
  return out;
}

/** Cours d'appel : code Judilibre (taxonomie « location ») → noms de ville (repliés). */
export const COURS_APPEL: Record<string, string[]> = {
  ca_agen: ["agen"],
  ca_aix_provence: ["aix-en-provence", "aix en provence", "aix"],
  ca_amiens: ["amiens"],
  ca_angers: ["angers"],
  ca_basse_terre: ["basse-terre", "basse terre"],
  ca_bastia: ["bastia"],
  ca_besancon: ["besancon"],
  ca_bordeaux: ["bordeaux"],
  ca_bourges: ["bourges"],
  ca_caen: ["caen"],
  ca_cayenne: ["cayenne"],
  ca_chambery: ["chambery"],
  ca_colmar: ["colmar"],
  ca_dijon: ["dijon"],
  ca_douai: ["douai"],
  ca_fort_de_france: ["fort-de-france", "fort de france"],
  ca_grenoble: ["grenoble"],
  ca_limoges: ["limoges"],
  ca_lyon: ["lyon"],
  ca_metz: ["metz"],
  ca_montpellier: ["montpellier"],
  ca_nancy: ["nancy"],
  ca_nimes: ["nimes"],
  ca_noumea: ["noumea"],
  ca_orleans: ["orleans"],
  ca_papeete: ["papeete"],
  ca_paris: ["paris"],
  ca_pau: ["pau"],
  ca_poitiers: ["poitiers"],
  ca_reims: ["reims"],
  ca_rennes: ["rennes"],
  ca_riom: ["riom"],
  ca_rouen: ["rouen"],
  ca_st_denis_reunion: ["saint-denis", "st-denis", "saint denis", "la reunion"],
  ca_toulouse: ["toulouse"],
  ca_versailles: ["versailles"],
};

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

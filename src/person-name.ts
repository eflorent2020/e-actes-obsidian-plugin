/**
 * Noms des personnes saisis dans l'assistant « Nouveau dossier » (src/dossier.ts) : mise en forme (majuscule initiale
 * de chaque nom) et identité de la fiche (`civilite`, `prenom`, `nom`), pour que les fiches Client, Partie adverse et
 * Avocat adverse aient toujours un nom renseigné — l'anonymisation, les modèles d'actes et les factures le lisent.
 * Sans « obsidian » : fonctions pures, testées (test/person-name.test.ts).
 */

/** Civilités reconnues en tête du nom → forme de la propriété `civilite` (et forme écrite dans le nom). */
const CIVILITES: Record<string, { civilite: string; abrege: string }> = {
  m: { civilite: "Monsieur", abrege: "M." },
  monsieur: { civilite: "Monsieur", abrege: "M." },
  mr: { civilite: "Monsieur", abrege: "M." },
  mme: { civilite: "Madame", abrege: "Mme" },
  madame: { civilite: "Madame", abrege: "Mme" },
  me: { civilite: "Maître", abrege: "Me" },
  maître: { civilite: "Maître", abrege: "Me" },
  maitre: { civilite: "Maître", abrege: "Me" },
};
/** Particules : en minuscules, sauf en tête du nom. */
const PARTICULES = new Set(["de", "du", "des", "d", "la", "le", "les", "l", "van", "von", "der", "den", "et"]);
/** Formes de société : en capitales. */
const SOCIETES = new Set(["sci", "sarl", "sas", "sasu", "sa", "eurl", "snc", "scp", "selarl", "selas", "gaec", "earl", "scea"]);

const key = (w: string) => w.toLowerCase().replace(/\.$/, "");
const capFirst = (part: string) => (part ? part.charAt(0).toLocaleUpperCase("fr") + part.slice(1) : part);
/** « jean-pierre » → « Jean-Pierre », « o'neil » → « O'Neil » ; le reste du mot est gardé tel quel (DUPONT reste DUPONT). */
const capWord = (w: string) => w.split(/(-|'|’)/).map((p, i) => (i % 2 ? p : capFirst(p))).join("");

/**
 * Nom mis en forme : civilité abrégée (« me martin » → « Me Martin »), majuscule initiale de chaque nom, particules en
 * minuscules (sauf en tête), forme de société en capitales (« sci les tilleuls » → « SCI les Tilleuls »). Les
 * majuscules déjà saisies sont gardées. (fonction pure, testée)
 */
export function formatPersonName(raw: string): string {
  const words = raw.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  return words
    .map((w, i) => {
      const k = key(w);
      if (i === 0 && CIVILITES[k] && words.length > 1) return CIVILITES[k].abrege;
      if (SOCIETES.has(k)) return w.toUpperCase();
      const first = i === 0 || (i === 1 && !!CIVILITES[key(words[0])]);
      if (PARTICULES.has(k) && !first) return w; // particule : laissée telle que saisie (« de La Tour »)
      // particule élidée collée au nom : « d'artagnan » → « d'Artagnan »
      const elided = /^(d|l)['’](.+)$/i.exec(w);
      if (elided && !first) return `${elided[1].toLowerCase()}'${capWord(elided[2])}`;
      return capWord(w);
    })
    .join(" ");
}

export interface PersonIdentity {
  civilite: string;
  prenom: string;
  nom: string;
}

/**
 * Identité d'une fiche d'après le nom saisi (déjà mis en forme ou non) : civilité en tête retirée ; société → tout
 * le nom ; un seul mot → nom ; mots tout en capitales (« Jean DUPONT ») → nom ; sinon le dernier mot (avec ses
 * particules : « Jean de La Tour » → « de La Tour ») est le nom, le reste le prénom. Avocat sans civilité : « Maître ».
 * (fonction pure, testée)
 */
export function personIdentity(raw: string, role: string): PersonIdentity {
  const words = formatPersonName(raw).split(" ").filter(Boolean);
  let civilite = "";
  if (words.length > 1 && CIVILITES[key(words[0])]) civilite = CIVILITES[key(words.shift()!)].civilite;
  if (!civilite && (role === "avocat" || role === "commissaire de justice")) civilite = "Maître";
  if (!words.length) return { civilite, prenom: "", nom: "" };
  if (SOCIETES.has(key(words[0])) || words.length === 1) return { civilite: SOCIETES.has(key(words[0])) ? "" : civilite, prenom: "", nom: words.join(" ") };
  const caps = words.filter((w) => w.length > 1 && w === w.toLocaleUpperCase("fr") && /\p{L}/u.test(w));
  if (caps.length && caps.length < words.length) {
    return { civilite, prenom: words.filter((w) => !caps.includes(w)).join(" "), nom: caps.join(" ") };
  }
  // nom : le dernier mot et les particules qui le précèdent
  let i = words.length - 1;
  while (i > 1 && PARTICULES.has(key(words[i - 1]))) i--;
  return { civilite, prenom: words.slice(0, i).join(" "), nom: words.slice(i).join(" ") };
}

/** Propriétés à compléter sur une fiche existante : seulement celles qui sont vides. (fonction pure, testée) */
export function missingIdentity(fm: Record<string, unknown> | null | undefined, id: PersonIdentity): Partial<PersonIdentity> {
  const out: Partial<PersonIdentity> = {};
  const empty = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
  for (const k of ["civilite", "prenom", "nom"] as const) if (id[k] && empty(fm?.[k])) out[k] = id[k];
  return out;
}

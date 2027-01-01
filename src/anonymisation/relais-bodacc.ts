/**
 * Relais BODACC du bac à sable : l'assistant, restreint aux copies anonymisées, interroge les outils `bodacc_*` du
 * serveur MCP « Alex » avec les jetons de sa copie (`EFL_7`) ; le relais — hook de Claude Code
 * (src/relais/claude-hook.ts) ou plugin d'OpenCode (src/relais/opencode-plugin.ts), hors d'Obsidian — remplace les
 * jetons par les vrais noms avant l'appel, demande au serveur de masquer les personnes physiques
 * (`masquer_personnes` : noms marqués ⟦P:…⟧, identifiants ⟦ID:…⟧, adresses, SIREN et n° RG masqués), puis
 * remplace les marques par des jetons avant que le modèle ne voie la réponse. Le vrai nom ne passe jamais par le
 * modèle (vérifié avec Claude Code 2.1 et OpenCode 2.7, voir RELAIS-BODACC.md).
 *
 * Le relais ne charge pas stella : le plugin (qui a le mot de passe et le moteur) écrit dans la carte chiffrée de
 * chaque copie un dictionnaire « relais » (jeton affiché → texte d'origine : {@link jetonsDepuisMappings}), et les
 * clés de carte des copies dans un fichier du plugin (réglage « Recherches BODACC depuis le bac à sable »). Les noms
 * trouvés au BODACC reçoivent des jetons propres au relais (`TEO_B1`), les annonces une référence (`BODACC-3`),
 * rangés dans la même carte : la dé-anonymisation les restitue ({@link restituerRelais}).
 *
 * Logique pure (sans Obsidian ni stella), testée (test/relais-bodacc.test.ts).
 */
import { AnonCarte, AnonManifest, buildManifestNote, parseManifestNote, seal, trigram, unseal, variantLetters } from "./core";

/** Outils du serveur « Alex » relayés (bodacc_referentiel n'a pas de données de personnes). */
export const OUTILS_RELAYES = ["bodacc_rechercher", "bodacc_annonce", "bodacc_entreprise", "bodacc_procedures_collectives", "bodacc_retablissement_personnel"];

/** Paramètre du serveur qui masque les personnes physiques (ajouté par le relais, jamais par le modèle). */
export const MASQUER = "masquer_personnes";
/** Paramètre du relais : nom du dossier de la copie (retiré avant l'appel). */
export const COPIE = "copie";

/** Dictionnaire du relais, dans la carte chiffrée d'une copie. */
export interface RelaisDico {
  /** Jetons de la copie (`EFL_7`, `EFL_7b`) → texte d'origine, exportés de la session stella par le plugin. */
  jetons: Record<string, string>;
  /** Jetons créés par le relais (`TEO_B1`) → nom trouvé au BODACC. */
  noms: Record<string, string>;
  /** Références (`BODACC-3`) → identifiant réel de l'annonce (`A202602384036`). */
  refs: Record<string, string>;
  /** Empreinte de l'archive stella au moment de l'export : le plugin refait `jetons` quand elle change. */
  archive: string;
}

export type CarteRelais = AnonCarte & { relais?: RelaisDico };

/** Fichier des clés du relais (dans le dossier du plugin) : chemin de la copie (relatif au coffre) → clé de carte. */
export interface RelaisCles {
  version: 1;
  copies: Record<string, string>;
}

/** Une copie ouverte par le relais. */
export interface CopieOuverte {
  /** Chemin du dossier de la copie, relatif au coffre. */
  root: string;
  manifest: AnonManifest;
  carte: CarteRelais;
  cle: Uint8Array;
  dico: RelaisDico;
}

const JETON = /\b[A-Z]{3}_(?:\d+[a-z]*|B\d+)\b/g;
const REF = /\bBODACC-\d+\b/g;
const MARQUE_P = /⟦P:([^⟧]*)⟧/g;
const MARQUE_ID = /⟦ID:([^⟧]*)⟧/g;

/**
 * Jetons affichés de la session → texte d'origine, à partir du dictionnaire de stella (`mappings`) et des variantes de
 * casse de la carte : `[PERSON_k3f9_7]` → `EFL_7`, `[PERSON_k3f9_7_2]` → `EFL_7b`. Courriels, téléphones et autres
 * étiquettes ne sont pas repris (ils ne servent pas à une recherche BODACC).
 */
export function jetonsDepuisMappings(mappings: { placeholder: string; original: string }[], sid: string, variantes: Record<string, string>): Record<string, string> {
  const re = new RegExp(`^\\[PERSON_${sid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}_(\\d+)(?:_(\\d+))?\\]$`);
  const base = new Map<string, string>();
  for (const m of mappings) {
    const r = re.exec(m.placeholder);
    if (r && !r[2]) base.set(r[1], m.original);
  }
  const out: Record<string, string> = {};
  const add = (ph: string, original: string) => {
    const r = re.exec(ph);
    const b = r ? base.get(r[1]) : undefined;
    if (r && b !== undefined) out[`${trigram(b)}_${r[1]}${r[2] ? variantLetters(Number(r[2])) : ""}`] = original;
  };
  for (const m of mappings) add(m.placeholder, m.original);
  for (const [ph, original] of Object.entries(variantes)) add(ph, original);
  return out;
}

/** Ouvre une copie (note `_Anonymisation.md` et clé de carte) ; null si illisible ou sans dictionnaire du relais. */
export function ouvrirCopie(root: string, manifestText: string, cle: Uint8Array): CopieOuverte | null {
  const manifest = parseManifestNote(manifestText);
  if (!manifest) return null;
  let carte: CarteRelais;
  try {
    carte = unseal<CarteRelais>(manifest.carte, cle);
  } catch {
    return null;
  }
  if (!carte.relais) return null;
  return { root, manifest, carte, cle, dico: carte.relais };
}

/** Jetons et références cités dans des arguments (chaînes, récursivement). */
function cites(args: unknown): string[] {
  const out: string[] = [];
  chaines(args, (s) => {
    out.push(...(s.match(JETON) ?? []), ...(s.match(REF) ?? []));
    return s;
  });
  return out;
}

/** Applique `f` à chaque chaîne d'une valeur JSON (copie). */
function chaines(v: unknown, f: (s: string) => string): unknown {
  if (typeof v === "string") return f(v);
  if (Array.isArray(v)) return v.map((x) => chaines(x, f));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, chaines(x, f)]));
  return v;
}

const connu = (c: CopieOuverte, t: string) => t in c.dico.jetons || t in c.dico.noms || t in c.dico.refs;

/**
 * Copie visée par un appel : celle nommée par l'argument `copie` (nom du dossier, ou partie du nom), sinon la seule
 * seule copie ouverte, sinon la seule copie qui connaît tous les jetons cités. Erreur lisible par l'assistant sinon.
 */
export function choisirCopie(copies: CopieOuverte[], args: Record<string, unknown>): CopieOuverte | string {
  if (!copies.length) return "Aucune copie anonymisée n'est ouverte au relais BODACC : anonymiser le dossier, et activer « Recherches BODACC depuis le bac à sable » dans les réglages du plugin alex-app.fr.";
  const nom = typeof args[COPIE] === "string" ? (args[COPIE] as string).trim().toLowerCase() : "";
  if (nom) {
    const c = copies.filter((x) => x.root.toLowerCase().includes(nom));
    if (c.length === 1) return c[0];
    return c.length ? `Plusieurs copies correspondent à « ${args[COPIE]} » : préciser le nom complet du dossier de la copie.` : `Aucune copie anonymisée ne correspond à « ${args[COPIE]} ».`;
  }
  if (copies.length === 1) return copies[0];
  const t = cites(args);
  const c = t.length ? copies.filter((x) => t.every((j) => connu(x, j))) : [];
  if (c.length === 1) return c[0];
  return "Préciser la copie anonymisée concernée : ajouter l'argument « copie » (nom du dossier de la copie dans 15 Bac à sable).";
}

/**
 * Arguments de l'appel, désanonymisés : jetons → noms, `BODACC-n` → identifiant réel ; `copie` retiré,
 * `masquer_personnes` ajouté. Erreur lisible si un jeton cité est inconnu de la copie (jamais d'appel avec un jeton).
 */
export function desanonymiser(args: Record<string, unknown>, c: CopieOuverte): { args: Record<string, unknown> } | { erreur: string } {
  const inconnus = cites(args).filter((t) => !connu(c, t));
  if (inconnus.length) return { erreur: `Jeton inconnu de la copie « ${c.root} » : ${[...new Set(inconnus)].join(", ")}. Utiliser les jetons tels qu'ils figurent dans la copie.` };
  const { [COPIE]: _copie, ...reste } = args;
  const out = chaines(reste, (s) =>
    s.replace(REF, (r) => c.dico.refs[r] ?? r).replace(JETON, (t) => c.dico.jetons[t] ?? c.dico.noms[t] ?? t)
  ) as Record<string, unknown>;
  return { args: { ...out, [MASQUER]: true } };
}

/** Forme comparée d'un nom : minuscules, sans accents, « NOM, Prénom » et « Prénom NOM » confondus (mots triés). */
export function cleNom(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[\s,;]+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

/** Jeton d'un nom : celui de la copie ou du relais s'il est connu, sinon un nouveau (`TEO_B1`), ajouté au dictionnaire. */
function jetonDe(c: CopieOuverte, nom: string): string {
  const k = cleNom(nom);
  for (const [t, o] of [...Object.entries(c.dico.jetons), ...Object.entries(c.dico.noms)]) if (cleNom(o) === k) return t;
  const n = Object.keys(c.dico.noms).length + 1;
  const t = `${trigram(nom)}_B${n}`;
  c.dico.noms[t] = nom;
  return t;
}

/** Référence d'une annonce : celle déjà donnée, sinon `BODACC-n` suivante, ajoutée au dictionnaire. */
function refDe(c: CopieOuverte, id: string): string {
  const deja = Object.entries(c.dico.refs).find(([, v]) => v === id);
  if (deja) return deja[0];
  const r = `BODACC-${Object.keys(c.dico.refs).length + 1}`;
  c.dico.refs[r] = id;
  return r;
}

/** Noms de la copie (3 lettres au moins), les plus longs d'abord, pour les remplacer partout dans une réponse. */
function nomsConnus(c: CopieOuverte): [string, string][] {
  return [...Object.entries(c.dico.jetons), ...Object.entries(c.dico.noms)]
    .filter(([, o]) => o.trim().length >= 3)
    .sort((a, b) => b[1].length - a[1].length);
}

const echappe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Réponse du serveur ré-anonymisée : ⟦ID:…⟧ → `BODACC-n`, ⟦P:…⟧ → jeton (connu ou nouveau), puis toute autre
 * occurrence d'un nom connu de la copie → son jeton. `change` : le dictionnaire a reçu de nouveaux jetons ou
 * références (à enregistrer).
 */
export function reanonymiser(texte: string, c: CopieOuverte): { texte: string; change: boolean } {
  const avant = JSON.stringify([c.dico.noms, c.dico.refs]);
  let t = texte.replace(MARQUE_ID, (_m, id: string) => refDe(c, id.trim()));
  t = t.replace(MARQUE_P, (_m, nom: string) => jetonDe(c, nom.trim()));
  for (const [jeton, nom] of nomsConnus(c)) {
    t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${echappe(nom.trim())}(?![\\p{L}\\p{N}])`, "giu"), jeton);
  }
  return { texte: t, change: JSON.stringify([c.dico.noms, c.dico.refs]) !== avant };
}

/** Note `_Anonymisation.md` avec le dictionnaire du relais mis à jour (carte rescellée). */
export function noteAvecDico(c: CopieOuverte): string {
  c.carte.relais = c.dico;
  return buildManifestNote({ ...c.manifest, carte: seal(c.carte, c.cle) });
}

/**
 * Texte restitué dans le dossier d'origine (après la restauration de stella) : jetons du relais → noms,
 * `BODACC-n` → identifiant de l'annonce.
 */
export function restituerRelais(texte: string, dico: RelaisDico | undefined): string {
  if (!dico) return texte;
  return texte.replace(REF, (r) => dico.refs[r] ?? r).replace(/\b[A-Z]{3}_B\d+\b/g, (t) => dico.noms[t] ?? t);
}

/** Texte d'une réponse MCP (chaîne, ou blocs `{type: "text", text}`) transformé bloc par bloc. */
export function surTexte<T>(reponse: T, f: (s: string) => string): T {
  if (typeof reponse === "string") return f(reponse) as T;
  if (Array.isArray(reponse)) return reponse.map((b) => (b && typeof b === "object" && typeof (b as { text?: unknown }).text === "string" ? { ...b, text: f((b as { text: string }).text) } : b)) as T;
  if (reponse && typeof reponse === "object") {
    const o = reponse as Record<string, unknown>;
    const out: Record<string, unknown> = { ...o };
    for (const k of ["content", "output", "text"]) if (k in o) out[k] = surTexte(o[k], f);
    return out as T;
  }
  return reponse;
}

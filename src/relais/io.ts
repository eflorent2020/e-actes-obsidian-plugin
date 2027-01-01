/**
 * Relais BODACC hors d'Obsidian (hook de Claude Code, plugin d'OpenCode) : fichiers du coffre, en Node pur. Les clés
 * de carte des copies sont dans `.obsidian/plugins/alex/relais-bodacc.json` (écrit par le plugin quand le réglage
 * « Recherches BODACC depuis le bac à sable » est actif) ; chaque copie est relue à chaque appel (le plugin peut
 * l'avoir mise à jour), et relue encore juste avant d'y enregistrer de nouveaux jetons.
 */
import * as fs from "fs";
import * as path from "path";
import { COPIE, CopieOuverte, OUTILS_RELAYES, RelaisCles, choisirCopie, desanonymiser, noteAvecDico, ouvrirCopie, reanonymiser } from "../anonymisation/relais-bodacc";

/** Dossier du plugin dans le coffre par défaut (le plugin passe le sien), et fichiers du relais. */
export const PLUGIN_DIR = ".obsidian/plugins/alex";

/** Où lire et écrire : coffre (chemin absolu) et dossier du plugin (relatif au coffre). */
export interface Lieu {
  vault: string;
  pluginDir: string;
}
export const CLES_FILE = "relais-bodacc.json";
export const APPELS_FILE = "relais-bodacc.appels.json";
const MANIFEST = "_Anonymisation.md";

/** Nom court d'un outil relayé (`mcp__alex__bodacc_entreprise`, `bodacc_entreprise`) ; null s'il n'est pas relayé. */
export function outilRelaye(nom: string): string | null {
  const court = nom.replace(/^mcp__alex__/, "");
  return OUTILS_RELAYES.includes(court) ? court : null;
}

function lireCles(l: Lieu): RelaisCles | null {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(l.vault, l.pluginDir, CLES_FILE), "utf8")) as RelaisCles;
    return c && c.version === 1 && c.copies ? c : null;
  } catch {
    return null;
  }
}

function ouvrir(vault: string, root: string, cle: string): CopieOuverte | null {
  try {
    return ouvrirCopie(root, fs.readFileSync(path.join(vault, root, MANIFEST), "utf8"), Buffer.from(cle, "base64"));
  } catch {
    return null;
  }
}

/** Copies ouvertes au relais. */
export function copies(l: Lieu): CopieOuverte[] {
  const cles = lireCles(l);
  if (!cles) return [];
  return Object.entries(cles.copies)
    .map(([root, cle]) => ouvrir(l.vault, root, cle))
    .filter((c): c is CopieOuverte => !!c);
}

/** Appel préparé : arguments désanonymisés et copie visée, ou erreur lisible (l'appel n'a pas lieu). */
export function preparer(l: Lieu, args: Record<string, unknown>): { args: Record<string, unknown>; root: string } | { erreur: string } {
  const c = choisirCopie(copies(l), args ?? {});
  if (typeof c === "string") return { erreur: `Relais BODACC : ${c}` };
  const d = desanonymiser(args ?? {}, c);
  return "erreur" in d ? { erreur: `Relais BODACC : ${d.erreur}` } : { args: d.args, root: c.root };
}

/**
 * Texte d'une réponse ré-anonymisé pour la copie `root` ; les nouveaux jetons et références sont enregistrés dans la
 * copie (relue juste avant). Copie illisible : le texte n'est jamais rendu tel quel.
 */
export function terminer(l: Lieu, root: string, texte: string): string {
  const cles = lireCles(l);
  const c = cles?.copies[root] ? ouvrir(l.vault, root, cles.copies[root]) : null;
  if (!c) return "Relais BODACC : copie anonymisée illisible, réponse retenue (non transmise).";
  const r = reanonymiser(texte, c);
  if (r.change) fs.writeFileSync(path.join(l.vault, root, MANIFEST), noteAvecDico(c), "utf8");
  return r.texte;
}

/** Message rendu à la place d'une réponse dont la copie est inconnue (jamais la réponse brute). */
export const RETENUE = "Relais BODACC : réponse retenue (appel non préparé par le relais). Réessayer en citant la copie (argument « copie »).";

// ------------------------------------------------------------------ appels en cours (hook de Claude Code)

type Appels = Record<string, { root: string; t: number }>;
const appelsPath = (l: Lieu) => path.join(l.vault, l.pluginDir, APPELS_FILE);

function lireAppels(l: Lieu): Appels {
  try {
    return JSON.parse(fs.readFileSync(appelsPath(l), "utf8")) as Appels;
  } catch {
    return {};
  }
}

/** Mémorise la copie d'un appel (entre le hook « avant » et le hook « après ») ; oublie les appels de plus d'une heure. */
export function retenirAppel(l: Lieu, id: string, root: string, now = Date.now()): void {
  const a = Object.fromEntries(Object.entries(lireAppels(l)).filter(([, v]) => now - v.t < 3600_000));
  a[id] = { root, t: now };
  fs.writeFileSync(appelsPath(l), JSON.stringify(a), "utf8");
}

/** Copie d'un appel mémorisé (retiré de la liste) ; null s'il est inconnu. */
export function reprendreAppel(l: Lieu, id: string): string | null {
  const a = lireAppels(l);
  const v = a[id];
  if (!v) return null;
  delete a[id];
  fs.writeFileSync(appelsPath(l), JSON.stringify(a), "utf8");
  return v.root;
}

export { COPIE };

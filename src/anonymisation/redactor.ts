import { NameToken, applyReplacements, contactDetections, contactsFromDisplay, contactsToDisplay, expectedTrigram, findNameDetections, fromDisplay, stellaFriendly, trigram, keepSpans, restoreVariants, subtractSpans, toDisplay, withCaseVariants } from "./core";
import { StellaOperators, StellaSession, restoreWithSession } from "./stella";

/**
 * Anonymisation d'une chaîne dans une session stella, et restauration (sans Obsidian : utilisé par
 * anonymisation/index.ts, et essayé de bout en bout sur des notes réelles hors Obsidian).
 */

/** Session d'anonymisation : session stella + noms à ajouter + variantes de casse (communes à tous les fichiers). */
export interface Redactor {
  session: StellaSession;
  sid: string;
  tokens: NameToken[];
  /** Écritures du numéro de dossier, laissées en clair (caseNumberForms). */
  keep: string[];
  /** Opérateurs de stella : personnes, courriels et téléphones remplacés, le reste gardé (anonymisedLabels). */
  operators?: StellaOperators;
  canon: Map<string, string>;
  variantes: Map<string, string>;
}

export function newRedactor(session: StellaSession, sid: string, tokens: NameToken[], keep: string[] = [], operators?: StellaOperators): Redactor {
  return { session, sid, tokens, keep, operators, canon: new Map(), variantes: new Map() };
}

type Rep = { start: number; end: number; replacement: string };

/**
 * Valide les remplacements prévus, puis les passe par les variantes. Stella range sous un même jeton des textes
 * proches (casse, « Link Financial » / « Link Financial SAS ») et n'en garde qu'un, pas forcément le premier : le
 * texte retenu est relu dans le dictionnaire de la session dès qu'un nouveau jeton apparaît.
 */
function commitWithVariants(r: Redactor, plan: { commit(): void }, items: { text: string; reps: readonly Rep[]; offset: number }[]): Rep[] {
  plan.commit();
  if (items.some((it) => it.reps.some((x) => !r.canon.has(x.replacement))))
    for (const m of (JSON.parse(r.session.toPlaintextJson()) as { mappings?: { placeholder: string; original: string }[] }).mappings ?? [])
      r.canon.set(m.placeholder, m.original);
  const out: Rep[] = [];
  for (const it of items)
    for (const x of withCaseVariants(it.text, it.reps, r.canon, r.variantes)) out.push({ start: it.offset + x.start, end: it.offset + x.end, replacement: x.replacement });
  return out;
}

/** Trigramme de la personne du jeton n° (texte retenu par stella pour le jeton de base). */
const triOf = (r: Redactor) => (n: string) => trigram(r.canon.get(`[PERSON_${r.sid}_${n}]`) ?? "");

/** Jetons de stella → jetons du bac à sable : personnes (`EFL_7`), courriels et téléphones (contactsToDisplay). */
const display = (r: Redactor, text: string) => contactsToDisplay(toDisplay(text, r.sid, triOf(r)), r.sid);

/** Détections ajoutées à celles de stella : noms de l'affaire, courriels et téléphones. */
const detections = (r: Redactor, text: string, idPrefix: string) => [...findNameDetections(text, r.tokens, idPrefix), ...contactDetections(text, `${idPrefix}c`)];

/** Trigramme attendu pour un jeton, pendant l'anonymisation (contrôle des textes d'origine : hasDisplayToken). */
export function redactorExpect(r: Redactor): (ph: string) => string | null {
  return expectedTrigram(r.canon, r.variantes);
}

/**
 * Anonymise une chaîne dans la session (texte ou nom de fichier) ; renvoie le texte (jetons au format du bac à sable,
 * `EFL_7` : toDisplay) et le nombre de remplacements.
 *
 * Personnes, courriels et téléphones sont remplacés (opérateurs `keep` pour le reste : organisations, dates,
 * adresses…). Stella lit le texte où les points des numéros sont des espaces (stellaFriendly, même longueur) ;
 * l'écriture d'origine revient par les variantes.
 * 1. Stella sur le texte entier (ses détections + les noms, courriels et téléphones fournis).
 * 2. Le numéro de dossier reste en clair : un remplacement qui le contient (« DOSSIER 20180145 SAUVAGEON »,
 *    chemin « …/Dossiers/20180145/… ») est annulé, et les morceaux de part et d'autre sont renvoyés à stella.
 * 3. Stella écarte parfois un nom fourni qui chevauche une de ses détections, qu'elle raccourcit ensuite (« 143 Av B.
 *    Buyer 69005 entre famille Ramalho » → adresse « 143 Av B ») : les noms restants sont renvoyés un par un.
 * Les renvois (même session : même jeton qu'ailleurs) portent sur des morceaux du texte d'origine : stella refuse un
 * texte qui contient déjà ses jetons. Toutes les positions sont celles du texte d'origine.
 */
export function redact(r: Redactor, text: string, idPrefix: string): { text: string; count: number } {
  if (!text.trim()) return { text, count: 0 };
  const keeps = keepSpans(text, r.keep);
  const touchesKeep = (x: { start: number; end: number }) => keeps.some(([a, b]) => x.start < b && a < x.end);
  const plain = stellaFriendly(text);
  const plan = r.session.planTextBatchWithCallerDetections({
    inputs: [{ fullText: plain, detections: detections(r, text, idPrefix).filter((d) => !touchesKeep(d)) }],
    operators: r.operators,
  });
  const raw = plan.blocks[0]?.replacements ?? [];
  const reps = commitWithVariants(r, plan, [{ text, reps: raw.filter((x) => !touchesKeep(x)), offset: 0 }]);

  // morceaux à renvoyer : autour du numéro, et noms restants hors des remplacements faits
  const frags = raw.filter(touchesKeep).flatMap((x) => subtractSpans(x.start, x.end, keeps)).filter(([a, b]) => text.slice(a, b).trim());
  const blank = (t: string, spans: [number, number][]) => spans.reduce((acc, [a, b]) => acc.slice(0, a) + " ".repeat(b - a) + acc.slice(b), t);
  const masked = blank(text, [...reps.map((x): [number, number] => [x.start, x.end]), ...keeps, ...frags]);
  const inputs = [
    ...frags.map(([a, b]) => ({ offset: a, fullText: plain.slice(a, b), detections: detections(r, text.slice(a, b), `${idPrefix}k${a}.`) })),
    ...findNameDetections(masked, r.tokens, `${idPrefix}r`).map((d) => ({ offset: d.start, fullText: text.slice(d.start, d.end), detections: [{ ...d, start: 0, end: d.end - d.start }] })),
  ];
  if (!inputs.length) return { text: display(r, applyReplacements(text, reps)), count: reps.length };
  const plan2 = r.session.planTextBatchWithCallerDetections({ inputs: inputs.map(({ fullText, detections }) => ({ fullText, detections })), operators: r.operators });
  const reps2 = commitWithVariants(
    r,
    plan2,
    plan2.blocks.map((b, i) => ({ text: inputs[i].fullText, reps: b.replacements, offset: inputs[i].offset }))
  );
  return { text: display(r, applyReplacements(text, [...reps, ...reps2])), count: reps.length + reps2.length };
}

/** Jeton de base → texte d'origine, d'après le dictionnaire de la session ; lu une fois par session. */
const originalsCache = new WeakMap<StellaSession, Map<string, string>>();
function originalsOf(session: StellaSession): Map<string, string> {
  let m = originalsCache.get(session);
  if (!m) {
    m = new Map(((JSON.parse(session.toPlaintextJson()) as { mappings?: { placeholder: string; original: string }[] }).mappings ?? []).map((x) => [x.placeholder, x.original]));
    originalsCache.set(session, m);
  }
  return m;
}

/**
 * Restaure une chaîne : jetons du bac à sable → format de stella (seulement les jetons de la session dont le
 * trigramme correspond, et ses variantes de casse ; un jeton inconnu reste tel quel), courriels et téléphones,
 * variantes (carte), puis stella.
 */
export function restore(session: StellaSession, sid: string, variantes: Record<string, string>, text: string): string {
  const expect = expectedTrigram(originalsOf(session), { has: (k) => k in variantes });
  return restoreWithSession(session, restoreVariants(contactsFromDisplay(fromDisplay(text, sid, expect), sid), variantes));
}

import { NameToken, applyReplacements, findNameDetections, fromDisplay, keepSpans, restoreVariants, subtractSpans, toDisplay, withCaseVariants } from "./core";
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
  /** Opérateurs de stella : seules les personnes sont remplacées (personsOnly). */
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

/**
 * Anonymise une chaîne dans la session (texte ou nom de fichier) ; renvoie le texte (jetons au format du bac à sable,
 * `PERSON_7_k3f9` : toDisplay) et le nombre de remplacements.
 *
 * Seules les personnes sont remplacées (opérateurs `keep` pour le reste : organisations, dates, adresses…).
 * 1. Stella sur le texte entier (ses détections + les noms fournis).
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
  const plan = r.session.planTextBatchWithCallerDetections({
    inputs: [{ fullText: text, detections: findNameDetections(text, r.tokens, idPrefix).filter((d) => !touchesKeep(d)) }],
    operators: r.operators,
  });
  const raw = plan.blocks[0]?.replacements ?? [];
  const reps = commitWithVariants(r, plan, [{ text, reps: raw.filter((x) => !touchesKeep(x)), offset: 0 }]);

  // morceaux à renvoyer : autour du numéro, et noms restants hors des remplacements faits
  const frags = raw.filter(touchesKeep).flatMap((x) => subtractSpans(x.start, x.end, keeps)).filter(([a, b]) => text.slice(a, b).trim());
  const blank = (t: string, spans: [number, number][]) => spans.reduce((acc, [a, b]) => acc.slice(0, a) + " ".repeat(b - a) + acc.slice(b), t);
  const masked = blank(text, [...reps.map((x): [number, number] => [x.start, x.end]), ...keeps, ...frags]);
  const inputs = [
    ...frags.map(([a, b]) => ({ offset: a, fullText: text.slice(a, b), detections: findNameDetections(text.slice(a, b), r.tokens, `${idPrefix}k${a}.`) })),
    ...findNameDetections(masked, r.tokens, `${idPrefix}r`).map((d) => ({ offset: d.start, fullText: text.slice(d.start, d.end), detections: [{ ...d, start: 0, end: d.end - d.start }] })),
  ];
  if (!inputs.length) return { text: toDisplay(applyReplacements(text, reps), r.sid), count: reps.length };
  const plan2 = r.session.planTextBatchWithCallerDetections({ inputs: inputs.map(({ fullText, detections }) => ({ fullText, detections })), operators: r.operators });
  const reps2 = commitWithVariants(
    r,
    plan2,
    plan2.blocks.map((b, i) => ({ text: inputs[i].fullText, reps: b.replacements, offset: inputs[i].offset }))
  );
  return { text: toDisplay(applyReplacements(text, [...reps, ...reps2]), r.sid), count: reps.length + reps2.length };
}

/** Restaure une chaîne : jetons du bac à sable → format de stella, variantes de casse (carte), puis stella. */
export function restore(session: StellaSession, sid: string, variantes: Record<string, string>, text: string): string {
  return restoreWithSession(session, restoreVariants(fromDisplay(text, sid), variantes));
}

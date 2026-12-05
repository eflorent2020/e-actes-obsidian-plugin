import { TYPE_AGENDA } from "./vocabulaire";

/**
 * Filtre du tableau de bord d'agenda (Agenda.base) : Tous / Échéances / Audiences / Agenda cabinet.
 * Le filtre choisi est une condition ajoutée aux filtres GÉNÉRAUX du fichier .base (`filters.and`) : il
 * s'applique à toutes les vues et reste en place d'une session à l'autre. Les conditions propres à une vue
 * (ex. `type == "echeance"` de « En retard ») ne sont jamais touchées. (fonctions pures, testées)
 */

export const FILTRE_AGENDA = {
  TOUS: "tous",
  ECHEANCES: "echeances",
  AUDIENCES: "audiences",
  CABINET: "cabinet",
} as const;
export type FiltreAgenda = (typeof FILTRE_AGENDA)[keyof typeof FILTRE_AGENDA];

/** Libellés affichés (bouton, menu, commandes). */
export const FILTRE_AGENDA_LABELS: Record<FiltreAgenda, string> = {
  tous: "Tous",
  echeances: "Échéances",
  audiences: "Audiences",
  cabinet: "Agenda cabinet",
};

/** Condition Bases de chaque filtre (aucune pour « Tous »). */
export function filterExpressions(officeFolder: string): Record<Exclude<FiltreAgenda, "tous">, string> {
  return {
    echeances: `type == "${TYPE_AGENDA.ECHEANCE}"`,
    audiences: `type == "${TYPE_AGENDA.AUDIENCE}"`,
    cabinet: `file.inFolder(${JSON.stringify(officeFolder)})`,
  };
}

type BaseDoc = Record<string, unknown>;
const norm = (x: unknown) => (typeof x === "string" ? x.replace(/\s+/g, "") : "");

/** Liste `filters.and` des filtres généraux, ou null si les filtres n'ont pas cette forme. */
function andList(base: BaseDoc): unknown[] | null {
  const f = base.filters as BaseDoc | undefined;
  return f && typeof f === "object" && Array.isArray(f.and) ? (f.and as unknown[]) : null;
}

/** Filtre actuellement en place dans le .base (le premier reconnu), sinon « tous ». */
export function currentFilter(base: BaseDoc, officeFolder: string): FiltreAgenda {
  const list = andList(base) ?? [];
  const exprs = Object.entries(filterExpressions(officeFolder)) as [FiltreAgenda, string][];
  for (const item of list) {
    const hit = exprs.find(([, e]) => norm(e) === norm(item));
    if (hit) return hit[0];
  }
  return FILTRE_AGENDA.TOUS;
}

/** Copie du .base avec le filtre `key` (les conditions des autres filtres de l'agenda sont retirées). */
export function withFilter(base: BaseDoc, key: FiltreAgenda, officeFolder: string): BaseDoc {
  const exprs = filterExpressions(officeFolder);
  const known = new Set(Object.values(exprs).map(norm));
  const list = andList(base);
  let items: unknown[];
  if (list) items = list.filter((i) => !known.has(norm(i)));
  else items = base.filters === undefined || base.filters === null ? [] : [base.filters];
  if (key !== FILTRE_AGENDA.TOUS) items.push(exprs[key]);
  return { ...base, filters: { ...(list ? (base.filters as BaseDoc) : {}), and: items } };
}

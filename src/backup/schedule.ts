/**
 * Quand un fichier modifié part (BACKUP-SPEC.md §7.5) : après 30 secondes sans modification, et au plus tard 5
 * minutes après sa première modification non envoyée (saisie continue). Pure (horloge passée en argument), testée.
 */

export const CALM_MS = 30_000;
export const MAX_WAIT_MS = 5 * 60_000;

export interface Pending {
  /** Première modification non envoyée (ms). */
  firstAt: number;
  /** Dernière modification (ms). */
  lastAt: number;
}

/** Une modification de plus à `now`. */
export const touch = (p: Pending | undefined, now: number): Pending => ({ firstAt: p?.firstAt ?? now, lastAt: now });

/** Moment où ce fichier sera prêt à partir. */
export const readyAt = (p: Pending): number => Math.min(p.lastAt + CALM_MS, p.firstAt + MAX_WAIT_MS);

/** Les fichiers prêts à `now`, et le prochain moment où vérifier (null s'il ne reste rien). */
export function due(pending: Map<string, Pending>, now: number): { ready: string[]; next: number | null } {
  const ready: string[] = [];
  let next: number | null = null;
  for (const [path, p] of pending) {
    const at = readyAt(p);
    if (at <= now) ready.push(path);
    else next = next === null ? at : Math.min(next, at);
  }
  return { ready, next };
}

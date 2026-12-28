/**
 * Mesures de performance (diagnostic de la fluidité, coffre déjà chargé).
 *
 * `timed(label, fn)` chronomètre un appel (synchrone, ou asynchrone : durée jusqu'à la fin de la promesse, attentes
 * comprises) ; `count(label)` compte un déclenchement sans durée ; `gauge(label, valeur)` note une valeur instantanée
 * (ni durée ni compteur, ex. un nombre de règles CSS), affichée à part. Les mesures restent en mémoire (coût négligeable :
 * deux `performance.now()` par appel) ; la commande « Mesures de performance » les affiche, les copie et les remet à
 * zéro. `watchLongTasks` relève les tâches longues (> 50 ms) du fil principal : c'est le gel ressenti, quelle que soit
 * sa cause (plugin, Obsidian, recalcul des styles).
 */

export interface PerfStat {
  label: string;
  calls: number;
  /** Durées en ms (0 pour un simple compteur). */
  total: number;
  max: number;
  last: number;
}

/** Heure du build de main.js (esbuild `define`) : montre que la version mesurée est bien la dernière compilée. */
declare const __BUILD_TIME__: string | undefined;
const BUILD = typeof __BUILD_TIME__ === "string" ? __BUILD_TIME__ : "inconnue";

const stats = new Map<string, PerfStat>();
const gauges = new Map<string, number>();
let since = Date.now();

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

export function record(label: string, ms: number): void {
  const s = stats.get(label) ?? { label, calls: 0, total: 0, max: 0, last: 0 };
  s.calls++;
  s.total += ms;
  s.max = Math.max(s.max, ms);
  s.last = ms;
  stats.set(label, s);
}

export function count(label: string): void {
  record(label, 0);
}

/** Valeur instantanée (ni durée ni compteur) : dernière valeur par libellé, affichée à part des durées. */
export function gauge(label: string, value: number): void {
  gauges.set(label, value);
}

/** Chronomètre `fn` ; une promesse est mesurée jusqu'à sa fin (réussie ou non). */
export function timed<T>(label: string, fn: () => T): T {
  const t0 = now();
  let r: T;
  try {
    r = fn();
  } catch (e) {
    record(label, now() - t0);
    throw e;
  }
  if (r instanceof Promise) return r.finally(() => record(label, now() - t0)) as T;
  record(label, now() - t0);
  return r;
}

/** Mesures triées par durée totale décroissante, puis par nombre d'appels. */
export function perfStats(): PerfStat[] {
  return [...stats.values()].sort((a, b) => b.total - a.total || b.calls - a.calls);
}

/** Valeurs instantanées, triées par libellé. */
export function perfGauges(): [string, number][] {
  return [...gauges.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

export function resetPerf(): void {
  stats.clear();
  gauges.clear();
  since = Date.now();
}

const ms = (v: number): string => (v >= 10 ? Math.round(v).toString() : v.toFixed(1));

/** Tableau texte des mesures (pour la fenêtre, le presse-papiers et la console). (fonction pure, testée) */
export function formatPerf(rows: PerfStat[], sinceMs: number, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs - sinceMs) / 60000));
  const head = `Mesures sur ${minutes} min (durées en ms ; « appels » seul = compteur de déclenchements)`;
  if (!rows.length) return `${head}\n(aucune mesure)`;
  const table = rows.map((r) =>
    r.total === 0
      ? [r.label, String(r.calls), "", "", ""]
      : [r.label, String(r.calls), ms(r.total), ms(r.total / r.calls), ms(r.max)]
  );
  const all = [["mesure", "appels", "total", "moyenne", "max"], ...table];
  const widths = all[0].map((_, i) => Math.max(...all.map((row) => row[i].length)));
  const line = (row: string[]) => row.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join("  ");
  return [head, "", line(all[0]), ...table.map(line)].join("\n");
}

/** Tableau texte des valeurs instantanées (dernière par libellé) ; vide s'il n'y en a aucune. (fonction pure, testée) */
export function formatGauges(rows: [string, number][]): string {
  if (!rows.length) return "";
  const all = [["valeur", "dernière"], ...rows.map(([label, value]) => [label, String(value)])];
  const widths = all[0].map((_, i) => Math.max(...all.map((row) => row[i].length)));
  const line = (row: string[]) => row.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join("  ");
  return ["", ...all.map(line)].join("\n");
}

export function perfReport(): string {
  return `main.js compilé le ${BUILD}\n${formatPerf(perfStats(), since, Date.now())}${formatGauges(perfGauges())}`;
}

/** Tâches longues du fil principal (> 50 ms) ; renvoie la fonction d'arrêt (rien si l'API manque). */
export function watchLongTasks(): () => void {
  if (typeof PerformanceObserver === "undefined" || !PerformanceObserver.supportedEntryTypes?.includes("longtask")) return () => {};
  const obs = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) record(e.duration >= 200 ? "gel · tâche longue > 200 ms" : "gel · tâche longue 50-200 ms", e.duration);
  });
  obs.observe({ entryTypes: ["longtask"] });
  return () => obs.disconnect();
}

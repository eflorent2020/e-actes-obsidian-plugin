// Date helpers working on "YYYY-MM-DD" strings (calendar dates, no time zone).

import { appLocale } from "./locale";

const pad = (n: number): string => String(n).padStart(2, "0");

function toISO(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function fromISO(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return isNaN(d.getTime()) || toISO(d) !== s ? null : d;
}

export function todayISO(): string {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}

/** Accepts a frontmatter value (string, Date) and returns "YYYY-MM-DD" or null. */
export function normalizeDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return toISO(v);
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, 10);
  return fromISO(s) ? s : null;
}

export function addDays(iso: string, n: number): string {
  const d = fromISO(iso);
  if (!d) return iso;
  d.setUTCDate(d.getUTCDate() + n);
  return toISO(d);
}

/** a - b, in days. */
export function diffDays(a: string, b: string): number {
  const da = fromISO(a), db = fromISO(b);
  if (!da || !db) return NaN;
  return Math.round((da.getTime() - db.getTime()) / 86400000);
}

/** Date courte selon la locale (« 15/11/1959 » en fr) ; entrée invalide telle quelle. (fonction pure, testée) */
export function formatDate(iso: string, locale: string = appLocale()): string {
  const d = fromISO(iso);
  return d ? new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(d) : iso;
}

/**
 * Date en toutes lettres selon la locale (« 15 novembre 1959 » en fr, « November 15, 1959 » en en-US) ;
 * « 1er » pour le premier du mois en français ; entrée invalide telle quelle. (fonction pure, testée)
 */
export function formatDateLong(iso: string, locale: string = appLocale()): string {
  const d = fromISO(iso);
  if (!d) return iso;
  const fmt = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  if (locale.toLowerCase().startsWith("fr") && d.getUTCDate() === 1)
    return fmt.formatToParts(d).map((p) => (p.type === "day" ? "1er" : p.value)).join("");
  return fmt.format(d);
}

/** Nom du jour selon la locale (« lundi » en fr) ; entrée invalide → "". (fonction pure, testée) */
export function weekdayName(iso: string, locale: string = appLocale()): string {
  const d = fromISO(iso);
  return d ? new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(d) : "";
}

/** Easter Sunday (anonymous Gregorian algorithm). */
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${pad(month)}-${pad(day)}`;
}

/** French public holidays for a year: date -> name. */
export function holidays(y: number, alsaceMoselle: boolean): Map<string, string> {
  const e = easter(y);
  const h = new Map<string, string>([
    [`${y}-01-01`, "jour de l'an"],
    [addDays(e, 1), "lundi de Pâques"],
    [`${y}-05-01`, "fête du travail"],
    [`${y}-05-08`, "victoire 1945"],
    [addDays(e, 39), "Ascension"],
    [addDays(e, 50), "lundi de Pentecôte"],
    [`${y}-07-14`, "fête nationale"],
    [`${y}-08-15`, "Assomption"],
    [`${y}-11-01`, "Toussaint"],
    [`${y}-11-11`, "armistice 1918"],
    [`${y}-12-25`, "Noël"],
  ]);
  if (alsaceMoselle) {
    h.set(addDays(e, -2), "Vendredi saint (Alsace-Moselle)");
    h.set(`${y}-12-26`, "Saint-Étienne (Alsace-Moselle)");
  }
  return h;
}

/** Returns why a day is not a working day, or null if it is one. */
export function nonWorkingReason(iso: string, alsaceMoselle: boolean): string | null {
  const d = fromISO(iso);
  if (!d) return null;
  const wd = d.getUTCDay();
  if (wd === 6) return "samedi";
  if (wd === 0) return "dimanche";
  const name = holidays(d.getUTCFullYear(), alsaceMoselle).get(iso);
  return name ? `jour férié (${name})` : null;
}

export type Unit = "jours" | "semaines" | "mois" | "ans";

export function parseUnit(s: string): Unit | null {
  const t = s.trim().toLowerCase();
  if (/^jours?$/.test(t)) return "jours";
  if (/^semaines?$/.test(t)) return "semaines";
  if (t === "mois") return "mois";
  if (/^(ans?|années?)$/.test(t)) return "ans";
  return null;
}

function addMonths641(iso: string, months: number): string {
  const d = fromISO(iso);
  if (!d) return iso;
  const total = d.getUTCMonth() + months;
  const y = d.getUTCFullYear() + Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return toISO(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay))));
}

export interface DeadlineResult {
  /** Date before the art. 642 extension. */
  brut: string;
  /** Final date after extension to the next working day. */
  final: string;
  /** Human-readable explanation of the computation. */
  explication: string;
}

/**
 * Computes a procedural deadline under art. 641 and 642 CPC.
 * The starting day is not counted; months/years expire on the same day number
 * (or the last day of the month); a deadline ending on a non-working day is
 * extended to the next working day. Distance extensions are NOT applied.
 */
export function computeDeadline(start: string, n: number, unit: Unit, alsaceMoselle: boolean): DeadlineResult | null {
  if (!normalizeDate(start) || !isFinite(n) || n < 0) return null;
  let brut: string;
  if (unit === "jours") brut = addDays(start, n);
  else if (unit === "semaines") brut = addDays(start, 7 * n);
  else if (unit === "mois") brut = addMonths641(start, n);
  else brut = addMonths641(start, 12 * n);

  const parts = [`Départ le ${formatDate(start)} + ${n} ${unit} (art. 641 CPC) → ${weekdayName(brut)} ${formatDate(brut)}`];
  let final = brut;
  let reason = nonWorkingReason(final, alsaceMoselle);
  while (reason) {
    parts.push(`${formatDate(final)} : ${reason}`);
    final = addDays(final, 1);
    reason = nonWorkingReason(final, alsaceMoselle);
  }
  if (final !== brut) parts.push(`prorogé au ${weekdayName(final)} ${formatDate(final)} (art. 642 CPC)`);
  return { brut, final, explication: parts.join(" ; ") };
}

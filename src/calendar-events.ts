import { AgendaItem, isActive } from "./agenda";
import { addDays, diffDays } from "./dates";

/**
 * Événements de calendrier tirés de l'agenda : calcul commun à l'export .ics (ics.ts) et à la synchronisation
 * Outlook (outlook-calendar.ts), qui ne font que les mettre en forme.
 * Retenus : échéances et audiences actives datées, y compris celles des 30 derniers jours (restent visibles).
 * Logique pure, testée (test/agenda-sync.test.ts).
 */

/** Calendrier exporté (fichier .ics, agenda Outlook) : valeurs fixes, plus des réglages. */
export const CALENDAR_DEFAULTS = { anonymize: false, hearingDurationMinutes: 60 } as const;

export interface CalendarOptions {
  /** Titre réduit au numéro de dossier et à la nature ; ni description ni lieu. */
  anonymize: boolean;
  hearingDurationMinutes: number;
  vaultName: string;
}

/** Date et heure locales (« AAAA-MM-JJ », « HH:MM » ; heure "" pour une journée entière). */
export interface LocalTime {
  date: string;
  time: string;
}

export interface CalendarEvent {
  item: AgendaItem;
  /** Chemin de la note : identifiant stable. */
  id: string;
  summary: string;
  /** Audience avec une heure : rendez-vous minuté ; sinon journée entière. */
  timed: boolean;
  start: LocalTime;
  /** Fin : durée d'audience après le début, ou lendemain (journée entière). */
  end: LocalTime;
  /** Lignes de description (vide si anonymisé). */
  description: string[];
  /** Juridiction, salle ("" si anonymisé). */
  location: string;
  /** Importance : échéance fatale haute, interne basse ; le reste normale. */
  level: "high" | "normal" | "low";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Date et heure `minutes` après `date` à `hhmm` (passage au lendemain compris). (fonction pure, testée) */
export function afterMinutes(date: string, hhmm: string, minutes: number): LocalTime {
  const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10));
  let total = h * 60 + m + minutes;
  let d = date;
  while (total >= 1440) {
    total -= 1440;
    d = addDays(d, 1);
  }
  return { date: d, time: `${pad(Math.floor(total / 60))}:${pad(total % 60)}` };
}

function summaryOf(it: AgendaItem, anonymize: boolean): string {
  const label = it.kind === "echeance" ? "Échéance" : "Audience";
  const crit = it.kind === "echeance" && it.criticite === "fatale" ? " ⚠ FATALE" : "";
  return anonymize
    ? `[${label}${crit}] ${it.caseFolder ? it.caseFolder.split(" ")[0] : "Cabinet"} - ${it.nature || label.toLowerCase()}`
    : `[${label}${crit}] ${it.caseLabel} - ${it.titre}`;
}

function descriptionOf(it: AgendaItem, o: CalendarOptions): string[] {
  if (o.anonymize) return [];
  const out: string[] = [];
  if (it.kind === "echeance") {
    out.push(`Criticité : ${it.criticite}`);
    if (it.aVerifier) out.push("⚠ Date calculée, à vérifier");
  } else if (it.nature) out.push(`Objet : ${it.nature}`);
  out.push(`obsidian://open?vault=${encodeURIComponent(o.vaultName)}&file=${encodeURIComponent(it.file.path)}`);
  return out;
}

function levelOf(it: AgendaItem): CalendarEvent["level"] {
  if (it.kind !== "echeance") return "normal";
  return it.criticite === "fatale" ? "high" : it.criticite === "interne" ? "low" : "normal";
}

/** Événement d'une échéance ou audience datée. */
function eventOf(it: AgendaItem & { date: string }, o: CalendarOptions): CalendarEvent {
  const time = /^\d{1,2}:\d{2}$/.test(it.heure) ? it.heure.padStart(5, "0") : "";
  const timed = it.kind === "audience" && !!time;
  return {
    item: it,
    id: it.file.path,
    summary: summaryOf(it, o.anonymize),
    timed,
    start: { date: it.date, time: timed ? time : "" },
    end: timed ? afterMinutes(it.date, time, o.hearingDurationMinutes) : { date: addDays(it.date, 1), time: "" },
    description: descriptionOf(it, o),
    location: o.anonymize ? "" : [it.juridiction, it.salle].filter(Boolean).join(", "),
    level: levelOf(it),
  };
}

/** Événements à publier, dans l'ordre de l'agenda. (fonction pure, testée) */
export function calendarEvents(items: AgendaItem[], o: CalendarOptions, today: string): CalendarEvent[] {
  return items
    .filter((it): it is AgendaItem & { date: string } => !!it.date && isActive(it) && diffDays(it.date, today) >= -30)
    .map((it) => eventOf(it, o));
}

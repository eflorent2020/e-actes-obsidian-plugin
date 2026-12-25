import type { AgendaItem } from "./agenda";
import { CalendarEvent, CalendarOptions, LocalTime, calendarEvents } from "./calendar-events";
import { todayISO } from "./dates";

export type IcsOptions = CalendarOptions;

function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Folds content lines to 75 octets (RFC 5545 §3.1). */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const l = enc.encode(ch).length;
    if (len + l > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      len = 0;
    }
    cur += ch;
    len += l;
  }
  out.push(cur);
  return out.join("\r\n ");
}

function hash(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x1505;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = (Math.imul(h2, 33) + c) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

const compact = (iso: string): string => iso.replace(/-/g, "");

function stamp(): string {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** « AAAA-MM-JJ » + « HH:MM » → « AAAAMMJJTHHMM00 » (heure locale « flottante »). */
const dateTime = (t: LocalTime): string => `${compact(t.date)}T${t.time.replace(":", "")}00`;

const PRIORITY: Record<CalendarEvent["level"], number> = { high: 1, normal: 5, low: 9 };

/** Lignes VEVENT d'un événement (avec ses alarmes : une par rappel de la note). */
function vevent(e: CalendarEvent, now: string): string[] {
  const ev: string[] = ["BEGIN:VEVENT", `UID:${hash(e.id)}@gestion-dossiers`, `DTSTAMP:${now}`];
  if (e.timed) ev.push(`DTSTART:${dateTime(e.start)}`, `DTEND:${dateTime(e.end)}`);
  else ev.push(`DTSTART;VALUE=DATE:${compact(e.start.date)}`, `DTEND;VALUE=DATE:${compact(e.end.date)}`, "TRANSP:TRANSPARENT");
  ev.push(`SUMMARY:${esc(e.summary)}`);
  if (e.description.length) ev.push(`DESCRIPTION:${esc(e.description.join("\n"))}`);
  if (e.location) ev.push(`LOCATION:${esc(e.location)}`);
  if (e.item.kind === "echeance") ev.push(`PRIORITY:${PRIORITY[e.level]}`);
  for (const r of e.item.rappels)
    ev.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.summary)}`, r === 0 ? "TRIGGER:PT0S" : `TRIGGER:-P${r}D`, "END:VALARM");
  ev.push("END:VEVENT");
  return ev;
}

/**
 * Calendrier des échéances et audiences actives (et de celles des 30 derniers jours, qui restent visibles).
 * Heures locales « flottantes ». Événements : calendar-events.ts ; ici seulement la mise en forme RFC 5545.
 * (fonction pure, testée ; `today` injecté pour les tests)
 */
export function buildIcs(items: AgendaItem[], o: IcsOptions, today = todayISO()): string {
  const now = stamp();
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//alex-app.fr//Obsidian//FR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Agenda du cabinet",
  ];
  for (const e of calendarEvents(items, o, today)) lines.push(...vevent(e, now));
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

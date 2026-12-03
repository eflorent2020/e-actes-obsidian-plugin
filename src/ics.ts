import { AgendaItem, isActive } from "./agenda";
import { addDays, diffDays, todayISO } from "./dates";

export interface IcsOptions {
  anonymize: boolean;
  hearingDurationMinutes: number;
  vaultName: string;
}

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

function addMinutes(date: string, hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10));
  let total = h * 60 + m + minutes;
  let d = date;
  while (total >= 1440) {
    total -= 1440;
    d = addDays(d, 1);
  }
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${compact(d)}T${hh}${mm}00`;
}

/**
 * Builds a calendar of active deadlines and hearings (and those of the last
 * 30 days, so that recent ones stay visible). Times are floating local times.
 */
export function buildIcs(items: AgendaItem[], o: IcsOptions): string {
  const today = todayISO();
  const now = stamp();
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Fallkasten//Obsidian//FR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Agenda du cabinet",
  ];

  for (const it of items) {
    if (!it.date || !isActive(it) || diffDays(it.date, today) < -30) continue;
    const label = it.kind === "echeance" ? "Échéance" : "Audience";
    const crit = it.kind === "echeance" && it.criticite === "fatale" ? " ⚠ FATALE" : "";
    const summary = o.anonymize
      ? `[${label}${crit}] ${it.caseFolder ? it.caseFolder.split(" ")[0] : "Cabinet"} - ${it.nature || label.toLowerCase()}`
      : `[${label}${crit}] ${it.caseLabel} - ${it.titre}`;

    const ev: string[] = ["BEGIN:VEVENT", `UID:${hash(it.file.path)}@gestion-dossiers`, `DTSTAMP:${now}`];
    const time = /^\d{1,2}:\d{2}$/.test(it.heure) ? it.heure.padStart(5, "0") : "";
    if (it.kind === "audience" && time) {
      ev.push(`DTSTART:${addMinutes(it.date, time, 0)}`, `DTEND:${addMinutes(it.date, time, o.hearingDurationMinutes)}`);
    } else {
      ev.push(`DTSTART;VALUE=DATE:${compact(it.date)}`, `DTEND;VALUE=DATE:${compact(addDays(it.date, 1))}`, "TRANSP:TRANSPARENT");
    }
    ev.push(`SUMMARY:${esc(summary)}`);

    if (!o.anonymize) {
      const desc: string[] = [];
      if (it.kind === "echeance") {
        desc.push(`Criticité : ${it.criticite}`);
        if (it.fondement) desc.push(`Fondement : ${it.fondement}`);
        if (it.aVerifier) desc.push("⚠ Date calculée, à vérifier");
      } else if (it.nature) desc.push(`Objet : ${it.nature}`);
      desc.push(`obsidian://open?vault=${encodeURIComponent(o.vaultName)}&file=${encodeURIComponent(it.file.path)}`);
      ev.push(`DESCRIPTION:${esc(desc.join("\n"))}`);
      const loc = [it.juridiction, it.salle].filter(Boolean).join(", ");
      if (loc) ev.push(`LOCATION:${esc(loc)}`);
    }
    if (it.kind === "echeance") ev.push(`PRIORITY:${it.criticite === "fatale" ? 1 : it.criticite === "interne" ? 9 : 5}`);

    for (const r of it.rappels) {
      ev.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(summary)}`, r === 0 ? "TRIGGER:PT0S" : `TRIGGER:-P${r}D`, "END:VALARM");
    }
    ev.push("END:VEVENT");
    lines.push(...ev);
  }

  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

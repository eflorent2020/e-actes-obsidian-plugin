import { Notice } from "obsidian";
import type FallkastenPlugin from "./main";
import { AgendaItem, isActive } from "./agenda";
import { addDays, diffDays, todayISO } from "./dates";
import { outlookAvailable, runScript } from "./mail";

/**
 * Synchronisation de l'agenda vers Outlook classique (Windows) : les échéances et audiences actives (et celles des
 * 30 derniers jours, comme l'export .ics) deviennent des rendez-vous d'un calendrier Outlook dédié. Le script crée,
 * met à jour et retire les rendez-vous qu'il a lui-même créés (repérés par une propriété cachée) ; il ne touche à rien d'autre.
 */

export interface OutlookEvent {
  id: string; // chemin de la note : clé stable
  subject: string;
  allDay: boolean;
  start: string; // « AAAA-MM-JJTHH:MM » (heure locale)
  end: string;
  location: string;
  body: string;
  reminderMinutes: number; // avant le début ; un seul rappel par rendez-vous dans Outlook
  importance: 0 | 1 | 2; // faible / normale / haute
  busy: boolean;
}

export interface OutlookEventOptions {
  anonymize: boolean;
  hearingDurationMinutes: number;
  vaultName: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Heure de fin d'une audience : « AAAA-MM-JJTHH:MM ». */
function plusMinutes(date: string, hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10));
  let total = h * 60 + m + minutes;
  let d = date;
  while (total >= 1440) {
    total -= 1440;
    d = addDays(d, 1);
  }
  return `${d}T${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/**
 * Rendez-vous à créer dans Outlook (fonction pure, testée). Rappel = prochain rappel de la note :
 * à 9 h ce jour-là pour une échéance (journée entière), à l'heure de l'audience N jours avant pour une audience.
 */
export function buildOutlookEvents(items: AgendaItem[], o: OutlookEventOptions, today = todayISO()): OutlookEvent[] {
  const out: OutlookEvent[] = [];
  for (const it of items) {
    if (!it.date || !isActive(it) || diffDays(it.date, today) < -30) continue;
    const label = it.kind === "echeance" ? "Échéance" : "Audience";
    const crit = it.kind === "echeance" && it.criticite === "fatale" ? " ⚠ FATALE" : "";
    const subject = o.anonymize
      ? `[${label}${crit}] ${it.caseFolder ? it.caseFolder.split(" ")[0] : "Cabinet"} - ${it.nature || label.toLowerCase()}`
      : `[${label}${crit}] ${it.caseLabel} - ${it.titre}`;
    const time = /^\d{1,2}:\d{2}$/.test(it.heure) ? it.heure.padStart(5, "0") : "";
    const timed = it.kind === "audience" && !!time;
    const daysBefore = Math.max(0, diffDays(it.date, it.prochainRappel ?? it.date));
    const reminderMinutes = timed ? (daysBefore ? daysBefore * 1440 : 60) : daysBefore ? daysBefore * 1440 - 9 * 60 : 0;
    const body: string[] = [];
    if (!o.anonymize) {
      if (it.kind === "echeance") {
        body.push(`Criticité : ${it.criticite}`);
        if (it.fondement) body.push(`Fondement : ${it.fondement}`);
        if (it.aVerifier) body.push("⚠ Date calculée, à vérifier");
      } else if (it.nature) body.push(`Objet : ${it.nature}`);
      body.push(`obsidian://open?vault=${encodeURIComponent(o.vaultName)}&file=${encodeURIComponent(it.file.path)}`);
    }
    body.push("Créé par Fallkasten (Obsidian) : modifier la note, pas ce rendez-vous.");
    out.push({
      id: it.file.path,
      subject,
      allDay: !timed,
      start: timed ? `${it.date}T${time}` : `${it.date}T00:00`,
      end: timed ? plusMinutes(it.date, time, o.hearingDurationMinutes) : `${addDays(it.date, 1)}T00:00`,
      location: o.anonymize ? "" : [it.juridiction, it.salle].filter(Boolean).join(", "),
      body: body.join("\r\n"),
      reminderMinutes,
      importance: it.kind === "echeance" ? (it.criticite === "fatale" ? 2 : it.criticite === "interne" ? 0 : 1) : 1,
      busy: timed,
    });
  }
  return out;
}

interface CalendarResult {
  status: "ok" | "outlook_closed" | "error";
  message?: string;
  folderPath?: string;
  created?: number;
  updated?: number;
  deleted?: number;
  errors?: string[] | string;
}

let lastSent = "";
let running = false;

/**
 * Envoie l'agenda à Outlook. Automatique (`manual = false`) : seulement si Outlook est déjà ouvert et si l'agenda a changé.
 * Commande (`manual = true`) : ouvre Outlook au besoin et affiche le résultat.
 */
export async function syncOutlookCalendar(plugin: FallkastenPlugin, manual: boolean): Promise<void> {
  const s = plugin.settings;
  if (!outlookAvailable()) {
    if (manual) new Notice("La synchronisation avec Outlook n'est disponible qu'avec Outlook classique sous Windows.");
    return;
  }
  const events = buildOutlookEvents(plugin.items, { anonymize: s.icsAnonymize, hearingDurationMinutes: s.hearingDurationMinutes, vaultName: plugin.app.vault.getName() });
  const payload = { folderName: s.outlookCalendarName, launch: manual, events };
  const key = JSON.stringify(payload.events) + s.outlookCalendarName;
  if (!manual && key === lastSent) return; // rien n'a changé depuis la dernière synchronisation réussie
  if (running) {
    if (manual) new Notice("Une synchronisation avec Outlook est déjà en cours.");
    return;
  }
  running = true;
  let res: CalendarResult;
  try {
    res = await runScript<CalendarResult>(plugin, "calendar", payload);
  } finally {
    running = false;
  }
  const errors = res.errors ? (Array.isArray(res.errors) ? res.errors : [res.errors]) : [];
  if (res.status === "ok") {
    lastSent = key;
    const summary = `${events.length} rendez-vous dans « ${s.outlookCalendarName} » (${res.created ?? 0} créé(s), ${res.updated ?? 0} mis à jour, ${res.deleted ?? 0} retiré(s))`;
    await plugin.log(errors.length ? "warn" : "info", "agenda outlook", `${summary}${errors.length ? ` | erreurs : ${errors.join(" ; ")}` : ""}`);
    if (manual) new Notice(`📅 Outlook : ${summary}.`);
    if (errors.length) new Notice(`Agenda Outlook, ${errors.length} erreur(s) :\n• ${errors.join("\n• ")}`, 0);
  } else if (res.status === "outlook_closed") {
    if (manual) new Notice("Outlook n'a pas pu être ouvert.");
  } else {
    await plugin.log("error", "agenda outlook", res.message ?? "erreur inconnue");
    if (manual) new Notice(`Synchronisation Outlook impossible : ${res.message ?? "erreur inconnue"}`);
  }
}

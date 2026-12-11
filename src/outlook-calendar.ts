import { Notice } from "obsidian";
import type FallkastenPlugin from "./main";
import type { AgendaItem } from "./agenda";
import { CalendarEvent, CalendarOptions, LocalTime, calendarEvents } from "./calendar-events";
import { diffDays, todayISO } from "./dates";
import { outlookAvailable, runScript } from "./mail";
import { mailBackendOf } from "./settings";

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

export type OutlookEventOptions = CalendarOptions;

/** « AAAA-MM-JJTHH:MM » ; journée entière : minuit. */
const localTime = (t: LocalTime): string => `${t.date}T${t.time || "00:00"}`;

const IMPORTANCE: Record<CalendarEvent["level"], OutlookEvent["importance"]> = { high: 2, normal: 1, low: 0 };

/** Rappel unique d'Outlook, en minutes avant le début : prochain rappel de la note (9 h ce jour-là pour une journée entière). */
function reminderMinutes(e: CalendarEvent): number {
  const daysBefore = Math.max(0, diffDays(e.start.date, e.item.prochainRappel ?? e.start.date));
  if (e.timed) return daysBefore ? daysBefore * 1440 : 60;
  return daysBefore ? daysBefore * 1440 - 9 * 60 : 0;
}

const FOOTER = "Créé par Fallkasten (Obsidian) : modifier la note, pas ce rendez-vous.";

/**
 * Rendez-vous à créer dans Outlook (fonction pure, testée). Rappel = prochain rappel de la note :
 * à 9 h ce jour-là pour une échéance (journée entière), à l'heure de l'audience N jours avant pour une audience.
 */
export function buildOutlookEvents(items: AgendaItem[], o: OutlookEventOptions, today = todayISO()): OutlookEvent[] {
  return calendarEvents(items, o, today).map((e) => ({
    id: e.id,
    subject: e.summary,
    allDay: !e.timed,
    start: localTime(e.start),
    end: localTime(e.end),
    location: e.location,
    body: [...e.description, FOOTER].join("\r\n"),
    reminderMinutes: reminderMinutes(e),
    importance: IMPORTANCE[e.level],
    busy: e.timed,
  }));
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
  if (mailBackendOf(s) !== "outlook") {
    if (manual) new Notice("Messagerie IMAP choisie dans les réglages : la synchronisation de l'agenda avec Outlook est désactivée.");
    return;
  }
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

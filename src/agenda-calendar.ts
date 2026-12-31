import { addDays } from "./dates";
import { isActive, type AgendaItem } from "./agenda";
import { appLocale } from "./locale";
import { AUDIENCE_COULEUR, isColor } from "./couleurs";

/**
 * Vue « Calendrier » du tableau de bord d'agenda (Agenda.base) : calculs sans Obsidian (fonctions pures, testées).
 * Affichage : ui/agenda-calendar-view.ts (vue Bases enregistrée par le plugin).
 */

/** Type de la vue Bases (clé `type` dans le fichier .base). */
export const CALENDAR_VIEW_TYPE = "alex-calendrier";

export type CalendarMode = "mois" | "semaine";

/** Lundi de la semaine de `iso` (semaine du lundi au dimanche, usage français). */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 = dimanche
  return addDays(iso, d === 0 ? -6 : 1 - d);
}

/** Les 7 jours de la semaine de `iso`, du lundi au dimanche. */
export function weekDays(iso: string): string[] {
  const monday = mondayOf(iso);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Grille du mois de `iso` : 6 semaines de 7 jours (42 dates), à partir du lundi de la semaine du 1er. */
export function monthGrid(iso: string): string[] {
  const start = mondayOf(`${iso.slice(0, 7)}-01`);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Même jour, `n` mois plus tard (jour ramené au dernier du mois s'il n'existe pas : 31 janvier + 1 → 28/29 février). */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** Période affichée après un clic sur « précédent » (-1) ou « suivant » (+1). */
export function shiftAnchor(iso: string, mode: CalendarMode, step: -1 | 1): string {
  return mode === "mois" ? addMonths(iso, step) : addDays(iso, 7 * step);
}

/** Élément d'agenda groupé par jour : actifs d'abord par heure (sans heure en tête), puis échus / faits. */
export function itemsByDay(items: AgendaItem[]): Map<string, AgendaItem[]> {
  const out = new Map<string, AgendaItem[]>();
  for (const it of items) {
    if (!it.date) continue;
    const list = out.get(it.date) ?? [];
    list.push(it);
    out.set(it.date, list);
  }
  const rank = (it: AgendaItem) => (isActive(it) ? 0 : 1);
  for (const list of out.values()) list.sort((a, b) => rank(a) - rank(b) || a.heure.localeCompare(b.heure) || a.titre.localeCompare(b.titre));
  return out;
}

/**
 * Classe de couleur d'un élément : audience, ou criticité d'une échéance (fatale / importante / interne) ; échéance
 * active dépassée : retard ; élément fait, tenu, renvoyé… : fait.
 */
export function itemClass(it: AgendaItem, today: string): string {
  if (!isActive(it)) return "is-done";
  if (it.kind === "echeance" && it.date && it.date < today) return "is-late";
  return it.kind === "audience" ? "is-audience" : `is-${it.criticite || "importante"}`;
}

/**
 * Couleur propre d'un élément : audience (rouge), ou couleur de l'action de l'échéance (`actionColors` : code de
 * l'action en minuscules → #rrggbb, catalogue des actions) ; null : couleur de la criticité (itemClass).
 */
export function itemColor(it: AgendaItem, actionColors: Map<string, string>): string | null {
  if (it.kind === "audience") return AUDIENCE_COULEUR;
  const c = it.nature ? actionColors.get(it.nature.trim().toLowerCase()) : undefined;
  return c && isColor(c) ? c : null;
}

/** Libellé court d'un élément dans une case : heure, numéro de dossier, titre. */
export function itemLabel(it: AgendaItem): string {
  const num = it.caseFolder ? it.caseFolder.split(" ")[0] : "";
  return [it.heure, num, it.titre].filter(Boolean).join(" ");
}

/** Titre de la période : « décembre 2026 », ou « 28 déc. – 3 janv. 2027 » pour une semaine. */
export function periodTitle(iso: string, mode: CalendarMode, locale: string = appLocale()): string {
  const date = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", ...o });
  if (mode === "mois") return date(iso, { month: "long", year: "numeric" });
  const days = weekDays(iso);
  return `${date(days[0], { day: "numeric", month: "short" })} – ${date(days[6], { day: "numeric", month: "short", year: "numeric" })}`;
}

/** Vue « Calendrier » d'Agenda.base : toutes les échéances et audiences (faites comprises, atténuées). */
export const CALENDAR_VIEW = { type: CALENDAR_VIEW_TYPE, name: "Calendrier" };

/**
 * Fichier .base (objet YAML) avec la vue Calendrier en PREMIER (vue par défaut d'une base : la première de la liste) :
 * ajoutée si elle manque, déplacée si elle est plus loin (réglages de la vue gardés) ; null si elle est déjà
 * première ou si le fichier n'a pas la forme attendue (`views` : liste).
 */
export function withCalendarView(doc: Record<string, unknown>): Record<string, unknown> | null {
  const views = doc.views;
  if (!Array.isArray(views)) return null;
  const i = views.findIndex((v) => (v as { type?: unknown } | null)?.type === CALENDAR_VIEW_TYPE);
  if (i === 0) return null;
  const cal = i > 0 ? views[i] : { ...CALENDAR_VIEW };
  return { ...doc, views: [cal, ...views.filter((_, j) => j !== i)] };
}

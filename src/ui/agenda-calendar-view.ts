import { BasesView, Keymap, Menu, setIcon, type QueryController } from "obsidian";
import type AlexPlugin from "../main";
import { collectItems, type AgendaItem } from "../agenda";
import { isColor, rgbOf } from "../couleurs";
import { nonWorkingReason, todayISO } from "../dates";
import { appLocale } from "../locale";
import {
  CALENDAR_VIEW_TYPE,
  itemClass,
  itemColor,
  itemLabel,
  itemsByDay,
  monthGrid,
  periodTitle,
  shiftAnchor,
  weekDays,
  type CalendarMode,
} from "../agenda-calendar";

/**
 * Vue Bases « Calendrier » (onglet du tableau de bord Agenda.base) : échéances et audiences de la base (mêmes filtres
 * que les autres onglets, filtre « Tous / Échéances / Audiences / Agenda cabinet » compris) sur un mois ou une semaine.
 *  - couleur : celle de l'action de l'échéance (catalogue des actions, propriété `couleur`), audience en rouge, à
 *    défaut celle de la criticité ; échéance fatale en gras ; retard en rouge ; fait / tenu / renvoyé… atténué ;
 *  - clic : ouvre la note (Ctrl/Cmd : nouvel onglet) ; clic droit : menu du fichier (entrées alex-app.fr : Fait,
 *    Renvoyer l'audience…) ; « +N » d'un jour du mois : ouvre la semaine de ce jour ;
 *  - mode (mois / semaine) retenu dans la vue (.base) ; période affichée : en mémoire, aujourd'hui à l'ouverture.
 * Calculs : src/agenda-calendar.ts. Enregistrée par main.ts (API registerBasesView, Obsidian 1.10+).
 */

/** Éléments affichés par case du mois, au-delà : « +N ». */
const MAX_PER_DAY = 4;

export class AgendaCalendarView extends BasesView {
  type = CALENDAR_VIEW_TYPE;
  private el: HTMLElement;
  private anchor = todayISO();

  constructor(controller: QueryController, containerEl: HTMLElement, private plugin: AlexPlugin) {
    super(controller);
    this.el = containerEl.createDiv({ cls: "lcm-calendar" });
  }

  onDataUpdated(): void {
    this.render();
  }

  private get mode(): CalendarMode {
    return this.config.get("mode") === "semaine" ? "semaine" : "mois";
  }

  /** Échéances et audiences de la base (fichiers retenus par ses filtres). */
  private items(): AgendaItem[] {
    const paths = new Set(this.data.data.map((e) => e.file.path));
    return collectItems(this.app, this.plugin.settings).filter((it) => paths.has(it.file.path));
  }

  /** Couleurs des actions du catalogue : code en minuscules → #rrggbb. */
  private actionColors(): Map<string, string> {
    const dir = this.plugin.settings.actionsFolder.replace(/\/+$/, "") + "/";
    const out = new Map<string, string>();
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(dir)) continue;
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (fm?.type === "action" && isColor(fm.couleur)) out.set(String(fm.code ?? f.basename).trim().toLowerCase(), fm.couleur.trim());
    }
    return out;
  }

  private colors = new Map<string, string>();

  private render(): void {
    const today = todayISO();
    this.colors = this.actionColors();
    const byDay = itemsByDay(this.items());
    this.el.empty();
    this.header();
    if (this.mode === "mois") this.month(byDay, today);
    else this.week(byDay, today);
  }

  private header(): void {
    const bar = this.el.createDiv({ cls: "lcm-cal-header" });
    const button = (icon: string, label: string, run: () => void) => {
      const b = bar.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
      setIcon(b, icon);
      b.onclick = run;
    };
    button("chevron-left", this.mode === "mois" ? "Mois précédent" : "Semaine précédente", () => this.go(shiftAnchor(this.anchor, this.mode, -1)));
    bar.createEl("button", { text: "Aujourd'hui" }).onclick = () => this.go(todayISO());
    button("chevron-right", this.mode === "mois" ? "Mois suivant" : "Semaine suivante", () => this.go(shiftAnchor(this.anchor, this.mode, 1)));
    bar.createDiv({ cls: "lcm-cal-title", text: periodTitle(this.anchor, this.mode) });
    const modes = bar.createDiv({ cls: "lcm-cal-modes" });
    for (const [m, label] of [["mois", "Mois"], ["semaine", "Semaine"]] as const) {
      const b = modes.createEl("button", { text: label, cls: m === this.mode ? "is-active" : "" });
      b.onclick = () => {
        this.config.set("mode", m);
        this.render();
      };
    }
  }

  private go(anchor: string): void {
    this.anchor = anchor;
    this.render();
  }

  /** En-têtes des jours (lun. … dim.), dans la langue d'Obsidian. */
  private weekdayHeaders(grid: HTMLElement, days: string[], withDate: boolean): void {
    for (const d of days) {
      const date = new Date(`${d}T12:00:00Z`);
      const name = date.toLocaleDateString(appLocale(), { timeZone: "UTC", weekday: "short" });
      grid.createDiv({ cls: "lcm-cal-weekday", text: withDate ? `${name} ${date.getUTCDate()}` : name });
    }
  }

  private dayClasses(day: string, today: string, extra = ""): string {
    const cls = ["lcm-cal-day", extra];
    if (day === today) cls.push("is-today");
    if (nonWorkingReason(day, this.plugin.settings.alsaceMoselle)) cls.push("is-off");
    return cls.filter(Boolean).join(" ");
  }

  private month(byDay: Map<string, AgendaItem[]>, today: string): void {
    const grid = this.el.createDiv({ cls: "lcm-cal-grid lcm-cal-month" });
    const days = monthGrid(this.anchor);
    this.weekdayHeaders(grid, days.slice(0, 7), false);
    const month = this.anchor.slice(0, 7);
    for (const day of days) {
      const cell = grid.createDiv({ cls: this.dayClasses(day, today, day.startsWith(month) ? "" : "is-other-month") });
      cell.createDiv({ cls: "lcm-cal-daynum", text: String(Number(day.slice(8))) });
      const list = byDay.get(day) ?? [];
      for (const it of list.slice(0, MAX_PER_DAY)) this.chip(cell, it, today);
      if (list.length > MAX_PER_DAY) {
        const more = cell.createDiv({ cls: "lcm-cal-more", text: `+${list.length - MAX_PER_DAY}` });
        more.onclick = () => {
          this.config.set("mode", "semaine");
          this.go(day);
        };
      }
    }
  }

  private week(byDay: Map<string, AgendaItem[]>, today: string): void {
    const grid = this.el.createDiv({ cls: "lcm-cal-grid lcm-cal-week" });
    const days = weekDays(this.anchor);
    this.weekdayHeaders(grid, days, true);
    for (const day of days) {
      const cell = grid.createDiv({ cls: this.dayClasses(day, today) });
      for (const it of byDay.get(day) ?? []) this.chip(cell, it, today);
    }
  }

  private chip(parent: HTMLElement, it: AgendaItem, today: string): void {
    const cls = itemClass(it, today);
    const el = parent.createDiv({ cls: `lcm-cal-item ${cls}${it.criticite === "fatale" ? " is-crit-fatale" : ""}`, text: itemLabel(it) });
    // couleur de l'action (ou de l'audience), sauf retard (rouge) et fait (gris) qui priment
    const color = cls === "is-late" || cls === "is-done" ? null : itemColor(it, this.colors);
    if (color) {
      el.style.setProperty("--lcm-cal-color", color);
      el.style.setProperty("--lcm-cal-rgb", rgbOf(color) ?? "");
    }
    const details = [it.nature, it.titre, it.caseLabel, it.heure && `à ${it.heure}`, it.juridiction, it.statut].filter(Boolean).join(" · ");
    el.setAttr("aria-label", details);
    el.onclick = (ev) => void this.app.workspace.getLeaf(Keymap.isModEvent(ev)).openFile(it.file);
    el.oncontextmenu = (ev) => {
      ev.preventDefault();
      const menu = new Menu();
      this.app.workspace.trigger("file-menu", menu, it.file, "alex-calendrier");
      menu.showAtMouseEvent(ev);
    };
  }
}

/** Enregistre la vue « Calendrier » (sans effet avant Obsidian 1.10, où l'API des vues Bases n'existe pas). */
export function registerCalendarView(plugin: AlexPlugin): boolean {
  if (typeof plugin.registerBasesView !== "function") return false;
  return plugin.registerBasesView(CALENDAR_VIEW_TYPE, {
    name: "Calendrier",
    icon: "calendar-days",
    factory: (controller, containerEl) => new AgendaCalendarView(controller, containerEl, plugin),
  });
}

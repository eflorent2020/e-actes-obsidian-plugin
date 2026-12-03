import { AgendaItem, isActive } from "../agenda";
import { diffDays, todayISO } from "../dates";
import { pendingCount } from "../mail";
import type FallkastenPlugin from "../main";

/** Texte de la barre d'état : retards, échéances de la semaine, courriels à envoyer. (fonction pure, testée) */
export function statusSummary(items: AgendaItem[], today: string, pendingMails: number): { text: string; late: number } {
  const active = items.filter((i) => i.date && isActive(i));
  const late = active.filter((i) => i.kind === "echeance" && diffDays(i.date as string, today) < 0).length;
  const week = active.filter((i) => {
    const n = diffDays(i.date as string, today);
    return n >= 0 && n <= 7;
  }).length;
  const parts: string[] = [];
  if (late) parts.push(`${late} en retard`);
  if (week) parts.push(`${week} cette semaine`);
  if (pendingMails) parts.push(`✉ ${pendingMails} à envoyer dans Outlook`);
  return { text: `⚖ ${parts.length ? parts.join(" · ") : "agenda à jour"}`, late };
}

/** Indicateur de la barre d'état (clic : tableau de bord d'agenda). */
export class StatusBar {
  private el: HTMLElement;

  constructor(private plugin: FallkastenPlugin) {
    this.el = plugin.addStatusBarItem();
    this.el.addClass("lcm-status");
    this.el.onclick = () => void plugin.activateView();
  }

  update(items: AgendaItem[]): void {
    if (this.plugin.ui.paused) {
      this.el.setText("⏸ Fallkasten en pause");
      this.el.toggleClass("lcm-status-late", false);
      this.el.setAttr("aria-label", "Plugin en pause : commande « Mettre en pause / reprendre le plugin »");
      return;
    }
    const { text, late } = statusSummary(items, todayISO(), pendingCount());
    this.el.setText(text);
    this.el.toggleClass("lcm-status-late", late > 0);
    this.el.setAttr("aria-label", "Ouvrir l'agenda (tableau de bord)");
  }
}

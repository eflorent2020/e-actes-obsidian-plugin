import { Notice, TFile } from "obsidian";
import { AgendaItem, isActive } from "../agenda";
import { diffDays, formatDate } from "../dates";
import type FallkastenPlugin from "../main";

/** Rappel à afficher. */
export interface ReminderMessage {
  text: string;
  file: TFile;
  fatal: boolean;
}

/** Au-delà, une seule notice regroupée (clic : tableau de bord). */
export const MAX_SEPARATE_NOTICES = 6;
/** Les rappels déjà affichés sont oubliés après ce nombre de jours. */
const FORGET_AFTER_DAYS = 120;

/**
 * Rappels dus aujourd'hui (fonction pure, testée) :
 *  - échéance dépassée : « EN RETARD », une fois par jour ;
 *  - sinon, chaque seuil de `rappels` (J-n) atteint et pas encore affiché ;
 *  - `manual` (commande « Vérifier les rappels ») : tout ce qui est en retard ou en période d'alerte, même déjà affiché.
 * Renvoie aussi la nouvelle table des rappels affichés (les entrées de plus de 120 jours sont oubliées).
 */
export function dueReminders(
  items: AgendaItem[],
  notified: Record<string, string>,
  today: string,
  manual: boolean
): { messages: ReminderMessage[]; notified: Record<string, string>; changed: boolean } {
  const seen = { ...notified };
  const messages: ReminderMessage[] = [];
  let changed = false;

  for (const it of items) {
    if (!it.date || !isActive(it)) continue;
    const n = diffDays(it.date, today);
    const label = `${it.caseLabel} · ${it.titre} (${formatDate(it.date)}${it.heure ? " " + it.heure : ""})`;
    const fatal = it.kind === "echeance" && it.criticite === "fatale";

    if (n < 0) {
      if (it.kind !== "echeance") continue;
      const key = `${it.file.path}|${it.date}|retard|${today}`;
      if (manual || !seen[key]) {
        messages.push({ text: `⛔ EN RETARD (J+${-n}) · ${label}`, file: it.file, fatal: true });
        seen[key] = today;
        changed = true;
      }
      continue;
    }
    const due = it.rappels.filter((r) => n <= r && !seen[`${it.file.path}|${it.date}|${r}`]);
    if (!due.length && !(manual && it.debutAlerte && diffDays(it.debutAlerte, today) <= 0)) continue;
    for (const r of due) seen[`${it.file.path}|${it.date}|${r}`] = today;
    if (due.length) changed = true;
    const icon = it.kind === "audience" ? "🏛" : fatal ? "⚠" : "⏰";
    const when = n === 0 ? "AUJOURD'HUI" : `J-${n}`;
    messages.push({ text: `${icon} ${when} · ${label}${it.aVerifier ? " · date à vérifier" : ""}`, file: it.file, fatal });
  }

  for (const [k, d] of Object.entries(seen)) {
    if (diffDays(today, d) > FORGET_AFTER_DAYS) {
      delete seen[k];
      changed = true;
    }
  }
  return { messages, notified: seen, changed };
}

/** Affiche les rappels : une notice chacun (clic : la note), ou une notice regroupée s'il y en a beaucoup. */
export function showReminders(plugin: FallkastenPlugin, messages: ReminderMessage[], manual: boolean): void {
  if (messages.length > MAX_SEPARATE_NOTICES) {
    const notice = new Notice(`⚖ ${messages.length} rappels d'agenda. Clique pour ouvrir l'agenda.`, 0);
    notice.messageEl.onclick = () => void plugin.activateView();
  } else {
    for (const m of messages) {
      const notice = new Notice(m.text, m.fatal ? 0 : 15000);
      notice.messageEl.addClass("lcm-notice");
      notice.messageEl.onclick = () => void plugin.app.workspace.getLeaf(false).openFile(m.file);
    }
  }
  if (manual && !messages.length) new Notice("Aucun rappel en cours.");
}

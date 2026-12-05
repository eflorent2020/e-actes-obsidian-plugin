import { Notice } from "obsidian";
import { AgendaItem, caseOfPath, collectItems } from "../agenda";
import { formatFR, todayISO } from "../dates";
import { AudienceModal, EcheanceModal } from "../modals";
import { procFolderFromLink, procOfPath } from "../procedure";
import type FallkastenPlugin from "../main";
import { STATUT_AUDIENCE, STATUT_ECHEANCE } from "../vocabulaire";

/**
 * Actions sur l'agenda, communes aux commandes (Ctrl+P) et au clic droit.
 * Règle 9 d'AGENTS.md : ces actions sont déclenchées par l'utilisateur (commande, menu), jamais automatiquement.
 */

/** Élément d'agenda de la note active, ou null. */
export function activeItem(plugin: FallkastenPlugin): AgendaItem | null {
  const f = plugin.app.workspace.getActiveFile();
  return f ? collectItems(plugin.app, plugin.settings).find((i) => i.file.path === f.path) ?? null : null;
}

/** Dossier de la note active, ou null. */
export function activeCase(plugin: FallkastenPlugin): string | null {
  const f = plugin.app.workspace.getActiveFile();
  return f ? caseOfPath(f.path, plugin.settings) : null;
}

export function newEcheance(plugin: FallkastenPlugin): void {
  new EcheanceModal(plugin, activeCase(plugin)).open();
}

/** Depuis une note d'une procédure : cette procédure ; sinon la procédure par défaut du dossier (obligatoire). */
export function newAudience(plugin: FallkastenPlugin): void {
  const f = plugin.app.workspace.getActiveFile();
  const inProc = f ? procOfPath(f.path, plugin.settings) : null;
  new AudienceModal(plugin, inProc ? { caseFolder: inProc.caseFolder, procFolder: inProc.procFolder } : { caseFolder: activeCase(plugin) }).open();
}

/** Échéance → `fait` (avec `fait_le`), audience → `tenue`. */
export async function markDone(plugin: FallkastenPlugin, it: AgendaItem): Promise<void> {
  await plugin.app.fileManager.processFrontMatter(it.file, (f: Record<string, unknown>) => {
    if (it.kind === "echeance") {
      f.statut = STATUT_ECHEANCE.FAIT;
      f.fait_le = todayISO();
    } else {
      f.statut = STATUT_AUDIENCE.TENUE;
    }
  });
  new Notice(it.kind === "echeance" ? "Échéance marquée comme faite." : "Audience marquée comme tenue. Pense au compte rendu.");
  plugin.scheduleSync();
}

/** L'utilisateur confirme une date calculée (`date_a_verifier: false`). */
export async function confirmDate(plugin: FallkastenPlugin, it: AgendaItem): Promise<void> {
  await plugin.app.fileManager.processFrontMatter(it.file, (f: Record<string, unknown>) => {
    f.date_a_verifier = false;
  });
  new Notice(`Date confirmée : ${formatFR(it.date ?? "")}`);
  plugin.scheduleSync();
}

/** Renvoi : nouvelle audience (renvoi_de) puis l'ancienne passe à `renvoyée` avec `renvoi_au`. */
export function renvoi(plugin: FallkastenPlugin, it: AgendaItem): void {
  new AudienceModal(
    plugin,
    {
      caseFolder: it.caseFolder,
      procFolder: procFolderFromLink(it.procedure),
      objet: it.nature,
      heure: it.heure,
      juridiction: it.juridiction,
      salle: it.salle,
      renvoiDe: it.file,
    },
    async (_file, date) => {
      await plugin.app.fileManager.processFrontMatter(it.file, (f: Record<string, unknown>) => {
        f.statut = STATUT_AUDIENCE.RENVOYEE;
        f.renvoi_au = date;
      });
    }
  ).open();
}

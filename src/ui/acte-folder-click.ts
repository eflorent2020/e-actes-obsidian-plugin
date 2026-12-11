import { TFile, normalizePath } from "obsidian";
import type { LcmSettings } from "../settings";
import { ACTES_DIR, ACTE_NOTE, CORRESPONDANCE_DIR, CORRESPONDANCE_FOLDER_NOTE, PROCEDURES_DIR } from "../schema";
import { expandFolder, explorerView } from "./explorer-api";
import type { UiContext, UiFeature } from "./feature";

/**
 * Clic sur un dossier d'acte dans l'explorateur (`10 Dossiers/<affaire>/Actes/<acte>/` ou
 * `…/Procédures/<procédure>/Actes/<acte>/`) : ouvre sa note `_Acte.md` ; de même pour un dossier de correspondance
 * (`…/Correspondance/<correspondance>/` → `_Correspondance.md`),
 * et déplie le dossier (au lieu de seulement le déplier / replier). Ctrl+clic : note dans un nouvel onglet.
 * La flèche de repli garde son comportement normal (replier un acte reste possible).
 * Écouteur sur le document en phase de capture, limité aux titres de dossier de l'explorateur, comme folder-views.ts.
 * Inactif (pause) : clic ordinaire d'Obsidian.
 */

/**
 * Note d'acte d'un dossier d'acte — `<affaire>/Actes/<acte>` ou `<affaire>/Procédures/<procédure>/Actes/<acte>` —, ou
 * null si le chemin n'est pas un dossier d'acte. (fonction pure, testée)
 */
export function acteNoteOfFolder(folderPath: string, s: LcmSettings): string | null {
  const cases = normalizePath(s.casesFolder);
  if (!folderPath.startsWith(cases + "/")) return null;
  const parts = folderPath.slice(cases.length + 1).split("/");
  const inCase = parts.length === 3 && parts[1] === ACTES_DIR && !!parts[2];
  const inProc = parts.length === 5 && parts[1] === PROCEDURES_DIR && !!parts[2] && parts[3] === ACTES_DIR && !!parts[4];
  return inCase || inProc ? `${folderPath}/${ACTE_NOTE}` : null;
}

/** Note d'un dossier de correspondance — `<affaire>/Correspondance/<correspondance>` —, ou null. (fonction pure, testée) */
export function correspondanceNoteOfFolder(folderPath: string, s: LcmSettings): string | null {
  const cases = normalizePath(s.casesFolder);
  if (!folderPath.startsWith(cases + "/")) return null;
  const parts = folderPath.slice(cases.length + 1).split("/");
  return parts.length === 3 && parts[1] === CORRESPONDANCE_DIR && !!parts[2] ? `${folderPath}/${CORRESPONDANCE_FOLDER_NOTE}` : null;
}

export class ActeFolderClick implements UiFeature {
  constructor(private ctx: UiContext) {}

  register(): void {
    this.ctx.plugin.registerDomEvent(document, "click", (e) => this.onClick(e), { capture: true });
  }

  private onClick(e: MouseEvent): void {
    if (!this.ctx.active || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.(".collapse-icon")) return; // flèche : replier / déplier comme d'habitude
    const title = target?.closest?.(".nav-files-container .nav-folder-title[data-path]");
    if (!(title instanceof HTMLElement) || !title.dataset.path) return;
    const app = this.ctx.plugin.app;
    const notePath = acteNoteOfFolder(title.dataset.path, this.ctx.plugin.settings) ?? correspondanceNoteOfFolder(title.dataset.path, this.ctx.plugin.settings);
    const note = notePath ? app.vault.getAbstractFileByPath(notePath) : null;
    if (!(note instanceof TFile)) return; // pas un dossier d'acte (ou sans _Acte.md) : clic ordinaire
    e.preventDefault();
    e.stopPropagation();
    void app.workspace.getLeaf(e.ctrlKey || e.metaKey ? "tab" : false).openFile(note);
    const view = explorerView(app);
    if (view) expandFolder(view, title.dataset.path);
  }
}

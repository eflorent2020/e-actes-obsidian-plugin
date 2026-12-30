import { MarkdownView, TFile } from "obsidian";
import { OcrModal } from "../ocr";
import { pieceNoteOf } from "../pieces";
import { PIECE_NOTE } from "../schema";
import type { UiContext, UiFeature } from "./feature";

/**
 * Bouton de l'en-tête d'une note de pièce (Pièces/<pièce>/_Piece.md), en haut à droite à côté d'« Éditer » :
 * [Reconnaissance optique de caractères] (icône scan-text de Lucide) → fenêtre OCR de la pièce (src/ocr.ts), comme
 * le clic droit. Même mécanique que ui/acte-header.ts et ui/mail-header.ts. Retiré en pause.
 */

const BTN = "fk-piece-header";
const SIG = "fkPieceHeader";

export class PieceHeader implements UiFeature {
  constructor(private ctx: UiContext) {}

  private get plugin() {
    return this.ctx.plugin;
  }

  register(): void {
    const p = this.plugin;
    const later = () => this.apply();
    p.registerEvent(p.app.workspace.on("file-open", later));
    p.registerEvent(p.app.workspace.on("layout-change", later));
    // note créée : son type (piece) n'est connu qu'après l'indexation
    // un passage par lot de changements (src/core/change-batch.ts), pas un par note pendant l'indexation
    p.changes.on((b) => (b.initial || b.files.some((f) => f.name === PIECE_NOTE)) && later());
  }

  apply(): void {
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) this.render(leaf.view);
    });
  }

  /** Note de pièce affichée dans la vue (le fichier lui-même : pas une autre note du dossier), sinon null. */
  private pieceNote(file: TFile | null): TFile | null {
    if (!this.ctx.active || !file || file.name !== PIECE_NOTE) return null;
    return pieceNoteOf(this.plugin.app, file);
  }

  private render(view: MarkdownView): void {
    const note = this.pieceNote(view.file);
    const sig = note ? note.path : "";
    if ((view.containerEl.dataset[SIG] ?? "") === sig) return;
    view.containerEl.querySelectorAll(`.${BTN}`).forEach((el) => el.remove());
    if (!sig) return void delete view.containerEl.dataset[SIG];
    view
      .addAction("scan-text", "Reconnaissance optique de caractères…", () => {
        const n = this.pieceNote(view.file);
        if (n) new OcrModal(this.plugin, n).open();
      })
      .addClass(BTN);
    view.containerEl.dataset[SIG] = sig;
  }

  dispose(): void {
    document.querySelectorAll(`.${BTN}`).forEach((el) => el.remove());
    document.querySelectorAll<HTMLElement>(`[data-fk-piece-header]`).forEach((el) => delete el.dataset[SIG]);
  }
}

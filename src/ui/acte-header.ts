import { MarkdownView } from "obsidian";
import { exportActe } from "../export";
import { pdfAvailable } from "../export/pdf";
import { acteNoteOf, openActeWizard } from "../modeles";
import { ACTE_NOTE, BORDEREAU_NOTE, FACTURE_NOTE } from "../schema";
import { draftInvoiceOf, emitInvoice } from "../facturation-emission";
import { NewPaymentModal, emittedInvoiceOf, remindInvoice, unpaidInvoiceOf } from "../facturation-reglements";
import { CreditNoteModal, ProvisionModal, creditableInvoiceOf, provisionTargetOf } from "../facturation-avoirs";
import { caseOfPath } from "../agenda";
import { NewBordereauModal, acteOfPath } from "../bordereau";
import { ICON_PDF, ICON_WAND, ICON_WORD, registerIcons } from "./icons";
import type { UiContext, UiFeature } from "./feature";

/**
 * Outils de l'en-tête d'une note d'acte (_Acte.md), en haut à droite à côté d'« Éditer », dans cet ordre :
 *   [Communiquer des pièces] [Word] [PDF] [baguette]
 *  - Communiquer des pièces (list-ordered de Lucide, comme au clic droit) : bordereau de l'acte (src/bordereau.ts,
 *    numérotation des pièces, règle 3) ; seul bouton de la note « Bordereau des pièces.md » du dossier d'acte ;
 *  - Word / PDF (icônes propres, ui/icons.ts : page + pastille « W » bleue / « PDF » rouge) : export de l'acte dans
 *    son dossier (src/export/) après choix du modèle Word ; PDF : application de bureau (Word, LibreOffice, ou rendu
 *    simplifié, voir export/pdf.ts) ;
 *  - baguette (wand-2 de Lucide, étincelles jaunes, ui/icons.ts) : assistant de modèles d'actes (src/modeles.ts), remplacement du corps de la note.
 * Une seule fonction pour tous : `addAction` ajoute à GAUCHE des boutons existants, l'ordre n'est donc stable
 * que si on les pose ensemble (dans l'ordre inverse). Les boutons sont reposés seulement si l'ensemble attendu change.
 * Retirés en pause.
 */

const BTN = "fk-acte-action";
const SIG = "fkActeActions";

interface Action {
  id: string;
  icon: string;
  title: string;
  run: (view: MarkdownView) => void;
}

export class ActeHeader implements UiFeature {
  constructor(private ctx: UiContext) {}

  private get plugin() {
    return this.ctx.plugin;
  }

  register(): void {
    registerIcons();
    const p = this.plugin;
    const later = () => this.apply();
    p.registerEvent(p.app.workspace.on("file-open", later));
    p.registerEvent(p.app.workspace.on("layout-change", later));
    // note créée ou propriétés modifiées : le frontmatter (type) n'est connu qu'après l'indexation
    // un passage par lot de changements (src/core/change-batch.ts), pas un par note pendant l'indexation
    p.changes.on((b) => (b.initial || b.files.some((f) => (f.name === ACTE_NOTE || f.name === BORDEREAU_NOTE || f.name === FACTURE_NOTE))) && later());
  }

  apply(): void {
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) this.render(leaf.view);
    });
  }

  /** Boutons attendus pour cette vue, de gauche à droite. */
  private actions(view: MarkdownView): Action[] {
    const p = this.plugin;
    const file = view.file;
    if (!this.ctx.active || !file) return [];
    const withFile = (fn: (f: NonNullable<MarkdownView["file"]>) => void) => (v: MarkdownView) => v.file && fn(v.file);
    const out: Action[] = [];
    // brouillon de facture (_Facture.md) : « Émettre la facture » (src/facturation-emission.ts)
    if (file.name === FACTURE_NOTE) {
      if (pdfAvailable(p.settings.sofficePath) && draftInvoiceOf(p, file.path))
        out.push({ id: "emettre", icon: "stamp", title: "Émettre la facture … (numéro, PDF, registre)", run: withFile((f) => void emitInvoice(p, f)) });
      if (provisionTargetOf(p, file.path)) out.push({ id: "provisions", icon: "hand-coins", title: "Déduire des provisions …", run: withFile((f) => new ProvisionModal(p, f).open()) });
      const caseFolder = caseOfPath(file.path, p.settings);
      if (caseFolder && emittedInvoiceOf(p, file.path)) {
        out.push({ id: "reglement", icon: "banknote", title: "Enregistrer un règlement …", run: withFile((f) => new NewPaymentModal(p, caseFolder, f).open()) });
        if (unpaidInvoiceOf(p, file.path)) out.push({ id: "relancer", icon: "bell-ring", title: "Relancer le client …", run: withFile((f) => void remindInvoice(p, f)) });
      }
      if (creditableInvoiceOf(p, file.path)) out.push({ id: "avoir", icon: "file-minus", title: "Annuler par un avoir …", run: withFile((f) => new CreditNoteModal(p, f).open()) });
      return out;
    }
    if (acteOfPath(p.app, p.settings, file.path))
      out.push({
        id: "bordereau",
        icon: "list-ordered",
        title: "Communiquer des pièces …",
        run: withFile((f) => {
          const acte = acteOfPath(p.app, p.settings, f.path);
          if (acte) new NewBordereauModal(p, acte).open();
        }),
      });
    // note « Bordereau des pièces.md » du dossier d'acte : ce seul bouton
    if (file.name === BORDEREAU_NOTE) return out;
    if (!acteNoteOf(p.app, p.settings, file)) return [];
    out.push({ id: "docx", icon: ICON_WORD, title: "Exporter en Word (.docx)", run: withFile((f) => exportActe(p, f, "docx")) });
    if (pdfAvailable(p.settings.sofficePath)) out.push({ id: "pdf", icon: ICON_PDF, title: "Exporter en PDF", run: withFile((f) => exportActe(p, f, "pdf")) });
    out.push({ id: "wand", icon: ICON_WAND, title: "Appliquer un modèle d'acte… (remplace le corps)", run: withFile((f) => openActeWizard(p, f)) });
    return out;
  }

  private render(view: MarkdownView): void {
    const wanted = this.actions(view);
    const sig = wanted.map((a) => a.id).join(",");
    if ((view.containerEl.dataset[SIG] ?? "") === sig) return;
    view.containerEl.querySelectorAll(`.${BTN}`).forEach((el) => el.remove());
    // addAction pose à gauche des boutons existants : on ajoute de droite à gauche
    for (const a of wanted.slice().reverse()) view.addAction(a.icon, a.title, () => a.run(view)).addClass(BTN);
    if (sig) view.containerEl.dataset[SIG] = sig;
    else delete view.containerEl.dataset[SIG];
  }

  dispose(): void {
    document.querySelectorAll(`.${BTN}`).forEach((el) => el.remove());
    document.querySelectorAll<HTMLElement>(`[data-fk-acte-actions]`).forEach((el) => delete el.dataset[SIG]);
  }
}

import { Notice } from "obsidian";
import type AlexPlugin from "../main";
import type { UiContext, UiFeature } from "./feature";
import { ContextMenu } from "./context-menu";
import { ExplorerCss } from "./explorer-css";
import { FolderIcons } from "./folder-icons";
import { FolderViews } from "./folder-views";
import { CatalogueNoteBar } from "./catalogue-note-bar";
import { CaseView } from "./case-view";
import { ExplorerToolbar } from "./explorer-toolbar";
import { SidebarButtons } from "./sidebar-buttons";
import { PropertiesFold } from "./properties-fold";
import { MainFileSuggest } from "./main-file-suggest";
import { ActeHeader } from "./acte-header";
import { MailHeader } from "./mail-header";
import { PieceHeader } from "./piece-header";
import { ActeFolderClick } from "./acte-folder-click";
import { InboxClick } from "./inbox-click";
import { UnsentMailHighlight } from "./unsent-mail";
import { PieceLabels } from "./piece-labels";
import { PieceFilter } from "./piece-filter";
import { EcheanceIcons } from "./echeance-icons";
import { AttachmentsPreview } from "./attachments-preview";
import { MailPreview } from "./mail-preview";
import { PersonPickerButtons } from "./person-picker-buttons";
import { UiDiagnostic } from "./diagnostic";
import { AgendaFilterButton } from "./agenda-filter-button";
import { ReadonlyDashboards } from "./readonly-dashboards";
import { renderUiSettings } from "./settings-section";

export { OWN_MENU_SECTION, menuSection } from "./context-menu";

/**
 * Interface du plugin dans Obsidian : pause / reprise et retouches de l'interface d'Obsidian.
 *
 *   context-menu.ts      clic droit : section alex-app.fr, entrées natives masquées, séparateurs
 *   explorer-css.ts      boutons natifs et fichiers masqués dans l'explorateur (CSS)
 *   folder-icons.ts      icônes à la place des numéros des dossiers racine
 *   folder-views.ts      dossiers des catalogues (actions, délais) : contenu masqué, clic = vue .base, « Nouveau … »
 *   catalogue-note-bar.ts  note d'un catalogue : barre retour à la liste / « Supprimer … »
 *   case-view.ts         « 10 Dossiers » : tri Z→A, dossier ouvert (déplié à l'ouverture d'une de ses notes), œil, repli
 *   explorer-toolbar.ts  barre de l'explorateur : + Nouveau dossier, recherche, œil
 *   sidebar-buttons.ts   boutons pause et assistant en bas du volet de gauche ; Paramètres → onglet alex-app.fr, Aide (?) → guide
 *   guide-modal.ts       guide utilisateur (GUIDE_UTILISATEUR.md) dans une fenêtre (bouton Aide ?)
 *   properties-fold.ts   propriétés repliées (commande)
 *   main-file-suggest.ts  suggestion du fichier principal dans les propriétés d'une pièce
 *   acte-header.ts       en-tête des notes d'acte : export Word / PDF (src/export/) et « baguette » (src/modeles.ts)
 *   acte-folder-click.ts  clic sur un dossier d'acte : ouvre _Acte.md et déplie le dossier
 *   piece-header.ts      en-tête des notes de pièce : reconnaissance optique de caractères (src/ocr.ts)
 *   mail-header.ts       en-tête des notes de courriel : Envoyer (non envoyé) ; Répondre / Répondre à tous (src/reply.ts)
 *   unsent-mail.ts       courriels sortants pas encore envoyés en orange dans l'explorateur
 *   piece-labels.ts      nom et n° de bordereau des pièces, en grisé à côté de leur dossier dans l'explorateur
 *   attachments-preview.ts  aperçu des pièces jointes sous une note de correspondance (vignettes)
 *   mail-preview.ts      aperçu d'un courriel (.eml, .reml, .msg, RFC 822 sans extension) sous une note de pièce
 *   person-picker-buttons.ts  _Dossier.md : bouton de choix dans l'annuaire (clients associés, tiers…)
 *   agenda-filter-button.ts  Agenda.base : bouton « Filtre : … », boutons natifs masqués
 *   readonly-dashboards.ts   bases de « 20 Tableaux de bord » en lecture seule
 *   diagnostic.ts        vérification des éléments internes d'Obsidian au démarrage
 *   explorer-api.ts      SEUL accès à l'API interne de l'explorateur
 *   settings-section.ts  section « Interface » des réglages
 *
 * Pour ajouter une fonction : un fichier qui implémente UiFeature (feature.ts), ajouté à `features` ci-dessous.
 *
 * INTERRUPTEUR DANS LE CODE : `false` désactive toute l'interface (pas de pause, pas de retouche, pas de réglages).
 */
export const UI_CONTROL_ENABLED = true;

export class UiControl implements UiContext {
  readonly propertiesFold: PropertiesFold;
  /** Filtre des pièces (clic droit sur « Pièces » : nos pièces, adverses, autres, toutes). */
  readonly pieceFilter: PieceFilter;
  private readonly features: UiFeature[];

  constructor(readonly plugin: AlexPlugin) {
    const cases = new CaseView(this);
    this.propertiesFold = new PropertiesFold(this);
    this.pieceFilter = new PieceFilter(this);
    this.features = [
      new ContextMenu(this),
      new ExplorerCss(this),
      new FolderIcons(this),
      new FolderViews(this),
      new CatalogueNoteBar(this),
      cases,
      new ExplorerToolbar(this, cases),
      new SidebarButtons(this, () => this.togglePause()),
      this.propertiesFold,
      new MainFileSuggest(this),
      new ActeHeader(this),
      new ActeFolderClick(this),
      new InboxClick(this),
      new MailHeader(this),
      new PieceHeader(this),
      new UnsentMailHighlight(this),
      new PieceLabels(this),
      this.pieceFilter,
      new EcheanceIcons(this),
      new AttachmentsPreview(this),
      new MailPreview(this),
      new PersonPickerButtons(this),
      new AgendaFilterButton(this),
      new ReadonlyDashboards(this),
      new UiDiagnostic(plugin),
    ];
  }

  /** Le plugin est-il en pause ? (toujours non si l'interface est désactivée dans le code) */
  get paused(): boolean {
    return UI_CONTROL_ENABLED && this.plugin.settings.paused;
  }

  /** Interface active : interrupteur du code et pas de pause (lu par chaque fonction). */
  get active(): boolean {
    return UI_CONTROL_ENABLED && !this.paused;
  }

  register(): void {
    if (!UI_CONTROL_ENABLED) return;
    this.plugin.addCommand({ id: "pause-reprise", name: "Mettre en pause / reprendre le plugin", callback: () => void this.togglePause() });
    for (const f of this.features) f.register?.();
    this.plugin.app.workspace.onLayoutReady(() => this.applyAll());
    this.plugin.register(() => this.features.forEach((f) => f.dispose?.()));
  }

  /** Réapplique toutes les fonctions (réglage modifié, pause, démarrage). */
  applyAll(): void {
    for (const f of this.features) f.apply?.();
  }

  /** Après un changement de pause (bouton, commande ou réglage). */
  async onPauseChanged(): Promise<void> {
    this.applyAll();
    if (this.active) this.propertiesFold.apply(true);
    await this.plugin.onPauseChanged();
  }

  async togglePause(): Promise<void> {
    const s = this.plugin.settings;
    s.paused = !s.paused;
    await this.plugin.saveSettings();
    await this.onPauseChanged();
    new Notice(s.paused ? "⏸ alex-app.fr en pause : menus, bandeaux, synchronisation et rappels suspendus." : "▶ alex-app.fr repris.");
  }

  /** Section « Interface » des réglages (rien si l'interface est désactivée dans le code). */
  settingsSection(el: HTMLElement, save: () => Promise<void>): void {
    if (UI_CONTROL_ENABLED) renderUiSettings(this, el, save);
  }
}

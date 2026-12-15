import { MarkdownView, Notice } from "obsidian";
import type { UiContext, UiFeature } from "./feature";

/**
 * Propriétés repliées par défaut dans toutes les notes, avec un état général basculé par la commande
 * « Replier / déplier les propriétés » (pas de raccourci par défaut, recommandation d'Obsidian : à attribuer dans Raccourcis clavier).
 *
 * Aucune API publique ne permet de replier le bloc « Propriétés » : on lit l'état sur le DOM (`.metadata-container`,
 * classe `is-collapsed`) et on clique sur son titre (`.metadata-properties-heading`) comme le ferait l'utilisateur.
 * Si Obsidian change ces classes, rien ne se passe (les propriétés restent dépliées).
 *
 * Chaque bloc est marqué du chemin de la note pour laquelle l'état a été appliqué (`data-lcm-props`) : un clic
 * manuel sur le titre n'est pas annulé tant que la même note reste affichée ; une autre note, un changement de mode
 * (lecture / édition) ou un nouveau rendu réappliquent l'état général.
 */
export class PropertiesFold implements UiFeature {
  constructor(private ctx: UiContext) {}

  private get plugin() {
    return this.ctx.plugin;
  }

  register(): void {
    const p = this.plugin;
    p.addCommand({
      id: "replier-proprietes",
      name: "Replier / déplier les propriétés (toutes les notes)",
      callback: () => void this.toggle(),
    });
    const later = () => this.schedule();
    p.registerEvent(p.app.workspace.on("file-open", later));
    p.registerEvent(p.app.workspace.on("layout-change", later));
    p.registerEvent(p.app.workspace.on("active-leaf-change", later));
    p.app.workspace.onLayoutReady(later);
  }

  private get on(): boolean {
    return this.ctx.active;
  }

  /** Le bloc se rend parfois après l'événement : on applique tout de suite, puis une seconde fois un peu après. */
  private schedule(): void {
    if (!this.on) return;
    requestAnimationFrame(() => this.apply(false));
    window.setTimeout(() => this.apply(false), 300);
  }

  /** Applique l'état général aux blocs Propriétés des notes ouvertes. `force` : même ceux déjà traités (bascule). */
  apply(force = false): void {
    if (!this.on) return;
    const want = this.plugin.settings.propertiesCollapsed;
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || !view.file) return;
      const path = view.file.path;
      for (const box of Array.from(view.containerEl.querySelectorAll<HTMLElement>(".metadata-container"))) {
        if (!force && box.dataset.lcmProps === path) continue;
        if (!box.isShown()) continue; // bloc du mode inactif (lecture / édition) : traité quand il sera affiché
        try {
          const collapsed = box.hasClass("is-collapsed");
          if (collapsed !== want) box.querySelector<HTMLElement>(".metadata-properties-heading")?.click();
        } catch {
          /* DOM d'Obsidian modifié : on laisse le bloc tel quel */
        }
        box.dataset.lcmProps = path;
      }
    });
  }

  async toggle(): Promise<void> {
    const s = this.plugin.settings;
    s.propertiesCollapsed = !s.propertiesCollapsed;
    await this.plugin.saveSettings();
    if (!this.ctx.active) return void new Notice("e-actes.app en pause : l'état est enregistré, il s'appliquera à la reprise.");
    this.apply(true); // pas de notice : le changement se voit directement dans les notes
  }
}

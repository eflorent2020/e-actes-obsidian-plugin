import { MarkdownView, TFile, normalizePath, setIcon } from "obsidian";
import { CATALOGUES, catalogueBasePath, catalogueOf, openRemove } from "../catalogues";
import type { UiContext, UiFeature } from "./feature";

/**
 * Barre en haut d'une note de catalogue (src/catalogues.ts : action, délai, fiche de personne ou de juridiction) : retour à
 * la liste (vue `<dossier>.base`, si le catalogue en a une) et bouton « Supprimer … » (fenêtre de confirmation). Affichée à l'écran seulement, entre l'en-tête de l'onglet et le
 * contenu (comme le bandeau des anomalies, checks.ts). Retirée en pause.
 */

const BAR = "fk-catalog-bar";

export class CatalogueNoteBar implements UiFeature {
  constructor(private ctx: UiContext) {}

  private get plugin() {
    return this.ctx.plugin;
  }

  register(): void {
    const p = this.plugin;
    const later = () => this.apply();
    p.registerEvent(p.app.workspace.on("file-open", later));
    p.registerEvent(p.app.workspace.on("layout-change", later));
    // note créée ou propriétés modifiées : le frontmatter (type) n'est connu qu'après l'indexation
    // un passage par lot de changements (src/core/change-batch.ts), pas un par note pendant l'indexation
    p.changes.on((b) => (b.initial || b.files.some((f) => CATALOGUES.some((c) => f.path.startsWith(normalizePath(c.folder(p.settings)) + "/")))) && later());
  }

  apply(): void {
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) this.render(leaf.view);
    });
  }

  private render(view: MarkdownView): void {
    const file = view.file;
    const def = this.ctx.active && file ? catalogueOf(this.plugin.app, this.plugin.settings, file) : null;
    const old = view.containerEl.querySelector<HTMLElement>(`:scope > .${BAR}`);
    if (old && def && old.dataset.path === file?.path) return; // inchangé
    old?.remove();
    if (!def || !file) return;

    const bar = createDiv({ cls: BAR });
    bar.dataset.path = file.path;
    view.containerEl.insertBefore(bar, view.contentEl);

    const base = def.baseTemplate ? this.plugin.app.vault.getAbstractFileByPath(catalogueBasePath(def.folder(this.plugin.settings))) : null;
    if (base instanceof TFile) {
      const back = bar.createEl("button", { attr: { "aria-label": `Revenir à la liste (${def.title.toLowerCase()})` } });
      setIcon(back.createSpan(), "list");
      back.createSpan({ text: def.title });
      back.onclick = () => void view.leaf.openFile(base);
    }

    const del = bar.createEl("button", { cls: "mod-warning" });
    setIcon(del.createSpan(), "trash-2");
    del.createSpan({ text: def.deleteLabel });
    del.onclick = () => openRemove(this.plugin, def, file);
  }

  dispose(): void {
    document.querySelectorAll(`.${BAR}`).forEach((el) => el.remove());
  }
}

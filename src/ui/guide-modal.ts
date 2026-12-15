import { Component, MarkdownRenderer, Modal, Notice, normalizePath } from "obsidian";
import guideMd from "../../GUIDE_UTILISATEUR.md";
import type EActesPlugin from "../main";

/**
 * Guide utilisateur du plugin (GUIDE_UTILISATEUR.md, dans le dossier du plugin — hors des notes du coffre)
 * affiché dans une fenêtre, rendu comme une note. Ouvert par le bouton Aide (?) en bas du volet de gauche
 * (ui/sidebar-buttons.ts hookHelp), à la place de l'aide d'Obsidian.
 */
export function openUserGuide(plugin: EActesPlugin): void {
  void showGuide(plugin).catch((e) => new Notice(`Guide utilisateur : ${(e as Error).message}`));
}

async function showGuide(plugin: EActesPlugin): Promise<void> {
  // guide intégré à main.js à la construction (GUIDE_UTILISATEUR.md, loader « text » d'esbuild) : les releases ne
  // livrent que main.js, manifest.json et styles.css
  new GuideModal(plugin, guideMd).open();
}

class GuideModal extends Modal {
  private render = new Component(); // porte le rendu (MarkdownRenderer) ; déchargé à la fermeture

  constructor(plugin: EActesPlugin, private md: string) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Guide utilisateur — e-actes.app");
    this.modalEl.addClass("lcm-guide-modal");
    this.contentEl.addClass("markdown-preview-view"); // styles de lecture (titres, listes, tableaux…)
    this.render.load();
    void MarkdownRenderer.render(this.app, this.md, this.contentEl, "", this.render);
  }

  onClose(): void {
    this.render.unload();
    this.contentEl.empty();
  }
}

import { Component, MarkdownRenderer, Modal, Notice, normalizePath } from "obsidian";
import type FallkastenPlugin from "../main";

/**
 * Guide utilisateur du plugin (GUIDE_UTILISATEUR.md, dans le dossier du plugin — hors des notes du coffre)
 * affiché dans une fenêtre, rendu comme une note. Ouvert par le bouton Aide (?) en bas du volet de gauche
 * (ui/sidebar-buttons.ts hookHelp), à la place de l'aide d'Obsidian.
 */
export function openUserGuide(plugin: FallkastenPlugin): void {
  void showGuide(plugin).catch(() => new Notice("Guide utilisateur introuvable (GUIDE_UTILISATEUR.md dans le dossier du plugin)."));
}

async function showGuide(plugin: FallkastenPlugin): Promise<void> {
  // lecture par l'adaptateur du coffre : le fichier est dans .obsidian/, hors de l'index des notes
  const path = normalizePath(`${plugin.manifest.dir}/GUIDE_UTILISATEUR.md`);
  const md = await plugin.app.vault.adapter.read(path);
  new GuideModal(plugin, md).open();
}

class GuideModal extends Modal {
  private render = new Component(); // porte le rendu (MarkdownRenderer) ; déchargé à la fermeture

  constructor(plugin: FallkastenPlugin, private md: string) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Guide utilisateur — Fallkasten");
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

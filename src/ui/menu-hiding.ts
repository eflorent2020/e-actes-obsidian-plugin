import { Menu } from "obsidian";
import { inFolder } from "../agenda";
import type { UiContext, UiFeature } from "./feature";
import { menuItemTitle, menuItems } from "../core/obsidian-internals";

/**
 * Clic droit des fichiers et dossiers : seules restent la section du plugin (« Fallkasten ») et quelques entrées
 * natives d'Obsidian (règle fixe, pas de réglage) :
 *  - les entrées usuelles de KEPT_NATIVE (nouvelle note, nouveau dossier, rechercher dans un dossier, copier le
 *    chemin, afficher dans l'explorateur / dans le dossier), partout ;
 *  - l'entrée native « Supprimer » (Delete), dans « 10 Dossiers » et son contenu (Actes, Agenda, Correspondance…).
 * Le menu de l'éditeur (couper / copier / coller…) n'est pas touché. Alt + clic droit affiche le menu complet.
 * API interne de Menu (src/core/obsidian-internals.ts) : si elle change, rien n'est masqué.
 */

/** Section de notre propre menu : jamais masquée. */
export const OWN_MENU_SECTION = "gestion-dossiers";


/**
 * Entrées natives gardées (libellés d'Obsidian en français et en anglais, en minuscules ;
 * relevés dans la traduction d'Obsidian 1.x : plugins.file-explorer.menu-opt-new-note, …-new-folder,
 * plugins.search.menu-opt-search-in-folder, interface.menu.copy-path, plugins.file-explorer.action-reveal-file,
 * plugins.open-with-default-app.action-show-in-folder[-mac]).
 */
export const KEPT_NATIVE = new Set([
  "nouvelle note", "new note",
  "nouveau dossier", "new folder",
  "rechercher dans un dossier", "search in folder",
  "copier le chemin", "copy path",
  "afficher le fichier dans l'explorateur de fichiers", "afficher dans l'explorateur de fichiers", "reveal file in navigation",
  "afficher dans le dossier", "show in system explorer", "révéler dans le finder", "reveal in finder",
]);

/** Libellé normalisé : minuscules, espaces réduites, apostrophe typographique → droite. */
const norm = (title: string) => title.trim().replace(/\s+/g, " ").replace(/[’ʼ]/g, "'").toLowerCase();

/** Entrée « Supprimer » native d'Obsidian (FR / EN), hors section du plugin. (fonction pure, testée) */
export function isNativeDelete(title: string): boolean {
  return /^(supprimer|delete)$/i.test(title.trim());
}

/**
 * Faut-il masquer cette entrée d'un menu de fichier ou de dossier ? `inCase` : cible dans « 10 Dossiers » (l'entrée
 * native « Supprimer » y est gardée). (fonction pure, testée)
 */
export function shouldHide(title: string, section: string | undefined, inCase = false): boolean {
  if (section === OWN_MENU_SECTION) return false;
  if (inCase && isNativeDelete(title)) return false;
  return !KEPT_NATIVE.has(norm(title));
}

export class MenuHiding implements UiFeature {
  /** Alt tenu lors du dernier clic droit : on affiche alors le menu complet d'Obsidian (échappatoire). */
  private altHeld = false;

  constructor(private ctx: UiContext) {}

  register(): void {
    const p = this.ctx.plugin;
    // phase de capture : connu avant qu'Obsidian construise le menu
    p.registerDomEvent(document, "contextmenu", (e: MouseEvent) => (this.altHeld = e.altKey), { capture: true });
    p.registerEvent(p.app.workspace.on("file-menu", (menu: Menu, file) => this.hide(menu, !!file && inFolder(file.path, p.settings.casesFolder))));
    p.registerEvent(p.app.workspace.on("files-menu", (menu: Menu, files) => this.hide(menu, files.some((f) => inFolder(f.path, p.settings.casesFolder)))));
  }

  /**
   * Retire les entrées masquées. Appelé pendant l'ouverture du menu (entrées d'Obsidian déjà présentes), puis une
   * seconde fois juste après, pour les entrées ajoutées ensuite par d'autres plugins.
   * `inCase` : cible dans « 10 Dossiers » → l'entrée native « Supprimer » est gardée.
   */
  private hide(menu: Menu, inCase: boolean): void {
    if (!this.ctx.active || this.altHeld) return;
    const run = (last: boolean) => {
      const items = menuItems(menu);
      if (!items) return;
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (!shouldHide(menuItemTitle(it), it.section, inCase)) continue;
        items.splice(i, 1);
        it.dom?.remove();
      }
      if (last && items.length === 0) menu.hide(); // plus rien à proposer : pas de menu vide
    };
    try {
      run(false);
      queueMicrotask(() => {
        try {
          run(true);
        } catch {
          /* API interne absente : on ne masque rien */
        }
      });
    } catch {
      /* API interne absente : on ne masque rien */
    }
  }
}

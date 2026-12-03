import { Menu, MenuItem } from "obsidian";
import type { UiContext, UiFeature } from "./feature";

/**
 * Masquage d'entrées du clic droit d'Obsidian (réglage « Entrées du clic droit à masquer »).
 * Alt + clic droit affiche toujours le menu complet. API interne de Menu : si elle change, rien n'est masqué.
 */

/** Section de notre propre menu : jamais masquée. */
export const OWN_MENU_SECTION = "gestion-dossiers";

// Accès à l'API interne (non documentée) de Menu / MenuItem
type InternalItem = MenuItem & { dom?: HTMLElement; titleEl?: HTMLElement; section?: string };
type InternalMenu = Menu & { items?: InternalItem[] };

export type HideRules = { all: boolean; titles: Set<string>; sections: Set<string> };

/**
 * Règles de masquage : une par ligne, « Libellé exact », « section:nom » (casse ignorée), ou « * » = toutes les entrées
 * qui ne sont pas du plugin (menus des fichiers et dossiers seulement, jamais le menu de l'éditeur). (fonction pure, testée)
 */
export function parseHideRules(text: string): HideRules {
  const titles = new Set<string>();
  const sections = new Set<string>();
  let all = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line === "*") {
      all = true;
      continue;
    }
    const m = /^section\s*:\s*(.+)$/i.exec(line);
    if (m) sections.add(m[1].trim().toLowerCase());
    else titles.add(line.toLowerCase());
  }
  return { all, titles, sections };
}

/** Faut-il masquer cette entrée ? `allowAll` : la règle « * » s'applique à ce menu. (fonction pure, testée) */
export function shouldHide(title: string, section: string | undefined, rules: HideRules, allowAll = true): boolean {
  if (section === OWN_MENU_SECTION) return false;
  if (rules.all && allowAll) return true;
  return rules.titles.has(title.trim().toLowerCase()) || (!!section && rules.sections.has(section.toLowerCase()));
}

export class MenuHiding implements UiFeature {
  /** Alt tenu lors du dernier clic droit : on affiche alors le menu complet d'Obsidian (échappatoire). */
  private altHeld = false;

  constructor(private ctx: UiContext) {}

  register(): void {
    const p = this.ctx.plugin;
    // phase de capture : connu avant qu'Obsidian construise le menu
    p.registerDomEvent(document, "contextmenu", (e: MouseEvent) => (this.altHeld = e.altKey), { capture: true });
    p.registerEvent(p.app.workspace.on("file-menu", (menu: Menu) => this.hide(menu, true)));
    p.registerEvent(p.app.workspace.on("files-menu", (menu: Menu) => this.hide(menu, true)));
    // éditeur : jamais « * » (couper / copier / coller restent), seulement les libellés et sections listés
    p.registerEvent(p.app.workspace.on("editor-menu", (menu: Menu) => this.hide(menu, false)));
  }

  /**
   * Retire les entrées listées dans les réglages. Appelé pendant l'ouverture du menu (entrées d'Obsidian déjà présentes),
   * puis une seconde fois juste après, pour les entrées ajoutées ensuite par d'autres plugins.
   */
  private hide(menu: Menu, allowAll: boolean): void {
    if (!this.ctx.active || this.altHeld) return;
    const rules = parseHideRules(this.ctx.plugin.settings.menuHidden);
    if (!rules.all && !rules.titles.size && !rules.sections.size) return;
    const run = (last: boolean) => {
      const items = (menu as InternalMenu).items;
      if (!Array.isArray(items)) return;
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (!shouldHide(it.titleEl?.textContent ?? "", it.section, rules, allowAll)) continue;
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

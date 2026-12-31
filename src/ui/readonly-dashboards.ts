import { normalizePath, type WorkspaceLeaf } from "obsidian";
import type { UiContext, UiFeature } from "./feature";
import { leafFile } from "../core/obsidian-internals";

/**
 * Tableaux de bord en lecture seule : les bases posées directement dans « 20 Tableaux de bord » (Agenda, Rôle,
 * Échéances, Audiences, Correspondance) se consultent sans se modifier.
 *  - barre d'outils : boutons natifs Tri, Groupe, Filtre, Propriétés, Affichage et « + Nouveau » masqués (styles.css,
 *    classe READONLY_CLS sur l'onglet) ; le choix de la vue et les boutons du plugin (filtre, nouvelle action…) restent ;
 *  - tableau : pas de saisie dans les cellules, ni de tri, de déplacement ou de redimensionnement des colonnes ; un clic
 *    sur un lien ouvre toujours la note. Écoute en capture sur l'onglet (avant Bases), CSS en complément.
 * Les sous-dossiers (Facturation/) ne sont pas concernés. Inactif (pause) : tout redevient modifiable.
 * Éléments internes : classes `.bases-*` de la vue Bases (ui/diagnostic.ts) ; si elles changent, les bases redeviennent
 * modifiables, sans autre effet.
 */

export const READONLY_CLS = "fk-readonly-base";

/** Base du tableau de bord en lecture seule : fichier .base directement dans le dossier de `dashboard`. (fonction pure, testée) */
export function isReadonlyDashboard(path: string, dashboard: string): boolean {
  const dir = normalizePath(dashboard).split("/").slice(0, -1).join("/");
  return !!dir && path.endsWith(".base") && path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes("/");
}

/** Cible d'un événement qui modifierait la base : cellule ou en-tête du tableau, hors lien (ouvrir une note reste permis). */
const editTarget = (t: EventTarget | null): boolean =>
  t instanceof Element && !!t.closest(".bases-td, .bases-thead") && !t.closest("a, .internal-link, .external-link");

/** Touches de navigation laissées au tableau ; toute autre touche (saisie, Entrée, Suppr…) est bloquée. */
const NAV_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "Escape", "PageUp", "PageDown", "Home", "End"]);

const BLOCKED = ["mousedown", "pointerdown", "click", "dblclick", "contextmenu", "dragstart", "paste", "drop"] as const;

export class ReadonlyDashboards implements UiFeature {
  private hooked = new WeakSet<HTMLElement>();

  constructor(private ctx: UiContext) {}

  register(): void {
    const p = this.ctx.plugin;
    p.registerEvent(p.app.workspace.on("layout-change", () => this.apply()));
    p.registerEvent(p.app.workspace.on("active-leaf-change", () => this.apply()));
  }

  apply(): void {
    const p = this.ctx.plugin;
    p.app.workspace.iterateAllLeaves((leaf) => {
      const on = this.ctx.active && isReadonlyDashboard(leafFile(leaf)?.path ?? "", p.settings.sidebarDashboard);
      leaf.view.containerEl.toggleClass(READONLY_CLS, on);
      if (on) this.hook(leaf);
    });
  }

  dispose(): void {
    document.querySelectorAll(`.${READONLY_CLS}`).forEach((el) => el.removeClass(READONLY_CLS));
  }

  /** Écouteurs en capture, posés une fois par onglet ; ils n'agissent que tant que l'onglet porte la classe. */
  private hook(leaf: WorkspaceLeaf): void {
    const el = leaf.view.containerEl;
    if (this.hooked.has(el)) return;
    this.hooked.add(el);
    const stop = (e: Event) => {
      if (!el.hasClass(READONLY_CLS) || !editTarget(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    for (const type of BLOCKED) this.ctx.plugin.registerDomEvent(el, type, stop, true);
    this.ctx.plugin.registerDomEvent(
      el,
      "keydown",
      (e: KeyboardEvent) => {
        if (!el.hasClass(READONLY_CLS) || NAV_KEYS.has(e.key) || !(e.target instanceof Element) || !e.target.closest(".bases-table, .bases-table-container")) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") return; // copier
        e.preventDefault();
        e.stopPropagation();
      },
      true
    );
  }
}

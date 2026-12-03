import { setIcon } from "obsidian";
import type { UiContext, UiFeature } from "./feature";

/**
 * Boutons en bas du volet de gauche, à droite de Paramètres (zone interne `.workspace-drawer-vault-actions`) ;
 * dans le ruban si cette zone n'existe pas :
 *  - bouclier : pause / reprise du plugin ;
 *  - robot : ouvre / ferme le panneau de Claudian (claudian.ts). Disponible aussi en pause.
 */

/** Icône du bouton pause / reprise (bouclier : le plugin « protège » ; barré = en pause). */
export const PAUSE_ICON = { active: "shield", paused: "shield-off" };

export class SidebarButtons implements UiFeature {
  private pause: HTMLElement | null = null;
  private robot: HTMLElement | null = null;

  /** `togglePause` : bascule fournie par UiControl (réglage + application à toutes les fonctions). */
  constructor(private ctx: UiContext, private togglePause: () => Promise<void>) {}

  register(): void {
    const p = this.ctx.plugin;
    p.app.workspace.onLayoutReady(() => {
      this.addPause();
      this.addRobot();
    });
    // panneau Claudian ouvert / fermé ailleurs (onglet fermé, volet replié) : l'icône suit
    p.registerEvent(p.app.workspace.on("layout-change", () => this.updateRobot()));
  }

  /** Icône du bouclier selon la pause. */
  apply(): void {
    const btn = this.pause;
    if (!btn) return;
    const paused = this.ctx.plugin.ui.paused;
    btn.empty();
    setIcon(btn, paused ? PAUSE_ICON.paused : PAUSE_ICON.active);
    btn.setAttr("aria-label", paused ? "Fallkasten en pause : cliquer pour reprendre" : "Fallkasten actif : cliquer pour mettre en pause");
    btn.toggleClass("is-paused", paused);
  }

  dispose(): void {
    this.pause?.remove();
    this.robot?.remove();
    this.pause = this.robot = null;
  }

  /** Bouton placé après `after` dans la zone du bas, sinon dans le ruban. */
  private place(cls: string, icon: string, onClick: () => void, after: (actions: HTMLElement) => Element | null): HTMLElement {
    const actions = document.querySelector<HTMLElement>(".workspace-drawer-vault-actions");
    if (!actions) {
      const btn = this.ctx.plugin.addRibbonIcon(icon, "", onClick);
      btn.addClass(cls);
      return btn;
    }
    const btn = createDiv({ cls: `clickable-icon ${cls}` });
    btn.onclick = onClick;
    const ref = after(actions);
    if (ref) ref.insertAdjacentElement("afterend", btn);
    else actions.appendChild(btn);
    return btn;
  }

  private addPause(): void {
    // à droite de l'icône Paramètres (repérée par son libellé FR/EN) ; sinon en dernière position
    this.pause = this.place("lcm-pause-button", PAUSE_ICON.active, () => void this.togglePause(), (actions) =>
      Array.from(actions.querySelectorAll<HTMLElement>(".clickable-icon")).find((el) => /param[eè]tres|settings/i.test(el.getAttribute("aria-label") ?? "")) ?? null
    );
    this.apply();
  }

  private addRobot(): void {
    const run = async () => {
      await this.ctx.plugin.claudian.togglePanel();
      this.updateRobot();
    };
    this.robot = this.place("lcm-claudian-button", "bot", () => void run(), () => this.pause);
    this.updateRobot();
  }

  private updateRobot(): void {
    const btn = this.robot;
    if (!btn) return;
    const open = this.ctx.plugin.claudian.panelOpen;
    btn.empty();
    setIcon(btn, "bot");
    btn.setAttr("aria-label", open ? "Fermer le panneau Claudian" : "Ouvrir le panneau Claudian");
    btn.toggleClass("is-active", open);
  }
}

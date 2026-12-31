import { getIcon, setIcon } from "obsidian";
import { moveRibbonButtonFirst, openSettingsTab } from "../core/obsidian-internals";
import type { UiContext, UiFeature } from "./feature";
import { openUserGuide } from "./guide-modal";

/**
 * Boutons du ruban :
 *  - balance (Lucide « scale ») : pause / reprise du plugin ; couleur d'accent comme les icônes des dossiers racine
 *    (folder-icons.ts) quand actif, atténuée en pause ; placée en tête du ruban une fois par coffre (clé
 *    « ribbon:alex-premier » de vaultConfigApplied : déplacée ensuite par l'utilisateur, elle reste où il l'a mise) ;
 *  - assistant, avec l'icône de Copilot (`copilot-agent`, déclarée par ce plugin ; robot s'il est absent) : ouvre /
 *    ferme son panneau (copilot.ts) ; allumé quand il est ouvert. Disponible aussi en pause. Le bouton du ruban de
 *    Copilot lui-même est masqué (RIBBON_HIDDEN, src/vault-init/index.ts).
 * Deux boutons natifs de cette zone sont détournés (en pause ou API absente : comportement natif intact) :
 *  - Paramètres (engrenage) : ouvre les réglages sur l'onglet alex-app.fr (API interne app.setting) ;
 *  - Aide (?) : ouvre le guide utilisateur du plugin (guide-modal.ts) au lieu de l'aide d'Obsidian.
 */

/** Icône du bouton pause / reprise (la couleur dit l'état : accent actif, atténuée en pause). */
export const PAUSE_ICON = { active: "scale", paused: "scale" };

/** Icône de Copilot (déclarée par son plugin), sinon robot. */
const assistantIcon = (): string => (getIcon("copilot-agent") ? "copilot-agent" : "bot");

/** Libellé du bouton Paramètres natif d'Obsidian (FR/EN ; versions anciennes — sans libellé depuis 1.15) — (fonction pure, testée). */
export const isSettingsLabel = (label: string | null): boolean => /param[eè]tres|settings/i.test(label ?? "");

/**
 * Le bouton Paramètres natif de la zone du bas, ou null. Repéré par son icône `lucide-settings` (sans libellé
 * aria depuis Obsidian 1.15 ; independiente de la langue), libellé FR/EN en repli pour les versions anciennes.
 */
export const settingsButton = (actions: HTMLElement): HTMLElement | null =>
  actions.querySelector<HTMLElement>(".clickable-icon:has(svg.lucide-settings)") ??
  Array.from(actions.querySelectorAll<HTMLElement>(".clickable-icon")).find((el) => isSettingsLabel(el.getAttribute("aria-label"))) ??
  null;

/** Le bouton Aide natif (?) de la zone du bas (icône personnalisée « help » d'Obsidian, sans libellé aria), ou null. */
export const helpButton = (actions: HTMLElement): HTMLElement | null =>
  actions.querySelector<HTMLElement>(".clickable-icon:has(svg.help)");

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
      this.hookSettings();
      this.hookHelp();
    });
    // panneau de l'assistant ouvert / fermé ailleurs (onglet fermé, volet replié) : l'icône suit
    p.registerEvent(p.app.workspace.on("layout-change", () => this.updateRobot()));
  }

  /** Couleur de la balance selon la pause. */
  apply(): void {
    const btn = this.pause;
    if (!btn) return;
    const paused = this.ctx.plugin.ui.paused;
    btn.empty();
    setIcon(btn, paused ? PAUSE_ICON.paused : PAUSE_ICON.active);
    btn.setAttr("aria-label", paused ? "alex-app.fr en pause : cliquer pour reprendre" : "alex-app.fr actif : cliquer pour mettre en pause");
    btn.toggleClass("is-paused", paused);
  }

  dispose(): void {
    this.pause?.remove();
    this.robot?.remove();
    this.pause = this.robot = null;
  }

  private addPause(): void {
    this.pause = this.ctx.plugin.addRibbonIcon(PAUSE_ICON.active, "alex-app.fr actif / en pause", () => void this.togglePause());
    this.pause.addClass("lcm-pause-button");
    this.apply();
    void this.firstInRibbon(this.pause);
  }

  /**
   * Clic sur l'icône native Paramètres : ouvre les réglages sur l'onglet alex-app.fr. Écoute en capture sur la
   * zone (avant le gestionnaire d'Obsidian, posé sur le bouton) ; bouton retrouvé à chaque clic (redessinage,
   * changement de langue). En pause, ou API interne absente : le clic natif suit son cours (réglages généraux).
   */
  private hookSettings(): void {
    const p = this.ctx.plugin;
    const actions = document.querySelector<HTMLElement>(".workspace-drawer-vault-actions");
    if (!actions) return;
    p.registerDomEvent(
      actions,
      "click",
      (ev: MouseEvent) => {
        const btn = this.ctx.active ? settingsButton(actions) : null;
        const target = ev.target;
        if (!btn || !(target instanceof Node) || !btn.contains(target)) return;
        if (!openSettingsTab(p.app, p.manifest.id)) return;
        ev.preventDefault();
        ev.stopPropagation();
      },
      true // capture
    );
  }

  /**
   * Clic sur le bouton Aide natif (?) : ouvre le guide utilisateur du plugin (GUIDE_UTILISATEUR.md, guide-modal.ts)
   * au lieu de l'aide d'Obsidian. Même principe que hookSettings (capture sur la zone, bouton retrouvé à chaque clic) ;
   * en pause : aide native d'Obsidian.
   */
  private hookHelp(): void {
    const p = this.ctx.plugin;
    const actions = document.querySelector<HTMLElement>(".workspace-drawer-vault-actions");
    if (!actions) return;
    p.registerDomEvent(
      actions,
      "click",
      (ev: MouseEvent) => {
        const btn = this.ctx.active ? helpButton(actions) : null;
        const target = ev.target;
        if (!btn || !(target instanceof Node) || !btn.contains(target)) return;
        openUserGuide(p);
        ev.preventDefault();
        ev.stopPropagation();
      },
      true // capture
    );
  }

  /** Bouton alex-app.fr en tête du ruban, une fois par coffre. */
  private async firstInRibbon(btn: HTMLElement): Promise<void> {
    const p = this.ctx.plugin;
    const key = "ribbon:alex-premier";
    if (p.state.vaultConfigApplied.includes(key) || !moveRibbonButtonFirst(p.app, btn)) return;
    p.state.vaultConfigApplied = [...p.state.vaultConfigApplied, key];
    await p.saveSettings();
  }

  private addRobot(): void {
    const run = async () => {
      await this.ctx.plugin.copilot.togglePanel();
      this.updateRobot();
    };
    this.robot = this.ctx.plugin.addRibbonIcon(assistantIcon(), "Assistant (Copilot)", () => void run());
    this.robot.addClass("lcm-assistant-button");
    this.updateRobot();
  }

  private updateRobot(): void {
    const btn = this.robot;
    if (!btn) return;
    const open = this.ctx.plugin.copilot.panelOpen;
    btn.empty();
    setIcon(btn, assistantIcon());
    btn.setAttr("aria-label", open ? "Fermer l'assistant (Copilot)" : "Ouvrir l'assistant (Copilot)");
    btn.toggleClass("is-active", open);
  }
}

import { App, Notice, WorkspaceLeaf } from "obsidian";
import type FallkastenPlugin from "./main";

/**
 * Dépendance au plugin Claudian (assistant).
 *
 * Obsidian n'a pas de mécanisme de dépendance entre plugins : on la simule au démarrage.
 *  - Claudian non installé → notice persistante (clic : page du plugin dans la boutique d'Obsidian) + journal.log ;
 *  - installé mais désactivé → activé automatiquement (API interne du gestionnaire de plugins).
 * Le reste de Fallkasten fonctionne sans Claudian (agenda, rappels, contrôles…).
 *
 * Bouton « robot » : ouvre / ferme le panneau de Claudian, sans jamais désactiver le plugin. L'emplacement
 * (volet de droite, de gauche ou onglet principal) est celui du réglage de Claudian « emplacement du panneau ».
 */

/** Identifiant, type de panneau et commande d'ouverture (« Toggle chat view ») de Claudian. */
export const CLAUDIAN_ID = "realclaudian";
export const CLAUDIAN_VIEW = "claudian-view";
export const CLAUDIAN_TOGGLE_COMMAND = "realclaudian:open-view";
/** Page du plugin dans la boutique d'Obsidian (URI officielle obsidian://show-plugin). */
export const CLAUDIAN_STORE_URI = `obsidian://show-plugin?id=${CLAUDIAN_ID}`;

/** Gestionnaire interne des plugins d'Obsidian (non documenté ; tout est optionnel). */
type PluginManager = {
  manifests?: Record<string, unknown>;
  enabledPlugins?: Set<string>;
  enablePluginAndSave?: (id: string) => Promise<boolean>;
};
type Collapsible = { collapsed?: boolean; collapse?: () => void; expand?: () => void };

const pluginManager = (app: App): PluginManager | undefined => (app as unknown as { plugins?: PluginManager }).plugins;

export const isClaudianInstalled = (app: App): boolean => !!pluginManager(app)?.manifests?.[CLAUDIAN_ID];
export const isClaudianEnabled = (app: App): boolean => !!pluginManager(app)?.enabledPlugins?.has(CLAUDIAN_ID);

export class Claudian {
  constructor(private plugin: FallkastenPlugin) {}

  private get app(): App {
    return this.plugin.app;
  }

  /** Au démarrage : avertit si Claudian manque, l'active s'il est désactivé. Rien en pause. */
  async ensure(): Promise<void> {
    if (this.plugin.ui.paused) return;
    if (!isClaudianInstalled(this.app)) {
      await this.plugin.log("warn", "claudian", "Claudian n'est pas installé (dépendance de Fallkasten)");
      const n = new Notice("⚠ Fallkasten nécessite le plugin Claudian, qui n'est pas installé.\nCliquer pour ouvrir sa page et l'installer.", 0);
      n.messageEl.onclick = () => window.open(CLAUDIAN_STORE_URI);
      return;
    }
    if (isClaudianEnabled(this.app)) return;
    if (!(await this.enable())) return;
    await this.plugin.log("info", "claudian", "Claudian était désactivé : activé automatiquement");
    new Notice("Fallkasten : Claudian était désactivé, il a été activé.");
  }

  /** Active Claudian ; false (avec notice) si impossible. */
  private async enable(): Promise<boolean> {
    const pm = pluginManager(this.app);
    if (!pm?.enablePluginAndSave) {
      new Notice("Impossible d'activer Claudian avec cette version d'Obsidian : l'activer dans Paramètres → Plugins communautaires.");
      return false;
    }
    try {
      await pm.enablePluginAndSave(CLAUDIAN_ID);
      return true;
    } catch (e) {
      await this.plugin.log("error", "claudian", "activation impossible", e);
      new Notice(`Activation de Claudian impossible : ${(e as Error).message}`);
      return false;
    }
  }

  private get leaf(): WorkspaceLeaf | undefined {
    return this.app.workspace.getLeavesOfType(CLAUDIAN_VIEW)[0];
  }

  /**
   * Volet latéral qui contient le panneau, ou null s'il est dans la zone principale (réglage de Claudian
   * « emplacement du panneau » = onglet principal). Sans panneau : volet de droite (emplacement par défaut).
   */
  private sideOf(leaf: WorkspaceLeaf | undefined): Collapsible | null {
    const ws = this.app.workspace;
    const root = leaf?.getRoot();
    if (root === ws.leftSplit) return ws.leftSplit as unknown as Collapsible;
    if (!leaf || root === ws.rightSplit) return ws.rightSplit as unknown as Collapsible;
    return null; // onglet de la zone principale (ou fenêtre détachée)
  }

  /** Panneau affiché : présent, et son volet latéral déplié s'il est dans un volet. */
  get panelOpen(): boolean {
    const leaf = this.leaf;
    return !!leaf && !this.sideOf(leaf)?.collapsed;
  }

  /** Ouvre le panneau (Claudian réactivé au besoin) ou le ferme (onglet fermé ; volet latéral replié s'il y était). */
  async togglePanel(): Promise<void> {
    const ws = this.app.workspace;
    try {
      if (this.panelOpen) {
        const side = this.sideOf(this.leaf);
        ws.detachLeavesOfType(CLAUDIAN_VIEW);
        side?.collapse?.();
        return;
      }
      if (!isClaudianInstalled(this.app)) {
        window.open(CLAUDIAN_STORE_URI);
        return;
      }
      if (!isClaudianEnabled(this.app) && !(await this.enable())) return;
      // la commande de Claudian bascule : ne la lancer que si le panneau n'existe pas encore
      if (!this.leaf) {
        const cmds = (this.app as unknown as { commands?: { executeCommandById?: (id: string) => boolean } }).commands;
        cmds?.executeCommandById?.(CLAUDIAN_TOGGLE_COMMAND);
      }
      const leaf = this.leaf;
      if (leaf) await ws.revealLeaf(leaf);
      else this.sideOf(undefined)?.expand?.();
    } catch (e) {
      await this.plugin.log("error", "claudian", "ouverture / fermeture du panneau impossible", e);
      new Notice(`Panneau Claudian : ${(e as Error).message}`);
    }
  }
}

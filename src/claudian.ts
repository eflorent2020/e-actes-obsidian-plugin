import { App, Notice, WorkspaceLeaf } from "obsidian";
import type FallkastenPlugin from "./main";
import { CLAUDIAN_DEP, isEnabled, isInstalled, storeUri } from "./dependencies";

/**
 * Panneau du plugin Claudian (assistant), dépendance de Fallkasten.
 *
 * La vérification de la dépendance au démarrage (installation / activation, fenêtre de confirmation,
 * surveillance) est dans src/dependencies.ts ; le reste de Fallkasten fonctionne sans Claudian.
 *
 * Bouton « robot » : ouvre / ferme le panneau de Claudian, sans jamais désactiver le plugin. L'emplacement
 * (volet de droite, de gauche ou onglet principal) est celui du réglage de Claudian « emplacement du panneau ».
 */

/** Identifiant, type de panneau et commande d'ouverture (« Toggle chat view ») de Claudian. */
export const CLAUDIAN_ID = CLAUDIAN_DEP.id;
export const CLAUDIAN_VIEW = "claudian-view";
export const CLAUDIAN_TOGGLE_COMMAND = "realclaudian:open-view";
/** Page du plugin dans la boutique d'Obsidian (URI officielle obsidian://show-plugin). */
export const CLAUDIAN_STORE_URI = storeUri(CLAUDIAN_ID);

type Collapsible = { collapsed?: boolean; collapse?: () => void; expand?: () => void };

export const isClaudianInstalled = (app: App): boolean => isInstalled(app, CLAUDIAN_ID);
export const isClaudianEnabled = (app: App): boolean => isEnabled(app, CLAUDIAN_ID);

export class Claudian {
  constructor(private plugin: FallkastenPlugin) {}

  private get app(): App {
    return this.plugin.app;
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
      if (!isClaudianEnabled(this.app) && !(await this.plugin.dependencies.enable(CLAUDIAN_DEP))) return;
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

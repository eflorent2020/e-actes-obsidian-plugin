import { App, Notice, WorkspaceLeaf } from "obsidian";
import type EActesPlugin from "./main";
import { CLAUDIAN_DEP, isEnabled, isInstalled, storeUri } from "./dependencies";
import { executeCommand, pluginManager } from "./core/obsidian-internals";

/**
 * Panneau du plugin Claudian (assistant), dépendance de e-actes.app.
 *
 * La vérification de la dépendance au démarrage (installation / activation, fenêtre de confirmation,
 * surveillance) est dans src/dependencies.ts ; le reste de e-actes.app fonctionne sans Claudian.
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

/** Emplacements du panneau (réglage de Claudian `chatViewPlacement`). */
export const CLAUDIAN_PLACEMENTS = ["right-sidebar", "left-sidebar", "main-tab"];

/** Partie de l'instance du plugin Claudian utilisée ici (API interne de Claudian : vérifiée à l'usage). */
interface ClaudianInstance {
  settings?: Record<string, unknown>;
  mutateSettings?: (fn: (s: Record<string, unknown>) => void) => Promise<void>;
}

export const isClaudianInstalled = (app: App): boolean => isInstalled(app, CLAUDIAN_ID);
export const isClaudianEnabled = (app: App): boolean => isEnabled(app, CLAUDIAN_ID);

export class Claudian {
  constructor(private plugin: EActesPlugin) {}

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
    if (root === ws.leftSplit) return ws.leftSplit;
    if (!leaf || root === ws.rightSplit) return ws.rightSplit;
    return null; // onglet de la zone principale (ou fenêtre détachée)
  }

  /** Instance de Claudian si elle permet de modifier ses réglages (sinon null : version différente, désactivé). */
  private get instance(): ClaudianInstance | null {
    const i = pluginManager(this.app)?.plugins?.[CLAUDIAN_ID] as ClaudianInstance | undefined;
    return i?.settings && typeof i.mutateSettings === "function" ? i : null;
  }

  /** Emplacement actuel du panneau (« right-sidebar »…), ou null si Claudian n'est pas disponible. */
  get placement(): string | null {
    const v = this.instance?.settings?.chatViewPlacement;
    return typeof v === "string" ? v : null;
  }

  /**
   * Modifie des réglages de Claudian par son instance (enregistrés par Claudian lui-même : un fichier modifié à côté
   * serait écrasé). Renvoie false si Claudian n'est pas disponible.
   */
  async applySettings(values: Record<string, unknown>): Promise<boolean> {
    const i = this.instance;
    if (!i?.mutateSettings || !Object.keys(values).length) return false;
    await i.mutateSettings((s) => Object.assign(s, values));
    return true;
  }

  /** Change l'emplacement du panneau ; un panneau ouvert ailleurs est fermé (rouvert par `openPanel`). */
  async setPlacement(placement: string): Promise<boolean> {
    if (!CLAUDIAN_PLACEMENTS.includes(placement) || this.placement === placement) return false;
    if (!(await this.applySettings({ chatViewPlacement: placement }))) return false;
    this.app.workspace.detachLeavesOfType(CLAUDIAN_VIEW);
    return true;
  }

  /** Ouvre le panneau s'il ne l'est pas, et l'affiche (sans le fermer s'il est déjà ouvert). */
  async openPanel(): Promise<void> {
    if (!isClaudianEnabled(this.app)) return;
    if (!this.leaf) executeCommand(this.app, CLAUDIAN_TOGGLE_COMMAND);
    const leaf = this.leaf;
    if (leaf) await this.app.workspace.revealLeaf(leaf);
  }

  /** Panneau présent dans l'espace de travail (affiché ou non). */
  get present(): boolean {
    return !!this.leaf;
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
        executeCommand(this.app, CLAUDIAN_TOGGLE_COMMAND);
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

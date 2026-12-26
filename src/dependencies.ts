import { App, Modal, Notice } from "obsidian";
import type AlexPlugin from "./main";
import { PluginManager, pluginManager } from "./core/obsidian-internals";

/**
 * Dépendances de alex-app.fr : Copilot (assistant, avec l'agent Claude Code) et Templater (modèles d'actes).
 *
 * Obsidian n'a pas de mécanisme de dépendance entre plugins : on le simule ici, dans un module générique
 * (liste DEPENDENCIES ; ajouter une dépendance = une ligne, sans toucher au reste du plugin).
 *  - au démarrage, si une dépendance manque ou est désactivée : fenêtre de confirmation proposant, pour une
 *    dépendance absente, d'ouvrir sa page dans la boutique d'Obsidian (l'utilisateur l'installe lui-même : un plugin
 *    de la boutique ne doit pas installer ses dépendances, Developer policies d'Obsidian) et, pour une dépendance
 *    installée mais désactivée, de l'activer (`enablePluginAndSave`) ;
 *  - refus (« Plus tard ») ou échec : notice persistante par dépendance (clic : page de la boutique) ;
 *  - surveillance par intervalle : dès que les deux dépendances sont opérationnelles — y compris après une
 *    installation / activation manuelle — les avertissements sont retirés et la reprise est journalisée.
 *
 * Le plugin n'est JAMAIS bloqué : agenda, rappels, synchronisation et contrôles fonctionnent sans les dépendances
 * (voir DESIGN.md). En pause : aucune vérification au démarrage.
 *
 * API internes utilisées (suivies par ui/diagnostic.ts et scripts/obsidian-internals.json) :
 * `plugins.manifests`, `plugins.enabledPlugins`, `plugins.enablePluginAndSave`.
 */

export interface Dependency {
  /** Identifiant du manifeste (pas le nom affiché). */
  id: string;
  name: string;
  /** Dépôt GitHub « propriétaire/dépôt » (information : l'installation passe par la boutique). */
  repo: string;
}

export const COPILOT_DEP: Dependency = { id: "copilot", name: "Copilot", repo: "logancyang/obsidian-copilot" };
export const TEMPLATER_DEP: Dependency = { id: "templater-obsidian", name: "Templater", repo: "SilentVoid13/Templater" };
export const DEPENDENCIES: Dependency[] = [COPILOT_DEP, TEMPLATER_DEP];

/** Page du plugin dans la boutique d'Obsidian (URI officielle obsidian://show-plugin). */
export const storeUri = (id: string): string => `obsidian://show-plugin?id=${id}`;

// ---------------------------------------------------------------- état (fonctions pures, testées)

export type DependencyState = "ready" | "disabled" | "missing";
export type DependencyAction = "install" | "enable" | "none";
export interface DepRow {
  dep: Dependency;
  state: DependencyState;
}

/**
 * État d'une dépendance (fonction pure, testée). Sans manifeste, la dépendance manque, même si elle figure parmi les
 * plugins activés (community-plugins.json garde l'identifiant d'un plugin supprimé du disque) : la vérification a
 * lieu après onLayoutReady, quand Obsidian a lu tous les manifestes installés.
 */
export function dependencyState(installed: boolean, enabled: boolean): DependencyState {
  return !installed ? "missing" : enabled ? "ready" : "disabled";
}

/** Action proposée pour un état (fonction pure, testée). */
export function actionFor(state: DependencyState): DependencyAction {
  return state === "missing" ? "install" : state === "disabled" ? "enable" : "none";
}

/** Libellé d'état pour la fenêtre et les notices (fonction pure, testée). */
export function stateLabel(state: DependencyState): string {
  return state === "ready" ? "activé" : state === "disabled" ? "installé mais désactivé" : "non installé";
}

/** Libellé d'action pour la fenêtre (fonction pure, testée). */
export function actionLabel(state: DependencyState): string {
  return state === "ready" ? "aucune" : state === "disabled" ? "activer" : "ouvrir sa page dans la boutique (installer et activer)";
}

/** Ce qu'il reste à faire : une action par dépendance non opérationnelle (fonction pure, testée). */
export function installPlan(rows: DepRow[]): { dep: Dependency; action: DependencyAction }[] {
  return rows.filter((r) => r.state !== "ready").map((r) => ({ dep: r.dep, action: actionFor(r.state) }));
}

// ---------------------------------------------------------------- API interne du gestionnaire de plugins

// gestionnaire interne des plugins : src/core/obsidian-internals.ts
export { pluginManager };
export type { PluginManager };
export const isInstalled = (app: App, id: string): boolean => !!pluginManager(app)?.manifests?.[id];
export const isEnabled = (app: App, id: string): boolean => !!pluginManager(app)?.enabledPlugins?.has(id);

// ---------------------------------------------------------------- gestionnaire

export class DependencyManager {
  private watcher: number | null = null;
  private notices: Notice[] = [];
  private modal: DependencyModal | null = null;

  constructor(private plugin: AlexPlugin) {}

  private get app(): App {
    return this.plugin.app;
  }

  /** État de chaque dépendance. */
  states(): DepRow[] {
    return DEPENDENCIES.map((dep) => ({ dep, state: dependencyState(isInstalled(this.app, dep.id), isEnabled(this.app, dep.id)) }));
  }

  allReady(): boolean {
    return this.states().every((r) => r.state === "ready");
  }

  /** Au démarrage : fenêtre de confirmation si une dépendance manque ou est désactivée ; rien en pause. */
  async ensure(): Promise<void> {
    if (this.plugin.ui.paused) return;
    const rows = this.states();
    if (!installPlan(rows).length) return;
    for (const { dep, state } of rows) {
      if (state !== "ready") await this.plugin.log("warn", "dependencies", `${dep.name} : ${stateLabel(state)} (dépendance de alex-app.fr)`);
    }
    this.startWatch();
    this.modal = new DependencyModal(this.app, rows, () => this.confirm(), () => this.warnRemaining());
    this.modal.open();
  }

  /** Confirmation de la fenêtre : installe / active ce qui manque, puis avertit pour ce qui reste. */
  private async confirm(): Promise<void> {
    await this.installAll();
    if (this.allReady()) await this.becomeReady();
    else this.warnRemaining();
  }

  /** Installe / active chaque dépendance non opérationnelle (échec d'une dépendance : les autres suivent). */
  async installAll(): Promise<void> {
    for (const { dep, action } of installPlan(this.states())) {
      try {
        await this.run(dep, action);
      } catch (e) {
        await this.plugin.log("error", "dependencies", `installation / activation de ${dep.name} impossible`, e);
        new Notice(`alex-app.fr : ${dep.name} — ${(e as Error).message}`);
      }
    }
  }

  private async run(dep: Dependency, action: DependencyAction): Promise<void> {
    if (action === "install") {
      // la boutique d'Obsidian installe ; la surveillance constate ensuite que la dépendance est prête
      window.open(storeUri(dep.id));
      new Notice(`${dep.name} : installer puis activer depuis la page de la boutique qui vient de s'ouvrir.`, 10000);
      return;
    }
    if (!(await this.enable(dep))) return;
    await this.plugin.log("info", "dependencies", `${dep.name} activé`);
    new Notice(`${dep.name} activé.`);
  }

  /** Active une dépendance installée ; false (avec notice) si impossible. Le retour de l'API interne n'est pas fiable : l'état est revérifié. */
  async enable(dep: Dependency): Promise<boolean> {
    if (isEnabled(this.app, dep.id)) return true;
    const pm = pluginManager(this.app);
    if (!pm?.enablePluginAndSave) {
      new Notice(`Impossible d'activer ${dep.name} avec cette version d'Obsidian : l'activer dans Paramètres → Plugins communautaires.`);
      return false;
    }
    try {
      await pm.enablePluginAndSave(dep.id);
    } catch (e) {
      await this.plugin.log("error", "dependencies", `activation de ${dep.name} impossible`, e);
      new Notice(`Activation de ${dep.name} impossible : ${(e as Error).message}`);
      return false;
    }
    return isEnabled(this.app, dep.id);
  }

  /** Notices persistantes (clic : boutique) pour les dépendances non opérationnelles. */
  private warnRemaining(): void {
    this.hideNotices();
    for (const { dep, state } of this.states()) {
      if (state === "ready") continue;
      const n = new Notice(`⚠ alex-app.fr nécessite le plugin ${dep.name} (${stateLabel(state)}).\nCliquer pour ouvrir sa page dans la boutique et l'installer.`, 0);
      n.messageEl.onclick = () => window.open(storeUri(dep.id));
      this.notices.push(n);
    }
  }

  private hideNotices(): void {
    for (const n of this.notices) n.hide();
    this.notices = [];
  }

  // ---------------------------------------------------------------- surveillance (reprise automatique)

  /** Intervalle enregistré (nettoyé au déchargement du plugin) : constate l'installation / activation manuelle. */
  private startWatch(): void {
    if (this.watcher !== null) return;
    this.watcher = this.plugin.registerInterval(window.setInterval(() => this.tick(), 3000));
  }

  private stopWatch(): void {
    if (this.watcher === null) return;
    window.clearInterval(this.watcher);
    this.watcher = null;
  }

  private tick(): void {
    if (this.allReady()) void this.becomeReady();
  }

  /** Les deux dépendances sont opérationnelles : avertissements retirés, fenêtre fermée, reprise journalisée. */
  private async becomeReady(): Promise<void> {
    this.stopWatch();
    this.hideNotices();
    this.modal?.close();
    this.modal = null;
    await this.plugin.log("info", "dependencies", "dépendances opérationnelles (Copilot, Templater)");
    new Notice("alex-app.fr : les dépendances (Copilot, Templater) sont opérationnelles.");
  }
}

// ---------------------------------------------------------------- fenêtre de confirmation

class DependencyModal extends Modal {
  private confirmed = false;

  constructor(app: App, private rows: DepRow[], private onConfirm: () => Promise<void>, private onCancel: () => void) {
    super(app);
  }

  onOpen(): void {
    const c = this.contentEl;
    c.empty();
    c.createEl("h2", { text: "Dépendances requises" });
    c.createEl("p", {
      text: "alex-app.fr utilise les plugins Copilot (assistant, avec Claude Code) et Templater (modèles d'actes). Rien n'est bloqué : l'agenda, les rappels et les contrôles fonctionnent même sans eux.",
    });
    const t = c.createEl("table", { cls: "lcm-diagnostic" });
    const head = t.createEl("tr");
    ["Plugin", "État", "Action proposée"].forEach((h) => head.createEl("th", { text: h }));
    for (const r of this.rows) {
      const tr = t.createEl("tr");
      tr.createEl("td", { text: r.dep.name });
      tr.createEl("td", { text: stateLabel(r.state) });
      tr.createEl("td", { text: actionLabel(r.state) });
    }
    const buttons = c.createEl("div", { cls: "modal-button-container" });
    const ok = buttons.createEl("button", { text: "Continuer", cls: "mod-cta" });
    ok.addEventListener("click", () => void this.confirm(ok));
    buttons.createEl("button", { text: "Plus tard" }).addEventListener("click", () => this.close());
  }

  private async confirm(ok: HTMLButtonElement): Promise<void> {
    ok.disabled = true;
    ok.setText("En cours…");
    this.confirmed = true;
    await this.onConfirm();
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.confirmed) this.onCancel();
  }
}

import { App, Modal, Notice, requestUrl } from "obsidian";
import type FallkastenPlugin from "./main";

/**
 * Dépendances de Fallkasten : Claudian (assistant) et Templater (modèles d'actes).
 *
 * Obsidian n'a pas de mécanisme de dépendance entre plugins : on le simule ici, dans un module générique
 * (liste DEPENDENCIES ; ajouter une dépendance = une ligne, sans toucher au reste du plugin).
 *  - au démarrage, si une dépendance manque ou est désactivée : fenêtre de confirmation proposant
 *    l'installation (dernière release GitHub du dépôt, API interne `installPlugin`) et l'activation
 *    (`enablePluginAndSave`) ; rien n'est installé sans confirmation ;
 *  - refus (« Plus tard ») ou échec : notice persistante par dépendance (clic : page de la boutique) ;
 *  - surveillance par intervalle : dès que les deux dépendances sont opérationnelles — y compris après une
 *    installation / activation manuelle — les avertissements sont retirés et la reprise est journalisée.
 *
 * Le plugin n'est JAMAIS bloqué : agenda, rappels, synchronisation et contrôles fonctionnent sans les dépendances
 * (voir DESIGN.md). En pause : aucune vérification au démarrage.
 *
 * API internes utilisées (suivies par ui/diagnostic.ts et scripts/obsidian-internals.json) :
 * `plugins.manifests`, `plugins.enabledPlugins`, `plugins.installPlugin`, `plugins.enablePluginAndSave`.
 */

export interface Dependency {
  /** Identifiant du manifeste (pas le nom affiché). */
  id: string;
  name: string;
  /** Dépôt GitHub « propriétaire/dépôt » (releases : main.js, manifest.json, styles.css). */
  repo: string;
}

export const CLAUDIAN_DEP: Dependency = { id: "realclaudian", name: "Claudian", repo: "YishenTu/claudian" };
export const TEMPLATER_DEP: Dependency = { id: "templater-obsidian", name: "Templater", repo: "SilentVoid13/Templater" };
export const DEPENDENCIES: Dependency[] = [CLAUDIAN_DEP, TEMPLATER_DEP];

/** Page du plugin dans la boutique d'Obsidian (URI officielle obsidian://show-plugin). */
export const storeUri = (id: string): string => `obsidian://show-plugin?id=${id}`;
/** Dernière release publiée du dépôt (API GitHub ; le tag sert de version à installPlugin). */
export const latestReleaseApi = (repo: string): string => `https://api.github.com/repos/${repo}/releases/latest`;
/** Manifeste d'un tag précis : la version installée est celle de la release, pas celle de HEAD. */
export const manifestUrl = (repo: string, tag: string): string => `https://raw.githubusercontent.com/${repo}/${tag}/manifest.json`;

// ---------------------------------------------------------------- état (fonctions pures, testées)

export type DependencyState = "ready" | "disabled" | "missing";
export type DependencyAction = "install" | "enable" | "none";
export interface DepRow {
  dep: Dependency;
  state: DependencyState;
}

/** État d'une dépendance (fonction pure, testée). */
export function dependencyState(installed: boolean, enabled: boolean): DependencyState {
  return enabled ? "ready" : installed ? "disabled" : "missing";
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
  return state === "ready" ? "aucune" : state === "disabled" ? "activer" : "installer et activer";
}

/** Ce qu'il reste à faire : une action par dépendance non opérationnelle (fonction pure, testée). */
export function installPlan(rows: DepRow[]): { dep: Dependency; action: DependencyAction }[] {
  return rows.filter((r) => r.state !== "ready").map((r) => ({ dep: r.dep, action: actionFor(r.state) }));
}

// ---------------------------------------------------------------- API interne du gestionnaire de plugins

/** Gestionnaire interne des plugins d'Obsidian (non documenté ; tout est optionnel). */
export type PluginManager = {
  manifests?: Record<string, unknown>;
  enabledPlugins?: Set<string>;
  installPlugin?: (repo: string, version: string, manifest: unknown) => Promise<void>;
  enablePluginAndSave?: (id: string) => Promise<unknown>;
};

export const pluginManager = (app: App): PluginManager | undefined => (app as unknown as { plugins?: PluginManager }).plugins;
export const isInstalled = (app: App, id: string): boolean => !!pluginManager(app)?.manifests?.[id];
export const isEnabled = (app: App, id: string): boolean => !!pluginManager(app)?.enabledPlugins?.has(id);

// ---------------------------------------------------------------- gestionnaire

export class DependencyManager {
  private watcher: number | null = null;
  private notices: Notice[] = [];
  private modal: DependencyModal | null = null;

  constructor(private plugin: FallkastenPlugin) {}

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
      if (state !== "ready") await this.plugin.log("warn", "dependencies", `${dep.name} : ${stateLabel(state)} (dépendance de Fallkasten)`);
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
        new Notice(`Fallkasten : ${dep.name} — ${(e as Error).message}`);
      }
    }
  }

  private async run(dep: Dependency, action: DependencyAction): Promise<void> {
    if (action === "install") await this.install(dep);
    if (!(await this.enable(dep))) return;
    await this.plugin.log("info", "dependencies", `${dep.name} activé`);
    new Notice(`${dep.name} activé.`);
  }

  /**
   * Installe depuis la dernière release GitHub du dépôt (API interne `installPlugin`, qui télécharge les
   * fichiers de la release `tag`). Le manifeste est vérifié : son id doit être celui attendu.
   */
  async install(dep: Dependency): Promise<void> {
    const pm = pluginManager(this.app);
    if (!pm?.installPlugin) throw new Error("installation automatique indisponible avec cette version d'Obsidian : installer depuis la boutique");
    const tag = await this.latestTag(dep);
    const manifest = (await requestUrl({ url: manifestUrl(dep.repo, tag) })).json as { id?: string };
    if (manifest.id !== dep.id) throw new Error(`manifeste inattendu : ${manifest.id ?? "?"} au lieu de ${dep.id}`);
    await pm.installPlugin(dep.repo, tag, manifest);
    await this.plugin.log("info", "dependencies", `${dep.name} installé depuis ${dep.repo} (${tag})`);
    new Notice(`${dep.name} installé.`);
  }

  private async latestTag(dep: Dependency): Promise<string> {
    const release = (await requestUrl({ url: latestReleaseApi(dep.repo) })).json as { tag_name?: string };
    if (!release.tag_name) throw new Error(`aucune release publiée pour ${dep.repo}`);
    return release.tag_name;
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
      const n = new Notice(`⚠ Fallkasten nécessite le plugin ${dep.name} (${stateLabel(state)}).\nCliquer pour ouvrir sa page dans la boutique et l'installer.`, 0);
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
    await this.plugin.log("info", "dependencies", "dépendances opérationnelles (Claudian, Templater)");
    new Notice("Fallkasten : les dépendances (Claudian, Templater) sont opérationnelles.");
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
      text: "Fallkasten utilise les plugins Claudian (assistant) et Templater (modèles d'actes). Rien n'est bloqué : l'agenda, les rappels et les contrôles fonctionnent même sans eux.",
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
    const ok = buttons.createEl("button", { text: "Installer et activer", cls: "mod-cta" });
    ok.addEventListener("click", () => void this.confirm(ok));
    buttons.createEl("button", { text: "Plus tard" }).addEventListener("click", () => this.close());
  }

  private async confirm(ok: HTMLButtonElement): Promise<void> {
    ok.disabled = true;
    ok.setText("Installation en cours…");
    this.confirmed = true;
    await this.onConfirm();
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.confirmed) this.onCancel();
  }
}

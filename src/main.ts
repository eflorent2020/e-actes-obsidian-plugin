import { Plugin, TFile, normalizePath } from "obsidian";
import { LcmSettings, LcmSettingTab } from "./settings";
import { AgendaItem, DelaiType, parseDelais } from "./agenda";
import { Anomaly } from "./checks";
import { checkSent } from "./mail";
import { Journal, LogLevel } from "./core/journal";
import { Store } from "./core/store";
import { SyncEngine } from "./sync";
import { registerCommands } from "./actions/commands";
import { registerFileMenus } from "./actions/file-menu";
import { closeRightDashboard, openDashboard } from "./actions/dashboard";
import { UiControl } from "./ui";
import { VaultInit } from "./vault-init";
import { Claudian } from "./claudian";

/**
 * Plugin « Fallkasten » : point d'entrée. Ce fichier ne fait qu'assembler les modules (voir DESIGN.md,
 * « Organisation du code ») et expose aux autres modules une petite interface stable :
 * `settings`, `items`, `anomalies`, `log`, `scheduleSync`, `saveSettings`, `loadDelais`, `activateView`…
 */
export default class FallkastenPlugin extends Plugin {
  journal!: Journal;
  store!: Store;
  /** Réglages : objet unique de `store` (modifié sur place, enregistré par `saveSettings`). */
  settings!: LcmSettings;
  /** Synchronisation : agenda, propriétés calculées, rappels, barre d'état, exports (src/sync/). */
  sync = new SyncEngine(this);
  /** Interface : pause / reprise et retouches de l'interface d'Obsidian (src/ui/ ; interrupteur UI_CONTROL_ENABLED). */
  ui = new UiControl(this);
  /** Dossiers système du coffre (src/vault-init/). */
  vaultInit = new VaultInit(this);
  /** Dépendance au plugin Claudian (src/claudian.ts). */
  claudian = new Claudian(this);

  async onload(): Promise<void> {
    this.journal = new Journal(this.app.vault.adapter, this.manifest.dir ?? "");
    this.store = new Store(this, this.journal);
    await this.store.load();
    this.settings = this.store.settings;

    this.addSettingTab(new LcmSettingTab(this.app, this));
    this.addRibbonIcon("calendar-clock", "Agenda (tableau de bord)", () => void this.activateView());
    this.sync.register();
    registerCommands(this);
    this.ui.register();
    this.vaultInit.register();
    registerFileMenus(this);

    this.app.workspace.onLayoutReady(async () => {
      await this.store.healPaths();
      // dossiers système manquants (après la réparation des chemins : un dossier renommé n'est pas recréé)
      if (!this.ui.paused) await this.vaultInit.run(false);
      // dépendance Claudian : avertit s'il manque, l'active s'il est désactivé
      await this.claudian.ensure();
      // onglets résiduels d'anciennes versions : vue « Agenda — Aujourd'hui », tableau de bord dans le volet de droite
      this.app.workspace.detachLeavesOfType("lcm-today");
      closeRightDashboard(this.app, this.settings.sidebarDashboard);
      this.sync.schedule();
      this.sync.resetInterval();
      // courriels envoyés pendant qu'Obsidian était fermé (seulement si Outlook est ouvert)
      window.setTimeout(() => void checkSent(this, false), 15000);
    });
  }

  // ---------------------------------------------------------------- interface pour les autres modules

  /** Agenda lu à la dernière synchronisation. */
  get items(): AgendaItem[] {
    return this.sync.items;
  }

  /** Propriétés incohérentes trouvées à la dernière synchronisation. */
  get anomalies(): Anomaly[] {
    return this.sync.anomalies;
  }

  async saveSettings(): Promise<void> {
    await this.store.save();
    this.sync.resetInterval();
  }

  /** Ajoute une ligne à journal.log (dossier du plugin). */
  log(level: LogLevel, context: string, message: string, err?: unknown): Promise<void> {
    return this.journal.log(level, context, message, err);
  }

  scheduleSync(): void {
    this.sync.schedule();
  }

  /** Catalogue des délais (note du réglage `delaisNote`). */
  async loadDelais(): Promise<DelaiType[]> {
    const f = this.app.vault.getAbstractFileByPath(normalizePath(this.settings.delaisNote));
    return f instanceof TFile ? parseDelais(await this.app.vault.cachedRead(f)) : [];
  }

  /** Ouvre le tableau de bord d'agenda dans un onglet. */
  activateView(): Promise<void> {
    return openDashboard(this.app, this.settings.sidebarDashboard);
  }

  /** Courriels en attente d'envoi : la barre d'état est mise à jour. */
  refreshMailStatus(): void {
    this.sync.updateStatus();
  }

  /** Appelé par l'interface quand on met en pause / reprend. */
  async onPauseChanged(): Promise<void> {
    this.sync.onPauseChanged();
  }
}

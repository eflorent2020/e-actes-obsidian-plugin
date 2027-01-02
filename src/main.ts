import { BackupController } from "./backup/controller";
import { ChangeBatch } from "./core/change-batch";
import { migrateMessageIdKey } from "./import";
import { migrateRegistre } from "./facturation-emission";
import { EnsureReason, ensureMailFolders, scheduleEnsureMailFolders } from "./mail-folders";
import { Plugin, TFile, normalizePath } from "obsidian";
import { LcmSettings, LcmSettingTab } from "./settings";
import { ActionType, AgendaItem, DelaiType, actionFromFrontmatter, delaiFromFrontmatter, uniqueActions } from "./agenda";
import { catalogueFiles } from "./catalogues";
import { Anomaly } from "./checks";
import { checkSent } from "./mail";
import { Journal, LogLevel } from "./core/journal";
import { PluginState, Store } from "./core/store";
import { SyncEngine } from "./sync";
import { registerCommands } from "./actions/commands";
import { registerFileMenus } from "./actions/file-menu";
import { registerAutoOcr } from "./ocr";
import { closeRightDashboard, openDashboard } from "./actions/dashboard";
import { UiControl } from "./ui";
import { VaultInit } from "./vault-init";
import { Copilot } from "./copilot";
import { LlmRouter } from "./llm-router";
import { Onboarding } from "./onboarding";
import { DependencyManager } from "./dependencies";
import { appLocale, detectObsidianLocale, setAppLocale } from "./locale";
import { AssistantMcp } from "./assistant-mcp";
import { OpencodeMcp } from "./opencode-mcp";
import { Account } from "./auth";
import { KEEPALIVE_MS, Reconnect } from "./auth/reconnect";
import { ensureDesktopInbox } from "./desktop-inbox-path";
import { record, timed, watchLongTasks } from "./core/perf";
import { schedulePreload } from "./anonymisation";
import { registerDemandes } from "./anonymisation/demandes";
import { registerCalendarView } from "./ui/agenda-calendar-view";
import { registerColorProperty } from "./ui/color-property";

/**
 * Plugin « alex-app.fr » : point d'entrée. Ce fichier ne fait qu'assembler les modules (voir DESIGN.md,
 * « Organisation du code ») et expose aux autres modules une petite interface stable :
 * `settings`, `items`, `anomalies`, `log`, `scheduleSync`, `saveSettings`, `loadDelais`, `activateView`…
 */
export default class AlexPlugin extends Plugin {
  journal!: Journal;
  store!: Store;
  /** Réglages : objet unique de `store` (modifié sur place, enregistré par `saveSettings`). */
  settings!: LcmSettings;
  /** État mémorisé par le plugin (pas des réglages) : objet unique de `store`, enregistré par `saveSettings`. */
  state!: PluginState;
  /** Synchronisation : agenda, propriétés calculées, rappels, barre d'état, exports (src/sync/). */
  sync = new SyncEngine(this);
  /** Interface : pause / reprise et retouches de l'interface d'Obsidian (src/ui/ ; interrupteur UI_CONTROL_ENABLED). */
  ui = new UiControl(this);
  /** Dossiers système du coffre (src/vault-init/). */
  vaultInit = new VaultInit(this);
  /** Panneau de l'assistant : plugin Copilot (agent Claude Code), dépendance de alex-app.fr (src/copilot.ts). */
  copilot = new Copilot(this);
  /** Configuration initiale du cabinet (assistant du plugin : src/onboarding.ts, src/onboarding-wizard.ts). */
  onboarding = new Onboarding(this);
  /** Dépendances Copilot et Templater : détection, installation / activation proposées, surveillance (src/dependencies.ts). */
  dependencies = new DependencyManager(this);
  /** Compte alex-app.fr : connexion de l'appareil, jetons DPoP des services (src/auth/). */
  account = new Account(this);
  /** Connexion perdue : avis « Se reconnecter » et indicateur ; assistant à reconnecter (src/auth/reconnect.ts). */
  reconnect = new Reconnect(this);
  /** Assistant IA de l'abonnement : Copilot configuré avec le routeur de modèles alex-app.fr (src/llm-router.ts). */
  llmRouter = new LlmRouter(this);
  /** Sauvegarde chiffrée du coffre (src/backup/) : inactive tant qu'elle n'est pas activée sur ce coffre. */
  backup = new BackupController(this);
  /** Outils juridiques (mcp.alex-app.fr) pour l'assistant : déclaration à Claude Code, connexion (src/assistant-mcp.ts). */
  assistantMcp = new AssistantMcp(this);
  /** Outils juridiques pour l'agent OpenCode de Copilot (modèle compatible OpenAI) : connexion (src/opencode-mcp.ts). */
  opencodeMcp = new OpencodeMcp(this);
  /** Changements du coffre regroupés (rien pendant l'indexation, un lot par rafale) : tri, décorations, synchronisation. */
  changes = new ChangeBatch(this);

  async onload(): Promise<void> {
    // étapes du démarrage chronométrées (« démarrage · … » dans la commande « Mesures de performance »)
    const t0 = performance.now();
    // langue d'Obsidian : format des dates et tris (src/locale.ts) ; changer la langue redémarre Obsidian
    setAppLocale(detectObsidianLocale());
    this.journal = new Journal(this.app.vault.adapter, this.manifest.dir ?? "");
    this.store = new Store(this, this.journal);
    await timed("démarrage · lecture des réglages", () => this.store.load());
    this.settings = this.store.settings;
    this.state = this.store.state;

    // tâches longues du fil principal (gel de l'interface), pour la commande « Mesures de performance »
    this.register(watchLongTasks());
    this.addSettingTab(new LcmSettingTab(this.app, this));
    this.addRibbonIcon("calendar-clock", "Agenda (tableau de bord)", () => void this.activateView());
    registerCalendarView(this); // vue « Calendrier » des bases (onglet d'Agenda.base, ui/agenda-calendar-view.ts)
    registerColorProperty(this); // type de propriété « Couleur » (actions, ui/color-property.ts)
    this.changes.register(); // avant ses abonnés (synchronisation, tri, décorations)
    this.reconnect.register();
    this.sync.register();
    registerCommands(this);
    this.ui.register();
    this.vaultInit.register();
    registerFileMenus(this);
    this.backup.register(); // sauvegarde : événements du coffre (sans effet tant qu'elle n'est pas activée)
    registerAutoOcr(this); // nouvelle pièce : courriel converti localement ; OCR si connecté au compte alex-app.fr (src/ocr.ts)
    registerDemandes(this); // obsidian://alex : anonymisation et dé-anonymisation à la demande de l'assistant (confirmées)
    schedulePreload(this); // moteur d'anonymisation préchargé 20 s après le coffre, s'il a déjà des copies (src/anonymisation/)
    record("démarrage · onload", performance.now() - t0);

    this.app.workspace.onLayoutReady(async () => {
      record("démarrage · onload → interface prête", performance.now() - t0);
      const t1 = performance.now();
      // dossiers système manquants (src/arborescence.ts)
      if (!this.ui.paused) await timed("démarrage · structure du coffre", () => this.vaultInit.run(false));
      // compte alex-app.fr : un rafraîchissement garde la connexion vivante (src/auth/)
      // puis Copilot configuré avec l'assistant IA de l'abonnement (clé d'appareil, rotation ; sans effet hors offre IA)
      this.reconnect.remind();
      void this.account.keepAlive().then(async () => {
        await this.llmRouter.provision();
        await this.reconnect.checkAssistant();
      });
      // pendant la session aussi : la connexion reste vivante tant qu'Obsidian est ouvert
      this.registerInterval(
        window.setInterval(() => void this.account.keepAlive("en cours de session").then(() => this.reconnect.checkAssistant()), KEEPALIVE_MS)
      );
      // sauvegarde : ce qui a changé pendant qu'Obsidian était fermé part (si elle est activée sur ce coffre)
      window.setTimeout(() => void this.backup.rescan(), 10000);
      void this.assistantMcp.apply(); // serveur « Alex » déclaré à Claude Code
      // dossier « A classer Alex » du Bureau (src/desktop-inbox.ts)
      void ensureDesktopInbox(this);
      // dépendances Copilot et Templater : fenêtre proposant installation / activation si besoin ;
      // le reste du plugin n'est pas bloqué (reprise automatique dès qu'elles sont opérationnelles)
      await timed("démarrage · dépendances", () => this.dependencies.ensure());
      // configuration initiale non terminée : assistant de configuration ouvert (src/onboarding.ts)
      void this.onboarding.startup();
      // onglets résiduels d'anciennes versions : vue « Agenda — Aujourd'hui », tableau de bord dans le volet de droite
      this.app.workspace.detachLeavesOfType("lcm-today");
      closeRightDashboard(this.app, this.settings.sidebarDashboard);
      this.sync.schedule();
      this.sync.resetInterval();
      // courriels envoyés pendant qu'Obsidian était fermé (seulement si Outlook est ouvert)
      window.setTimeout(() => void checkSent(this, false), 15000);
      // ancienne propriété des courriels importés : outlook_message_id → message_id (hors archives)
      void migrateMessageIdKey(this);
      // registre des factures : Facturation/ (racine) → 20 Tableaux de bord/Facturation/
      void migrateRegistre(this).catch((e) => this.log("error", "facturation", "déplacement du registre des factures impossible", e));
      // dossiers de la messagerie (A classer, Importés, A envoyer) : créés s'ils manquent, une fois par configuration
      window.setTimeout(() => void ensureMailFolders(this, "startup"), 20000);
      record("démarrage · interface prête (total)", performance.now() - t1);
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

  /** data.json modifié hors du plugin : relu, puis restriction de l'assistant appliquée si elle a changé. */
  async onExternalSettingsChange(): Promise<void> {
    const wasRestricted = this.settings.claudianSandboxOnly;
    try {
      await this.store.reload();
    } catch (e) {
      await this.log("error", "réglages", "data.json modifié hors du plugin : relecture impossible", e);
      return;
    }
    await this.log("info", "réglages", "data.json modifié hors du plugin : réglages relus");
    this.sync.resetInterval();
    this.scheduleSync();
    if (wasRestricted !== this.settings.claudianSandboxOnly) await this.vaultInit.applyClaudeRestriction(false);
    this.backup.sharedSettingsChanged();
  }

  async saveSettings(): Promise<void> {
    await this.store.save();
    this.sync.resetInterval();
    this.backup.sharedSettingsChanged(); // réglages du cabinet partagés : envoyés s'ils ont changé
  }

  /** Réglages du cabinet reçus par la sauvegarde (src/shared-settings.ts), déjà repris : enregistrés et appliqués. */
  async applySharedSettings(): Promise<void> {
    await this.store.save();
    this.sync.resetInterval();
    this.scheduleSync();
    await this.vaultInit.applyClaudeRestriction(false);
  }

  /** Ajoute une ligne à journal.log (dossier du plugin). */
  log(level: LogLevel, context: string, message: string, err?: unknown): Promise<void> {
    return this.journal.log(level, context, message, err);
  }

  /** Dossiers de la messagerie (A classer, Importés, A envoyer) créés s'ils manquent (src/mail-folders.ts). */
  ensureMailFolders(reason: EnsureReason): Promise<void> {
    return ensureMailFolders(this, reason);
  }

  /** Même chose, groupé une seconde après un changement dans les réglages. */
  scheduleMailFolders(): void {
    scheduleEnsureMailFolders(this);
  }

  scheduleSync(): void {
    this.sync.schedule();
  }

  /** Catalogue des délais : notes `type: delai` du dossier `delaisFolder` (src/arborescence.ts), triées par libellé (vide si le dossier manque). */
  async loadDelais(): Promise<DelaiType[]> {
    const seen = new Set<string>();
    return catalogueFiles(this.app, this.settings.delaisFolder)
      .map((f) => delaiFromFrontmatter(this.app.metadataCache.getFileCache(f)?.frontmatter, f.basename))
      .filter((d): d is DelaiType => !!d && !seen.has(d.code) && !!seen.add(d.code))
      .sort((a, b) => a.libelle.localeCompare(b.libelle, appLocale()));
  }

  /** Catalogue des actions : notes `type: action` du dossier `actionsFolder` (src/arborescence.ts) (vide si le dossier manque). */
  async loadActions(): Promise<ActionType[]> {
    return uniqueActions(
      catalogueFiles(this.app, this.settings.actionsFolder).map((f) => {
        const a = actionFromFrontmatter(this.app.metadataCache.getFileCache(f)?.frontmatter, f.basename);
        return a ? { ...a, path: f.path } : null;
      })
    );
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

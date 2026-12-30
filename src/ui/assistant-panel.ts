import { Modal, Notice, Platform, Setting } from "obsidian";
import type AlexPlugin from "../main";
import { AssistantState, CHECK_ICONS, CheckAction, CheckRow, assistantChecklist, assistantReady, claudeInstallCommand } from "../assistant-check";
import { COPILOT_DEP, dependencyState, isEnabled, isInstalled, storeUri } from "../dependencies";
import { COPILOT_ID } from "../copilot";
import { AssistantAgent, assistantAgentOf } from "../settings";
import type { AssistantMcpStatus } from "../assistant-mcp";
import { ROUTER_ACCOUNT_PAGE, routerStateText } from "../llm-router";
import { PLAUD_SERVER } from "../vault-init/mcp-config";
import { hostPlatform } from "../core/process";

/**
 * Assistant (plugin Copilot) dans un conteneur, pour l'assistant de configuration initiale et les réglages :
 *  - choix de l'agent : « Modèle proposé par Alex » (OpenCode + fournisseur alex-app.fr) ou « Amenez votre propre
 *    agent » (Claude Code, ou OpenCode avec la clé du cabinet : ByoAgentModal) ;
 *  - échec de la configuration du modèle proposé par Alex (clés, autorisation…), avec l'action ;
 *  - liste de vérification (src/assistant-check.ts), une ligne par élément avec son bouton ; « Tout configurer »
 *    (autoSetup) ; « Vérifier à nouveau », « Réglages de Copilot », « Ouvrir l'assistant ».
 * `compact` (assistant de configuration initiale) : ni liste, ni « Tout configurer » (son bouton principal, via
 * `onState`), ni boutons du bas ; seulement ce qu'autoSetup ne peut pas faire seul (installer Copilot ou Claude
 * Code), et nouvelle vérification au retour dans la fenêtre. `onState` : à chaque affichage, « prêt » et
 * « Tout configurer possible ».
 */
export async function renderAssistantCheck(plugin: AlexPlugin, box: HTMLElement, onState?: (ready: boolean, automatable: boolean) => void, compact = false): Promise<void> {
  box.empty();
  if (!Platform.isDesktopApp) {
    box.createEl("p", { cls: "setting-item-description", text: "L'assistant fonctionne dans l'application de bureau seulement." });
    return;
  }
  const refresh = () => void renderAssistantCheck(plugin, box, onState, compact);
  renderAgentPicker(plugin, box, refresh);
  renderRouterWarning(plugin, box, refresh);
  const wait = box.createEl("p", { cls: "setting-item-description", text: "Vérification de l'assistant…" });
  const state = await assistantState(plugin);
  wait.remove();
  const rows = assistantChecklist(state);
  const ready = assistantReady(rows);
  // Copilot doit être installé (boutique d'Obsidian), et Claude Code par l'utilisateur
  const automatable = !ready && state.copilot !== "missing" && !(state.agent === "claude" && !state.cli);

  if (!compact && automatable) renderSetupRow(plugin, box, state, refresh);
  renderRows(plugin, box, rows, compact, refresh);
  if (compact) {
    if (!ready) window.addEventListener("focus", () => box.isConnected && refresh(), { once: true });
  } else renderFooter(plugin, box, state.copilot === "ready", ready, refresh);
  onState?.(ready, automatable);
}

/** Ligne « Tout configurer » (réglages). */
function renderSetupRow(plugin: AlexPlugin, box: HTMLElement, state: AssistantState, refresh: () => void): void {
  const what = state.agent === "opencode" ? "OpenCode, télécharge OpenCode s'il manque" : "Claude Code";
  new Setting(box)
    .setName("Tout configurer")
    .setDesc(`Active Copilot, le règle sur ${what}, puis connecte les outils juridiques (Légifrance, Judilibre) : la page d'autorisation alex-app.fr s'ouvre dans le navigateur.`)
    .addButton((b) => b.setButtonText("Tout configurer").setCta().onClick(() => busy(b, () => autoSetup(plugin), refresh)));
}

/** Lignes de la liste (compact : seulement l'installation de Copilot ou de Claude Code, sans case). */
function renderRows(plugin: AlexPlugin, box: HTMLElement, rows: CheckRow[], compact: boolean, refresh: () => void): void {
  for (const r of rows) {
    if (compact && r.action !== "install-copilot" && r.action !== "install-claude") continue;
    const row = new Setting(box).setName(compact ? r.label : `${CHECK_ICONS[r.state]} ${r.label}`).setDesc(r.detail);
    if (r.action) addAction(plugin, row, r.action, refresh);
    if (r.action === "install-claude") installHelp(box);
  }
}

/** « L'assistant est prêt », puis « Vérifier à nouveau », « Réglages de Copilot », « Ouvrir l'assistant » (réglages). */
function renderFooter(plugin: AlexPlugin, box: HTMLElement, copilotReady: boolean, ready: boolean, refresh: () => void): void {
  if (ready) box.createEl("p", { text: "✅ L'assistant est prêt. Ouvrez une nouvelle conversation pour qu'il charge ses outils." });
  new Setting(box)
    .addButton((b) => b.setButtonText("Vérifier à nouveau").onClick(refresh))
    .addButton((b) => b.setButtonText("Réglages de Copilot").setDisabled(!copilotReady).onClick(() => plugin.copilot.openSettings()))
    .addButton((b) => {
      b.setButtonText("Ouvrir l'assistant").setDisabled(!copilotReady).onClick(() => void plugin.copilot.openPanel());
      if (ready) b.setCta();
    });
}

/** Outils de l'agent choisi : Claude Code (src/assistant-mcp.ts) ou OpenCode (src/opencode-mcp.ts). */
export const mcpOf = (plugin: AlexPlugin) => (assistantAgentOf(plugin.settings) === "opencode" ? plugin.opencodeMcp : plugin.assistantMcp);

/** Bouton désactivé pendant `work`, puis `after`. */
async function busy(b: { setDisabled(d: boolean): unknown }, work: () => Promise<unknown>, after: () => void): Promise<void> {
  b.setDisabled(true);
  await work();
  after();
}

/** Modèle proposé par Alex : Copilot configuré avec le fournisseur alex-app.fr ; échec signalé. */
async function provisionAlex(plugin: AlexPlugin): Promise<void> {
  const state = await plugin.llmRouter.provision();
  if (state.kind !== "ready") new Notice(`Modèle proposé par Alex : ${routerStateText(state)}`, 15000);
}

/** Agent choisi (réglages `assistantAgent`, `assistantByo`), Copilot réglé sur cet agent s'il est activé. */
async function chooseAgent(plugin: AlexPlugin, agent: AssistantAgent, byo: boolean): Promise<void> {
  Object.assign(plugin.settings, { assistantAgent: agent, assistantByo: byo });
  await plugin.saveSettings();
  if (!isEnabled(plugin.app, COPILOT_ID)) return; // « Tout configurer » le fera
  const failed = await plugin.copilot.setBackend(agent);
  if (failed) new Notice(`Agent de Copilot : ${failed}`, 8000);
}

function renderAgentPicker(plugin: AlexPlugin, box: HTMLElement, refresh: () => void): void {
  const byo = plugin.settings.assistantByo;
  const desc = !byo
    ? "Le modèle proposé par alex-app.fr (Mistral AI, hébergé en Europe), compris dans l'offre IA : Copilot est réglé pour vous."
    : assistantAgentOf(plugin.settings) === "claude"
      ? "Votre agent : Claude Code, avec votre compte Claude (abonnement Pro ou Max)."
      : "Votre agent : OpenCode, avec le modèle et la clé API du cabinet configurés dans Copilot (Mistral Large ou tout fournisseur au format OpenAI).";
  new Setting(box)
    .setName("Agent de l'assistant")
    .setDesc(desc)
    .addButton((b) => {
      b.setButtonText("Modèle proposé par Alex").onClick(() => busy(b, async () => (await chooseAgent(plugin, "opencode", false), await provisionAlex(plugin)), refresh));
      if (!byo) b.setCta();
    })
    .addButton((b) => {
      b.setButtonText("Amenez votre propre agent").onClick(() => new ByoAgentModal(plugin, async (agent) => (await chooseAgent(plugin, agent, true), refresh())).open());
      if (byo) b.setCta();
    });
}

/** Modèle proposé par Alex non configuré (clés, autorisation…) : la raison, l'action, « Réessayer ». */
function renderRouterWarning(plugin: AlexPlugin, box: HTMLElement, refresh: () => void): void {
  const st = plugin.llmRouter.last;
  if (plugin.settings.assistantByo || !st || ["ready", "signed-out", "not-included", "no-copilot"].includes(st.kind)) return;
  const warn = new Setting(box).setName("⚠️ Modèle proposé par Alex non configuré").setDesc(routerStateText(st));
  warn.settingEl.addClass("mod-warning");
  if (st.kind === "too-many-keys") warn.addButton((b) => b.setButtonText("Gérer mes clés").setCta().onClick(() => window.open(`${plugin.account.endpoints.accountPage}${ROUTER_ACCOUNT_PAGE}`)));
  if (st.kind === "needs-consent") warn.addButton((b) => b.setButtonText("Autoriser l'assistant IA").setCta().onClick(() => void plugin.llmRouter.authorize()));
  warn.addButton((b) => b.setButtonText("Réessayer").onClick(() => busy(b, () => plugin.llmRouter.provision(), refresh)));
}

/** État de l'assistant sur ce poste (src/assistant-check.ts). Copie d'OpenCode inconnue de Copilot : lui est indiquée. */
export async function assistantState(plugin: AlexPlugin): Promise<AssistantState> {
  const { app, settings: s } = plugin;
  const agent = assistantAgentOf(s);
  const copilot = dependencyState(isInstalled(app, COPILOT_ID), isEnabled(app, COPILOT_ID));
  const config = await plugin.copilot.config();
  let cli: string | null;
  let claudeSignedIn: boolean | null = null;
  if (agent === "claude") {
    cli = await plugin.assistantMcp.claudeCli();
    if (cli) {
      await plugin.assistantMcp.apply(); // serveur « Alex » déclaré dès que Claude Code est là
      claudeSignedIn = await plugin.assistantMcp.claudeSignedIn();
    }
  } else {
    cli = await plugin.opencodeMcp.opencodeCli();
    if (cli && copilot === "ready") await plugin.opencodeMcp.registerWithCopilot();
  }
  const mcp = mcpOf(plugin);
  const status = (on: boolean, server?: string): Promise<AssistantMcpStatus> => (cli && on ? mcp.status(server) : Promise.resolve("unknown"));
  const [mcpStatus, plaud] = await Promise.all([status(s.assistantMcp), status(s.plaudMcp, PLAUD_SERVER)]);
  return {
    agent,
    copilot,
    cli,
    claudeSignedIn,
    models: config.opencodeModels,
    backend: copilot === "ready" ? config.backend : "",
    mode: config.modes[agent],
    mcpEnabled: s.assistantMcp,
    mcp: mcpStatus,
    plaudEnabled: s.plaudMcp,
    plaud,
  };
}

/**
 * « Amenez votre propre agent » : Claude Code (compte Claude) ou OpenCode avec la clé API du cabinet (Mistral, format
 * OpenAI). Le choix fait, Copilot est réglé sur cet agent et ses paramètres s'ouvrent pour finir la configuration.
 */
class ByoAgentModal extends Modal {
  constructor(private plugin: AlexPlugin, private onChoose: (agent: AssistantAgent) => Promise<void>) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Amenez votre propre agent");
    this.contentEl.createEl("p", { text: "Utilisez votre abonnement ou la clé API du cabinet plutôt que le modèle proposé par alex-app.fr. Les protections du cabinet (bac à sable, copies anonymisées) et les outils juridiques s'appliquent de la même façon." });
    const then = " Puis revenez à l'assistant de configuration : « Tout configurer ».";
    this.option("claude", "Claude Code", "Avec votre compte Claude (abonnement Pro ou Max).", `Paramètres → Copilot → Agents → Claude : « Sign in » avec votre compte Claude.${then}`);
    this.option(
      "opencode",
      "Un modèle avec votre clé API",
      "OpenCode, avec Mistral Large (Mistral AI, hébergé en Europe) ou tout fournisseur au format OpenAI.",
      `Paramètres → Copilot → Models : ajoutez le fournisseur (« Mistral », ou « OpenAI Format » avec son adresse …/v1) et votre clé API, choisissez le modèle et activez-le pour OpenCode.${then}`
    );
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()));
  }

  /** Une option : agent choisi, fenêtre fermée, paramètres de Copilot ouverts avec ce qu'il reste à y faire. */
  private option(agent: AssistantAgent, name: string, desc: string, next: string): void {
    new Setting(this.contentEl)
      .setName(name)
      .setDesc(desc)
      .addButton((b) =>
        b.setButtonText("Configurer").setCta().onClick(async () => {
          b.setDisabled(true);
          await this.onChoose(agent);
          this.close();
          if (!isInstalled(this.app, COPILOT_ID)) return void new Notice("Installez d'abord Copilot (bouton « Installer Copilot »), puis revenez ici.", 10000);
          this.plugin.copilot.openSettings();
          new Notice(next, 15000);
        })
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/**
 * « Tout configurer » : Copilot activé et réglé sur l'agent choisi, modèle proposé par Alex configuré (son échec est
 * signalé, la suite continue), OpenCode téléchargé s'il manque et indiqué à Copilot, puis outils juridiques connectés
 * (page d'autorisation dans le navigateur). S'arrête au premier échec bloquant (signalé).
 */
export async function autoSetup(plugin: AlexPlugin): Promise<void> {
  if (!isEnabled(plugin.app, COPILOT_ID) && !(await plugin.dependencies.enable(COPILOT_DEP))) return;
  const failed = await plugin.copilot.setBackend(assistantAgentOf(plugin.settings));
  if (failed) return void new Notice(`Agent de Copilot : ${failed}`, 8000);
  if (!(await prepareAgent(plugin))) return;
  const mcp = mcpOf(plugin);
  if (plugin.settings.assistantMcp && (await mcp.status()) !== "connected") await mcp.login();
}

/**
 * Programme de l'agent prêt : OpenCode (modèle proposé par Alex configuré, OpenCode téléchargé s'il manque et indiqué
 * à Copilot) ou Claude Code (installé par l'utilisateur ; serveur « Alex » déclaré). false si le programme manque.
 */
async function prepareAgent(plugin: AlexPlugin): Promise<boolean> {
  if (assistantAgentOf(plugin.settings) === "claude") {
    if (!(await plugin.assistantMcp.claudeCli())) return false;
    await plugin.assistantMcp.apply();
    return true;
  }
  if (!plugin.settings.assistantByo) await provisionAlex(plugin);
  if (!(await plugin.opencodeMcp.opencodeCli()) && !(await plugin.opencodeMcp.install())) return false;
  await plugin.opencodeMcp.registerWithCopilot();
  return true;
}

/** Bouton de l'action d'une ligne de la liste. */
function addAction(plugin: AlexPlugin, row: Setting, action: Exclude<CheckAction, null>, refresh: () => void): void {
  const button = (text: string, work: () => Promise<unknown>, cta = true) =>
    row.addButton((b) => {
      b.setButtonText(text).onClick(() => busy(b, work, refresh));
      if (cta) b.setCta();
    });
  const agent = assistantAgentOf(plugin.settings);
  switch (action) {
    case "install-copilot":
      row.addButton((b) =>
        b.setButtonText("Installer Copilot").setCta().onClick(() => {
          window.open(storeUri(COPILOT_ID));
          new Notice("Installez puis activez Copilot dans la page qui vient de s'ouvrir, puis revenez ici.", 12000);
        })
      );
      return;
    case "install-claude":
      return; // aide affichée sous la ligne (installHelp)
    case "copilot-settings":
      row.addButton((b) => b.setButtonText("Réglages de Copilot").onClick(() => plugin.copilot.openSettings()));
      return;
    case "enable-copilot":
      return void button("Activer Copilot", () => plugin.dependencies.enable(COPILOT_DEP));
    case "install-opencode":
      return void button("Télécharger OpenCode", () => plugin.opencodeMcp.install());
    case "connect-mcp":
      return void button("Connecter l'assistant", () => mcpOf(plugin).login());
    case "connect-plaud":
      return void button("Connecter Plaud", () => mcpOf(plugin).login(PLAUD_SERVER));
    case "copilot-agent":
      return void button(agent === "opencode" ? "Utiliser OpenCode" : "Utiliser Claude", async () => {
        const failed = await plugin.copilot.setBackend(agent);
        if (failed) new Notice(`Agent de Copilot : ${failed}`, 8000);
      });
    case "copilot-auto":
      return void button(
        "Passer en mode Auto",
        async () => {
          const failed = await plugin.copilot.setAutoMode();
          new Notice(failed ? `Mode Auto : ${failed}` : "Copilot démarre désormais les conversations en mode Auto.", 8000);
        },
        false
      );
  }
}

/** Installation de Claude Code : commande à copier dans un terminal (ou bouton « Install » de Copilot). */
function installHelp(box: HTMLElement): void {
  const platform = hostPlatform();
  const cmd = claudeInstallCommand(platform);
  const help = box.createDiv({ cls: "lcm-assistant-install" });
  help.createEl("p", {
    cls: "setting-item-description",
    text:
      platform === "win32"
        ? "Ouvrez « Windows PowerShell » (menu Démarrer), collez cette commande, appuyez sur Entrée, puis redémarrez Obsidian :"
        : "Ouvrez le Terminal, collez cette commande, appuyez sur Entrée, puis redémarrez Obsidian :",
  });
  help.createEl("pre").createEl("code", { text: cmd });
  new Setting(help)
    .setDesc("Copilot sait aussi l'installer : Paramètres → Copilot → Agents → Claude.")
    .addButton((b) =>
      b.setButtonText("Copier la commande").onClick(async () => {
        await navigator.clipboard.writeText(cmd);
        new Notice("Commande copiée.");
      })
    );
}

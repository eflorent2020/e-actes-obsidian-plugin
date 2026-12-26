import { Notice, Platform, Setting } from "obsidian";
import type AlexPlugin from "../main";
import { CHECK_ICONS, CheckAction, assistantChecklist, assistantReady, claudeInstallCommand } from "../assistant-check";
import { COPILOT_DEP, dependencyState, isEnabled, isInstalled, storeUri } from "../dependencies";
import { COPILOT_ID } from "../copilot";
import { AssistantAgent, assistantAgentOf } from "../settings";
import type { AssistantMcpStatus } from "../assistant-mcp";
import { PLAUD_SERVER } from "../vault-init/mcp-config";

/**
 * Liste de vérification de l'assistant (src/assistant-check.ts) dans un conteneur : une ligne par élément, avec le
 * bouton de l'action à faire, « Vérifier à nouveau » et « Ouvrir l'assistant ». Utilisée par l'assistant de
 * configuration initiale et par les réglages. `onReady` : appelé quand tout est prêt (chaque affichage).
 */
export async function renderAssistantCheck(plugin: AlexPlugin, box: HTMLElement, onReady?: () => void): Promise<void> {
  const app = plugin.app;
  box.empty();
  if (!Platform.isDesktopApp) {
    box.createEl("p", { cls: "setting-item-description", text: "L'assistant fonctionne dans l'application de bureau seulement." });
    return;
  }
  const refresh = () => void renderAssistantCheck(plugin, box, onReady);
  const agent = assistantAgentOf(plugin.settings);
  const choose = async (v: AssistantAgent) => {
    plugin.settings.assistantAgent = v;
    await plugin.saveSettings();
    // Copilot réglé sur cet agent (rechargé) s'il est déjà là ; sinon la liste le proposera
    if (isEnabled(app, COPILOT_ID)) {
      const failed = await plugin.copilot.setBackend(v);
      if (failed) new Notice(`Agent de Copilot : ${failed}`, 8000);
    }
    refresh();
  };
  const pick = new Setting(box)
    .setName("Agent de l'assistant")
    .setDesc(
      agent === "claude"
        ? "Claude Code, avec votre compte Claude (abonnement Pro ou Max)."
        : "OpenCode, avec un modèle compatible OpenAI choisi dans Copilot : Mistral Large (Mistral AI, hébergement en Europe) ou tout fournisseur au format OpenAI, avec la clé API du cabinet. Les modèles gratuits d'OpenCode sont masqués."
    );
  const labels: [AssistantAgent, string][] = [["opencode", "Mistral / compatible OpenAI"], ["claude", "Claude"]];
  for (const [value, label] of labels)
    pick.addButton((b) => {
      b.setButtonText(label).onClick(() => void choose(value));
      if (value === agent) b.setCta();
    });
  const wait = box.createEl("p", { cls: "setting-item-description", text: "Vérification de l'assistant…" });
  const copilot = dependencyState(isInstalled(app, COPILOT_ID), isEnabled(app, COPILOT_ID));
  const config = await plugin.copilot.config();
  const mcpOn = plugin.settings.assistantMcp;
  let cli: string | null;
  let claudeSignedIn: boolean | null = null;
  let mcp: AssistantMcpStatus = "unknown";
  let plaud: AssistantMcpStatus = "unknown";
  const plaudOn = plugin.settings.plaudMcp;
  if (agent === "claude") {
    cli = await plugin.assistantMcp.claudeCli();
    if (cli) await plugin.assistantMcp.apply(); // serveur « Alex » déclaré dès que Claude Code est là
    [claudeSignedIn, mcp, plaud] = await Promise.all([
      cli ? plugin.assistantMcp.claudeSignedIn() : Promise.resolve(null),
      cli && mcpOn ? plugin.assistantMcp.status() : Promise.resolve("unknown" as const),
      cli && plaudOn ? plugin.assistantMcp.status(PLAUD_SERVER) : Promise.resolve("unknown" as const),
    ]);
  } else {
    cli = await plugin.opencodeMcp.opencodeCli();
    if (cli && mcpOn) mcp = await plugin.opencodeMcp.status();
    if (cli && plaudOn) plaud = await plugin.opencodeMcp.status(PLAUD_SERVER);
  }
  wait.remove();
  const rows = assistantChecklist({
    agent,
    copilot,
    cli,
    claudeSignedIn,
    models: config.opencodeModels,
    backend: copilot === "ready" ? config.backend : "",
    mode: config.modes[agent],
    mcpEnabled: mcpOn,
    mcp,
    plaudEnabled: plaudOn,
    plaud,
  });

  for (const r of rows) {
    const row = new Setting(box).setName(`${CHECK_ICONS[r.state]} ${r.label}`).setDesc(r.detail);
    if (r.action) addAction(plugin, row, r.action, refresh);
    if (r.action === "install-claude") installHelp(box);
  }
  const ready = assistantReady(rows);
  if (ready) box.createEl("p", { text: "✅ L'assistant est prêt. Ouvrez une nouvelle conversation pour qu'il charge ses outils." });
  new Setting(box)
    .addButton((b) => b.setButtonText("Vérifier à nouveau").onClick(refresh))
    .addButton((b) => {
      b.setButtonText("Ouvrir l'assistant").setDisabled(copilot !== "ready").onClick(() => void plugin.copilot.openPanel());
      if (ready) b.setCta();
    });
  if (ready) onReady?.();
}

function addAction(plugin: AlexPlugin, row: Setting, action: Exclude<CheckAction, null>, refresh: () => void): void {
  switch (action) {
    case "install-copilot":
      row.addButton((b) => b.setButtonText("Installer Copilot").setCta().onClick(() => {
        window.open(storeUri(COPILOT_ID));
        new Notice("Installez puis activez Copilot dans la page qui vient de s'ouvrir, puis revenez ici : « Vérifier à nouveau ».", 12000);
      }));
      return;
    case "enable-copilot":
      row.addButton((b) => b.setButtonText("Activer Copilot").setCta().onClick(async () => {
        b.setDisabled(true);
        await plugin.dependencies.enable(COPILOT_DEP);
        refresh();
      }));
      return;
    case "install-claude":
      return; // aide affichée sous la ligne (installHelp)
    case "copilot-settings":
      row.addButton((b) => b.setButtonText("Réglages de Copilot").onClick(() => plugin.copilot.openSettings()));
      return;
    case "connect-plaud":
      row.addButton((b) => b.setButtonText("Connecter Plaud").setCta().onClick(async () => {
        b.setDisabled(true);
        if (assistantAgentOf(plugin.settings) === "opencode") await plugin.opencodeMcp.login(PLAUD_SERVER);
        else await plugin.assistantMcp.login(PLAUD_SERVER);
        refresh();
      }));
      return;
    case "copilot-agent":
      row.addButton((b) => b.setButtonText(assistantAgentOf(plugin.settings) === "opencode" ? "Utiliser OpenCode" : "Utiliser Claude").setCta().onClick(async () => {
        b.setDisabled(true);
        const failed = await plugin.copilot.setBackend(assistantAgentOf(plugin.settings));
        if (failed) new Notice(`Agent de Copilot : ${failed}`, 8000);
        refresh();
      }));
      return;
    case "open-assistant":
      row.addButton((b) => b.setButtonText("Ouvrir l'assistant").onClick(() => void plugin.copilot.openPanel()));
      return;
    case "copilot-auto":
      row.addButton((b) => b.setButtonText("Passer en mode Auto").onClick(async () => {
        b.setDisabled(true);
        const failed = await plugin.copilot.setAutoMode();
        new Notice(failed ? `Mode Auto : ${failed}` : "Copilot démarre désormais les conversations en mode Auto.", 8000);
        refresh();
      }));
      return;
    case "connect-mcp":
      row.addButton((b) => b.setButtonText("Connecter l'assistant").setCta().onClick(async () => {
        b.setDisabled(true);
        if (assistantAgentOf(plugin.settings) === "opencode") await plugin.opencodeMcp.login();
        else await plugin.assistantMcp.login();
        await plugin.onboarding.recordAssistantOutils();
        refresh();
      }));
      return;
  }
}

/** Installation de Claude Code : commande à copier dans un terminal (ou bouton « Install » de Copilot). */
function installHelp(box: HTMLElement): void {
  const platform = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
  const cmd = claudeInstallCommand(platform);
  const help = box.createDiv({ cls: "lcm-assistant-install" });
  help.createEl("p", {
    cls: "setting-item-description",
    text: platform === "win32"
      ? "Ouvrez « Windows PowerShell » (menu Démarrer), collez cette commande, appuyez sur Entrée, puis redémarrez Obsidian :"
      : "Ouvrez le Terminal, collez cette commande, appuyez sur Entrée, puis redémarrez Obsidian :",
  });
  help.createEl("pre").createEl("code", { text: cmd });
  new Setting(help)
    .setDesc("Copilot sait aussi l'installer : Paramètres → Copilot → Agents → Claude.")
    .addButton((b) => b.setButtonText("Copier la commande").onClick(async () => {
      await navigator.clipboard.writeText(cmd);
      new Notice("Commande copiée.");
    }));
}

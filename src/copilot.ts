import { App, Notice, WorkspaceLeaf, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { COPILOT_DEP, isEnabled, isInstalled, storeUri } from "./dependencies";
import { executeCommand, openSettingsTab, pluginManager } from "./core/obsidian-internals";

/**
 * Panneau de l'assistant : plugin Copilot for Obsidian (logancyang/obsidian-copilot, id « copilot »), dépendance de
 * alex-app.fr. Le plugin utilise son panneau « Copilot Chat » (agents), avec Claude Code comme agent : Claude Code,
 * lancé dans le coffre, lit AGENTS.md / CLAUDE.md, applique les règles de .claude/settings.json (restriction au bac à
 * sable, src/vault-init/claude-permissions.ts) et charge le serveur « Alex » déclaré pour ce coffre
 * (src/assistant-mcp.ts). Autre agent pris en charge : OpenCode, avec un modèle compatible OpenAI (Mistral…) configuré
 * dans Copilot ; ses protections sont dans .opencode/opencode.json (src/vault-init/opencode-config.ts). Codex : aucune.
 *
 * La vérification de la dépendance au démarrage est dans src/dependencies.ts ; le reste de alex-app.fr fonctionne
 * sans Copilot. Les réglages de Copilot ne sont jamais modifiés par le plugin (Copilot ne relit pas son data.json et
 * l'écraserait) : ils sont seulement lus (agent choisi, chemin de Claude Code) pour guider l'utilisateur.
 *
 * Bouton « robot » : ouvre / ferme le panneau, sans jamais désactiver le plugin.
 */

export const COPILOT_ID = COPILOT_DEP.id;
/** Panneau « Copilot Chat » (agents) de Copilot (constante CHAT_AGENT_VIEWTYPE de Copilot). */
export const COPILOT_VIEW = "copilot-agent-chat-view";
/** Commande « ouvrir / fermer Copilot Chat » (COMMAND_IDS de Copilot, préfixée par l'id du plugin). */
export const COPILOT_TOGGLE_COMMAND = "copilot:agent-chat-toggle-window";
/** Identifiants des agents dans Copilot (`agentMode.activeBackend`). */
export const CLAUDE_BACKEND = "claude";
export const OPENCODE_BACKEND = "opencode";
/** Page du plugin dans la boutique d'Obsidian (URI officielle obsidian://show-plugin). */
export const COPILOT_STORE_URI = storeUri(COPILOT_ID);

/** Partie de l'instance de Copilot utilisée ici (méthodes publiques de CopilotPlugin : vérifiées à l'usage). */
interface CopilotInstance {
  activateAgentView?: (openInRightSidebar?: boolean, startingNewChat?: boolean) => Promise<unknown>;
  deactivateAgentView?: () => Promise<void>;
}

type Collapsible = { collapsed?: boolean; collapse?: () => void; expand?: () => void };

/** Ce que le plugin lit des réglages de Copilot. */
export interface CopilotConfig {
  /** Agent choisi dans Copilot (« claude », « opencode », « codex »), "" si inconnu. */
  backend: string;
  /** Chemins de Claude Code indiqués dans Copilot (réglage commun, puis par poste). */
  claudePaths: string[];
  /** Chemins du programme OpenCode connus de Copilot (téléchargé par Copilot, ou indiqué). */
  opencodePaths: string[];
  /** Modèles activés pour l'agent OpenCode (« Mistral · Mistral Large »), dans l'ordre de Copilot. */
  opencodeModels: string[];
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Réglages de Copilot (contenu de son data.json) → ce qui sert ici. (fonction pure, testée) */
export function copilotConfig(data: unknown): CopilotConfig {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const am = (d.agentMode && typeof d.agentMode === "object" ? d.agentMode : {}) as Record<string, unknown>;
  const backend = str(am.activeBackend);
  const claudePaths: string[] = [];
  const opencodePaths: string[] = [];
  const push = (list: string[], v: unknown) => str(v) && list.push(str(v));
  push(claudePaths, (am.claudeCli as { path?: unknown } | undefined)?.path);
  push(opencodePaths, ((am.backends as Record<string, unknown> | undefined)?.opencode as { binaryPath?: unknown } | undefined)?.binaryPath);
  if (am.deviceProfiles && typeof am.deviceProfiles === "object") {
    for (const p of Object.values(am.deviceProfiles as Record<string, unknown>)) {
      const profile = (p ?? {}) as { claudeCliPath?: unknown; opencode?: { binaryPath?: unknown } };
      push(claudePaths, profile.claudeCliPath);
      push(opencodePaths, profile.opencode?.binaryPath);
    }
  }
  // modèles : backends.opencode.enabledModels → configuredModels (configuredModelId) → providers (displayName)
  const enabled = (d.backends as { opencode?: { enabledModels?: unknown } } | undefined)?.opencode?.enabledModels;
  const models = Array.isArray(d.configuredModels) ? (d.configuredModels as Record<string, unknown>[]) : [];
  const providers = (d.providers && typeof d.providers === "object" ? d.providers : {}) as Record<string, { displayName?: unknown } | undefined>;
  const opencodeModels: string[] = [];
  for (const id of Array.isArray(enabled) ? enabled : []) {
    const m = models.find((x) => x && x.configuredModelId === id);
    if (!m) continue;
    const name = str((m.info as { displayName?: unknown; id?: unknown } | undefined)?.displayName) || str((m.info as { id?: unknown } | undefined)?.id);
    const provider = str(providers[str(m.providerId)]?.displayName);
    if (name) opencodeModels.push(provider ? `${provider} · ${name}` : name);
  }
  return { backend, claudePaths: [...new Set(claudePaths)], opencodePaths: [...new Set(opencodePaths)], opencodeModels };
}

export const isCopilotInstalled = (app: App): boolean => isInstalled(app, COPILOT_ID);
export const isCopilotEnabled = (app: App): boolean => isEnabled(app, COPILOT_ID);

export class Copilot {
  constructor(private plugin: AlexPlugin) {}

  private get app(): App {
    return this.plugin.app;
  }

  private get leaf(): WorkspaceLeaf | undefined {
    return this.app.workspace.getLeavesOfType(COPILOT_VIEW)[0];
  }

  private get instance(): CopilotInstance | null {
    return (pluginManager(this.app)?.plugins?.[COPILOT_ID] as CopilotInstance | undefined) ?? null;
  }

  /** Volet latéral qui contient le panneau, ou null s'il est dans la zone principale. Sans panneau : volet de droite. */
  private sideOf(leaf: WorkspaceLeaf | undefined): Collapsible | null {
    const ws = this.app.workspace;
    const root = leaf?.getRoot();
    if (root === ws.leftSplit) return ws.leftSplit;
    if (!leaf || root === ws.rightSplit) return ws.rightSplit;
    return null;
  }

  /** Réglages de Copilot lus dans son data.json (lecture seule) ; vides s'ils sont absents ou illisibles. */
  async config(): Promise<CopilotConfig> {
    const a = this.app.vault.adapter;
    const path = normalizePath(`${this.app.vault.configDir}/plugins/${COPILOT_ID}/data.json`);
    try {
      if (await a.exists(path)) return copilotConfig(JSON.parse(await a.read(path)));
    } catch {
      /* réglages illisibles : inconnus */
    }
    return copilotConfig(null);
  }

  /** Copilot utilise-t-il Claude Code ? (agent choisi dans ses réglages) */
  async usesClaude(): Promise<boolean> {
    return (await this.config()).backend === CLAUDE_BACKEND;
  }

  /** Ouvre l'onglet des réglages de Copilot (choix de l'agent : Agents → Claude). */
  openSettings(): void {
    if (!openSettingsTab(this.app, COPILOT_ID)) new Notice("Ouvrez Paramètres → Copilot.");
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

  /**
   * Ouvre le panneau s'il ne l'est pas, et l'affiche. `inMain` : dans un onglet de la zone principale, comme une note
   * (configuration initiale), quel que soit le réglage « Open plugin in » de Copilot.
   */
  async openPanel(inMain = false): Promise<void> {
    if (!isCopilotEnabled(this.app)) return;
    const ws = this.app.workspace;
    if (!this.leaf) {
      if (inMain) await ws.getLeaf("tab").setViewState({ type: COPILOT_VIEW, active: true });
      else if (this.instance?.activateAgentView) await this.instance.activateAgentView();
      else executeCommand(this.app, COPILOT_TOGGLE_COMMAND);
    }
    const leaf = this.leaf;
    if (leaf) await ws.revealLeaf(leaf);
  }

  /** Ouvre le panneau (Copilot réactivé au besoin) ou le ferme (onglet fermé ; volet latéral replié s'il y était). */
  async togglePanel(): Promise<void> {
    try {
      if (this.panelOpen) {
        const side = this.sideOf(this.leaf);
        this.app.workspace.detachLeavesOfType(COPILOT_VIEW);
        side?.collapse?.();
        return;
      }
      if (!isCopilotInstalled(this.app)) {
        window.open(COPILOT_STORE_URI);
        return;
      }
      if (!isCopilotEnabled(this.app) && !(await this.plugin.dependencies.enable(COPILOT_DEP))) return;
      await this.openPanel();
      if (!this.leaf) this.sideOf(undefined)?.expand?.();
    } catch (e) {
      await this.plugin.log("error", "copilot", "ouverture / fermeture du panneau impossible", e);
      new Notice(`Panneau Copilot : ${(e as Error).message}`);
    }
  }
}

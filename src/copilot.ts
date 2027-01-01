import { App, Notice, WorkspaceLeaf, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { COPILOT_DEP, isEnabled, isInstalled, storeUri } from "./dependencies";
import { executeCommand, hasPluginReload, openSettingsTab, pluginManager } from "./core/obsidian-internals";

/**
 * Panneau de l'assistant : plugin Copilot for Obsidian (logancyang/obsidian-copilot, id « copilot »), dépendance de
 * alex-app.fr. Le plugin utilise son panneau « Copilot Chat » (agents), avec Claude Code comme agent : Claude Code,
 * lancé dans le coffre, lit AGENTS.md / CLAUDE.md, applique les règles de .claude/settings.json (restriction au bac à
 * sable, src/vault-init/claude-permissions.ts) et charge le serveur « Alex » déclaré pour ce coffre
 * (src/assistant-mcp.ts). Autre agent pris en charge : OpenCode, avec un modèle compatible OpenAI (Mistral…) configuré
 * dans Copilot ; ses protections sont dans .opencode/opencode.json (src/vault-init/opencode-config.ts). Codex : aucune.
 *
 * La vérification de la dépendance au démarrage est dans src/dependencies.ts ; le reste de alex-app.fr fonctionne
 * sans Copilot. Les réglages de Copilot sont lus (agent choisi, chemins, modèles, mode) pour guider l'utilisateur ; une
 * seule modification, à la demande (bouton « Passer en mode Auto ») : Copilot est alors déchargé, son data.json
 * modifié, puis rechargé (il ne relit pas son fichier et l'écraserait).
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
  /** Gestionnaire de skills de Copilot 4.2 (propriété `skills` de CopilotPlugin) : son re-scan des dossiers d'agents. */
  skills?: { refresh?: () => Promise<unknown> };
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
  /** Mode de départ des conversations par agent (« default » = Safe, « plan », « auto ») ; "" si non réglé. */
  modes: { claude: string; opencode: string };
  /** Copilot Plus : fonctions actives qui envoient des données à Brevilabs (vide sans licence Plus). */
  plusSharing: string[];
}

/**
 * Fonctions de Copilot Plus qui envoient des données à Brevilabs (éditeur de Copilot), réactivées d'office par
 * Copilot 4.2.1 pour les abonnés Plus (réglage absent = actif) ; onglet « Plus » des réglages de Copilot.
 */
export const PLUS_SHARING: [key: string, label: string][] = [
  ["flagChatsWaitingOnYou", "AI chat status (la fin de chaque réponse de l'agent)"],
  ["aiBoostSearch", "AI boost search (des extraits de notes)"],
  ["premiumWebSearch", "recherche web premium (les requêtes)"],
];

/** Fonctions de Copilot Plus actives qui partagent des données ; vide sans licence Plus. (fonction pure, testée) */
export function plusSharing(d: Record<string, unknown>): string[] {
  if (!str(d.plusLicenseKey)) return [];
  return PLUS_SHARING.filter(([k]) => d[k] !== false).map(([, label]) => label);
}

/** Mode « Auto » de Copilot : l'agent agit sans demander à chaque action (les refus du cabinet restent appliqués). */
export const AUTO_MODE = "auto";
/** Variable d'environnement d'OpenCode qui masque ses modèles gratuits (OpenCode Zen). */
export const OPENCODE_NO_FREE_MODELS = "OPENCODE_DISABLE_FREE_MODELS";

/** Objet JSON, ou {} (valeur absente ou d'un autre type). */
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Ce que le plugin règle dans Copilot. */
export interface CopilotPatch {
  /** Agent à utiliser (`agentMode.activeBackend`). */
  backend?: string;
  /** Mode de départ « Auto » pour Claude Code et OpenCode (`agentMode.backends.<agent>.defaultMode`). */
  auto?: boolean;
  /** Modèles gratuits d'OpenCode masqués (`agentMode.backends.opencode.envOverrides`). */
  noFreeModels?: boolean;
}

/**
 * Réglages de Copilot avec `patch` appliqué, tout le reste conservé ; null si rien ne change. Le niveau d'Auto de
 * Claude (`autoModePermission`) n'est jamais touché : jamais « bypassPermissions » d'office. (fonction pure, testée)
 */
export function withAgentSettings(data: Record<string, unknown>, patch: CopilotPatch): Record<string, unknown> | null {
  const am = { ...obj(data.agentMode) };
  const backends = { ...obj(am.backends) };
  const claude = { ...obj(backends.claude) };
  const opencode = { ...obj(backends.opencode) };
  if (patch.backend) am.activeBackend = patch.backend;
  if (patch.auto) {
    claude.defaultMode = AUTO_MODE;
    opencode.defaultMode = AUTO_MODE;
  }
  if (patch.noFreeModels) opencode.envOverrides = { ...obj(opencode.envOverrides), [OPENCODE_NO_FREE_MODELS]: "1" };
  const before = { am: obj(data.agentMode), claude: obj(obj(obj(data.agentMode).backends).claude), opencode: obj(obj(obj(data.agentMode).backends).opencode) };
  const unchanged =
    (!patch.backend || before.am.activeBackend === patch.backend) &&
    (!patch.auto || (before.claude.defaultMode === AUTO_MODE && before.opencode.defaultMode === AUTO_MODE)) &&
    (!patch.noFreeModels || obj(before.opencode.envOverrides)[OPENCODE_NO_FREE_MODELS] === "1");
  return unchanged ? null : { ...data, agentMode: { ...am, backends: { ...backends, claude, opencode } } };
}

/** Programme OpenCode à indiquer à Copilot pour ce poste. */
export interface OpencodeBinary {
  path: string;
  version: string;
  /** « managed » : copie téléchargée par Copilot (~/.obsidian-copilot), qu'il met à jour ; « custom » : autre copie. */
  source: "managed" | "custom";
}

/** Clé du stockage local du coffre où Copilot garde l'identifiant de ce poste (UUID v4). */
export const COPILOT_DEVICE_KEY = "obsidian-copilot:device-id:v1";

/**
 * Réglages de Copilot où OpenCode est `bin` pour le poste `device`. Copilot ne lit le programme d'un agent que dans
 * le profil du poste (`agentMode.deviceProfiles.<poste>.opencode`) : ailleurs, il l'ignore et propose de le
 * télécharger. null si c'est déjà le cas. (fonction pure, testée)
 */
export function withOpencodeBinary(data: Record<string, unknown>, device: string, bin: OpencodeBinary): Record<string, unknown> | null {
  const am = obj(data.agentMode);
  const profiles = obj(am.deviceProfiles);
  const profile = obj(profiles[device]);
  const opencode = obj(profile.opencode);
  if (opencode.binaryPath === bin.path && opencode.binarySource === bin.source) return null;
  const next = { ...opencode, binaryPath: bin.path, binarySource: bin.source, ...(bin.version ? { binaryVersion: bin.version } : {}) };
  return { ...data, agentMode: { ...am, deviceProfiles: { ...profiles, [device]: { ...profile, opencode: next } } } };
}

/** Programme OpenCode du profil du poste `device` dans les réglages de Copilot, ou "". (fonction pure, testée) */
export function deviceOpencodePath(data: unknown, device: string): string {
  const p = obj(obj(obj(obj(obj(data).agentMode).deviceProfiles)[device]).opencode).binaryPath;
  return typeof p === "string" ? p : "";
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
  const backends = (am.backends && typeof am.backends === "object" ? am.backends : {}) as Record<string, { defaultMode?: unknown } | undefined>;
  const modes = { claude: str(backends.claude?.defaultMode), opencode: str(backends.opencode?.defaultMode) };
  return { backend, claudePaths: [...new Set(claudePaths)], opencodePaths: [...new Set(opencodePaths)], opencodeModels, modes, plusSharing: plusSharing(d) };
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

  private get dataPath(): string {
    return normalizePath(`${this.app.vault.configDir}/plugins/${COPILOT_ID}/data.json`);
  }

  /**
   * Copilot rechargé (déchargé puis rechargé) : ses agents sont arrêtés (`agentSessionManager.shutdown`) et relancés.
   * Nécessaire avec OpenCode après une connexion aux outils juridiques : Copilot garde un seul processus
   * `opencode acp`, qui connecte ses serveurs MCP à son démarrage et ne voit pas une connexion faite à côté (Claude
   * Code, lui, démarre un processus par conversation). Les conversations ouvertes sont fermées. false si impossible.
   */
  async reload(): Promise<boolean> {
    const pm = pluginManager(this.app);
    if (!isCopilotEnabled(this.app) || !pm?.plugins?.[COPILOT_ID] || !hasPluginReload(this.app)) return false;
    try {
      await pm.disablePlugin!(COPILOT_ID);
      await pm.enablePlugin!(COPILOT_ID);
      await this.plugin.log("info", "copilot", "Copilot rechargé (agents relancés)");
      return true;
    } catch (e) {
      await this.plugin.log("error", "copilot", "rechargement de Copilot impossible", e);
      return false;
    }
  }

  /** Mode de départ « Auto » dans Copilot (Claude Code et OpenCode). Message d'échec, ou null. */
  setAutoMode(): Promise<string | null> {
    return this.updateSettings({ auto: true });
  }

  /**
   * Identifiant de ce poste pour Copilot (stockage local du coffre) ; créé comme Copilot le ferait (UUID v4) s'il
   * n'existe pas encore (Copilot jamais chargé dans ce coffre).
   */
  deviceId(): string {
    const current = this.app.loadLocalStorage(COPILOT_DEVICE_KEY);
    if (typeof current === "string" && current) return current;
    const id = (require("crypto") as typeof import("crypto")).randomUUID();
    this.app.saveLocalStorage(COPILOT_DEVICE_KEY, id);
    return id;
  }

  /** Programme OpenCode que Copilot utilisera sur ce poste, s'il existe toujours ; "" sinon. */
  async deviceOpencode(): Promise<string> {
    const path = deviceOpencodePath(await this.rawData(), this.deviceId());
    if (!path) return "";
    try {
      return (require("fs") as typeof import("fs")).statSync(path).isFile() ? path : "";
    } catch {
      return "";
    }
  }

  /** Programme OpenCode indiqué à Copilot pour ce poste (Copilot rechargé). Message d'échec, ou null. */
  setOpencodeBinary(bin: OpencodeBinary): Promise<string | null> {
    const device = this.deviceId();
    return this.rewrite((data) => withOpencodeBinary(data, device, bin), `OpenCode (${bin.source}) : ${bin.path}`).then((r) => (typeof r === "string" ? r : null));
  }

  /** Agent de Copilot : Claude Code, ou OpenCode (modèles gratuits masqués). Message d'échec, ou null. */
  setBackend(agent: "claude" | "opencode"): Promise<string | null> {
    return this.updateSettings(agent === "opencode" ? { backend: OPENCODE_BACKEND, noFreeModels: true } : { backend: CLAUDE_BACKEND });
  }

  /**
   * Réglages de Copilot modifiés (withAgentSettings). Copilot ne relit pas son data.json et l'écrase en enregistrant :
   * s'il est chargé, il est déchargé, son data.json modifié, puis rechargé (les conversations ouvertes sont fermées).
   * Renvoie un message d'échec, ou null si c'est fait (ou déjà fait).
   */
  updateSettings(patch: CopilotPatch): Promise<string | null> {
    return this.rewrite((data) => withAgentSettings(data, patch), JSON.stringify(patch)).then((r) => (typeof r === "string" ? r : null));
  }

  /**
   * data.json de Copilot transformé par `change` (null : rien à changer), Copilot déchargé puis rechargé s'il est
   * chargé (il ne relit pas son fichier et l'écraserait). Message d'échec ; sinon true si le fichier a changé,
   * false si rien n'était à changer. `what` : ce qui est journalisé.
   */
  async rewrite(change: (data: Record<string, unknown>) => Record<string, unknown> | null, what: string): Promise<string | boolean> {
    const a = this.app.vault.adapter;
    const path = this.dataPath;
    try {
      if (!isCopilotInstalled(this.app)) return "Copilot n'est pas installé.";
      const data = await this.rawData();
      if (!data) return "Réglages de Copilot illisibles : faites le réglage dans Paramètres → Copilot.";
      if (!change(data)) return false;
      const pm = pluginManager(this.app);
      const loaded = this.loaded;
      if (loaded && !hasPluginReload(this.app)) return "Impossible de recharger Copilot avec cette version d'Obsidian : faites le réglage dans Paramètres → Copilot.";
      if (loaded) await pm!.disablePlugin!(COPILOT_ID);
      try {
        // relu après le déchargement : Copilot a pu enregistrer entre-temps
        const fresh = await this.rawData();
        if (!fresh) throw new Error("réglages de Copilot illisibles");
        const next = change(fresh);
        if (next) await a.write(path, JSON.stringify(next, null, 2));
      } finally {
        if (loaded) await pm!.enablePlugin!(COPILOT_ID);
      }
      await this.plugin.log("info", "copilot", `réglages de Copilot modifiés : ${what}`);
      return true;
    } catch (e) {
      await this.plugin.log("error", "copilot", "réglages de Copilot non modifiés", e);
      return (e as Error).message;
    }
  }

  /** Copilot chargé (activé et instancié) ? */
  get loaded(): boolean {
    return isCopilotEnabled(this.app) && !!pluginManager(this.app)?.plugins?.[COPILOT_ID];
  }

  /** Contenu du data.json de Copilot ; {} s'il est absent (Copilot jamais chargé), null s'il est illisible. */
  async rawData(): Promise<Record<string, unknown> | null> {
    const a = this.app.vault.adapter;
    try {
      if (!(await a.exists(this.dataPath))) return {}; // Copilot jamais chargé : il complétera par ses valeurs par défaut
      const data = JSON.parse(await a.read(this.dataPath)) as unknown;
      return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  /** Réglages de Copilot lus dans son data.json (lecture seule) ; vides s'ils sont absents ou illisibles. */
  async config(): Promise<CopilotConfig> {
    const a = this.app.vault.adapter;
    const path = this.dataPath;
    try {
      if (await a.exists(path)) return copilotConfig(JSON.parse(await a.read(path)));
    } catch {
      /* réglages illisibles : inconnus */
    }
    return copilotConfig(null);
  }

  /**
   * Copilot 4.2 re-scanne les skills de ses dossiers d'agents (.claude/skills/, .opencode/skills/). Sans cela il
   * garde sa liste : les copies écrites par le plugin (dossiers cachés, sans événement de coffre) peuvent n'être
   * vues qu'en partie. Appelé après chaque synchronisation des copies ; sans effet si Copilot n'est pas chargé ou
   * si cette version n'a pas le gestionnaire. Jamais d'exception.
   */
  async refreshSkills(): Promise<void> {
    try {
      if (!isCopilotEnabled(this.app)) return;
      await this.instance?.skills?.refresh?.();
    } catch (e) {
      await this.plugin.log("warn", "copilot", "re-scan des skills de Copilot impossible", e);
    }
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

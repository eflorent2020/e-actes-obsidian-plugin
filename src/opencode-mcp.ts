import { Notice, Platform } from "obsidian";
import type AlexPlugin from "./main";
import { runProcess } from "./core/process";
import { vaultBasePath } from "./core/paths";
import { MCP_SERVER } from "./vault-init/mcp-config";
import { AssistantMcpStatus, SERVER_LABELS, authorizeUrlFrom, stripAnsi, terminalCommand } from "./assistant-mcp";

/**
 * Outils juridiques (mcp.alex-app.fr) pour l'agent OpenCode de Copilot (modèle compatible OpenAI : Mistral…).
 * Le serveur « Alex » est déclaré dans .opencode/opencode.json (src/vault-init/opencode-config.ts) ; la connexion passe
 * par le programme `opencode` que Copilot utilise (téléchargé par Copilot, ou installé à part) :
 * - connexion : `opencode mcp auth alex` (interactif : pseudo-terminal sur Linux / macOS, console sur Windows) ;
 *   OpenCode ouvre la page de consentement dans le navigateur ; jetons gardés par OpenCode, hors du coffre ;
 * - état : `opencode mcp list` ; déconnexion : `opencode mcp logout alex`.
 * Lancés dans le coffre (configuration de projet). Application de bureau seulement.
 */

/** État du serveur « alex » d'après la sortie de `opencode mcp list`. (fonction pure, testée) */
export function parseOpencodeMcpList(output: string, server = MCP_SERVER): AssistantMcpStatus {
  const line = stripAnsi(output)
    .split(/\r?\n/)
    .find((l) => new RegExp(`(^|[^A-Za-z0-9_-])${server}([^A-Za-z0-9_-]|$)`).test(l));
  if (!line) return "absent"; // serveur non listé (fichier de projet pas encore lu, ou outils désactivés)
  if (/needs?[ _-]?auth|unauthori[sz]ed|not authenticated|login required/i.test(line)) return "needs_auth";
  if (/fail|error/i.test(line)) return "failed";
  if (/disabled/i.test(line)) return "absent";
  if (/connected|authenticated|✓|●/i.test(line)) return "connected";
  return "unknown";
}

/**
 * Chemins possibles du programme `opencode` : ceux de Copilot (`configured`), puis PATH et emplacements habituels
 * (les mêmes que la détection de Copilot). (fonction pure, testée)
 */
export function opencodeCliCandidates(configured: string[], platform: "win32" | "darwin" | "linux", env: Record<string, string | undefined>, home: string): string[] {
  const out = configured.map((p) => p.trim()).filter(Boolean);
  const win = platform === "win32";
  const sep = win ? "\\" : "/";
  const name = win ? "opencode.exe" : "opencode";
  out.push(`${home}${sep}.opencode${sep}bin${sep}${name}`, `${home}${sep}.bun${sep}bin${sep}${name}`, `${home}${sep}.local${sep}bin${sep}${name}`);
  if (win) out.push(`${env.LOCALAPPDATA ?? `${home}\\AppData\\Local`}\\opencode\\bin\\opencode.exe`);
  for (const dir of (env.PATH ?? env.Path ?? "").split(win ? ";" : ":").filter(Boolean)) out.push(`${dir}${sep}${name}`);
  if (!win) out.push("/opt/homebrew/bin/opencode", "/usr/local/bin/opencode");
  return [...new Set(out)];
}

export class OpencodeMcp {
  private cli: string | null = null;
  busy = false;

  constructor(private plugin: AlexPlugin) {}

  get available(): boolean {
    return Platform.isDesktopApp;
  }

  /** Programme `opencode` : chemin de Copilot, sinon emplacements habituels ; mémorisé s'il est trouvé. */
  async opencodeCli(): Promise<string | null> {
    if (this.cli) return this.cli;
    const fs = require("fs") as typeof import("fs");
    const os = require("os") as typeof import("os");
    const { opencodePaths } = await this.plugin.copilot.config();
    const platform = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
    this.cli =
      opencodeCliCandidates(opencodePaths, platform, process.env, os.homedir()).find((p) => {
        try {
          return fs.statSync(p).isFile();
        } catch {
          return false;
        }
      }) ?? null;
    return this.cli;
  }

  /** État d'un serveur (« alex » par défaut, « plaud ») dans OpenCode, pour ce coffre. */
  async status(server = MCP_SERVER): Promise<AssistantMcpStatus> {
    if (!this.available) return "unknown";
    const cli = await this.opencodeCli();
    const cwd = vaultBasePath(this.plugin.app);
    if (!cli || !cwd) return "no_cli";
    await this.plugin.vaultInit.applyOpencodeMcp();
    const r = await runProcess(cli, ["mcp", "list"], { cwd, timeoutMs: 60_000, stdout: true });
    return parseOpencodeMcpList(`${r.stdout ?? ""}\n${r.stderr}`, server);
  }

  /** Connexion : `opencode mcp auth alex` (page de consentement dans le navigateur), 5 minutes au plus. */
  async login(server = MCP_SERVER): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    const label = SERVER_LABELS[server] ?? server;
    const notice = new Notice(`Assistant (OpenCode) : connexion (${label}) dans le navigateur…`, 0);
    try {
      await this.plugin.vaultInit.applyOpencodeMcp();
      const cli = await this.opencodeCli();
      const cwd = vaultBasePath(this.plugin.app);
      if (!cli || !cwd) throw new Error("programme « opencode » introuvable (Paramètres → Copilot → Agents → OpenCode)");
      const platform = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
      const { cmd, args, readsUrl } = terminalCommand(platform, cli, ["mcp", "auth", server], `Assistant - connexion ${server}`);
      let output = "";
      let shown = false;
      const r = await runProcess(cmd, args, {
        cwd,
        timeoutMs: 5 * 60_000,
        stdout: true,
        onStdout: (chunk) => {
          if (!readsUrl || shown) return;
          output += chunk;
          const url = authorizeUrlFrom(output, "");
          if (url && (server !== MCP_SERVER || url.startsWith(`${this.plugin.account.endpoints.consentPage}?`))) {
            shown = true; // OpenCode ouvre lui-même le navigateur ; lien de secours
            const n = new Notice("Le navigateur ne s'est pas ouvert ? Cliquez ici pour la page d'autorisation.", 60_000);
            n.messageEl.onclick = () => window.open(url);
          }
        },
      });
      if (r.code !== 0) throw new Error(r.timedOut ? "délai dépassé" : stripAnsi(r.stderr || r.stdout || `code ${r.code}`).split("\n").filter((l) => l.trim()).slice(-2).join(" "));
      await this.plugin.log("info", "mcp", `OpenCode connecté : ${label} (${server})`);
      // le processus OpenCode de Copilot ne voit la connexion qu'après redémarrage : Copilot rechargé
      const reloaded = await this.plugin.copilot.reload();
      new Notice(
        reloaded
          ? `L'assistant (OpenCode) est connecté (${label}). Copilot a été rechargé : ouvrez une nouvelle conversation.`
          : `L'assistant (OpenCode) est connecté (${label}). Redémarrez Obsidian pour que Copilot le charge.`,
        10000
      );
      return true;
    } catch (e) {
      await this.plugin.log("warn", "mcp", `connexion d'OpenCode (${server}) : ${(e as Error).message}`, e);
      new Notice(`Assistant (OpenCode) : connexion impossible (${label} : ${(e as Error).message}).`, 10000);
      return false;
    } finally {
      notice.hide();
      this.busy = false;
    }
  }

  async logout(server = MCP_SERVER): Promise<void> {
    const cli = await this.opencodeCli();
    const cwd = vaultBasePath(this.plugin.app);
    if (!cli || !cwd) return;
    const r = await runProcess(cli, ["mcp", "logout", server], { cwd, timeoutMs: 60_000, stdout: true });
    new Notice(r.code === 0 ? `OpenCode est déconnecté (${SERVER_LABELS[server] ?? server}).` : `OpenCode : déconnexion impossible (${stripAnsi(r.stderr || r.stdout || "")}).`);
  }
}

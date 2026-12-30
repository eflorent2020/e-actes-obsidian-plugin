import { Notice, Platform } from "obsidian";
import type AlexPlugin from "./main";
import { hostPlatform, runProcess } from "./core/process";
import { vaultBasePath } from "./core/paths";
import { MCP_SERVER } from "./vault-init/mcp-config";
import { AssistantMcpStatus, SERVER_LABELS, authorizeUrlFrom, stripAnsi, terminalCommand } from "./assistant-mcp";
import { COPILOT_DATA_DIR, downloadOpencode, managedOpencodePaths, opencodeBinaryOf } from "./opencode-install";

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

/** Serveur en cours de connexion dans `opencode mcp list` (« ○ alex  pending »). (fonction pure, testée) */
export function opencodePending(output: string, server = MCP_SERVER): boolean {
  return stripAnsi(output)
    .split(/\r?\n/)
    .some((l) => new RegExp(`(^|[^A-Za-z0-9_-])${server}([^A-Za-z0-9_-]|$)`).test(l) && /\bpending\b/i.test(l));
}

/**
 * Raison d'un échec de `opencode mcp auth` : ses lignes d'erreur (« ■  MCP server not found: alex »), sinon les deux
 * dernières lignes utiles (cadre « │ └ » retiré). (fonction pure, testée)
 */
export function opencodeAuthError(output: string): string {
  const lines = stripAnsi(output).split(/\r?\n/);
  const text = (l: string) => l.replace(/^[\s│└┌■◆●▲]+/u, "").trim();
  const marked = lines.filter((l) => /^\s*[■▲]/u.test(l)).map(text).filter(Boolean);
  const last = lines.map(text).filter((l) => l && !/^failed$/i.test(l)).slice(-2);
  return (marked.length ? marked : last).join(" ") || "échec";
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

  /**
   * Programme `opencode` : chemin de Copilot, puis copies téléchargées par Copilot (même dans un autre coffre :
   * ~/.obsidian-copilot), puis emplacements habituels ; mémorisé s'il est trouvé.
   */
  async opencodeCli(): Promise<string | null> {
    if (this.cli) return this.cli;
    const fs = require("fs") as typeof import("fs");
    const os = require("os") as typeof import("os");
    const path = require("path") as typeof import("path");
    const { opencodePaths } = await this.plugin.copilot.config();
    const platform = hostPlatform();
    let versions: string[] = [];
    try {
      versions = fs.readdirSync(path.join(os.homedir(), COPILOT_DATA_DIR, "opencode"));
    } catch {
      /* Copilot n'a rien téléchargé */
    }
    const managed = managedOpencodePaths(os.homedir(), versions, platform === "win32");
    this.cli =
      opencodeCliCandidates([...opencodePaths, ...managed], platform, process.env, os.homedir()).find((p) => {
        try {
          return fs.statSync(p).isFile();
        } catch {
          return false;
        }
      }) ?? null;
    return this.cli;
  }

  /**
   * OpenCode téléchargé par le plugin (src/opencode-install.ts) puis indiqué à Copilot (registerWithCopilot). Avis de
   * progression ; renvoie le chemin, ou null en cas d'échec (signalé).
   */
  async install(): Promise<string | null> {
    if (this.busy) return null;
    this.busy = true;
    const notice = new Notice("OpenCode : téléchargement (environ 250 Mo)…", 0);
    try {
      const { path, version } = await downloadOpencode((f) => notice.setMessage(`OpenCode : téléchargement… ${Math.round(f * 100)} %`));
      this.cli = path;
      await this.plugin.log("info", "assistant", `OpenCode ${version} installé : ${path}`);
      await this.registerWithCopilot();
      new Notice(`OpenCode ${version} est installé.`, 6000);
      return path;
    } catch (e) {
      await this.plugin.log("warn", "assistant", `installation d'OpenCode : ${(e as Error).message}`, e);
      new Notice(`OpenCode : installation impossible (${(e as Error).message}). Copilot peut aussi l'installer : Paramètres → Copilot → Agents → OpenCode.`, 12000);
      return null;
    } finally {
      notice.hide();
      this.busy = false;
    }
  }

  /**
   * Copilot utilise-t-il sur ce poste un programme OpenCode qui existe ? Sinon, celui trouvé ici (copie de Copilot
   * venue d'un autre coffre, ou téléchargée par le plugin) lui est indiqué : sans cela, Copilot proposerait de
   * télécharger OpenCode à la première conversation. Copilot est alors rechargé. Rien si Copilot n'est pas
   * installé. Message d'échec, ou null.
   */
  async registerWithCopilot(): Promise<string | null> {
    const cli = await this.opencodeCli();
    if (!cli || (await this.plugin.copilot.deviceOpencode())) return null;
    const r = await runProcess(cli, ["--version"], { timeoutMs: 30_000, stdout: true });
    const bin = { path: cli, ...opencodeBinaryOf(cli, `${r.stdout ?? ""}`) };
    const failed = await this.plugin.copilot.setOpencodeBinary(bin);
    await this.plugin.log(failed ? "warn" : "info", "assistant", failed ? `OpenCode non indiqué à Copilot : ${failed}` : `OpenCode indiqué à Copilot (${bin.source} ${bin.version}) : ${cli}`);
    return failed;
  }

  /** État d'un serveur (« alex » par défaut, « plaud ») dans OpenCode, pour ce coffre. */
  async status(server = MCP_SERVER): Promise<AssistantMcpStatus> {
    if (!this.available) return "unknown";
    const cli = await this.opencodeCli();
    const cwd = vaultBasePath(this.plugin.app);
    if (!cli || !cwd) return "no_cli";
    await this.plugin.vaultInit.applyOpencodeMcp();
    return this.listed(cli, cwd, server, 6);
  }

  /**
   * État du serveur d'après `opencode mcp list`. OpenCode 2 passe par un service de fond, partagé entre les dossiers :
   * s'il a découvert le coffre avant que .opencode/opencode.json n'y soit écrit, il n'en relit pas les serveurs MCP et
   * n'en liste aucun (`mcp auth` répond alors « MCP server not found »). Serveur absent : `opencode reload` (une fois),
   * puis nouvel essai chaque seconde tant qu'il est absent ou en cours de connexion (« pending »), `tries` au plus.
   */
  private async listed(cli: string, cwd: string, server: string, tries: number): Promise<AssistantMcpStatus> {
    let status: AssistantMcpStatus = "absent";
    let reloaded = false;
    for (let i = 0; i < tries; i++) {
      if (i) await new Promise((r) => window.setTimeout(r, 1000));
      const r = await runProcess(cli, ["mcp", "list"], { cwd, timeoutMs: 60_000, stdout: true });
      const out = `${r.stdout ?? ""}\n${r.stderr}`;
      status = parseOpencodeMcpList(out, server);
      if (status === "absent" && !reloaded) {
        reloaded = true;
        const rl = await runProcess(cli, ["reload"], { cwd, timeoutMs: 60_000, stdout: true });
        await this.plugin.log("info", "mcp", `OpenCode : serveur « ${server} » non listé, configuration rechargée (code ${rl.code})`);
        continue;
      }
      if (status !== "absent" && !opencodePending(out, server)) return status;
    }
    return status;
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
      // serveur déclaré par le service d'OpenCode (différé, voir listed) avant de demander l'autorisation
      const before = await this.listed(cli, cwd, server, 15);
      if (before === "absent") throw new Error(`serveur « ${server} » non déclaré à OpenCode (.opencode/opencode.json)`);
      if (before === "connected") return true;
      const platform = hostPlatform();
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
      const all = `${r.stdout ?? ""}\n${r.stderr}`;
      if (r.code !== 0 || /└\s*Failed/.test(stripAnsi(all))) throw new Error(r.timedOut ? "délai dépassé" : opencodeAuthError(all) || `code ${r.code}`);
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

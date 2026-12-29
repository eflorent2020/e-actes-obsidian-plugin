import { Notice, Platform, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { runProcess } from "./core/process";
import { vaultBasePath } from "./core/paths";
import { assistantMcpEntry, LEGACY_MCP_SERVERS, MCP_CONFIG_PATH, MCP_SERVER, mergeMcpConfig, PLAUD_SERVER, plaudClaudeEntry } from "./vault-init/mcp-config";

/**
 * Outils juridiques (mcp.alex-app.fr) pour l'assistant (Copilot avec l'agent Claude Code), sans terminal
 * (PLAN-auth.md, T8).
 *
 * Copilot lance Claude Code (Claude Agent SDK) dans le coffre, sans terminal : il ne peut ni approuver un serveur de
 * `.mcp.json` ni ouvrir le navigateur pour la connexion. Le plugin le fait à sa place avec le programme `claude`
 * (celui que Copilot utilise) :
 * - déclaration du serveur « Alex » dans la portée LOCALE de Claude Code pour le dossier du coffre
 *   (`claude mcp add-json --scope local`, enregistrée par Claude Code hors du coffre) : pas d'approbation ;
 * - connexion : `claude mcp login alex` ouvre la page de consentement dans le navigateur ; jetons gardés par
 *   Claude Code (client OAuth `alex-assistant`, mcp seulement) ;
 * - état : `claude mcp get alex` ; déconnexion : `claude mcp logout alex`.
 * L'ancienne entrée « Alex » de `.mcp.json` (à approuver) est retirée. Application de bureau seulement.
 */

export type AssistantMcpStatus = "connected" | "needs_auth" | "pending" | "failed" | "absent" | "no_cli" | "unknown";

/** Libellés de l'état pour les réglages. */
export const STATUS_LABELS: Record<AssistantMcpStatus, string> = {
  connected: "L'assistant est connecté aux outils juridiques.",
  needs_auth: "Connexion requise : bouton « Connecter l'assistant ».",
  pending: "Serveur en attente d'approbation dans Claude Code.",
  failed: "Serveur injoignable ou connexion refusée (journal de Claude Code).",
  absent: "Serveur pas encore déclaré à Claude Code.",
  no_cli: "Programme « claude » introuvable : installer Claude Code, ou indiquer son chemin dans Paramètres → Copilot → Agents → Claude.",
  unknown: "État inconnu.",
};

/** État du serveur d'après la sortie de `claude mcp get alex`. (fonction pure, testée) */
export function parseMcpStatus(output: string, code: number | null): AssistantMcpStatus {
  const status = output.match(/^\s*Status:\s*(.+)$/m)?.[1] ?? "";
  if (/connected/i.test(status) && !/not connected/i.test(status)) return "connected";
  if (/needs authentication/i.test(status)) return "needs_auth";
  if (/pending approval/i.test(status)) return "pending";
  if (/failed|error/i.test(status)) return "failed";
  if (/no mcp server named/i.test(output)) return "absent";
  return "unknown";
}

/** Le serveur déclaré dans Claude Code pointe-t-il vers cette adresse ? (fonction pure, testée) */
export const declaredUrl = (output: string): string | null => output.match(/^\s*URL:\s*(\S+)/m)?.[1] ?? null;

/** Portée de la déclaration (« Local config », « Project config »…). (fonction pure, testée) */
export const declaredScope = (output: string): string | null => output.match(/^\s*Scope:\s*(.+)$/m)?.[1]?.trim() ?? null;

/**
 * Chemins possibles du programme `claude`, dans l'ordre : chemins indiqués dans Copilot (`configured`, voir
 * copilotConfig), puis PATH et emplacements habituels d'installation (les mêmes que la détection de Copilot).
 * (fonction pure, testée)
 */
export function claudeCliCandidates(configured: string[], platform: "win32" | "darwin" | "linux", env: Record<string, string | undefined>, home: string): string[] {
  const out: string[] = configured.map((p) => p.trim()).filter(Boolean);
  const sep = platform === "win32" ? "\\" : "/";
  const names = platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"];
  for (const dir of (env.PATH ?? env.Path ?? "").split(platform === "win32" ? ";" : ":").filter(Boolean)) for (const n of names) out.push(`${dir}${sep}${n}`);
  if (platform === "win32") {
    if (env.APPDATA) out.push(`${env.APPDATA}\\npm\\claude.cmd`);
    out.push(`${home}\\.local\\bin\\claude.exe`, `${home}\\.claude\\local\\claude.exe`);
    out.push(`${env.LOCALAPPDATA ?? `${home}\\AppData\\Local`}\\Claude\\claude.exe`);
  } else {
    out.push(`${home}/.local/bin/claude`, `${home}/.claude/local/claude`, "/opt/homebrew/bin/claude", "/usr/local/bin/claude", "/usr/bin/claude");
  }
  return [...new Set(out)];
}

/** Compte Claude de Claude Code d'après `claude auth status --json` : connecté, non connecté, inconnu. (fonction pure, testée) */
export function parseClaudeAuth(stdout: string): boolean | null {
  try {
    const v = (JSON.parse(stdout.trim()) as { loggedIn?: unknown })?.loggedIn;
    return typeof v === "boolean" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Lancement de `claude mcp login alex`, qui exige un terminal (« stdin isn't a terminal ») :
 * - Linux / macOS : sous un pseudo-terminal (`script`), sans navigateur ; le plugin lit l'adresse d'autorisation
 *   dans la sortie et l'ouvre lui-même ; Claude Code attend le retour sur http://localhost:<port>/callback ;
 * - Windows (pas de `script`) : dans une fenêtre de console (`start /wait`), où Claude Code ouvre le navigateur.
 * Le chemin du programme est cité ; refusé s'il contient une apostrophe (Linux : ligne de commande de `script`).
 * (fonction pure, testée)
 */
export function loginCommand(platform: "win32" | "darwin" | "linux", cli: string, server = MCP_SERVER): { cmd: string; args: string[]; readsUrl: boolean } {
  return platform === "win32"
    ? terminalCommand(platform, cli, ["mcp", "login", server], `Assistant - connexion ${server}`)
    : terminalCommand(platform, cli, ["mcp", "login", "--no-browser", server], "");
}

/** Libellés des serveurs MCP du plugin (notices, journal). */
export const SERVER_LABELS: Record<string, string> = { [MCP_SERVER]: "outils juridiques", [PLAUD_SERVER]: "enregistreur Plaud" };

/**
 * Programme interactif lancé sans terminal : sous un pseudo-terminal (`script`) sur Linux / macOS, sortie lisible
 * (`readsUrl`) ; dans une fenêtre de console (`start /wait`, titre `title`) sur Windows. Chemin cité ; refusé s'il
 * contient une apostrophe (Linux : ligne de commande de `script`) ; arguments : lettres, chiffres, `-` seulement.
 * (fonction pure, testée)
 */
export function terminalCommand(platform: "win32" | "darwin" | "linux", cli: string, args: string[], title: string): { cmd: string; args: string[]; readsUrl: boolean } {
  if (args.some((a) => !/^[A-Za-z0-9-]+$/.test(a))) throw new Error("argument non pris en charge");
  if (platform === "win32") return { cmd: "cmd.exe", args: ["/d", "/c", "start", title, "/wait", cli, ...args], readsUrl: false };
  if (platform === "darwin") return { cmd: "/usr/bin/script", args: ["-q", "/dev/null", cli, ...args], readsUrl: true };
  if (cli.includes("'")) throw new Error("chemin du programme non pris en charge (apostrophe)");
  return { cmd: "script", args: ["-qfec", `'${cli}' ${args.join(" ")}`, "/dev/null"], readsUrl: true };
}

/** Adresse d'autorisation dans la sortie de `claude mcp login --no-browser` (couleurs et liens OSC 8 ignorés). (fonction pure, testée) */
export function authorizeUrlFrom(output: string, after = "Visit this URL"): string | null {
  const at = after ? output.indexOf(after) : 0;
  if (at < 0) return null;
  return output.slice(at).match(/https:\/\/[^\s\x1b\x07]+/)?.[0] ?? null;
}

/** Sortie d'un programme sans couleurs ni liens OSC 8. (fonction pure, testée) */
export const stripAnsi = (s: string): string => s.replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "");

export class AssistantMcp {
  private cli: string | null = null;
  /** Connexion en cours (`claude mcp login`). */
  busy = false;

  constructor(private plugin: AlexPlugin) {}

  get available(): boolean {
    return Platform.isDesktopApp;
  }

  /** Programme `claude` : chemin indiqué dans Copilot, sinon PATH et emplacements habituels ; mémorisé s'il est trouvé. */
  async claudeCli(): Promise<string | null> {
    if (this.cli) return this.cli;
    const fs = require("fs") as typeof import("fs");
    const os = require("os") as typeof import("os");
    const { claudePaths } = await this.plugin.copilot.config();
    const platform = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
    const found = claudeCliCandidates(claudePaths, platform, process.env, os.homedir()).find((p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    });
    this.cli = found ?? null;
    return this.cli;
  }

  /** Claude Code est-il connecté à un compte Claude ? null : inconnu (programme absent, version trop ancienne). */
  async claudeSignedIn(): Promise<boolean | null> {
    if (!this.available) return null;
    const r = await this.claude(["auth", "status", "--json"], 30_000);
    return r ? parseClaudeAuth(r.stdout ?? "") : null;
  }

  private async claude(args: string[], timeoutMs: number) {
    const cli = await this.claudeCli();
    const cwd = vaultBasePath(this.plugin.app);
    if (!cli || !cwd) return null;
    return runProcess(cli, args, { cwd, timeoutMs, stdout: true });
  }

  /** État d'un serveur (« alex » par défaut, « plaud ») dans Claude Code, pour ce coffre. */
  async status(server = MCP_SERVER): Promise<AssistantMcpStatus> {
    if (!this.available) return "unknown";
    const r = await this.claude(["mcp", "get", server], 60_000);
    if (!r) return "no_cli";
    return parseMcpStatus(`${r.stdout ?? ""}\n${r.stderr}`, r.code);
  }

  /**
   * Déclare (réglage `assistantMcp`) ou retire le serveur dans la portée locale de Claude Code ; retire l'ancienne
   * entrée de `.mcp.json`. Sans effet si la déclaration est déjà la bonne. Jamais d'exception (journal).
   */
  async apply(): Promise<void> {
    if (!this.available) return;
    await this.removeFromMcpJson();
    // anciens serveurs (« e-actes ») : retirés de Claude Code, comme un serveur désactivé
    for (const old of LEGACY_MCP_SERVERS) await this.declare(old, false, {});
    const s = this.plugin.settings;
    await this.declare(MCP_SERVER, s.assistantMcp, assistantMcpEntry(this.plugin.account.endpoints));
    await this.declare(PLAUD_SERVER, s.plaudMcp, plaudClaudeEntry());
  }

  /** Un serveur déclaré (`on`) ou retiré dans la portée locale de Claude Code ; sans effet s'il est déjà bon. */
  private async declare(server: string, on: boolean, entry: Record<string, unknown>): Promise<void> {
    try {
      const get = await this.claude(["mcp", "get", server], 60_000);
      if (!get) return void (await this.plugin.log("warn", "mcp", `programme « claude » introuvable : serveur ${server} non déclaré`));
      const out = `${get.stdout ?? ""}\n${get.stderr}`;
      const local = /local/i.test(declaredScope(out) ?? "");
      const declared = get.code === 0 && local;
      if (!on) {
        if (declared) await this.run(["mcp", "remove", server, "-s", "local"], `serveur ${server} retiré de Claude Code`);
        return;
      }
      if (declared && declaredUrl(out) === entry.url) return;
      if (declared) await this.run(["mcp", "remove", server, "-s", "local"], `ancienne déclaration ${server} retirée`);
      await this.run(["mcp", "add-json", "--scope", "local", server, JSON.stringify(entry)], `serveur ${server} déclaré à Claude Code (${entry.url})`);
    } catch (e) {
      await this.plugin.log("warn", "mcp", `serveur ${server} de l'assistant : ${(e as Error).message}`, e);
    }
  }

  private async run(args: string[], done: string): Promise<void> {
    const r = await this.claude(args, 60_000);
    if (!r) throw new Error("programme « claude » introuvable");
    if (r.code !== 0) throw new Error(`claude ${args.slice(0, 2).join(" ")} : ${r.stderr || r.stdout || `code ${r.code}`}`);
    await this.plugin.log("info", "mcp", done);
  }

  /** Les entrées « Alex » et « e-actes » de `.mcp.json` (versions précédentes : à approuver dans Claude Code) sont retirées. */
  private async removeFromMcpJson(): Promise<void> {
    const a = this.plugin.app.vault.adapter;
    try {
      const current = (await a.exists(MCP_CONFIG_PATH)) ? await a.read(MCP_CONFIG_PATH) : null;
      // le serveur Alex, et ses anciens noms (« e-actes »)
      let next: string | null = null;
      for (const name of [MCP_SERVER, ...LEGACY_MCP_SERVERS]) next = mergeMcpConfig(next ?? current, name, null) ?? next;
      if (next === null) return;
      await a.write(normalizePath(MCP_CONFIG_PATH), next);
      await this.plugin.log("info", "mcp", ".mcp.json : serveur Alex et anciens serveurs « e-actes » retirés (déclarés désormais dans Claude Code)");
    } catch (e) {
      await this.plugin.log("warn", "mcp", `.mcp.json non nettoyé (${(e as Error).message})`, e);
    }
  }

  /**
   * Connexion de l'assistant : page de consentement dans le navigateur (`claude mcp login` sous un pseudo-terminal,
   * voir loginCommand), 5 minutes au plus.
   */
  async login(server = MCP_SERVER): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    const label = SERVER_LABELS[server] ?? server;
    const notice = new Notice(`Assistant : connexion (${label}) dans le navigateur…`, 0);
    try {
      await this.apply();
      const cli = await this.claudeCli();
      const cwd = vaultBasePath(this.plugin.app);
      if (!cli || !cwd) throw new Error("programme « claude » introuvable");
      const platform = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
      const { cmd, args, readsUrl } = loginCommand(platform, cli, server);
      let output = "";
      let opened = false;
      const r = await runProcess(cmd, args, {
        cwd,
        timeoutMs: 5 * 60_000,
        stdout: true,
        onStdout: (chunk) => {
          if (!readsUrl || opened) return;
          output += chunk;
          const url = authorizeUrlFrom(output);
          // alex : seulement la page de consentement du site ; Plaud : l'adresse que Claude Code affiche
          if (url && (server !== MCP_SERVER || url.startsWith(`${this.plugin.account.endpoints.consentPage}?`))) {
            opened = true;
            window.open(url);
          }
        },
      });
      if (r.code !== 0 || (readsUrl && !opened)) {
        const why = r.timedOut ? "délai dépassé" : stripAnsi(r.stderr || r.stdout || `code ${r.code}`);
        throw new Error(why.split("\n").filter((l) => l.trim()).slice(-2).join(" "));
      }
      await this.plugin.log("info", "mcp", `assistant connecté : ${label} (${server})`);
      new Notice(`L'assistant est connecté (${label}). Ouvrez une nouvelle conversation dans Copilot.`, 8000);
      return true;
    } catch (e) {
      await this.plugin.log("warn", "mcp", `connexion de l'assistant (${server}) : ${(e as Error).message}`, e);
      new Notice(`Assistant : connexion impossible (${label} : ${(e as Error).message}).`, 10000);
      return false;
    } finally {
      notice.hide();
      this.busy = false;
    }
  }

  /** Déconnexion de l'assistant (jetons effacés par Claude Code ; l'appareil reste listé sur le site jusqu'au retrait). */
  async logout(server = MCP_SERVER): Promise<void> {
    const label = SERVER_LABELS[server] ?? server;
    try {
      await this.run(["mcp", "logout", server], `assistant déconnecté : ${label}`);
      new Notice(`L'assistant est déconnecté (${label}).`);
    } catch (e) {
      new Notice(`Assistant : déconnexion impossible (${(e as Error).message}).`, 10000);
    }
  }
}

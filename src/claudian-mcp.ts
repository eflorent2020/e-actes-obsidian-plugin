import { Notice, Platform, normalizePath } from "obsidian";
import type EActesPlugin from "./main";
import { runProcess } from "./core/process";
import { vaultBasePath } from "./core/paths";
import { MCP_CONFIG_PATH, MCP_SERVER, assistantMcpEntry, mergeMcpConfig } from "./vault-init/mcp-config";

/**
 * Outils juridiques (mcp.e-actes.app) pour Claudian, sans terminal (PLAN-auth.md, T8).
 *
 * Claudian lance Claude Code en mode non interactif : il ne peut ni approuver un serveur de `.mcp.json` ni ouvrir
 * le navigateur pour la connexion. Le plugin le fait à sa place avec le programme `claude` (celui de Claudian) :
 * - déclaration du serveur « e-actes » dans la portée LOCALE de Claude Code pour le dossier du coffre
 *   (`claude mcp add-json --scope local`, enregistrée par Claude Code hors du coffre) : pas d'approbation ;
 * - connexion : `claude mcp login e-actes` ouvre la page de consentement dans le navigateur ; jetons gardés par
 *   Claude Code (client OAuth `eactes-assistant`, mcp seulement) ;
 * - état : `claude mcp get e-actes` ; déconnexion : `claude mcp logout e-actes`.
 * L'ancienne entrée « e-actes » de `.mcp.json` (à approuver) est retirée. Application de bureau seulement.
 */

export type AssistantMcpStatus = "connected" | "needs_auth" | "pending" | "failed" | "absent" | "no_cli" | "unknown";

/** Libellés de l'état pour les réglages. */
export const STATUS_LABELS: Record<AssistantMcpStatus, string> = {
  connected: "Claudian est connecté aux outils juridiques.",
  needs_auth: "Connexion requise : bouton « Connecter Claudian ».",
  pending: "Serveur en attente d'approbation dans Claude Code.",
  failed: "Serveur injoignable ou connexion refusée (journal de Claude Code).",
  absent: "Serveur pas encore déclaré à Claude Code.",
  no_cli: "Programme « claude » introuvable : installer Claude Code, ou indiquer son chemin dans les réglages de Claudian.",
  unknown: "État inconnu.",
};

/** État du serveur d'après la sortie de `claude mcp get e-actes`. (fonction pure, testée) */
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
 * Chemins possibles du programme `claude`, dans l'ordre : réglage de Claudian (`providerConfigs.claude.cliPath`,
 * puis ses chemins par poste), puis emplacements habituels d'installation. (fonction pure, testée)
 */
export function claudeCliCandidates(claudianSettings: unknown, platform: "win32" | "darwin" | "linux", env: Record<string, string | undefined>, home: string): string[] {
  const out: string[] = [];
  const claude = (claudianSettings as { providerConfigs?: { claude?: { cliPath?: unknown; cliPathsByHost?: unknown } } } | null)?.providerConfigs?.claude;
  if (typeof claude?.cliPath === "string" && claude.cliPath.trim()) out.push(claude.cliPath.trim());
  if (claude?.cliPathsByHost && typeof claude.cliPathsByHost === "object") {
    for (const p of Object.values(claude.cliPathsByHost as Record<string, unknown>)) if (typeof p === "string" && p.trim()) out.push(p.trim());
  }
  const sep = platform === "win32" ? "\\" : "/";
  const names = platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"];
  for (const dir of (env.PATH ?? env.Path ?? "").split(platform === "win32" ? ";" : ":").filter(Boolean)) for (const n of names) out.push(`${dir}${sep}${n}`);
  if (platform === "win32") {
    if (env.APPDATA) out.push(`${env.APPDATA}\\npm\\claude.cmd`);
    out.push(`${home}\\.local\\bin\\claude.exe`);
  } else {
    out.push(`${home}/.local/bin/claude`, `${home}/.claude/local/claude`, "/opt/homebrew/bin/claude", "/usr/local/bin/claude", "/usr/bin/claude");
  }
  return [...new Set(out)];
}

/**
 * Lancement de `claude mcp login e-actes`, qui exige un terminal (« stdin isn't a terminal ») :
 * - Linux / macOS : sous un pseudo-terminal (`script`), sans navigateur ; le plugin lit l'adresse d'autorisation
 *   dans la sortie et l'ouvre lui-même ; Claude Code attend le retour sur http://localhost:<port>/callback ;
 * - Windows (pas de `script`) : dans une fenêtre de console (`start /wait`), où Claude Code ouvre le navigateur.
 * Le chemin du programme est cité ; refusé s'il contient une apostrophe (Linux : ligne de commande de `script`).
 * (fonction pure, testée)
 */
export function loginCommand(platform: "win32" | "darwin" | "linux", cli: string): { cmd: string; args: string[]; readsUrl: boolean } {
  const login = ["mcp", "login", MCP_SERVER];
  if (platform === "win32") return { cmd: "cmd.exe", args: ["/d", "/c", "start", "Claudian - connexion e-actes", "/wait", cli, ...login], readsUrl: false };
  if (platform === "darwin") return { cmd: "/usr/bin/script", args: ["-q", "/dev/null", cli, "mcp", "login", "--no-browser", MCP_SERVER], readsUrl: true };
  if (cli.includes("'")) throw new Error("chemin du programme claude non pris en charge (apostrophe)");
  return { cmd: "script", args: ["-qfec", `'${cli}' mcp login --no-browser ${MCP_SERVER}`, "/dev/null"], readsUrl: true };
}

/** Adresse d'autorisation dans la sortie de `claude mcp login --no-browser` (couleurs et liens OSC 8 ignorés). (fonction pure, testée) */
export function authorizeUrlFrom(output: string): string | null {
  const at = output.indexOf("Visit this URL");
  if (at < 0) return null;
  return output.slice(at).match(/https:\/\/[^\s\x1b\x07]+/)?.[0] ?? null;
}

const CLAUDIAN_SETTINGS = ".claudian/claudian-settings.json";

export class ClaudianMcp {
  private cli: string | null | undefined;
  /** Connexion en cours (`claude mcp login`). */
  busy = false;

  constructor(private plugin: EActesPlugin) {}

  get available(): boolean {
    return Platform.isDesktopApp;
  }

  /** Programme `claude` : réglage de Claudian, sinon PATH et emplacements habituels ; mémorisé. */
  async claudeCli(): Promise<string | null> {
    if (this.cli !== undefined) return this.cli;
    const fs = require("fs") as typeof import("fs");
    const os = require("os") as typeof import("os");
    let settings: unknown = null;
    try {
      const a = this.plugin.app.vault.adapter;
      if (await a.exists(CLAUDIAN_SETTINGS)) settings = JSON.parse(await a.read(CLAUDIAN_SETTINGS));
    } catch {
      /* réglages de Claudian illisibles : emplacements habituels */
    }
    const platform = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
    const found = claudeCliCandidates(settings, platform, process.env, os.homedir()).find((p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    });
    return (this.cli = found ?? null);
  }

  private async claude(args: string[], timeoutMs: number) {
    const cli = await this.claudeCli();
    const cwd = vaultBasePath(this.plugin.app);
    if (!cli || !cwd) return null;
    return runProcess(cli, args, { cwd, timeoutMs, stdout: true });
  }

  /** État du serveur « e-actes » dans Claude Code, pour ce coffre. */
  async status(): Promise<AssistantMcpStatus> {
    if (!this.available) return "unknown";
    const r = await this.claude(["mcp", "get", MCP_SERVER], 60_000);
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
    const on = this.plugin.settings.assistantMcp;
    const entry = assistantMcpEntry(this.plugin.account.endpoints);
    try {
      const get = await this.claude(["mcp", "get", MCP_SERVER], 60_000);
      if (!get) return void (await this.plugin.log("warn", "mcp", "programme « claude » introuvable : outils juridiques de Claudian non déclarés"));
      const out = `${get.stdout ?? ""}\n${get.stderr}`;
      const local = /local/i.test(declaredScope(out) ?? "");
      const declared = get.code === 0 && local;
      if (!on) {
        if (declared) await this.run(["mcp", "remove", MCP_SERVER, "-s", "local"], "serveur e-actes retiré de Claude Code");
        return;
      }
      if (declared && declaredUrl(out) === entry.url) return;
      if (declared) await this.run(["mcp", "remove", MCP_SERVER, "-s", "local"], "ancienne déclaration e-actes retirée");
      await this.run(["mcp", "add-json", "--scope", "local", MCP_SERVER, JSON.stringify(entry)], `serveur e-actes déclaré à Claude Code (${entry.url})`);
    } catch (e) {
      await this.plugin.log("warn", "mcp", `outils juridiques de Claudian : ${(e as Error).message}`, e);
    }
  }

  private async run(args: string[], done: string): Promise<void> {
    const r = await this.claude(args, 60_000);
    if (!r) throw new Error("programme « claude » introuvable");
    if (r.code !== 0) throw new Error(`claude ${args.slice(0, 2).join(" ")} : ${r.stderr || r.stdout || `code ${r.code}`}`);
    await this.plugin.log("info", "mcp", done);
  }

  /** L'entrée « e-actes » de `.mcp.json` (version précédente : à approuver dans Claude Code) est retirée. */
  private async removeFromMcpJson(): Promise<void> {
    const a = this.plugin.app.vault.adapter;
    try {
      const current = (await a.exists(MCP_CONFIG_PATH)) ? await a.read(MCP_CONFIG_PATH) : null;
      const next = mergeMcpConfig(current, MCP_SERVER, null);
      if (next === null) return;
      await a.write(normalizePath(MCP_CONFIG_PATH), next);
      await this.plugin.log("info", "mcp", ".mcp.json : serveur e-actes retiré (déclaré désormais dans Claude Code)");
    } catch (e) {
      await this.plugin.log("warn", "mcp", `.mcp.json non nettoyé (${(e as Error).message})`, e);
    }
  }

  /**
   * Connexion de Claudian : page de consentement dans le navigateur (`claude mcp login` sous un pseudo-terminal,
   * voir loginCommand), 5 minutes au plus.
   */
  async login(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    const notice = new Notice("Claudian : connexion aux outils juridiques dans le navigateur…", 0);
    try {
      await this.apply();
      const cli = await this.claudeCli();
      const cwd = vaultBasePath(this.plugin.app);
      if (!cli || !cwd) throw new Error("programme « claude » introuvable");
      const platform = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
      const { cmd, args, readsUrl } = loginCommand(platform, cli);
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
          if (url && url.startsWith(`${this.plugin.account.endpoints.consentPage}?`)) {
            opened = true;
            window.open(url);
          }
        },
      });
      if (r.code !== 0 || (readsUrl && !opened)) {
        const why = r.timedOut ? "délai dépassé" : (r.stderr || r.stdout || `code ${r.code}`).replace(/\x1b\[[0-9;]*[A-Za-z]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "");
        throw new Error(why.split("\n").filter((l) => l.trim()).slice(-2).join(" "));
      }
      await this.plugin.log("info", "mcp", "Claudian connecté aux outils juridiques (mcp.e-actes.app)");
      new Notice("Claudian est connecté aux outils juridiques. Ouvrez une nouvelle conversation.", 8000);
      return true;
    } catch (e) {
      await this.plugin.log("warn", "mcp", `connexion de Claudian : ${(e as Error).message}`, e);
      new Notice(`Claudian : connexion impossible (${(e as Error).message}).`, 10000);
      return false;
    } finally {
      notice.hide();
      this.busy = false;
    }
  }

  /** Déconnexion de Claudian (jetons effacés par Claude Code ; l'appareil reste listé sur le site jusqu'au retrait). */
  async logout(): Promise<void> {
    try {
      await this.run(["mcp", "logout", MCP_SERVER], "Claudian déconnecté des outils juridiques");
      new Notice("Claudian est déconnecté des outils juridiques.");
    } catch (e) {
      new Notice(`Claudian : déconnexion impossible (${(e as Error).message}).`, 10000);
    }
  }
}

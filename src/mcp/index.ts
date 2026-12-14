import { Platform, normalizePath, requestUrl } from "obsidian";
import type EActesPlugin from "../main";
import { MCP_CONFIG_PATH, MCP_SERVER_NAME, mcpEntry, mergeMcpConfig, newToken } from "./config";
import { McpHttpServer } from "./http";
import { HttpFn, PisteClient } from "./piste";
import { SERVER_INSTRUCTIONS, droitTools } from "./tools";
import { MemoryCache, PisteCache, SqliteCache } from "./cache";
import { joinVaultPath, vaultBasePath } from "../core/paths";
import { referenceTools } from "../references";
import { jurisprudenceTools } from "../jurisprudence";

/** Base SQLite du cache des réponses PISTE, dans le dossier du plugin (hors dépôt : .gitignore). */
const CACHE_FILE = "piste-cache.sqlite";

/**
 * Serveur MCP « droit français » du plugin (Légifrance, Judilibre via PISTE), pour l'assistant Claudian.
 *
 * Exigence : rien à installer pour le cabinet. Le serveur tourne donc DANS Obsidian (module http de Node, fourni par
 * Electron), sur 127.0.0.1:<port>, protégé par un jeton ; Claudian (Claude Code) le trouve dans `.mcp.json` à la
 * racine du coffre, écrit ici au démarrage. Il n'existe que tant qu'Obsidian est ouvert, comme Claudian.
 * Identifiants : réglages « API PISTE » (lus à chaque appel). Le journal ne garde que le nom de l'outil et la durée,
 * jamais la requête (secret professionnel).
 *
 * Modules : protocol.ts (JSON-RPC MCP), http.ts (transport), tools.ts (outils), legifrance.ts / judilibre.ts
 * (paramètres, requêtes, mise en forme), args.ts (paramètres : schéma + contrôle), piste.ts (OAuth, transport,
 * erreurs), cache.ts (réponses PISTE : SQLite), config.ts (.mcp.json), text.ts (texte). Essai réel :
 * scripts/smoke-piste.mjs.
 */
export class DroitMcp {
  private server: McpHttpServer | null = null;
  private port = 0;
  private timer: number | null = null;
  /** Réponses PISTE déjà obtenues : base SQLite du dossier du plugin (mémoire en attendant, ou en repli). */
  private cache: PisteCache = new MemoryCache();
  /**
   * Client PISTE unique du plugin : serveur MCP et vérification des références (src/references/) partagent le jeton
   * OAuth et le cache. Identifiants relus à chaque appel.
   */
  readonly client: PisteClient;

  constructor(private plugin: EActesPlugin) {
    this.client = new PisteClient(() => ({ clientId: plugin.settings.pisteClientId, clientSecret: plugin.settings.pisteClientSecret }), obsidianHttp, Date.now, this.cache);
  }

  register(): void {
    if (!Platform.isDesktopApp) return;
    this.plugin.app.workspace.onLayoutReady(async () => {
      await this.openCache();
      await this.apply();
    });
    this.plugin.register(() => {
      void this.server?.stop();
      this.cache.close?.();
    });
  }

  /** Ouvre la base SQLite du cache (node:sqlite, rien à installer) ; repli en mémoire si impossible. */
  private async openCache(): Promise<void> {
    const p = this.plugin;
    const base = vaultBasePath(p.app);
    if (!base) return;
    const dir = p.manifest.dir ?? "";
    try {
      this.cache = new SqliteCache(joinVaultPath(base, `${dir}/${CACHE_FILE}`, (require("path") as typeof import("path")).sep));
      this.client.useCache(this.cache);
      // ancien cache JSON (version précédente du plugin) : remplacé par la base, retiré
      const old = normalizePath(`${dir}/piste-cache.json`);
      if (await p.app.vault.adapter.exists(old)) await p.app.vault.adapter.remove(old);
    } catch (e) {
      await p.log("warn", "mcp", `cache PISTE SQLite indisponible, cache en mémoire seulement (${(e as Error).message})`, e);
    }
  }

  /** Réglage modifié (port) : application groupée une seconde plus tard. */
  scheduleApply(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.apply();
    }, 1000);
  }

  /** Démarre, redémarre ou arrête le serveur selon les réglages, puis met .mcp.json à jour. Jamais d'exception. */
  async apply(): Promise<void> {
    if (!Platform.isDesktopApp) return;
    const s = this.plugin.settings;
    try {
      if (!s.mcpEnabled) await this.stop();
      else if (!this.server?.running || this.port !== s.mcpPort) await this.start(s.mcpPort, await this.token());
      await this.writeConfig(s.mcpEnabled);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException)?.code;
      const why = code === "EADDRINUSE" ? `port ${s.mcpPort} déjà utilisé : en choisir un autre dans les réglages (section « API PISTE »)` : (e as Error).message;
      await this.plugin.log("error", "mcp", `serveur MCP non démarré : ${why}`, e);
    }
  }

  /** Jeton d'accès du coffre (état du plugin, pas un réglage) : créé une fois, puis conservé. */
  private async token(): Promise<string> {
    const p = this.plugin;
    if (!p.state.mcpToken) {
      p.state.mcpToken = newToken();
      await p.saveSettings();
    }
    return p.state.mcpToken;
  }

  private async start(port: number, token: string): Promise<void> {
    const p = this.plugin;
    await this.stop();
    const info = { name: MCP_SERVER_NAME, version: p.manifest.version, instructions: SERVER_INSTRUCTIONS };
    const server = new McpHttpServer([...droitTools(this.client, todayIso), ...referenceTools(p), ...jurisprudenceTools(p)], info, (name, ms, error) => void p.log(error ? "warn" : "info", "mcp", `${name} (${ms} ms)${error ? ` : ${error}` : ""}`));
    await server.start(port, token);
    this.server = server;
    this.port = port;
    await p.log("info", "mcp", `serveur MCP Légifrance / Judilibre à l'écoute sur 127.0.0.1:${port}`);
  }

  private async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    if (s) await s.stop();
  }

  /** Pose (ou retire) l'entrée du serveur dans .mcp.json ; un fichier illisible n'est jamais écrasé. */
  private async writeConfig(on: boolean): Promise<void> {
    const p = this.plugin;
    const a = p.app.vault.adapter;
    try {
      const current = (await a.exists(MCP_CONFIG_PATH)) ? await a.read(MCP_CONFIG_PATH) : null;
      const next = mergeMcpConfig(current, on ? mcpEntry(p.settings.mcpPort, p.state.mcpToken) : null);
      if (next === null) return;
      await a.write(MCP_CONFIG_PATH, next);
      await p.log("info", "mcp", on ? ".mcp.json : serveur e-actes-droit déclaré" : ".mcp.json : serveur e-actes-droit retiré");
    } catch (e) {
      await p.log("error", "mcp", `.mcp.json non mis à jour (${(e as Error).message})`, e);
    }
  }
}

/** Transport HTTP par `requestUrl` d'Obsidian : pas de CORS (le `fetch` du navigateur est bloqué depuis app://obsidian.md). */
const obsidianHttp: HttpFn = async (req) => {
  const r = await requestUrl({ url: req.url, method: req.method, headers: req.headers, body: req.body, throw: false });
  const headers = Object.fromEntries(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return { status: r.status, text: r.text, header: (n) => headers[n.toLowerCase()] ?? null };
};

/** Date du jour AAAA-MM-JJ (heure locale) : version des textes consultés. */
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

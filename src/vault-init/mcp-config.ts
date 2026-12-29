import type AlexPlugin from "../main";
import type { AuthEndpoints } from "../auth/config";

/**
 * Serveurs MCP déclarés dans `.mcp.json` (racine du coffre), lu par Claude Code (que Copilot lance dans le
 * coffre). Les autres serveurs déclarés dans le fichier ne sont jamais touchés.
 *
 * - Serveur « Alex » : https://mcp.alex-app.fr/mcp (Légifrance, Judilibre) pour l'assistant, sans secret, client
 *   OAuth `alex-assistant` (jetons bearer, mcp seulement ; PLAN-auth.md, T8) : entrée décrite ici
 *   (assistantMcpEntry), déclarée à Claude Code dans sa portée locale par src/assistant-mcp.ts (une entrée de
 *   .mcp.json demanderait une approbation que Copilot ne peut pas donner).
 */

/** Nom du serveur dans .mcp.json (préfixe des outils côté assistant : mcp__alex__…). */
export const MCP_SERVER = "alex";

/**
 * Anciens noms du serveur, avant que l'application ne devienne alex-app.fr (« e-actes », https://mcp.e-actes.app,
 * qui ne répond plus) : retirés partout au démarrage, sans quoi l'assistant signale un serveur injoignable.
 */
export const LEGACY_MCP_SERVERS = ["e-actes"] as const;

/** Client OAuth des assistants MCP sur le compte alex-app.fr (dépôt alex-app.fr, DESIGN.md §1). */
export const ASSISTANT_CLIENT_ID = "alex-assistant";

/**
 * Entrée « Alex » de .mcp.json pour un environnement (production ou pile locale). Claude Code exige une adresse
 * https pour `authServerMetadataUrl` : en local, il la découvre lui-même. (fonction pure, testée)
 */
export function assistantMcpEntry(ep: AuthEndpoints): Record<string, unknown> {
  const metadata = `${ep.issuer}/.well-known/oauth-authorization-server`;
  const oauth: Record<string, string> = { clientId: ASSISTANT_CLIENT_ID, scopes: "mcp:tools" };
  if (metadata.startsWith("https://")) oauth.authServerMetadataUrl = metadata;
  return { type: "http", url: ep.mcpEndpoint, oauth };
}

/**
 * Serveur MCP de l'enregistreur Plaud (plaud.ai, officiel ; doc : https://docs.plaud.ai/plaud-mcp-cli/mcp) :
 * enregistrements et transcriptions du cabinet, connexion OAuth au compte Plaud dans le navigateur. Réglage
 * `plaudMcp` (désactivé par défaut : données des dossiers, NON anonymisées, hébergées par Plaud).
 */
export const PLAUD_SERVER = "plaud";
export const PLAUD_URL = "https://mcp.plaud.ai/mcp";

/** Entrée « plaud » pour Claude Code (portée locale). (fonction pure, testée) */
export const plaudClaudeEntry = (): Record<string, unknown> => ({ type: "http", url: PLAUD_URL });

export const MCP_CONFIG_PATH = ".mcp.json";

/**
 * Nouveau contenu de .mcp.json : serveur `name` posé (`entry`) ou retiré (null). `current` : contenu actuel
 * (null : absent). Renvoie null si rien ne change ; lève une erreur si le fichier existant n'est pas un objet JSON
 * (on ne l'écrase pas). (fonction pure, testée)
 */
export function mergeMcpConfig(current: string | null, name: string, entry: unknown): string | null {
  if (current === null && entry === null) return null;
  let d: Record<string, unknown> = {};
  if (current !== null && current.trim()) {
    const parsed = JSON.parse(current);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(".mcp.json n'est pas un objet JSON");
    d = parsed;
  }
  const servers = { ...((d.mcpServers && typeof d.mcpServers === "object" ? d.mcpServers : {}) as Record<string, unknown>) };
  const before = JSON.stringify(servers[name] ?? null);
  if (entry !== null) servers[name] = entry;
  else delete servers[name];
  if (JSON.stringify(servers[name] ?? null) === before) return null;
  return JSON.stringify({ ...d, mcpServers: servers }, null, 2) + "\n";
}

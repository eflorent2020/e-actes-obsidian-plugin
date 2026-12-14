/**
 * Déclaration du serveur MCP du plugin dans `.mcp.json` (racine du coffre), lu par Claude Code et donc par Claudian
 * (qui lance Claude Code dans le coffre). Les autres serveurs déclarés dans le fichier ne sont jamais touchés.
 * Fonctions pures, testées.
 */

/** Nom du serveur dans .mcp.json (préfixe des outils côté assistant : mcp__e-actes-droit__…). */
export const MCP_SERVER_NAME = "e-actes-droit";
export const MCP_CONFIG_PATH = ".mcp.json";

export interface McpEntry {
  type: "http";
  url: string;
  headers: Record<string, string>;
}

export const mcpEntry = (port: number, token: string): McpEntry => ({
  type: "http",
  url: `http://127.0.0.1:${port}/mcp`,
  headers: { Authorization: `Bearer ${token}` },
});

/**
 * Nouveau contenu de .mcp.json : entrée du plugin posée (`entry`) ou retirée (null). `current` : contenu actuel
 * (null : absent). Renvoie null si rien ne change ; lève une erreur si le fichier existant n'est pas un JSON valide
 * (on ne l'écrase pas).
 */
export function mergeMcpConfig(current: string | null, entry: McpEntry | null): string | null {
  let d: Record<string, unknown> = {};
  if (current !== null && current.trim()) {
    const parsed = JSON.parse(current);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(".mcp.json n'est pas un objet JSON");
    d = parsed;
  }
  const servers = { ...((d.mcpServers && typeof d.mcpServers === "object" ? d.mcpServers : {}) as Record<string, unknown>) };
  const before = JSON.stringify(servers[MCP_SERVER_NAME] ?? null);
  if (entry) servers[MCP_SERVER_NAME] = entry;
  else delete servers[MCP_SERVER_NAME];
  if (JSON.stringify(servers[MCP_SERVER_NAME] ?? null) === before) return null;
  if (!entry && current === null) return null;
  return JSON.stringify({ ...d, mcpServers: servers }, null, 2) + "\n";
}

/** Jeton aléatoire (48 caractères hexadécimaux). */
export function newToken(random: (a: Uint8Array) => Uint8Array = (a) => globalThis.crypto.getRandomValues(a)): string {
  return Array.from(random(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
}

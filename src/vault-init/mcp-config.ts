import { normalizePath } from "obsidian";
import type EActesPlugin from "../main";
import type { AuthEndpoints } from "../auth/config";

/**
 * Serveurs MCP déclarés dans `.mcp.json` (racine du coffre), lu par Claude Code et donc par Claudian (qui lance
 * Claude Code dans le coffre). Les autres serveurs déclarés dans le fichier ne sont jamais touchés.
 *
 * - Serveur « e-actes » : https://mcp.e-actes.app/mcp (Légifrance, Judilibre) pour Claudian, SANS secret : Claude
 *   Code s'y connecte lui-même (/mcp dans Claudian → navigateur → consentement sur www.e-actes.app), client OAuth
 *   `eactes-assistant` (jetons bearer, mcp seulement ; PLAN-auth.md, T8). Réglage `assistantMcp`.
 * - Retrait de l'ancien serveur local du plugin (« e-actes-droit » : Légifrance / Judilibre via PISTE, supprimé) et
 *   de son cache.
 */

/** Nom du serveur dans .mcp.json (préfixe des outils côté assistant : mcp__e-actes__…). */
export const MCP_SERVER = "e-actes";

/** Client OAuth des assistants MCP sur le compte e-actes.app (dépôt e-actes.app, DESIGN.md §1). */
export const ASSISTANT_CLIENT_ID = "eactes-assistant";

/**
 * Entrée « e-actes » de .mcp.json pour un environnement (production ou pile locale). Claude Code exige une adresse
 * https pour `authServerMetadataUrl` : en local, il la découvre lui-même. (fonction pure, testée)
 */
export function assistantMcpEntry(ep: AuthEndpoints): Record<string, unknown> {
  const metadata = `${ep.issuer}/.well-known/oauth-authorization-server`;
  const oauth: Record<string, string> = { clientId: ASSISTANT_CLIENT_ID, scopes: "mcp:tools" };
  if (metadata.startsWith("https://")) oauth.authServerMetadataUrl = metadata;
  return { type: "http", url: ep.mcpEndpoint, oauth };
}

export const MCP_CONFIG_PATH = ".mcp.json";

/** Nom de l'ancien serveur MCP local du plugin (supprimé) dans .mcp.json. */
export const LEGACY_MCP_SERVER = "e-actes-droit";

/** Fichiers de l'ancien cache des réponses PISTE, dans le dossier du plugin. */
export const LEGACY_CACHE_FILES = ["piste-cache.sqlite", "piste-cache.sqlite-wal", "piste-cache.sqlite-shm", "piste-cache.json"];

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

/**
 * Pose (réglage `assistantMcp` activé) ou retire le serveur « e-actes » de .mcp.json. Un fichier illisible n'est
 * jamais écrasé ; jamais d'exception (journal).
 */
export async function applyAssistantMcp(plugin: EActesPlugin): Promise<void> {
  const a = plugin.app.vault.adapter;
  const on = plugin.settings.assistantMcp;
  try {
    const current = (await a.exists(MCP_CONFIG_PATH)) ? await a.read(MCP_CONFIG_PATH) : null;
    const next = mergeMcpConfig(current, MCP_SERVER, on ? assistantMcpEntry(plugin.account.endpoints) : null);
    if (next === null) return;
    await a.write(MCP_CONFIG_PATH, next);
    await plugin.log("info", "mcp", on ? `.mcp.json : serveur ${MCP_SERVER} déclaré (mcp.e-actes.app)` : `.mcp.json : serveur ${MCP_SERVER} retiré`);
  } catch (e) {
    await plugin.log("warn", "mcp", `.mcp.json non mis à jour (${(e as Error).message})`, e);
  }
}

/**
 * Nettoyage de l'ancien serveur MCP local : entrée « e-actes-droit » retirée de .mcp.json, cache PISTE supprimé du
 * dossier du plugin. Sans effet quand il n'y a plus rien à retirer ; jamais d'exception (journal).
 */
export async function removeLegacyMcp(plugin: EActesPlugin): Promise<void> {
  const a = plugin.app.vault.adapter;
  try {
    const current = (await a.exists(MCP_CONFIG_PATH)) ? await a.read(MCP_CONFIG_PATH) : null;
    const next = mergeMcpConfig(current, LEGACY_MCP_SERVER, null);
    if (next !== null) {
      await a.write(MCP_CONFIG_PATH, next);
      await plugin.log("info", "mcp", `.mcp.json : ancien serveur ${LEGACY_MCP_SERVER} retiré`);
    }
  } catch (e) {
    await plugin.log("warn", "mcp", `.mcp.json non nettoyé (${(e as Error).message})`, e);
  }
  const dir = plugin.manifest.dir ?? "";
  for (const name of LEGACY_CACHE_FILES) {
    const path = normalizePath(`${dir}/${name}`);
    try {
      if (await a.exists(path)) {
        await a.remove(path);
        await plugin.log("info", "mcp", `ancien cache PISTE supprimé : ${name}`);
      }
    } catch (e) {
      await plugin.log("warn", "mcp", `ancien cache PISTE non supprimé : ${name} (${(e as Error).message})`, e);
    }
  }
}

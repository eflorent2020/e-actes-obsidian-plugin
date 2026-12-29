import { App, normalizePath } from "obsidian";
import type { LcmSettings } from "../settings";
import type { AuthEndpoints } from "../auth/config";
import { ASSISTANT_CLIENT_ID, LEGACY_MCP_SERVERS, MCP_SERVER, PLAUD_SERVER, PLAUD_URL } from "./mcp-config";
import { dicteesFolder } from "./claude-permissions";

/**
 * Agent OpenCode de Copilot (modèle compatible OpenAI : Mistral…) : configuration de projet
 * `.opencode/opencode.json` du coffre (OpenCode 2, lancé par Copilot dans le coffre : `opencode acp`, dossier courant
 * = coffre). Équivalent, pour OpenCode, de .claude/settings.json (src/vault-init/claude-permissions.ts) :
 *
 * - **restriction au bac à sable** : règles `permissions` d'OpenCode 2 (`{ action, resource, effect }`, la dernière
 *   règle qui correspond l'emporte ; `*` traverse les `/`) : `read` et `edit` refusés dans les dossiers du coffre
 *   hors 15 Bac à sable et 60 Documentation, l'export agenda.ics et .obsidian ; exception pour Notes/ des dossiers ;
 * - **configuration initiale** : `edit` permis sur data.json du plugin et la fiche de l'avocat ;
 * - **enregistreur Plaud** (réglage `plaudMcp`, désactivé par défaut) : serveur `mcp.servers.plaud` ;
 * - **outils juridiques** : serveur `mcp.servers.alex` (mcp.alex-app.fr, client OAuth `alex-assistant`, sans secret) ;
 * - **modèles gratuits d'OpenCode refusés** : politique `provider.use` `opencode` `deny` (OpenCode Zen : modèles gratuits,
 *   conditions d'utilisation des données inconnues du cabinet) ; seuls les fournisseurs configurés dans Copilot
 *   (Mistral…) restent proposés. Copilot masque aussi ces modèles (variable OPENCODE_DISABLE_FREE_MODELS, src/copilot.ts).
 *
 * Les règles sont posées à la racine ET dans les agents `build` et `copilot-build` (agent par défaut de Copilot) : les
 * règles d'un agent passent après celles de la racine. Copilot donne à `copilot-build` une règle `edit * ask` dans sa
 * propre configuration : selon l'ordre de fusion (non documenté pour OPENCODE_CONFIG_CONTENT), une écriture refusée
 * ici peut devenir une écriture « à confirmer » ; la lecture refusée, elle, tient (Copilot ne pose aucune règle `read`).
 *
 * Fichier dans `.opencode/` (dossier caché, non indexé par Obsidian ; il l'emporte sur un opencode.json à la racine).
 * Les autres clés et règles du fichier (celles du cabinet) ne sont jamais touchées ; les règles du plugin sont
 * mémorisées dans l'état (`opencodeRules`) pour être retirées. Fonctions pures testées (test/opencode-config.test.ts).
 */

export const OPENCODE_CONFIG_PATH = ".opencode/opencode.json";
export const OPENCODE_SCHEMA = "https://opencode.ai/config.json";
/** Agents d'OpenCode qui reçoivent les règles : intégré, et celui de Copilot (OPENCODE_COPILOT_BUILD_AGENT_ID). */
export const OPENCODE_AGENTS = ["build", "copilot-build"];
/** Port fixe du retour de connexion OAuth (le site accepte http://localhost:<port>/callback). */
export const OPENCODE_CALLBACK_PORT = 19876;

/** Politiques d'OpenCode 2 posées par le plugin (toujours) : fournisseur gratuit « opencode » (OpenCode Zen) refusé. */
export const OPENCODE_POLICIES: OpencodeRule[] = [{ action: "provider.use", resource: "opencode", effect: "deny" }];

export interface OpencodeRule {
  action: string;
  resource: string;
  effect: "allow" | "ask" | "deny";
}

const top = (path: string) => normalizePath(path).split("/")[0];

/** Règles de la restriction au bac à sable, d'après l'arborescence fixe. (fonction pure, testée) */
export function opencodeSandboxRules(s: LcmSettings): OpencodeRule[] {
  const allowed = new Set([top(s.sandboxFolder), top(s.delaisFolder)]);
  const folders = [s.inboxFolder, s.casesFolder, top(s.sidebarDashboard), s.officeFolder, s.peopleFolder, s.courtsFolder, s.archivesFolder]
    .map(top)
    .filter((f, i, all) => f && !allowed.has(f) && all.indexOf(f) === i);
  const cases = top(s.casesFolder);
  const both = (resource: string, effect: OpencodeRule["effect"]): OpencodeRule[] => [
    { action: "read", resource, effect },
    { action: "edit", resource, effect },
  ];
  const rules: OpencodeRule[] = [];
  for (const f of folders) {
    rules.push(...both(`${f}/*`, "deny"));
    if (f === cases && s.claudianCaseNotes) rules.push(...both(`${f}/*/Notes`, "allow"), ...both(`${f}/*/Notes/*`, "allow"));
    // dictées de l'enregistreur Plaud (skill dictee-correspondance) : seul sous-dossier ouvert de « 00 A classer »
    if (f === top(s.inboxFolder) && s.plaudMcp) rules.push(...both(dicteesFolder(s), "allow"), ...both(`${dicteesFolder(s)}/*`, "allow"));
  }
  rules.push({ action: "read", resource: normalizePath(s.icsPath), effect: "deny" }, ...both(".obsidian/*", "deny"));
  // sans demande de permission dans ce qui est permis : écrire dans le bac à sable et la documentation, chercher
  // sur le web, outils juridiques (Copilot, en mode Safe, demande sinon avant chaque écriture)
  for (const d of [top(s.sandboxFolder), top(s.delaisFolder)]) rules.push({ action: "edit", resource: `${d}/*`, effect: "allow" });
  rules.push({ action: "websearch", resource: "*", effect: "allow" }, { action: "alex_*", resource: "*", effect: "allow" });
  return rules;
}

/** Règles de la configuration initiale : data.json du plugin et fiches des avocats modifiables. (fonction pure, testée) */
export function opencodeOnboardingRules(pluginDir: string, peopleFolder: string): OpencodeRule[] {
  const data = normalizePath(`${pluginDir}/data.json`);
  const avocats = normalizePath(`${peopleFolder}/Avocats`);
  return [
    { action: "read", resource: data, effect: "allow" },
    { action: "edit", resource: data, effect: "allow" },
    { action: "edit", resource: `${avocats}/*`, effect: "allow" },
  ];
}

/** Serveur « plaud » pour OpenCode (enregistreur Plaud ; OAuth découvert par OpenCode). (fonction pure, testée) */
export const opencodePlaudEntry = (): Record<string, unknown> => ({ type: "remote", url: PLAUD_URL });

/** Serveur « Alex » pour OpenCode (mcp.servers.alex). (fonction pure, testée) */
export function opencodeMcpEntry(ep: AuthEndpoints): Record<string, unknown> {
  const metadata = `${ep.issuer}/.well-known/oauth-authorization-server`;
  const oauth: Record<string, unknown> = {
    client_id: ASSISTANT_CLIENT_ID,
    scope: "mcp:tools",
    callback_port: OPENCODE_CALLBACK_PORT,
    redirect_uri: `http://localhost:${OPENCODE_CALLBACK_PORT}/callback`,
  };
  if (metadata.startsWith("https://")) oauth.auth_server_metadata_url = metadata;
  return { type: "remote", url: ep.mcpEndpoint, oauth };
}

const key = (r: unknown) => JSON.stringify(r);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Liste de règles : celles du plugin d'avant (`remove`) retirées, `add` ajoutées à la fin (dernières : l'emportent). */
function mergeRules(current: unknown, add: OpencodeRule[], remove: Set<string>): unknown[] {
  const kept = (Array.isArray(current) ? current : []).filter((r) => !remove.has(key(r)));
  return [...kept, ...add];
}

/**
 * Nouveau contenu de .opencode/opencode.json : règles du plugin (`rules`) posées à la racine et dans chaque agent de
 * OPENCODE_AGENTS, celles d'avant (`previous`, JSON) retirées ; serveur « Alex » posé (`mcp`) ou retiré (null) ; tout
 * le reste conservé. null si rien ne change (ou rien à écrire sans fichier). Lève une erreur si le fichier existant
 * n'est pas un objet JSON (il n'est pas écrasé). (fonction pure, testée)
 */
export function mergeOpencodeConfig(
  current: string | null,
  rules: OpencodeRule[],
  previous: string[],
  mcp: Record<string, unknown> | null,
  plaud: Record<string, unknown> | null = null
): string | null {
  const d: Record<string, unknown> = current?.trim() ? JSON.parse(current) : {};
  if (!isObj(d)) throw new Error(`${OPENCODE_CONFIG_PATH} n'est pas un objet JSON`);
  const before = JSON.stringify(d);
  const remove = new Set(previous);
  const next: Record<string, unknown> = { $schema: OPENCODE_SCHEMA, ...d };

  const policies = mergeRules(d.policies, OPENCODE_POLICIES, new Set([...remove, ...OPENCODE_POLICIES.map(key)]));
  next.policies = policies;

  const permissions = mergeRules(d.permissions, rules, remove);
  if (permissions.length) next.permissions = permissions;
  else delete next.permissions;

  const agents: Record<string, unknown> = isObj(d.agents) ? { ...d.agents } : {};
  for (const id of OPENCODE_AGENTS) {
    const agent: Record<string, unknown> = isObj(agents[id]) ? { ...(agents[id] as Record<string, unknown>) } : {};
    const list = mergeRules(agent.permissions, rules, remove);
    if (list.length) agent.permissions = list;
    else delete agent.permissions;
    if (Object.keys(agent).length) agents[id] = agent;
    else delete agents[id];
  }
  if (Object.keys(agents).length) next.agents = agents;
  else delete next.agents;

  const mcpObj: Record<string, unknown> = isObj(d.mcp) ? { ...d.mcp } : {};
  const servers: Record<string, unknown> = isObj(mcpObj.servers) ? { ...(mcpObj.servers as Record<string, unknown>) } : {};
  if (mcp) servers[MCP_SERVER] = mcp;
  else delete servers[MCP_SERVER];
  if (plaud) servers[PLAUD_SERVER] = plaud;
  else delete servers[PLAUD_SERVER];
  for (const old of LEGACY_MCP_SERVERS) delete servers[old]; // « e-actes » : ancien nom, serveur qui ne répond plus
  if (Object.keys(servers).length) mcpObj.servers = servers;
  else delete mcpObj.servers;
  if (Object.keys(mcpObj).length) next.mcp = mcpObj;
  else delete next.mcp;

  if (current === null && Object.keys(next).length === 1) return null; // seulement $schema : rien à créer
  if (JSON.stringify(next) === before) return null;
  return JSON.stringify(next, null, 2) + "\n";
}

/**
 * Pose ou retire les règles et le serveur du plugin ; renvoie les règles posées (JSON, à mémoriser dans l'état).
 * `restricted` : restriction effective ; `onboarding` : règles de la configuration initiale à poser.
 */
export async function ensureOpencodeConfig(
  app: App,
  s: LcmSettings,
  previous: string[],
  opts: { restricted: boolean; onboarding: boolean; pluginDir: string; mcp: Record<string, unknown> | null; plaud?: Record<string, unknown> | null }
): Promise<{ rules: string[]; changed: boolean }> {
  const rules = [...(opts.restricted ? opencodeSandboxRules(s) : []), ...(opts.onboarding ? opencodeOnboardingRules(opts.pluginDir, s.peopleFolder) : [])];
  const a = app.vault.adapter;
  const current = (await a.exists(OPENCODE_CONFIG_PATH)) ? await a.read(OPENCODE_CONFIG_PATH) : null;
  const next = mergeOpencodeConfig(current, rules, previous, opts.mcp, opts.plaud ?? null);
  if (next !== null) {
    if (!(await a.exists(".opencode"))) await a.mkdir(".opencode");
    await a.write(OPENCODE_CONFIG_PATH, next);
  }
  return { rules: rules.map(key), changed: next !== null };
}

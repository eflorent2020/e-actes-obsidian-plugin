import { App, normalizePath } from "obsidian";
import relaisClaude from "relais:claude";
import relaisOpencode from "relais:opencode";
import { CLAUDE_SETTINGS_PATH } from "./claude-permissions";

/**
 * Relais BODACC du bac à sable (src/anonymisation/relais-bodacc.ts), réglage « Recherches BODACC depuis le bac à
 * sable » (`relaisBodacc`, désactivé par défaut ; effectif avec la restriction au bac à sable et les outils
 * juridiques). Le plugin écrit :
 * - le hook de Claude Code `<plugin>/relais-bodacc.cjs`, déclaré dans `.claude/settings.json` (PreToolUse et
 *   PostToolUse des outils `^mcp__alex__bodacc_.*$`), exécuté par le programme OpenCode en mode Bun
 *   (`BUN_BE_BUN=1`) : Obsidian n'exécute pas de script (fusible RunAsNode d'Electron désactivé, vérifié avec
 *   Obsidian 1.16), Claude Code non plus, et Node n'est pas forcément installé. Sans OpenCode : hooks non posés ;
 * - le plugin d'OpenCode `.opencode/plugins/alex-bodacc.js` ;
 * - les clés de carte des copies `<plugin>/relais-bodacc.json` (anonymisation/index.ts, syncRelais).
 * Désactivé : tout est retiré (les entrées du relais seulement : hooks et règles du cabinet conservés).
 */

export const HOOK_FILE = "relais-bodacc.cjs";
export const OPENCODE_PLUGIN_PATH = ".opencode/plugins/alex-bodacc.js";
export const KEYS_FILE = "relais-bodacc.json";
export const CALLS_FILE = "relais-bodacc.appels.json";
/** Outils relayés pour Claude Code. */
export const HOOK_MATCHER = "^mcp__alex__bodacc_.*$";
/** Texte remplacé dans le plugin d'OpenCode par le dossier du plugin alex-app.fr (src/relais/opencode-plugin.ts). */
export const PLUGIN_DIR_PLACEHOLDER = "%%ALEX_PLUGIN_DIR%%";

/**
 * Commande du hook : `BUN_BE_BUN=1 "<opencode>" "$CLAUDE_PROJECT_DIR/<plugin>/relais-bodacc.cjs" pre "<plugin>"`
 * (programme OpenCode en mode Bun ; shell de Claude Code ; chemins Windows écrits avec des « / »). (fonction pure,
 * testée)
 */
export function hookCommand(runtime: string, pluginDir: string, mode: "pre" | "post"): string {
  const exe = runtime.replace(/\\/g, "/");
  return `BUN_BE_BUN=1 "${exe}" "$CLAUDE_PROJECT_DIR/${pluginDir}/${HOOK_FILE}" ${mode} "${pluginDir}"`;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isOurs = (h: unknown) => isObj(h) && typeof h.command === "string" && h.command.includes(HOOK_FILE);

/**
 * Hooks du relais posés (`command` : commande de chaque mode) ou retirés (null) dans .claude/settings.json ; les
 * autres hooks sont conservés. `onFailure: "block"` : un hook qui ne démarre pas bloque l'appel. Null si rien ne
 * change. (fonction pure, testée)
 */
export function mergeClaudeHooks(current: string | null, command: ((mode: "pre" | "post") => string) | null): string | null {
  const d = current?.trim() ? JSON.parse(current) : {};
  if (!isObj(d)) throw new Error(`${CLAUDE_SETTINGS_PATH} n'est pas un objet JSON`);
  const hooks: Record<string, unknown> = isObj(d.hooks) ? { ...d.hooks } : {};
  for (const [event, mode] of [["PreToolUse", "pre"], ["PostToolUse", "post"]] as const) {
    const kept = (Array.isArray(hooks[event]) ? (hooks[event] as unknown[]) : [])
      .map((m) => (isObj(m) && Array.isArray(m.hooks) ? { ...m, hooks: m.hooks.filter((h) => !isOurs(h)) } : m))
      .filter((m) => !isObj(m) || !Array.isArray(m.hooks) || m.hooks.length > 0);
    if (command) kept.push({ matcher: HOOK_MATCHER, hooks: [{ type: "command", command: command(mode), timeout: 60, onFailure: "block" }] });
    if (kept.length) hooks[event] = kept;
    else delete hooks[event];
  }
  const next: Record<string, unknown> = { ...d, hooks };
  if (!Object.keys(hooks).length) delete next.hooks;
  const out = JSON.stringify(next, null, 2) + "\n";
  if (current === null && !next.hooks) return null;
  return current !== null && JSON.stringify(JSON.parse(current)) === JSON.stringify(next) ? null : out;
}

/** Plugin d'OpenCode écrit dans le coffre : dossier du plugin alex-app.fr renseigné. (fonction pure, testée) */
export const opencodePluginText = (pluginDir: string): string => relaisOpencode.split(PLUGIN_DIR_PLACEHOLDER).join(pluginDir);

async function writeIfChanged(app: App, path: string, text: string): Promise<boolean> {
  const a = app.vault.adapter;
  if ((await a.exists(path)) && (await a.read(path)) === text) return false;
  const dir = path.slice(0, path.lastIndexOf("/"));
  if (dir && !(await a.exists(dir))) await a.mkdir(dir);
  await a.write(path, text);
  return true;
}

async function removeIfExists(app: App, path: string): Promise<boolean> {
  const a = app.vault.adapter;
  if (!(await a.exists(path))) return false;
  await a.remove(path);
  return true;
}

/**
 * Fichiers et hooks du relais posés (`on`) ou retirés ; `runtime` : programme OpenCode qui exécute le hook de Claude
 * Code (null : hooks non posés, le plugin d'OpenCode l'est quand même). Renvoie vrai si quelque chose a changé.
 */
export async function ensureRelais(app: App, pluginDir: string, runtime: string | null, on: boolean): Promise<boolean> {
  const dir = normalizePath(pluginDir);
  const files = await relaisFiles(app, dir, on);
  const hooks = await relaisHooks(app, on && runtime ? (m) => hookCommand(runtime, dir, m) : null);
  return files || hooks;
}

/** Script du hook et plugin d'OpenCode écrits (`on`), ou retirés avec les clés et les appels en cours. */
async function relaisFiles(app: App, dir: string, on: boolean): Promise<boolean> {
  const managed: [string, string][] = [
    [`${dir}/${HOOK_FILE}`, relaisClaude],
    [OPENCODE_PLUGIN_PATH, opencodePluginText(dir)],
  ];
  const done = on
    ? await Promise.all(managed.map(([path, text]) => writeIfChanged(app, path, text)))
    : await Promise.all([...managed.map(([path]) => path), `${dir}/${KEYS_FILE}`, `${dir}/${CALLS_FILE}`].map((path) => removeIfExists(app, path)));
  return done.some(Boolean);
}

/** Hooks du relais dans .claude/settings.json (mergeClaudeHooks). */
async function relaisHooks(app: App, command: ((mode: "pre" | "post") => string) | null): Promise<boolean> {
  const a = app.vault.adapter;
  const current = (await a.exists(CLAUDE_SETTINGS_PATH)) ? await a.read(CLAUDE_SETTINGS_PATH) : null;
  const next = mergeClaudeHooks(current, command);
  if (next === null) return false;
  if (!(await a.exists(".claude"))) await a.mkdir(".claude");
  await a.write(CLAUDE_SETTINGS_PATH, next);
  return true;
}

/** Clés du relais écrites (copie → clé de carte, base64) ; fichier retiré s'il n'y a aucune copie. */
export async function writeRelaisKeys(app: App, pluginDir: string, copies: Record<string, string>): Promise<void> {
  const path = `${normalizePath(pluginDir)}/${KEYS_FILE}`;
  if (!Object.keys(copies).length) {
    await removeIfExists(app, path);
    return;
  }
  await writeIfChanged(app, path, JSON.stringify({ version: 1, copies }, null, 2));
}

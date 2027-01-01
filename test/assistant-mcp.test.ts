import { test } from "node:test";
import * as assert from "node:assert/strict";
import { authorizeUrlFrom, claudeCliCandidates, declaredScope, declaredUrl, loginCommand, parseClaudeAuth, parseMcpStatus } from "../src/assistant-mcp";
import { copilotConfig, withAgentSettings } from "../src/copilot";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isWindowsScript, windowsScriptCommand } from "../src/core/process";

// Outils juridiques de l'assistant : sorties réelles de `claude mcp get alex` (Claude Code 2.1), chemins du programme.

const get = (status: string, scope = "Local config (private to you in this project)") =>
  `alex:\n  Scope: ${scope}\n  Status: ${status}\n  Type: http\n  URL: https://mcp.alex-app.fr/mcp\n  OAuth: client_id configured\n`;

test("parseMcpStatus : états de Claude Code", () => {
  assert.equal(parseMcpStatus(get("✓ Connected"), 0), "connected");
  assert.equal(parseMcpStatus(get("! Needs authentication"), 0), "needs_auth");
  assert.equal(parseMcpStatus(get("⏸ Pending approval (run `claude` to approve)", "Project config (shared via .mcp.json)"), 0), "pending");
  assert.equal(parseMcpStatus(get("✗ Failed to connect"), 0), "failed");
  assert.equal(parseMcpStatus('No MCP server named "alex". Configured servers: claude.ai Plaud', 1), "absent");
  assert.equal(parseMcpStatus("autre chose", 1), "unknown");
});

test("declaredUrl / declaredScope : déclaration existante", () => {
  assert.equal(declaredUrl(get("✓ Connected")), "https://mcp.alex-app.fr/mcp");
  assert.equal(declaredScope(get("✓ Connected")), "Local config (private to you in this project)");
  assert.equal(declaredUrl("No MCP server"), null);
});

test("copilotConfig : agent choisi et chemins de Claude Code lus dans data.json de Copilot", () => {
  const data = { agentMode: { activeBackend: "claude", claudeCli: { path: " /opt/claude " }, deviceProfiles: { a: { claudeCliPath: "C:\\npm\\claude.cmd" }, b: { claudeCliPath: "/opt/claude" }, c: {} } } };
  assert.deepEqual(copilotConfig(data), { backend: "claude", claudePaths: ["/opt/claude", "C:\\npm\\claude.cmd"], opencodePaths: [], opencodeModels: [], modes: { claude: "", opencode: "" }, plusSharing: [] });
  const none = { claudePaths: [], opencodePaths: [], opencodeModels: [], modes: { claude: "", opencode: "" }, plusSharing: [] };
  assert.deepEqual(copilotConfig(null), { backend: "", ...none });
  assert.deepEqual(copilotConfig({ agentMode: { activeBackend: 3 } }), { backend: "", ...none });
  const oc = {
    agentMode: { activeBackend: "opencode", backends: { opencode: { binaryPath: "/home/u/.copilot/opencode/2.2.7/bin/opencode" } }, deviceProfiles: { a: { opencode: { binaryPath: "/x/opencode" } } } },
    providers: { "mistral-1": { displayName: "Mistral" }, ovh: { displayName: "OVH AI" } },
    configuredModels: [
      { configuredModelId: "m1", providerId: "mistral-1", info: { id: "mistral-large-latest", displayName: "Mistral Large 4" } },
      { configuredModelId: "m2", providerId: "ovh", info: { id: "llama" } },
      { configuredModelId: "m3", providerId: "mistral-1", info: { id: "codestral" } },
    ],
    backends: { opencode: { enabledModels: ["m1", "m2", "absent"] } },
  };
  assert.deepEqual(copilotConfig(oc), {
    backend: "opencode",
    claudePaths: [],
    opencodePaths: ["/home/u/.copilot/opencode/2.2.7/bin/opencode", "/x/opencode"],
    opencodeModels: ["Mistral · Mistral Large 4", "OVH AI · llama"],
    modes: { claude: "", opencode: "" },
    plusSharing: [],
  });
});

test("withAgentSettings : agent, mode Auto, modèles gratuits d'OpenCode masqués ; le reste intact, jamais bypass", () => {
  const data = { userId: "u", agentMode: { activeBackend: "claude", backends: { claude: { defaultMode: "default", autoModePermission: "acceptEdits", enableThinking: true }, opencode: { binaryPath: "/x", envOverrides: { HTTPS_PROXY: "p" } } } } };
  const next = withAgentSettings(data, { auto: true })! as typeof data & { agentMode: { backends: Record<string, Record<string, unknown>> } };
  assert.equal(next.userId, "u");
  assert.equal(next.agentMode.activeBackend, "claude");
  assert.deepEqual(next.agentMode.backends.claude, { defaultMode: "auto", autoModePermission: "acceptEdits", enableThinking: true });
  assert.deepEqual(next.agentMode.backends.opencode, { binaryPath: "/x", envOverrides: { HTTPS_PROXY: "p" }, defaultMode: "auto" });
  assert.equal(withAgentSettings(next, { auto: true }), null, "déjà en Auto : rien");
  assert.equal(copilotConfig(next).modes.claude, "auto");
  const oc = withAgentSettings(next, { backend: "opencode", noFreeModels: true })! as typeof next;
  assert.equal(oc.agentMode.activeBackend, "opencode");
  assert.deepEqual(oc.agentMode.backends.opencode.envOverrides, { HTTPS_PROXY: "p", OPENCODE_DISABLE_FREE_MODELS: "1" });
  assert.equal(withAgentSettings(oc, { backend: "opencode", noFreeModels: true }), null);
  assert.equal((withAgentSettings(oc, { backend: "claude" }) as typeof oc).agentMode.activeBackend, "claude");
});

test("coffre de départ : réglages de Copilot = agent OpenCode, mode Auto, modèles gratuits masqués, sans secret", () => {
  const vault = JSON.parse(readFileSync(join(process.cwd(), "starter-vault.json"), "utf8")) as { plugins: { id: string; tag: string; data?: Record<string, unknown> }[] };
  const copilot = vault.plugins.find((p) => p.id === "copilot")!;
  assert.ok(copilot.data);
  assert.equal(withAgentSettings(copilot.data!, { backend: "opencode", auto: true, noFreeModels: true }), null, "déjà réglé");
  assert.equal(copilotConfig(copilot.data).backend, "opencode");
  assert.equal(copilot.data!.settingsVersion, 17, "CURRENT_SETTINGS_VERSION de Copilot 4.2.1 (comme 4.2.0) : à revoir en montant le tag");
  assert.doesNotMatch(JSON.stringify(copilot.data), /key|token|secret|password/i);
});

test("claudeCliCandidates : chemins de Copilot d'abord, puis PATH et emplacements habituels", () => {
  const win = claudeCliCandidates(["C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd"], "win32", { Path: "C:\\bin;C:\\tools", APPDATA: "C:\\Users\\a\\AppData\\Roaming" }, "C:\\Users\\a");
  assert.equal(win[0], "C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd");
  assert.ok(win.includes("C:\\bin\\claude.exe") && win.includes("C:\\tools\\claude.cmd"));
  assert.ok(win.includes("C:\\Users\\a\\AppData\\Local\\Claude\\claude.exe"), "installation Windows de Claude");
  assert.equal(win.filter((p) => p.endsWith("npm\\claude.cmd")).length, 1, "sans doublon");
  const linux = claudeCliCandidates([" /opt/claude/bin/claude "], "linux", { PATH: "/usr/bin:/bin" }, "/home/u");
  assert.deepEqual(linux.slice(0, 3), ["/opt/claude/bin/claude", "/usr/bin/claude", "/bin/claude"]);
  assert.ok(linux.includes("/home/u/.local/bin/claude"));
  assert.ok(claudeCliCandidates([], "darwin", {}, "/Users/u").includes("/opt/homebrew/bin/claude"));
});

test("parseClaudeAuth : sortie de `claude auth status --json`", () => {
  assert.equal(parseClaudeAuth('{"loggedIn":true,"authMethod":"claude.ai"}\n'), true);
  assert.equal(parseClaudeAuth('{"loggedIn":false}'), false);
  assert.equal(parseClaudeAuth("error: unknown command 'auth'"), null);
  assert.equal(parseClaudeAuth("{}"), null);
});

test("windowsScriptCommand : script .cmd lancé par cmd.exe, arguments cités, caractères dangereux refusés", () => {
  assert.equal(isWindowsScript("C:\\npm\\claude.cmd"), true);
  assert.equal(isWindowsScript("C:\\bin\\claude.exe"), false);
  const json = JSON.stringify({ type: "http", url: "https://mcp.alex-app.fr/mcp" });
  assert.equal(
    windowsScriptCommand("C:\\npm\\claude.cmd", ["mcp", "add-json", json]),
    '"C:\\npm\\claude.cmd" "mcp" "add-json" "{\\"type\\":\\"http\\",\\"url\\":\\"https://mcp.alex-app.fr/mcp\\"}"'
  );
  assert.throws(() => windowsScriptCommand("claude.cmd", ["a & del x"]), /cmd\.exe/);
  assert.throws(() => windowsScriptCommand("claude.cmd", ["%PATH%"]), /cmd\.exe/);
});

test("loginCommand : pseudo-terminal sur Linux / macOS, fenêtre de console sur Windows", () => {
  assert.deepEqual(loginCommand("linux", "/usr/bin/claude"), { cmd: "script", args: ["-qfec", "'/usr/bin/claude' mcp login --no-browser alex", "/dev/null"], readsUrl: true });
  assert.deepEqual(loginCommand("darwin", "/opt/homebrew/bin/claude"), { cmd: "/usr/bin/script", args: ["-q", "/dev/null", "/opt/homebrew/bin/claude", "mcp", "login", "--no-browser", "alex"], readsUrl: true });
  const win = loginCommand("win32", "C:\\Users\\a b\\AppData\\Roaming\\npm\\claude.cmd");
  assert.equal(win.cmd, "cmd.exe");
  assert.deepEqual(win.args.slice(0, 5), ["/d", "/c", "start", "Assistant - connexion alex", "/wait"]);
  assert.equal(win.readsUrl, false, "Claude Code ouvre lui-même le navigateur dans la console");
  assert.throws(() => loginCommand("linux", "/home/o'brien/claude"), /apostrophe/);
});

test("authorizeUrlFrom : adresse lue dans la sortie réelle (couleurs, lien OSC 8)", () => {
  const url = "https://www.alex-app.fr/autoriser?response_type=code&client_id=alex-assistant&redirect_uri=http%3A%2F%2Flocalhost%3A3118%2Fcallback&scope=mcp%3Atools";
  const out = `Starting authentication for "alex"…\r\nVisit this URL to authorize:\r\n  \x1b]8;;${url}\x1b\\\x1b[94m${url}\x1b[39m\x1b]8;;\x1b\\\r\n\r\nWaiting for authorization…`;
  assert.equal(authorizeUrlFrom(out), url);
  assert.equal(authorizeUrlFrom("Starting authentication…"), null, "pas encore d'adresse");
  assert.equal(authorizeUrlFrom("see https://evil.test first"), null, "seulement après « Visit this URL »");
});

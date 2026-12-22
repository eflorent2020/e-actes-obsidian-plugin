import { test } from "node:test";
import * as assert from "node:assert/strict";
import { authorizeUrlFrom, claudeCliCandidates, declaredScope, declaredUrl, loginCommand, parseMcpStatus } from "../src/claudian-mcp";
import { isWindowsScript, windowsScriptCommand } from "../src/core/process";

// Outils juridiques de Claudian : sorties réelles de `claude mcp get e-actes` (Claude Code 2.1), chemins du programme.

const get = (status: string, scope = "Local config (private to you in this project)") =>
  `e-actes:\n  Scope: ${scope}\n  Status: ${status}\n  Type: http\n  URL: https://mcp.e-actes.app/mcp\n  OAuth: client_id configured\n`;

test("parseMcpStatus : états de Claude Code", () => {
  assert.equal(parseMcpStatus(get("✓ Connected"), 0), "connected");
  assert.equal(parseMcpStatus(get("! Needs authentication"), 0), "needs_auth");
  assert.equal(parseMcpStatus(get("⏸ Pending approval (run `claude` to approve)", "Project config (shared via .mcp.json)"), 0), "pending");
  assert.equal(parseMcpStatus(get("✗ Failed to connect"), 0), "failed");
  assert.equal(parseMcpStatus('No MCP server named "e-actes". Configured servers: claude.ai Plaud', 1), "absent");
  assert.equal(parseMcpStatus("autre chose", 1), "unknown");
});

test("declaredUrl / declaredScope : déclaration existante", () => {
  assert.equal(declaredUrl(get("✓ Connected")), "https://mcp.e-actes.app/mcp");
  assert.equal(declaredScope(get("✓ Connected")), "Local config (private to you in this project)");
  assert.equal(declaredUrl("No MCP server"), null);
});

test("claudeCliCandidates : réglage de Claudian d'abord, puis PATH et emplacements habituels", () => {
  const settings = { providerConfigs: { claude: { cliPath: "", cliPathsByHost: { "device-x": "C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd" } } } };
  const win = claudeCliCandidates(settings, "win32", { Path: "C:\\bin;C:\\tools", APPDATA: "C:\\Users\\a\\AppData\\Roaming" }, "C:\\Users\\a");
  assert.equal(win[0], "C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd");
  assert.ok(win.includes("C:\\bin\\claude.exe") && win.includes("C:\\tools\\claude.cmd"));
  assert.equal(win.filter((p) => p.endsWith("npm\\claude.cmd")).length, 1, "sans doublon");
  const linux = claudeCliCandidates({ providerConfigs: { claude: { cliPath: " /opt/claude/bin/claude " } } }, "linux", { PATH: "/usr/bin:/bin" }, "/home/u");
  assert.deepEqual(linux.slice(0, 3), ["/opt/claude/bin/claude", "/usr/bin/claude", "/bin/claude"]);
  assert.ok(linux.includes("/home/u/.local/bin/claude"));
  assert.ok(claudeCliCandidates(null, "darwin", {}, "/Users/u").includes("/opt/homebrew/bin/claude"));
});

test("windowsScriptCommand : script .cmd lancé par cmd.exe, arguments cités, caractères dangereux refusés", () => {
  assert.equal(isWindowsScript("C:\\npm\\claude.cmd"), true);
  assert.equal(isWindowsScript("C:\\bin\\claude.exe"), false);
  const json = JSON.stringify({ type: "http", url: "https://mcp.e-actes.app/mcp" });
  assert.equal(
    windowsScriptCommand("C:\\npm\\claude.cmd", ["mcp", "add-json", json]),
    '"C:\\npm\\claude.cmd" "mcp" "add-json" "{\\"type\\":\\"http\\",\\"url\\":\\"https://mcp.e-actes.app/mcp\\"}"'
  );
  assert.throws(() => windowsScriptCommand("claude.cmd", ["a & del x"]), /cmd\.exe/);
  assert.throws(() => windowsScriptCommand("claude.cmd", ["%PATH%"]), /cmd\.exe/);
});

test("loginCommand : pseudo-terminal sur Linux / macOS, fenêtre de console sur Windows", () => {
  assert.deepEqual(loginCommand("linux", "/usr/bin/claude"), { cmd: "script", args: ["-qfec", "'/usr/bin/claude' mcp login --no-browser e-actes", "/dev/null"], readsUrl: true });
  assert.deepEqual(loginCommand("darwin", "/opt/homebrew/bin/claude"), { cmd: "/usr/bin/script", args: ["-q", "/dev/null", "/opt/homebrew/bin/claude", "mcp", "login", "--no-browser", "e-actes"], readsUrl: true });
  const win = loginCommand("win32", "C:\\Users\\a b\\AppData\\Roaming\\npm\\claude.cmd");
  assert.equal(win.cmd, "cmd.exe");
  assert.deepEqual(win.args.slice(0, 5), ["/d", "/c", "start", "Claudian - connexion e-actes", "/wait"]);
  assert.equal(win.readsUrl, false, "Claude Code ouvre lui-même le navigateur dans la console");
  assert.throws(() => loginCommand("linux", "/home/o'brien/claude"), /apostrophe/);
});

test("authorizeUrlFrom : adresse lue dans la sortie réelle (couleurs, lien OSC 8)", () => {
  const url = "https://www.e-actes.app/autoriser?response_type=code&client_id=eactes-assistant&redirect_uri=http%3A%2F%2Flocalhost%3A3118%2Fcallback&scope=mcp%3Atools";
  const out = `Starting authentication for "e-actes"…\r\nVisit this URL to authorize:\r\n  \x1b]8;;${url}\x1b\\\x1b[94m${url}\x1b[39m\x1b]8;;\x1b\\\r\n\r\nWaiting for authorization…`;
  assert.equal(authorizeUrlFrom(out), url);
  assert.equal(authorizeUrlFrom("Starting authentication…"), null, "pas encore d'adresse");
  assert.equal(authorizeUrlFrom("see https://evil.test first"), null, "seulement après « Visit this URL »");
});

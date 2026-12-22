import { test } from "node:test";
import * as assert from "node:assert/strict";
import { claudeCliCandidates, declaredScope, declaredUrl, parseMcpStatus } from "../src/claudian-mcp";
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

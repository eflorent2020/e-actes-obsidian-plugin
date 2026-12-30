import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "../src/settings";
import { OPENCODE_CALLBACK_PORT, mergeOpencodeConfig, opencodeMcpEntry, opencodePlaudEntry, opencodeSandboxRules } from "../src/vault-init/opencode-config";
import { PLAUD_URL, plaudClaudeEntry } from "../src/vault-init/mcp-config";
import { loginCommand } from "../src/assistant-mcp";
import { opencodeAuthError, opencodePending, opencodeCliCandidates, parseOpencodeMcpList } from "../src/opencode-mcp";
import { terminalCommand } from "../src/assistant-mcp";

// Agent OpenCode de Copilot (modèle compatible OpenAI : Mistral…) : protections et outils juridiques dans
// .opencode/opencode.json (format OpenCode 2).

const ep = { issuer: "https://api.alex-app.fr", mcpEndpoint: "https://mcp.alex-app.fr/mcp", consentPage: "https://www.alex-app.fr/autoriser" } as never;

test("opencodeSandboxRules : lecture et écriture refusées hors bac à sable et documentation, Notes des dossiers rouvertes", () => {
  const rules = opencodeSandboxRules(DEFAULT_SETTINGS);
  const res = (action: string, effect: string) => rules.filter((r) => r.action === action && r.effect === effect).map((r) => r.resource);
  assert.ok(res("read", "deny").includes("10 Dossiers/*"));
  assert.ok(res("edit", "deny").includes("10 Dossiers/*"));
  assert.ok(res("read", "deny").includes(".obsidian/*") && res("edit", "deny").includes(".obsidian/*"));
  assert.ok(!rules.some((r) => r.effect === "deny" && /^15 Bac|^60 Documentation/.test(r.resource)), "bac à sable et documentation jamais refusés");
  assert.ok(res("read", "allow").includes("10 Dossiers/*/Notes/*"));
  const deny = rules.findIndex((r) => r.resource === "10 Dossiers/*" && r.action === "edit");
  const allow = rules.findIndex((r) => r.resource === "10 Dossiers/*/Notes/*" && r.action === "edit");
  assert.ok(allow > deny, "la dernière règle l'emporte : l'exception après le refus");
  assert.ok(!opencodeSandboxRules({ ...DEFAULT_SETTINGS, claudianCaseNotes: false }).some((r) => r.effect === "allow" && r.resource.includes("Notes")));
  assert.ok(rules.every((r) => !r.resource.startsWith("./")), "chemins relatifs au coffre, sans ./");
  assert.ok(res("edit", "allow").includes("15 Bac à sable/*") && res("edit", "allow").includes("60 Documentation/*"), "écriture sans demande dans le permis");
  assert.ok(res("websearch", "allow").length && res("alex_*", "allow").length);
});

test("opencodeMcpEntry : serveur distant, client alex-assistant, retour sur /callback (exigé par le site)", () => {
  const e = opencodeMcpEntry(ep) as { type: string; url: string; oauth: Record<string, unknown> };
  assert.equal(e.type, "remote");
  assert.equal(e.url, "https://mcp.alex-app.fr/mcp");
  assert.equal(e.oauth.client_id, "alex-assistant");
  assert.equal(e.oauth.redirect_uri, `http://localhost:${OPENCODE_CALLBACK_PORT}/callback`);
  assert.match(String(e.oauth.redirect_uri), /^http:\/\/(127\.0\.0\.1|\[::1\]|localhost):[0-9]{1,5}\/callback$/, "motif accepté par /autoriser");
  assert.equal(e.oauth.auth_server_metadata_url, "https://api.alex-app.fr/.well-known/oauth-authorization-server");
  assert.ok(!("client_secret" in e.oauth));
});

test("mergeOpencodeConfig : règles posées à la racine et dans les agents, réglages du cabinet conservés, puis retirées", () => {
  const rules = opencodeSandboxRules(DEFAULT_SETTINGS);
  const mine = JSON.stringify({ model: "mistral/mistral-large", permissions: [{ action: "shell", resource: "rm *", effect: "deny" }], agents: { build: { model: "x" } }, mcp: { servers: { autre: { type: "remote", url: "https://x" } } } });
  const on = JSON.parse(mergeOpencodeConfig(mine, rules, [], opencodeMcpEntry(ep))!);
  assert.equal(on.$schema, "https://opencode.ai/config.json");
  assert.equal(on.model, "mistral/mistral-large");
  assert.deepEqual(on.permissions[0], { action: "shell", resource: "rm *", effect: "deny" }, "règle du cabinet d'abord");
  assert.deepEqual(on.permissions.slice(1), rules);
  assert.equal(on.agents.build.model, "x");
  assert.deepEqual(on.agents.build.permissions, rules);
  assert.deepEqual(on.agents["copilot-build"].permissions, rules);
  assert.ok(on.mcp.servers.autre && on.mcp.servers.alex);
  const text = JSON.stringify(on, null, 2) + "\n";
  assert.equal(mergeOpencodeConfig(text, rules, rules.map((r) => JSON.stringify(r)), opencodeMcpEntry(ep)), null, "déjà en place : rien");
  const off = JSON.parse(mergeOpencodeConfig(text, [], rules.map((r) => JSON.stringify(r)), null)!);
  assert.deepEqual(off.permissions, [{ action: "shell", resource: "rm *", effect: "deny" }]);
  assert.deepEqual(off.agents, { build: { model: "x" } }, "agent de Copilot vide : retiré");
  assert.deepEqual(off.mcp, { servers: { autre: { type: "remote", url: "https://x" } } });
});

test("mergeOpencodeConfig : sans fichier ni règle, rien créé ; fichier invalide jamais écrasé", () => {
  const policyOnly = JSON.parse(mergeOpencodeConfig(null, [], [], null)!);
  assert.deepEqual(policyOnly.policies, [{ action: "provider.use", resource: "opencode", effect: "deny" }], "modèles gratuits d'OpenCode toujours refusés");
  assert.equal(mergeOpencodeConfig(JSON.stringify(policyOnly, null, 2) + "\n", [], [], null), null, "déjà en place : rien");
  assert.throws(() => mergeOpencodeConfig("[1]", [], [], null), /objet JSON/);
  assert.throws(() => mergeOpencodeConfig("{ pas du json", [], [], null));
});

test("parseOpencodeMcpList : état du serveur alex", () => {
  assert.equal(parseOpencodeMcpList("●  ✓ alex connected\n      https://mcp.alex-app.fr/mcp"), "connected");
  assert.equal(parseOpencodeMcpList("\x1b[33m⚠ alex needs authentication\x1b[0m"), "needs_auth");
  assert.equal(parseOpencodeMcpList("✗ alex failed: 401"), "failed");
  assert.equal(parseOpencodeMcpList("✓ alexandrie connected"), "absent", "autre serveur au nom proche");
  assert.equal(parseOpencodeMcpList(""), "absent");
});

test("opencodeCliCandidates : chemin de Copilot d'abord, puis emplacements habituels", () => {
  const l = opencodeCliCandidates(["/home/u/.copilot/opencode/2.2.7/bin/opencode"], "linux", { PATH: "/usr/bin" }, "/home/u");
  assert.equal(l[0], "/home/u/.copilot/opencode/2.2.7/bin/opencode");
  assert.ok(l.includes("/home/u/.opencode/bin/opencode") && l.includes("/usr/bin/opencode"));
  const w = opencodeCliCandidates([], "win32", { LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" }, "C:\\Users\\a");
  assert.ok(w.includes("C:\\Users\\a\\AppData\\Local\\opencode\\bin\\opencode.exe"));
});

test("terminalCommand : opencode mcp auth sous pseudo-terminal ou console, arguments contrôlés", () => {
  assert.deepEqual(terminalCommand("linux", "/usr/bin/opencode", ["mcp", "auth", "alex"], "t"), { cmd: "script", args: ["-qfec", "'/usr/bin/opencode' mcp auth alex", "/dev/null"], readsUrl: true });
  assert.equal(terminalCommand("win32", "C:\\oc\\opencode.exe", ["mcp", "auth", "alex"], "t").cmd, "cmd.exe");
  assert.throws(() => terminalCommand("linux", "/usr/bin/opencode", ["a;b"], "t"), /argument/);
});

test("Plaud : serveur MCP officiel déclaré à OpenCode et Claude Code seulement si activé, puis retiré", () => {
  assert.equal(PLAUD_URL, "https://mcp.plaud.ai/mcp");
  assert.deepEqual(plaudClaudeEntry(), { type: "http", url: PLAUD_URL });
  assert.deepEqual(opencodePlaudEntry(), { type: "remote", url: PLAUD_URL });
  const on = JSON.parse(mergeOpencodeConfig(null, [], [], opencodeMcpEntry(ep), opencodePlaudEntry())!);
  assert.ok(on.mcp.servers.alex && on.mcp.servers.plaud);
  const off = JSON.parse(mergeOpencodeConfig(JSON.stringify(on), [], [], opencodeMcpEntry(ep), null)!);
  assert.ok(off.mcp.servers.alex && !off.mcp.servers.plaud);
  assert.equal(parseOpencodeMcpList("⚠ alex   needs authentication\n✓ plaud  connected", "plaud"), "connected");
  assert.equal(parseOpencodeMcpList("⚠ alex   needs authentication\n✓ plaud  connected"), "needs_auth");
  assert.deepEqual(loginCommand("linux", "/usr/bin/claude", "plaud").args, ["-qfec", "'/usr/bin/claude' mcp login --no-browser plaud", "/dev/null"]);
});

test("mergeOpencodeConfig : l'ancien serveur « e-actes » est retiré, les autres serveurs du cabinet gardés", () => {
  const ep = { mcpEndpoint: "https://mcp.alex-app.fr/mcp", issuer: "https://api.alex-app.fr" } as never;
  const old = JSON.stringify({ mcp: { servers: { "e-actes": { type: "remote", url: "https://mcp.e-actes.app/mcp" }, autre: { type: "remote", url: "https://x.example/mcp" } } } });
  const next = JSON.parse(mergeOpencodeConfig(old, [], [], opencodeMcpEntry(ep))!);
  assert.equal(next.mcp.servers["e-actes"], undefined);
  assert.ok(next.mcp.servers.alex, "serveur Alex posé");
  assert.ok(next.mcp.servers.autre, "serveur du cabinet gardé");
});

test("opencodeAuthError : raison de l'échec de « opencode mcp auth », pas seulement « Failed »", () => {
  const out = "┌  Authenticate an MCP server\r\n│\r\n\x1b[31m■\x1b[0m  MCP server not found: alex\r\n│\r\n└  Failed\r\n";
  assert.equal(opencodeAuthError(out), "MCP server not found: alex");
  assert.equal(opencodeAuthError("│ connexion refusée\n└  Failed"), "connexion refusée");
  assert.equal(opencodeAuthError(""), "échec");
});

test("opencodePending : serveur en cours de connexion", () => {
  assert.equal(opencodePending("\x1b[2m○\x1b[0m alex  pending"), true);
  assert.equal(opencodePending("⚠ alex  needs authentication"), false);
  assert.equal(opencodePending("○ alexandrie  pending"), false);
});

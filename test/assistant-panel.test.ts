import { test } from "node:test";
import * as assert from "node:assert/strict";
import type AlexPlugin from "../src/main";
import { assistantState, autoSetup } from "../src/ui/assistant-panel";

// « Tout configurer » (autoSetup) et état de l'assistant (assistantState), avec un plugin factice qui note les appels.

interface Fake {
  agent?: "opencode" | "claude";
  byo?: boolean;
  mcpOn?: boolean;
  copilot?: "missing" | "disabled" | "ready";
  enableOk?: boolean;
  backendError?: string | null;
  opencode?: string | null;
  installOk?: boolean;
  claude?: string | null;
  status?: string;
}

function fakePlugin(f: Fake = {}): { plugin: AlexPlugin; calls: string[] } {
  const calls: string[] = [];
  const copilot = f.copilot ?? "ready";
  const enabled = new Set(copilot === "ready" ? ["copilot"] : []);
  const note = <T>(name: string, value: T) => async (...args: unknown[]) => (calls.push(args.length ? `${name}(${args.join(",")})` : name), value);
  const mcp = (prefix: string) => ({ status: note(`${prefix}.status`, f.status ?? "needs_auth"), login: note(`${prefix}.login`, true) });
  const plugin = {
    app: { plugins: { manifests: copilot === "missing" ? {} : { copilot: {} }, enabledPlugins: enabled } },
    settings: { assistantAgent: f.agent ?? "opencode", assistantByo: f.byo ?? false, assistantMcp: f.mcpOn ?? true, plaudMcp: false },
    dependencies: { enable: note("enableCopilot", f.enableOk ?? true) },
    copilot: {
      setBackend: note("setBackend", f.backendError ?? null),
      config: async () => ({ backend: "opencode", claudePaths: [], opencodePaths: [], opencodeModels: ["alex-app.fr · auto"], modes: { claude: "", opencode: "auto" } }),
    },
    llmRouter: { provision: note("provision", { kind: "ready", models: 2, backend: "opencode" }) },
    opencodeMcp: { ...mcp("opencode"), opencodeCli: note("opencodeCli", f.opencode === undefined ? "/oc" : f.opencode), install: note("install", f.installOk ? "/oc" : null), registerWithCopilot: note("register", null) },
    assistantMcp: { ...mcp("claude"), claudeCli: note("claudeCli", f.claude ?? null), apply: note("apply", undefined), claudeSignedIn: note("claudeSignedIn", true) },
  };
  return { plugin: plugin as unknown as AlexPlugin, calls };
}

test("autoSetup : modèle proposé par Alex — Copilot réglé, routeur, OpenCode indiqué, outils juridiques connectés", async () => {
  const { plugin, calls } = fakePlugin();
  await autoSetup(plugin);
  assert.deepEqual(calls, ["setBackend(opencode)", "provision", "opencodeCli", "register", "opencode.status", "opencode.login"]);
});

test("autoSetup : agent du cabinet (OpenCode) — pas de routeur ; OpenCode téléchargé s'il manque", async () => {
  const { plugin, calls } = fakePlugin({ byo: true, opencode: null, installOk: true });
  await autoSetup(plugin);
  assert.deepEqual(calls, ["setBackend(opencode)", "opencodeCli", "install", "register", "opencode.status", "opencode.login"]);
});

test("autoSetup : s'arrête au premier échec bloquant", async () => {
  const noInstall = fakePlugin({ opencode: null, installOk: false });
  await autoSetup(noInstall.plugin);
  assert.ok(!noInstall.calls.some((c) => c.startsWith("opencode.")), "téléchargement raté : pas de connexion");
  const noEnable = fakePlugin({ copilot: "disabled", enableOk: false });
  await autoSetup(noEnable.plugin);
  assert.deepEqual(noEnable.calls, ["enableCopilot([object Object])"]);
  const backend = fakePlugin({ backendError: "illisible" });
  await autoSetup(backend.plugin);
  assert.deepEqual(backend.calls, ["setBackend(opencode)"]);
  const claude = fakePlugin({ agent: "claude", claude: null });
  await autoSetup(claude.plugin);
  assert.deepEqual(claude.calls, ["setBackend(claude)", "claudeCli"], "Claude Code absent : rien à connecter");
});

test("autoSetup : Claude Code ; outils déjà connectés ou désactivés : pas de connexion", async () => {
  const claude = fakePlugin({ agent: "claude", claude: "/usr/bin/claude" });
  await autoSetup(claude.plugin);
  assert.deepEqual(claude.calls, ["setBackend(claude)", "claudeCli", "apply", "claude.status", "claude.login"]);
  const connected = fakePlugin({ status: "connected" });
  await autoSetup(connected.plugin);
  assert.ok(!connected.calls.includes("opencode.login"));
  const off = fakePlugin({ mcpOn: false });
  await autoSetup(off.plugin);
  assert.ok(!off.calls.some((c) => c.startsWith("opencode.")));
});

test("assistantState : OpenCode trouvé (indiqué à Copilot), état des outils ; Claude Code absent : rien à vérifier", async () => {
  const { plugin, calls } = fakePlugin({ status: "connected" });
  const s = await assistantState(plugin);
  assert.equal(s.cli, "/oc");
  assert.equal(s.copilot, "ready");
  assert.equal(s.mcp, "connected");
  assert.equal(s.plaud, "unknown", "Plaud désactivé : non vérifié");
  assert.deepEqual(s.models, ["alex-app.fr · auto"]);
  assert.ok(calls.includes("register"));
  const claude = await assistantState(fakePlugin({ agent: "claude", claude: null, copilot: "missing" }).plugin);
  assert.deepEqual([claude.cli, claude.claudeSignedIn, claude.mcp, claude.copilot, claude.backend], [null, null, "unknown", "missing", ""]);
});

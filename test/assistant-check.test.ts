import { test } from "node:test";
import * as assert from "node:assert/strict";
import { AssistantState, assistantChecklist, assistantReady, claudeInstallCommand } from "../src/assistant-check";

// Liste de vérification de l'assistant (Copilot + Claude Code, ou OpenCode + modèle compatible OpenAI) : ordre,
// dépendances entre éléments, action proposée.

const ready: AssistantState = { agent: "claude", copilot: "ready", cli: "/usr/bin/claude", claudeSignedIn: true, models: [], backend: "claude", mode: "auto", mcpEnabled: true, mcp: "connected" };
const mistral: AssistantState = { agent: "opencode", copilot: "ready", cli: "/home/u/.opencode/bin/opencode", claudeSignedIn: null, models: ["Mistral · Mistral Large 4"], backend: "opencode", mode: "auto", mcpEnabled: true, mcp: "connected" };
const byId = (s: AssistantState) => Object.fromEntries(assistantChecklist(s).map((r) => [r.id, r]));

test("assistantChecklist : tout prêt (Claude Code, puis OpenCode + Mistral)", () => {
  for (const s of [ready, mistral]) {
    const rows = assistantChecklist(s);
    assert.deepEqual(rows.map((r) => r.id), ["copilot", "programme", "compte", "agent", "mode", "outils"]);
    assert.ok(rows.every((r) => r.state === "ok" && r.action === null), s.agent);
    assert.equal(assistantReady(rows), true);
  }
  assert.match(byId(mistral).compte.detail, /Mistral Large 4/);
  assert.match(byId(mistral).agent.detail, /\.opencode\/opencode\.json/);
});

test("assistantChecklist : coffre neuf, rien d'installé", () => {
  const r = byId({ ...ready, copilot: "missing", cli: null, claudeSignedIn: null, backend: "", mcp: "unknown" });
  assert.equal(r.copilot.action, "install-copilot");
  assert.equal(r.programme.action, "install-claude");
  assert.equal(r.compte.state, "blocked");
  assert.equal(r.agent.state, "blocked");
  assert.equal(r.outils.state, "blocked");
  assert.equal(r.outils.action, null, "pas de connexion sans programme");
  const o = byId({ ...mistral, copilot: "missing", cli: null, models: [], backend: "", mcp: "unknown" });
  assert.equal(o.programme.state, "blocked", "OpenCode : téléchargé après l'installation de Copilot");
  assert.equal(o.compte.state, "blocked");
});

test("assistantChecklist : OpenCode à télécharger, modèle à configurer, mauvais agent", () => {
  const o = byId({ ...mistral, cli: null, models: [], backend: "claude", mcp: "unknown" });
  assert.equal(o.programme.state, "todo", "téléchargé par le plugin");
  assert.equal(o.programme.action, "install-opencode");
  assert.equal(o.compte.action, "copilot-settings");
  assert.match(o.compte.detail, /Mistral.*OpenAI Format/s);
  assert.equal(o.agent.action, "copilot-agent", "Copilot réglé directement par le bouton");
  assert.equal(assistantReady(assistantChecklist({ ...mistral, cli: null, mcp: "unknown" })), false, "OpenCode manquant : outils juridiques non connectés, pas prêt");
  assert.equal(assistantReady(assistantChecklist({ ...mistral, mcp: "needs_auth" })), false, "outils juridiques à connecter : pas prêt");
});

test("assistantChecklist : Copilot désactivé, autre agent, compte non connecté, outils à connecter", () => {
  assert.equal(byId({ ...ready, copilot: "disabled" }).copilot.action, "enable-copilot");
  const other = byId({ ...ready, backend: "codex" }).agent;
  assert.equal(other.state, "todo");
  assert.equal(other.action, "copilot-agent");
  assert.match(other.detail, /codex/);
  assert.match(other.detail, /NE s'applique PAS/, "avertissement : protections propres à Claude Code et OpenCode");
  assert.equal(byId({ ...ready, claudeSignedIn: false }).compte.action, "copilot-settings");
  assert.equal(byId({ ...ready, claudeSignedIn: null }).compte.state, "warn");
  assert.equal(byId({ ...ready, mcp: "needs_auth" }).outils.action, "connect-mcp");
  assert.equal(byId({ ...mistral, mcp: "needs_auth" }).outils.action, "connect-mcp");
  assert.equal(assistantReady(assistantChecklist({ ...ready, mcp: "needs_auth" })), false);
});

test("assistantChecklist : outils juridiques désactivés, sans effet sur « prêt »", () => {
  const rows = assistantChecklist({ ...ready, mcpEnabled: false, mcp: "unknown" });
  assert.equal(rows.find((r) => r.id === "outils")?.state, "off");
  assert.equal(assistantReady(rows), true);
});

test("assistantChecklist : mode Auto proposé, facultatif (ne bloque pas « prêt »)", () => {
  const rows = assistantChecklist({ ...ready, mode: "default" });
  const mode = rows.find((r) => r.id === "mode")!;
  assert.equal(mode.state, "warn");
  assert.equal(mode.action, "copilot-auto");
  assert.match(mode.detail, /refus du cabinet/);
  assert.equal(assistantReady(rows), true);
  assert.equal(byId({ ...ready, copilot: "missing", mode: "" }).mode.action, null);
});

test("claudeInstallCommand : installateur officiel selon le système", () => {
  assert.match(claudeInstallCommand("win32"), /^irm https:\/\/claude\.ai\/install\.ps1 \| iex$/);
  assert.match(claudeInstallCommand("linux"), /install\.sh \| bash$/);
  assert.equal(claudeInstallCommand("darwin"), claudeInstallCommand("linux"));
});

test("assistantChecklist : enregistreur Plaud seulement s'il est activé, facultatif", () => {
  assert.ok(!assistantChecklist(ready).some((r) => r.id === "plaud"), "désactivé : pas de ligne");
  const rows = assistantChecklist({ ...ready, plaudEnabled: true, plaud: "needs_auth" });
  const plaud = rows.find((r) => r.id === "plaud")!;
  assert.equal(plaud.action, "connect-plaud");
  assert.equal(assistantReady(rows), true, "ne bloque pas « prêt »");
  assert.equal(assistantChecklist({ ...ready, plaudEnabled: true, plaud: "connected" }).find((r) => r.id === "plaud")!.state, "ok");
});

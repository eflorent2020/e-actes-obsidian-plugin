import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { App, Menu, WorkspaceLeaf } from "obsidian";
import {
  executeCommand,
  getVaultConfig,
  hasEnablePluginAndSave,
  hasEnabledPlugins,
  hasExecuteCommand,
  hasInstallPlugin,
  hasPluginManifests,
  hasVaultConfig,
  leafFile,
  menuItemTitle,
  menuItems,
  menuSections,
  obsidianSyncConnected,
  openSettingsTab,
  hasSettingsModal,
  pluginManager,
  setVaultConfig,
} from "../src/core/obsidian-internals";

// Éléments internes d'Obsidian (src/core/obsidian-internals.ts) : présents → utilisés ; absents → valeur neutre, sans exception.

const app = (o: object) => o as unknown as App;

test("gestionnaire des plugins : présent / absent", () => {
  const full = app({ plugins: { manifests: {}, enabledPlugins: new Set(["x"]), installPlugin: async () => {}, enablePluginAndSave: async () => true } });
  assert.ok(hasPluginManifests(full) && hasEnabledPlugins(full) && hasInstallPlugin(full) && hasEnablePluginAndSave(full));
  assert.ok(pluginManager(full)?.enabledPlugins?.has("x"));
  const none = app({});
  assert.equal(pluginManager(none), undefined);
  assert.ok(!hasPluginManifests(none) && !hasEnabledPlugins(none) && !hasInstallPlugin(none) && !hasEnablePluginAndSave(none));
});

test("executeCommand : lance la commande (avec le bon this) ; API absente → false", () => {
  const ran: string[] = [];
  const commands = { prefix: "ok:", executeCommandById(this: { prefix: string }, id: string) { ran.push(this.prefix + id); return true; } };
  assert.equal(executeCommand(app({ commands }), "copilot:agent-chat-toggle-window"), true);
  assert.deepEqual(ran, ["ok:copilot:agent-chat-toggle-window"]);
  assert.ok(hasExecuteCommand(app({ commands })));
  assert.equal(executeCommand(app({}), "x"), false);
  assert.ok(!hasExecuteCommand(app({})));
});

test("réglages du coffre : lecture / écriture ; API absente → undefined, écriture refusée", () => {
  const store: Record<string, unknown> = { showUnsupportedFiles: false };
  const vault = { getConfig: (k: string) => store[k], setConfig: (k: string, v: unknown) => (store[k] = v) };
  const a = app({ vault });
  assert.ok(hasVaultConfig(a));
  setVaultConfig(a, "showUnsupportedFiles", true);
  assert.equal(getVaultConfig(a, "showUnsupportedFiles"), true);
  const b = app({ vault: {} });
  assert.ok(!hasVaultConfig(b));
  assert.equal(getVaultConfig(b, "x"), undefined);
  assert.throws(() => setVaultConfig(b, "x", 1), /vault\.setConfig/);
});

test("réglages : ouverture sur l'onglet d'un plugin (open puis openTabById, avec le bon this) ; API absente → false", () => {
  const calls: string[] = [];
  const setting = {
    prefix: "ok:",
    open(this: { prefix: string }) { calls.push(this.prefix + "open"); },
    openTabById(this: { prefix: string }, id: string) { calls.push(this.prefix + id); },
  };
  const a = app({ setting });
  assert.ok(hasSettingsModal(a));
  assert.equal(openSettingsTab(a, "alex"), true);
  assert.deepEqual(calls, ["ok:open", "ok:alex"], "la fenêtre est ouverte avant de choisir l'onglet");
  const none = app({});
  assert.ok(!hasSettingsModal(none));
  assert.equal(openSettingsTab(none, "alex"), false);
  assert.ok(!hasSettingsModal(app({ setting: { open: () => {} } })), "openTabById seul ne suffit pas");
  assert.equal(openSettingsTab(app({ setting: { open: () => {} } }), "alex"), false);
});

test("menus : entrées, libellé, sections ; API absente → null", () => {
  const items = [{ titleEl: { textContent: "Renommer" } }, {}];
  const menu = { items, sections: ["title", "open"] } as unknown as Menu;
  assert.equal(menuItems(menu), items, "le tableau lui-même (modifiable)");
  assert.equal(menuItemTitle(items[0] as never), "Renommer");
  assert.equal(menuItemTitle(items[1] as never), "");
  assert.deepEqual(menuSections(menu), ["title", "open"]);
  assert.equal(menuItems({} as Menu), null);
  assert.equal(menuSections({} as Menu), null);
});

test("leafFile : fichier de n'importe quelle vue (note, Bases…) ; sans fichier → undefined", () => {
  assert.deepEqual(leafFile({ view: { file: { path: "20 Tableaux de bord/Agenda.base" } } } as unknown as WorkspaceLeaf), { path: "20 Tableaux de bord/Agenda.base" });
  assert.equal(leafFile({ view: { file: null } } as unknown as WorkspaceLeaf), undefined);
  assert.equal(leafFile({ view: {} } as unknown as WorkspaceLeaf), undefined);
});

test("Obsidian Sync : connecté seulement si activé ET coffre distant configuré", () => {
  const sync = (enabled: boolean, instance?: object) => app({ internalPlugins: { plugins: { sync: { enabled, instance } } } });
  assert.equal(obsidianSyncConnected(sync(true, { vaultId: null, getRemoteVaultId() { return null; } })), false, "activé par défaut, non configuré");
  assert.equal(obsidianSyncConnected(sync(true, { getRemoteVaultId: () => "abc123" })), true);
  assert.equal(obsidianSyncConnected(sync(true, { vaultId: "abc123" })), true);
  assert.equal(obsidianSyncConnected(sync(false, { vaultId: "abc123" })), false, "désactivé");
  assert.equal(obsidianSyncConnected(sync(true, {})), true, "API inconnue : prudence");
  assert.equal(obsidianSyncConnected(app({})), false);
});

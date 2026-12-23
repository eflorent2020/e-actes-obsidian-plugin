/**
 * Lectures du système pour les garde-fous de la sauvegarde (guards.ts) : chiffrement du disque, autres
 * synchronisations, fichiers « à la demande ». Application de bureau seulement (Node, programmes du système).
 */
import { App, FileSystemAdapter } from "obsidian";
import { internalPluginEnabled, pluginManager } from "../core/obsidian-internals";
import { runProcess } from "../core/process";
import { DiskEncryption, OtherSync, diskEncryption, otherSync, parsePlaceholders, placeholderScript, placeholderStat } from "./guards";

export const vaultPath = (app: App): string => (app.vault.adapter instanceof FileSystemAdapter ? app.vault.adapter.getBasePath() : "");

const run = async (cmd: string, args: string[]): Promise<string | null> => {
  const r = await runProcess(cmd, args, { timeoutMs: 20000, stdout: true });
  return r.code === 0 ? r.stdout ?? "" : null;
};

/** Chiffrement du disque du coffre et autres synchronisations. */
export async function systemChecks(app: App): Promise<{ disk: DiskEncryption; sync: OtherSync }> {
  const path = vaultPath(app);
  const fs = require("fs") as typeof import("fs");
  const os = require("os") as typeof import("os");
  const list = (dir: string) => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  };
  const enabled = (id: string) => pluginManager(app)?.enabledPlugins?.has(id) === true;
  const disk = path ? await diskEncryption(process.platform, path, run) : "UNKNOWN";
  return { disk, sync: otherSync(internalPluginEnabled(app, "sync"), enabled, { vaultPath: path, home: os.homedir(), env: process.env, list }) };
}

/**
 * Fichiers « à la demande » du coffre (contenu absent du disque) : sous Windows, la liste (une commande) ; ailleurs,
 * null (le test se fait fichier par fichier : isPlaceholder).
 */
export async function windowsPlaceholders(app: App): Promise<Set<string> | null> {
  const root = vaultPath(app);
  if (process.platform !== "win32" || !root) return null;
  const out = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", placeholderScript(root)]);
  return new Set(out === null ? [] : parsePlaceholders(out, root));
}

/** macOS, Linux : le fichier est-il « à la demande » ? */
export function isPlaceholder(app: App, path: string): boolean {
  if (process.platform === "win32") return false;
  try {
    const p = require("path") as typeof import("path");
    const stat = (require("fs") as typeof import("fs")).statSync(p.join(vaultPath(app), path));
    return placeholderStat(stat);
  } catch {
    return false;
  }
}

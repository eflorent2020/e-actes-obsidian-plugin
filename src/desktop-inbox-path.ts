import { Platform } from "obsidian";
import type EActesPlugin from "./main";
import { electronDesktopPath } from "./core/obsidian-internals";

/**
 * Emplacement du dossier « A classer e-actes » du Bureau (src/desktop-inbox.ts). Module à part, sans dépendance
 * lourde : importé par les réglages (src/settings.ts) sans créer de cycle d'imports.
 */

export const DESKTOP_INBOX_NAME = "A classer e-actes";
export const IMPORTED_DIR = "Importés";

// ---------------------------------------------------------------- fonctions pures (testées)

/** Dossier à surveiller : réglage s'il est renseigné, sinon « <Bureau>/A classer e-actes ». (fonction pure, testée) */
export function desktopInboxDir(setting: string, desktop: string | null, homedir: string, sep: string): string {
  if (setting.trim()) return setting.trim();
  const base = desktop ?? [homedir.replace(/[\\/]+$/, ""), "Desktop"].join(sep);
  return [base.replace(/[\\/]+$/, ""), DESKTOP_INBOX_NAME].join(sep);
}

/** Dossier du Bureau surveillé, chemin absolu. */
export function watchedDir(plugin: EActesPlugin): string {
  const os = require("os") as typeof import("os");
  const path = require("path") as typeof import("path");
  return desktopInboxDir(plugin.settings.desktopInboxPath, electronDesktopPath(), os.homedir(), path.sep);
}

/** Crée le dossier du Bureau et son sous-dossier « Importés » s'ils manquent (réglage actif). Jamais d'exception. */
export async function ensureDesktopInbox(plugin: EActesPlugin): Promise<void> {
  if (!Platform.isDesktopApp || !plugin.settings.desktopInboxEnabled) return;
  const fs = require("fs") as typeof import("fs");
  const path = require("path") as typeof import("path");
  try {
    await fs.promises.mkdir(path.join(watchedDir(plugin), IMPORTED_DIR), { recursive: true });
  } catch (e) {
    await plugin.log("warn", "bureau", `dossier du Bureau non créé : ${watchedDir(plugin)}`, e);
  }
}


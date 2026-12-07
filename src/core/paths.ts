import { App, FileSystemAdapter } from "obsidian";

/**
 * Chemins du coffre sur le disque (application de bureau seulement : sur mobile, pas de chemin système).
 * Utilisé par les scripts externes (Outlook, conversion PDF) qui ont besoin de chemins absolus.
 */

/** Dossier du coffre sur le disque, ou null (mobile, adaptateur non fichier). */
export function vaultBasePath(app: App): string | null {
  const a = app.vault.adapter;
  return a instanceof FileSystemAdapter ? a.getBasePath() : null;
}

/** Chemin absolu = dossier du coffre + chemin du coffre (« / »), avec le séparateur du système. (fonction pure, testée) */
export function joinVaultPath(base: string, vaultPath: string, sep: string): string {
  const parts = vaultPath.split("/").filter(Boolean);
  return [base.replace(/[\\/]+$/, ""), ...parts].join(sep);
}

/** Chemin absolu d'un chemin du coffre (fichier ou dossier). */
export function absPath(app: App, vaultPath: string): string {
  const { sep } = require("path") as typeof import("path");
  return joinVaultPath(vaultBasePath(app) ?? "", vaultPath, sep);
}

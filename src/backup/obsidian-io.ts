/**
 * Écritures de la réception dans le coffre d'Obsidian (pull.ts) et téléchargement des objets. Chaque chemin écrit est
 * signalé (`mark`) avant l'écriture : ses événements ne seront pas pris pour des modifications de ce poste (envoi,
 * OCR automatique, agenda).
 *
 * Renommage par `vault.rename`, pas `fileManager.renameFile` : l'appareil d'origine a déjà réécrit les liens des autres
 * notes, qui arrivent par le même journal (les réécrire ici créerait de fausses modifications). Suppression vers la
 * corbeille d'Obsidian.
 */
import { TFile, TFolder, normalizePath, requestUrl } from "obsidian";
import type EActesPlugin from "../main";
import type { Bytes } from "./crypto";
import type { VaultWriter } from "./pull";

export { headMoved } from "./decisions";

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

export function obsidianWriter(plugin: EActesPlugin, mark: (path: string) => void): VaultWriter {
  const vault = plugin.app.vault;
  const ensureFolder = async (path: string) => {
    const folder = parentOf(normalizePath(path));
    if (folder && !vault.getAbstractFileByPath(folder)) await vault.createFolder(folder).catch(() => undefined);
  };
  return {
    read: async (path) => {
      const f = vault.getFileByPath(normalizePath(path));
      return f ? new Uint8Array(await vault.readBinary(f)) : null;
    },
    write: async (path, data, mtime) => {
      const p = normalizePath(path);
      mark(p);
      const buf = data.slice().buffer as ArrayBuffer;
      const f = vault.getFileByPath(p);
      if (f) await vault.modifyBinary(f, buf, { mtime });
      else {
        await ensureFolder(p);
        await vault.createBinary(p, buf, { mtime });
      }
    },
    rename: async (from, to) => {
      const f = vault.getFileByPath(normalizePath(from));
      if (!f) return;
      mark(normalizePath(from));
      mark(normalizePath(to));
      await ensureFolder(to);
      await vault.rename(f, normalizePath(to));
    },
    trash: async (path) => {
      const f = vault.getAbstractFileByPath(normalizePath(path));
      if (!(f instanceof TFile)) return;
      mark(f.path);
      await vault.trash(f, false);
    },
    removeIfEmpty: async (folder) => {
      const f = vault.getAbstractFileByPath(normalizePath(folder));
      if (f instanceof TFolder && f.children.length === 0) await vault.delete(f);
    },
  };
}

/** Téléchargement d'un objet par son URL présignée (requestUrl : pas de CORS depuis app://obsidian.md). */
export async function getObject(url: string): Promise<Bytes> {
  const r = await requestUrl({ url, method: "GET", throw: false });
  if (r.status !== 200) throw new Error(`téléchargement refusé par le stockage (HTTP ${r.status})`);
  return new Uint8Array(r.arrayBuffer);
}

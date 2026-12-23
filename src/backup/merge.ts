/**
 * Fusion champ par champ d'un fichier modifié ici et ailleurs (BACKUP-SPEC.md §7.5, « Conflits ») : on compare, pour
 * le chemin et le contenu, l'état de base (dernier état confirmé par le miroir), l'état local et l'état distant.
 * Rien n'est jamais écrasé ni perdu. Fonctions pures, testées.
 */
import type { Bytes } from "./crypto";

/** Un état du fichier : chemin, contenu (`contentMac`), supprimé. */
export interface FileState {
  path: string;
  mac: Bytes | null;
  deleted: boolean;
}

export type Resolution =
  /** Adopter l'état distant tel quel (rien de local à garder, ou local identique). */
  | { kind: "remote" }
  /** Fusion : `path` retenu, contenu local ou distant ; `send` : il reste un changement local à envoyer. */
  | { kind: "merge"; path: string; content: "local" | "remote"; send: boolean; note: string | null }
  /** Contenu changé des deux côtés : version distante au chemin, version locale gardée à côté (nouvelle entrée). */
  | { kind: "conflict-copy"; note: string }
  /** Supprimé ailleurs, modifié ici : la modification l'emporte (le fichier est recréé dans le miroir). */
  | { kind: "keep-local"; note: string }
  /** Supprimé ici, modifié ailleurs : la modification l'emporte (le fichier revient ici). */
  | { kind: "restore-remote"; note: string };

const same = (a: Bytes | null, b: Bytes | null) => (a === null || b === null ? a === b : a.length === b.length && a.every((x, i) => x === b[i]));

export function resolve(base: FileState, local: FileState, remote: FileState): Resolution {
  const localChanged = local.path !== base.path || !same(local.mac, base.mac);
  const remoteChanged = remote.path !== base.path || !same(remote.mac, base.mac);
  if (remote.deleted) return local.deleted || !localChanged ? { kind: "remote" } : { kind: "keep-local", note: "supprimé sur un autre appareil, modifié ici : la version d'ici est gardée" };
  if (local.deleted) return { kind: "restore-remote", note: "supprimé ici, modifié sur un autre appareil : la version de l'autre appareil revient" };
  if (!remoteChanged) return { kind: "merge", path: local.path, content: "local", send: true, note: null };
  const localContent = !same(local.mac, base.mac);
  const remoteContent = !same(remote.mac, base.mac);
  if (localContent && remoteContent && !same(local.mac, remote.mac)) return { kind: "conflict-copy", note: "modifié ici et sur un autre appareil : la version d'ici est enregistrée à côté" };
  const content = localContent && !remoteContent ? "local" : "remote";
  const localMoved = local.path !== base.path;
  const remoteMoved = remote.path !== base.path;
  const path = remoteMoved || !localMoved ? remote.path : local.path;
  const note = localMoved && remoteMoved && local.path !== remote.path ? "déplacé ici et sur un autre appareil : l'emplacement de l'autre appareil l'emporte" : null;
  const send = content === "local" || path !== remote.path;
  return send || note ? { kind: "merge", path, content, send, note } : { kind: "remote" };
}

/** Nom de la copie de conflit : `<nom> (conflit <appareil> <date>).<ext>`. */
export function conflictName(path: string, device: string, date: string): string {
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  const cut = dot > slash + 1 ? dot : path.length;
  const label = device.replace(/[<>:"\\|?*/]/g, "-").trim() || "autre appareil";
  return `${path.slice(0, cut)} (conflit ${label} ${date})${path.slice(cut)}`;
}

/**
 * Suppression massive (BACKUP-SPEC.md §7.6) : plus de 50 fichiers, ou plus de 10 % d'un coffre d'au moins 20
 * fichiers ; à confirmer avant de l'appliquer ou de l'envoyer.
 */
export const massDeletion = (deletions: number, total: number): boolean => deletions > 50 || (total >= 20 && deletions > total * 0.1);

/**
 * Décisions du contrôleur de la sauvegarde, sans Obsidian (controller.ts les applique). Fonctions pures, testées.
 */
import type { DiskEncryption } from "./guards";
import type { FileRecord } from "./local-index";

export type BackupStatus =
  | { state: "off" }
  | { state: "idle"; lastPushAt: number | null }
  | { state: "pending"; files: number }
  | { state: "sending" }
  | { state: "receiving"; done: number; total: number }
  | { state: "blocked"; reason: string };

/** État affiché (barre d'état, réglages). */
export function statusOf(s: { active: boolean; running: boolean; paused: string | null; blocked: string | null; waiting: number; lastPushAt: number | null; progress?: { done: number; total: number } | null }): BackupStatus {
  if (!s.active) return { state: "off" };
  if (s.running) return s.progress ? { state: "receiving", ...s.progress } : { state: "sending" };
  const reason = s.paused ?? s.blocked;
  if (reason) return { state: "blocked", reason };
  return s.waiting ? { state: "pending", files: s.waiting } : { state: "idle", lastPushAt: s.lastPushAt };
}

export interface DiskFile {
  path: string;
  size: number;
  mtime: number;
}

/**
 * Comparaison du coffre avec l'index (démarrage, rescan) : chemins à envoyer. Un fichier nouveau, déplacé, ou dont la
 * taille ou la date diffère de l'état confirmé ; un fichier confirmé qui n'est plus sur le disque (suppression).
 */
export function changedPaths(onDisk: DiskFile[], records: FileRecord[]): string[] {
  const byPath = new Map(records.map((r) => [r.path, r]));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const f of onDisk) {
    seen.add(f.path);
    const s = byPath.get(f.path)?.synced;
    const same = !!s && s.path === f.path && s.size === f.size && s.mtime === Math.trunc(f.mtime);
    if (!same) out.push(f.path);
  }
  for (const r of records) if (!seen.has(r.path) && r.synced && !r.synced.deleted) out.push(r.path);
  return out;
}

/** Système d'exploitation déclaré au serveur. */
export const osName = (platform: string): "windows" | "macos" | "linux" => (platform === "win32" ? "windows" : platform === "darwin" ? "macos" : "linux");

/** Le chiffrement du disque a changé depuis le dernier contrôle : à déclarer au serveur. */
export const diskChanged = (now: DiskEncryption, before: DiskEncryption | null): boolean => now !== before;

/**
 * Réception arrêtée : la raison affichée (null si elle s'est bien passée) ; un recul du miroir est une alerte (choix
 * de l'avocat attendu), une suppression massive une confirmation.
 */
export function pullStop(r: { status: string; detail?: string }): { reason: string; alert: boolean; confirm: boolean } | null {
  if (r.status === "done") return null;
  if (r.status === "rollback") return { reason: `état de la sauvegarde plus ancien que prévu : synchronisation arrêtée (${r.detail})`, alert: true, confirm: false };
  if (r.status === "confirm") return { reason: r.detail ?? "suppression massive à confirmer", alert: false, confirm: true };
  return { reason: `réception impossible : ${r.detail}`, alert: false, confirm: false };
}

/**
 * Ce dossier est-il une copie d'un coffre sauvegardé (même `backupVaultId`, autre emplacement) ? Un identifiant
 * d'emplacement absent (version d'Obsidian sans `appId`, ou activé avant cette vérification) ne conclut à rien.
 */
export const isCopiedVault = (stored: string, current: string): boolean => !!stored && !!current && stored !== current;

/** La tête du serveur diffère-t-elle de la tête vérifiée (avancée, ou autre jeton) ? */
export function headMoved(headN: number, headToken: Uint8Array | null, known: { n: number; token: Uint8Array | null } | null): boolean {
  const n = known?.n ?? 0;
  if (headN !== n) return true;
  const a = headToken ?? new Uint8Array(0);
  const b = known?.token ?? new Uint8Array(0);
  return a.length !== b.length || a.some((x, i) => x !== b[i]);
}

/** Un envoi (éventuellement précédé d'une réception) a-t-il abouti ? (rien à envoyer compte comme abouti) */
export const pushSucceeded = (r: { status: string; [field: string]: unknown }): boolean => !("applied" in r) && (r.status === "done" || r.status === "nothing");

/** Refus qui signalent des clés changées (rotation faite ailleurs, ou à faire) : rouvrir le miroir. */
export const reopenOn = (code: string): boolean => code === "ROTATION_REQUIRED" || code === "EPOCH_CHANGED";

/** Le relevé de la tête montre-t-il des clés à changer (rotation requise) ou déjà changées (autre époque) ? */
export const keysChanged = (h: { rotationRequired: boolean; epoch: number }, epoch: number): boolean => h.rotationRequired || h.epoch !== epoch;

/**
 * Retour en arrière annoncé par le service (base restaurée il y a moins de 7 jours, BACKUP-SPEC.md §10.2) : republier
 * l'état de ce poste est alors l'action recommandée (`SERVICE_RESTORED`). (fonction pure, testée)
 */
export const serviceRestored = (restoredAt: string | null, now: number): boolean =>
  !!restoredAt && now - Date.parse(restoredAt) < 7 * 86_400_000 && Date.parse(restoredAt) <= now;

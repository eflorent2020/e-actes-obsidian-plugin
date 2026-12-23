/**
 * Ce que la sauvegarde garde sur le poste, hors du coffre, dans IndexedDB d'Obsidian (BACKUP-SPEC.md §7.4,
 * BACKUP-CRYPTO.md §8.1) : la clé d'appareil (paire P-256, privée NON exportable, gardée telle quelle comme la clé
 * DPoP) et l'index local, chiffré. L'origine app://obsidian.md est commune à tous les coffres : chaque entrée porte
 * l'identifiant d'appareil du coffre (`state.authDeviceId`).
 */
import type { Bytes } from "./crypto";
import { generateKeyPair } from "./crypto";
import type { KeyValue } from "./local-index";
import type { DeviceKey } from "./mirror";

const DB_NAME = "e-actes-backup";
const KEYS = "device-keys";
const INDEX = "index";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      for (const name of [KEYS, INDEX]) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB indisponible"));
  });
}

async function withStore<T>(store: string, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = op(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB : échec"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB : abandon"));
    });
  } finally {
    db.close();
  }
}

/** Clé d'appareil de ce coffre ; créée si `create` et absente. */
export async function deviceKey(deviceId: string, create: boolean): Promise<DeviceKey | null> {
  const v = await withStore<DeviceKey | undefined>(KEYS, "readonly", (s) => s.get(deviceId));
  if (v?.privateKey && v.publicKey) return v;
  if (!create) return null;
  const k = await generateKeyPair();
  const key: DeviceKey = { privateKey: k.privateKey, publicKey: k.publicKey };
  await withStore(KEYS, "readwrite", (s) => s.put(key, deviceId));
  return key;
}

/** Oublie la clé d'appareil et l'index de ce coffre (appareil révoqué, sauvegarde désactivée). */
export async function forgetDevice(deviceId: string): Promise<void> {
  await withStore(KEYS, "readwrite", (s) => s.delete(deviceId));
  await withStore(INDEX, "readwrite", (s) => s.delete(IDBKeyRange.bound(`${deviceId}:`, `${deviceId}:￿`)));
}

/** L'index local de ce coffre dans IndexedDB (valeurs déjà chiffrées par LocalIndex). */
export class IndexedDbKeyValue implements KeyValue {
  constructor(private deviceId: string) {}
  private k = (key: string) => `${this.deviceId}:${key}`;
  async get(key: string): Promise<Bytes | null> {
    const v = await withStore<Uint8Array | undefined>(INDEX, "readonly", (s) => s.get(this.k(key)));
    return v instanceof Uint8Array ? v : null;
  }
  async put(key: string, value: Bytes): Promise<void> {
    await withStore(INDEX, "readwrite", (s) => s.put(value, this.k(key)));
  }
  async delete(key: string): Promise<void> {
    await withStore(INDEX, "readwrite", (s) => s.delete(this.k(key)));
  }
  async keys(): Promise<string[]> {
    const all = await withStore<IDBValidKey[]>(INDEX, "readonly", (s) => s.getAllKeys(IDBKeyRange.bound(`${this.deviceId}:`, `${this.deviceId}:￿`)));
    return all.map((k) => String(k).slice(this.deviceId.length + 1));
  }
}

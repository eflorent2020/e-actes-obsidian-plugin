import type { App } from "obsidian";
import type EActesPlugin from "../main";
import type { DpopKey } from "./jose";
import { DeviceCredentials, KeyStore, MigratingSecretStore, SecretStore } from "./credentials";

/**
 * Stockages réels des identifiants de l'appareil (PLAN-auth.md, T2) :
 * - clé DPoP : IndexedDB d'Obsidian (le `CryptoKey` non exportable y est conservé tel quel) ;
 * - jeton de rafraîchissement : stockage des secrets d'Obsidian (`app.secretStorage`, Obsidian 1.11.4 ou plus) ;
 *   avant 1.11.4, IndexedDB à côté de la clé. Le jeton est lié à la clé (DPoP) : sans elle il ne sert à rien, et
 *   qui lit l'une lit l'autre ; le stockage des secrets reste préférable (trousseau du système). Après la mise à jour
 *   d'Obsidian, le jeton passe d'IndexedDB au stockage des secrets à la première lecture (MigratingSecretStore).
 * L'origine app://obsidian.md est commune à tous les coffres : chaque entrée porte l'identifiant d'appareil du coffre
 * (`state.authDeviceId`, data.json), d'où une connexion (un appareil côté compte) par coffre.
 */

const DB_NAME = "e-actes-auth";
const DB_STORE = "dpop-keys";
const DB_SECRETS = "refresh-tokens";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      for (const name of [DB_STORE, DB_SECRETS]) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB indisponible"));
  });
}

/** Une opération sur le magasin des clés, base fermée ensuite. */
async function withStore<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest, store = DB_STORE): Promise<T> {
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

export class IndexedDbKeyStore implements KeyStore {
  constructor(private id: string) {}
  async load(): Promise<DpopKey | null> {
    const v = await withStore<DpopKey | undefined>("readonly", (s) => s.get(this.id));
    return v?.privateKey && v.publicJwk ? v : null;
  }
  async save(key: DpopKey): Promise<void> {
    await withStore("readwrite", (s) => s.put(key, this.id));
  }
  async remove(): Promise<void> {
    await withStore("readwrite", (s) => s.delete(this.id));
  }
}

/** Jeton de rafraîchissement dans IndexedDB (Obsidian avant 1.11.4, ou ancienne place avant la mise à jour). */
export class IndexedDbSecretStore implements SecretStore {
  constructor(private id: string) {}
  async get(): Promise<string | null> {
    const v = await withStore<unknown>("readonly", (s) => s.get(this.id), DB_SECRETS);
    return typeof v === "string" && v ? v : null;
  }
  async set(value: string): Promise<void> {
    await withStore("readwrite", (s) => s.put(value, this.id), DB_SECRETS);
  }
  async clear(): Promise<void> {
    await withStore("readwrite", (s) => s.delete(this.id), DB_SECRETS);
  }
}

/** Jeton de rafraîchissement dans le stockage des secrets d'Obsidian (pas de suppression : effacé par une valeur vide). */
export class ObsidianSecretStore implements SecretStore {
  constructor(private app: App, private id: string) {}
  async get(): Promise<string | null> {
    return this.app.secretStorage.getSecret(this.id) || null;
  }
  async set(value: string): Promise<void> {
    this.app.secretStorage.setSecret(this.id, value);
  }
  async clear(): Promise<void> {
    if (await this.get()) this.app.secretStorage.setSecret(this.id, "");
  }
}

/** Stockage des secrets d'Obsidian disponible (1.11.4 ou plus) ? */
export const hasSecretStorage = (app: App): boolean => typeof (app as Partial<App>).secretStorage?.getSecret === "function";

/** Identifiant d'appareil du coffre : 32 caractères hexadécimaux (minuscules : exigé pour l'id d'un secret). */
export function newDeviceId(random: (a: Uint8Array) => Uint8Array = (a) => globalThis.crypto.getRandomValues(a)): string {
  return Array.from(random(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Identifiant du secret (jeton de rafraîchissement) d'un appareil. (fonction pure, testée) */
export const refreshSecretId = (deviceId: string): string => `e-actes-refresh-${deviceId}`;

/**
 * Identifiants de l'appareil de ce coffre (Obsidian 1.9.0 ou plus). Crée l'identifiant d'appareil au premier appel.
 */
export async function deviceCredentials(plugin: EActesPlugin): Promise<DeviceCredentials> {
  if (!plugin.state.authDeviceId) {
    plugin.state.authDeviceId = newDeviceId();
    await plugin.saveSettings();
  }
  const id = plugin.state.authDeviceId;
  const idb = new IndexedDbSecretStore(id);
  const secrets = hasSecretStorage(plugin.app) ? new MigratingSecretStore(new ObsidianSecretStore(plugin.app, refreshSecretId(id)), idb) : idb;
  return new DeviceCredentials(new IndexedDbKeyStore(id), secrets);
}

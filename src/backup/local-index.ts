/**
 * Index local de la sauvegarde (BACKUP-SPEC.md §7.4) : pour chaque fichier connu, son identifiant, son chemin, sa
 * révision, son objet et l'état de base des fusions ; plus la tête vérifiée de la chaîne et le curseur du journal.
 * Hors du coffre (IndexedDB), nommé par l'appareil, **chiffré** par K_local (chemins et empreintes ne restent pas en
 * clair sur le disque). Reconstructible : perdu, il se refait depuis le miroir.
 */
import { Bytes, aesGcmDecrypt, aesGcmEncrypt, concat, enc, randomBytes, str } from "./crypto";
import { b64u, fromB64u } from "./api";

/** Stockage clé → octets (IndexedDB en production, mémoire en test). */
export interface KeyValue {
  get(key: string): Promise<Bytes | null>;
  put(key: string, value: Bytes): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/** Ce qui a été confirmé par un commit pour ce fichier : sert de base aux comparaisons et aux fusions. */
export interface Synced {
  path: string;
  revision: number;
  objectId: Bytes | null;
  objectEpoch: number | null;
  blobSha256: Bytes | null;
  encryptedSize: number | null;
  contentMac: Bytes | null;
  size: number | null;
  mtime: number | null;
  deleted: boolean;
}

export interface FileRecord {
  fileId: string;
  /** Chemin actuel sur le poste (peut différer de `synced.path` : renommage pas encore envoyé). */
  path: string;
  /** Dernier état confirmé par le miroir ; null pour un fichier jamais envoyé. */
  synced: Synced | null;
  /** Modifié sur le poste, pas encore confirmé par un commit. */
  dirty: boolean;
}

export interface ChainState {
  vaultId: string;
  n: number;
  token: Bytes | null;
  seq: number;
}

const HEAD_KEY = "head";
const fileKey = (fileId: string) => `f:${fileId}`;

/** Les octets d'un enregistrement en JSON (Uint8Array en base64url marqués). */
const toJson = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof Uint8Array ? { $b: b64u(x) } : x));
const fromJson = <T>(s: string): T => JSON.parse(s, (_k, x) => (x && typeof x === "object" && typeof x.$b === "string" ? fromB64u(x.$b) : x)) as T;

export class LocalIndex {
  private files = new Map<string, FileRecord>();
  private byPathKey = new Map<string, string>();
  private chain: ChainState | null = null;

  private constructor(private kv: KeyValue, private kLocal: Bytes) {}

  /**
   * Charge et déchiffre l'index (un enregistrement illisible est ignoré : il sera refait depuis le miroir). `older` :
   * les clés locales des époques précédentes, du plus récent au plus ancien ; après une rotation, un enregistrement
   * scellé sous l'une d'elles est relu puis réécrit sous la clé courante.
   */
  static async open(kv: KeyValue, kLocal: Bytes, older: Bytes[] = []): Promise<LocalIndex> {
    const idx = new LocalIndex(kv, kLocal);
    for (const key of await kv.keys()) {
      const v = await idx.readAny(key, older);
      if (v === null) continue;
      if (key === HEAD_KEY) idx.chain = v as ChainState;
      else if (key.startsWith("f:")) idx.remember(v as FileRecord);
    }
    return idx;
  }

  private aad = (key: string) => enc("local-index", str(key));

  private async readAny(key: string, older: Bytes[]): Promise<unknown> {
    const v = await this.read(key);
    if (v !== null || !older.length) return v;
    for (const k of older) {
      const old = await this.read(key, k);
      if (old === null) continue;
      await this.write(key, old); // réécrit sous la clé de l'époque courante
      return old;
    }
    return null;
  }

  private async read(key: string, kLocal: Bytes = this.kLocal): Promise<unknown> {
    const sealed = await this.kv.get(key);
    if (!sealed || sealed.length < 12 + 16) return null;
    try {
      return fromJson(new TextDecoder().decode(await aesGcmDecrypt(kLocal, sealed.subarray(0, 12), sealed.subarray(12), this.aad(key))));
    } catch {
      return null;
    }
  }

  private async write(key: string, value: unknown): Promise<void> {
    const nonce = randomBytes(12);
    await this.kv.put(key, concat(nonce, await aesGcmEncrypt(this.kLocal, nonce, new TextEncoder().encode(toJson(value)), this.aad(key))));
  }

  private remember(r: FileRecord): void {
    const old = this.files.get(r.fileId);
    if (old) this.byPathKey.delete(old.path);
    this.files.set(r.fileId, r);
    this.byPathKey.set(r.path, r.fileId);
  }

  get head(): ChainState | null {
    return this.chain;
  }

  async setHead(h: ChainState): Promise<void> {
    this.chain = h;
    await this.write(HEAD_KEY, h);
  }

  byPath(path: string): FileRecord | undefined {
    const id = this.byPathKey.get(path);
    return id ? this.files.get(id) : undefined;
  }

  byId(fileId: string): FileRecord | undefined {
    return this.files.get(fileId);
  }

  all(): FileRecord[] {
    return [...this.files.values()];
  }

  dirty(): FileRecord[] {
    return this.all().filter((r) => r.dirty);
  }

  async put(r: FileRecord): Promise<void> {
    this.remember(r);
    await this.write(fileKey(r.fileId), r);
  }

  /** Fichier vu modifié (ou créé : nouvel identifiant aléatoire). */
  async markDirty(path: string, newFileId: () => string): Promise<FileRecord> {
    const r = this.byPath(path) ?? { fileId: newFileId(), path, synced: null, dirty: true };
    r.dirty = true;
    await this.put(r);
    return r;
  }

  /** Renommage ou déplacement : même fichier (même identifiant), nouveau chemin, à envoyer. */
  async rename(oldPath: string, newPath: string, newFileId: () => string): Promise<FileRecord> {
    const r = this.byPath(oldPath);
    if (!r) return this.markDirty(newPath, newFileId);
    this.byPathKey.delete(oldPath);
    r.path = newPath;
    r.dirty = true;
    await this.put(r);
    return r;
  }

  /** Fichier jamais envoyé, supprimé sur le poste : oublié sans rien envoyer. */
  async forget(fileId: string): Promise<void> {
    const r = this.files.get(fileId);
    if (r) this.byPathKey.delete(r.path);
    this.files.delete(fileId);
    await this.kv.delete(fileKey(fileId));
  }
}

/** KeyValue en mémoire (tests). */
export class MemoryKeyValue implements KeyValue {
  readonly map = new Map<string, Bytes>();
  async get(key: string) {
    return this.map.get(key) ?? null;
  }
  async put(key: string, value: Bytes) {
    this.map.set(key, value);
  }
  async delete(key: string) {
    this.map.delete(key);
  }
  async keys() {
    return [...this.map.keys()];
  }
}

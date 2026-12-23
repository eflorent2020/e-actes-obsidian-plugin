/**
 * Métadonnées d'une entrée (BACKUP-CRYPTO.md §6) : CBOR du profil, chiffré par la clé de l'entrée, AAD liée aux champs
 * que le serveur manipule.
 *
 *   K_ent = HKDF(K_meta_e, info = enc("entry", vaultId, uint64(e), fileId))
 *   meta  = 0x01 ‖ 0x01 ‖ nonce (12) ‖ AES-GCM(K_ent, nonce, CBOR(meta_plain),
 *                                              AAD = enc("meta", vaultId, uint64(e), fileId, uint64(revision), uint64(n)))
 *
 * Table des champs de `meta_plain` (version de format 1) : numéros fixes, tous présents, `null` s'ils n'ont pas de
 * valeur. Une entrée supprimée a `objectId`, `objectEpoch`, `blobSha256`, `size`, `mtime`, `contentMac` à `null` ; une
 * entrée présente les a tous.
 */
import { Bytes, ProtocolError, concat, equal, randomBytes, toBigUint } from "./bytes";
import { CborMap, CborValue, decodeCbor, encodeCbor } from "./cbor";
import { FORMAT, SUITE, checkHeader, enc, u64 } from "./enc";
import { deriveEntryKey } from "./keys";
import { aesGcmDecrypt, aesGcmEncrypt } from "./primitives";

export interface MetaPlain {
  vaultId: Bytes;
  epoch: bigint;
  fileId: Bytes;
  revision: bigint;
  commit: bigint;
  deleted: boolean;
  objectId: Bytes | null;
  objectEpoch: bigint | null;
  blobSha256: Bytes | null;
  path: string;
  size: bigint | null;
  mtime: bigint | null;
  contentMac: Bytes | null;
}

/** Numéros des champs (version de format 1). */
export const META_FIELDS = {
  v: 0,
  vaultId: 1,
  epoch: 2,
  fileId: 3,
  revision: 4,
  commit: 5,
  deleted: 6,
  objectId: 7,
  objectEpoch: 8,
  blobSha256: 9,
  path: 10,
  size: 11,
  mtime: 12,
  contentMac: 13,
} as const;

const CONTENT_FIELDS = ["objectId", "objectEpoch", "blobSha256", "size", "mtime", "contentMac"] as const;

function checkShape(m: MetaPlain): void {
  const present = CONTENT_FIELDS.filter((k) => m[k] !== null).length;
  if (present !== (m.deleted ? 0 : CONTENT_FIELDS.length)) throw new ProtocolError("META_SHAPE");
}

export function encodeMeta(m: MetaPlain): Bytes {
  checkShape(m);
  if (m.path !== m.path.normalize("NFC")) throw new ProtocolError("META_NOT_NFC");
  const map: CborMap = new Map<number, CborValue>([
    [0, BigInt(1)],
    [1, m.vaultId],
    [2, toBigUint(m.epoch)],
    [3, m.fileId],
    [4, toBigUint(m.revision)],
    [5, toBigUint(m.commit)],
    [6, m.deleted],
    [7, m.objectId],
    [8, m.objectEpoch === null ? null : toBigUint(m.objectEpoch)],
    [9, m.blobSha256],
    [10, m.path],
    [11, m.size === null ? null : toBigUint(m.size)],
    [12, m.mtime === null ? null : toBigUint(m.mtime)],
    [13, m.contentMac],
  ]);
  return encodeCbor(map);
}

const isBytes = (v: CborValue, n: number): v is Bytes => v instanceof Uint8Array && v.length === n;
const isUint = (v: CborValue): v is bigint => typeof v === "bigint" && v >= BigInt(0);

function field<T>(map: CborMap, key: number, ok: (v: CborValue) => boolean, nullable = false): T {
  const v = map.get(key) as CborValue;
  if (nullable && v === null) return null as T;
  if (!ok(v)) throw new ProtocolError("META_FIELD", String(key));
  return v as T;
}

export function decodeMeta(b: Bytes): MetaPlain {
  const map = decodeCbor(b);
  if (!(map instanceof Map) || map.size !== 14 || [...map.keys()].some((k, i) => k !== i)) throw new ProtocolError("META_FIELDS");
  if (map.get(0) !== BigInt(1)) throw new ProtocolError("UNKNOWN_VERSION", "meta v");
  const m: MetaPlain = {
    vaultId: field(map, 1, (v) => isBytes(v, 16)),
    epoch: field(map, 2, isUint),
    fileId: field(map, 3, (v) => isBytes(v, 16)),
    revision: field(map, 4, isUint),
    commit: field(map, 5, isUint),
    deleted: field(map, 6, (v) => typeof v === "boolean"),
    objectId: field(map, 7, (v) => isBytes(v, 16), true),
    objectEpoch: field(map, 8, isUint, true),
    blobSha256: field(map, 9, (v) => isBytes(v, 32), true),
    path: field(map, 10, (v) => typeof v === "string"),
    size: field(map, 11, isUint, true),
    mtime: field(map, 12, isUint, true),
    contentMac: field(map, 13, (v) => isBytes(v, 32), true),
  };
  checkShape(m);
  return m;
}

const metaAad = (m: { vaultId: Bytes; epoch: bigint; fileId: Bytes; revision: bigint; commit: bigint }): Bytes =>
  enc("meta", m.vaultId, u64(m.epoch), m.fileId, u64(m.revision), u64(m.commit));

export async function encryptMeta(kMeta: Bytes, m: MetaPlain, nonce: Bytes = randomBytes(12)): Promise<Bytes> {
  const k = await deriveEntryKey(kMeta, m.vaultId, m.epoch, m.fileId);
  const sealed = await aesGcmEncrypt(k, nonce, encodeMeta(m), metaAad(m));
  return concat(Uint8Array.of(FORMAT, SUITE), nonce, sealed);
}

/** Champs visibles du serveur pour une entrée (`GET /changes`). */
export interface VisibleEntry {
  vaultId: Bytes;
  epoch: bigint;
  fileId: Bytes;
  revision: bigint;
  commit: bigint;
  deleted: boolean;
  objectId: Bytes | null;
}

const sameBytes = (a: Bytes | null, b: Bytes | null) => (a === null || b === null ? a === b : equal(a, b));

/** Déchiffre et vérifie que chaque champ visible est égal à sa copie chiffrée ; sinon, l'entrée est refusée. */
export async function decryptMeta(kMeta: Bytes, visible: VisibleEntry, meta: Bytes): Promise<MetaPlain> {
  checkHeader(meta, 2 + 12 + 16);
  const k = await deriveEntryKey(kMeta, visible.vaultId, visible.epoch, visible.fileId);
  const m = decodeMeta(await aesGcmDecrypt(k, meta.subarray(2, 14), meta.subarray(14), metaAad(visible)));
  const same =
    equal(m.vaultId, visible.vaultId) &&
    m.epoch === visible.epoch &&
    equal(m.fileId, visible.fileId) &&
    m.revision === visible.revision &&
    m.commit === visible.commit &&
    m.deleted === visible.deleted &&
    sameBytes(m.objectId, visible.objectId);
  if (!same) throw new ProtocolError("META_MISMATCH");
  return m;
}

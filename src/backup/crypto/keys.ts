/**
 * Hiérarchie des clés (BACKUP-CRYPTO.md §3). Une étiquette par usage ; `info` lie toujours `vaultId` et l'époque :
 *
 *   K_x_e = HKDF(MK_e, info = enc(label, vaultId, uint64(e)))        label ∈ content, meta, chain, device-cert,
 *                                                                           keyring, local-index
 *   K_cmp = HKDF(MK_0, info = enc("compare", vaultId, uint64(0)))
 *   K_obj = HKDF(K_content_e, info = enc("obj", vaultId, uint64(e), objectId))
 *   K_ent = HKDF(K_meta_e,    info = enc("entry", vaultId, uint64(e), fileId))
 */
import { Bytes, expectLength } from "./bytes";
import { enc, u64 } from "./enc";
import { hkdf, hmac } from "./primitives";

export const EPOCH_LABELS = ["content", "meta", "chain", "device-cert", "keyring", "local-index"] as const;
export type EpochLabel = (typeof EPOCH_LABELS)[number];

export interface EpochKeys {
  content: Bytes;
  meta: Bytes;
  chain: Bytes;
  cert: Bytes;
  ring: Bytes;
  local: Bytes;
}

export function deriveEpochKey(mk: Bytes, vaultId: Bytes, epoch: bigint | number, label: EpochLabel | "compare"): Promise<Bytes> {
  expectLength(mk, 32, "MK");
  expectLength(vaultId, 16, "vaultId");
  return hkdf(mk, enc(label, vaultId, u64(epoch)));
}

export async function deriveEpochKeys(mk: Bytes, vaultId: Bytes, epoch: bigint | number): Promise<EpochKeys> {
  const [content, meta, chain, cert, ring, local] = await Promise.all(EPOCH_LABELS.map((l) => deriveEpochKey(mk, vaultId, epoch, l)));
  return { content, meta, chain, cert, ring, local };
}

/** K_cmp : dérivée de la clé de la première époque, ne tourne pas (comparaisons sur le poste seulement). */
export const deriveCompareKey = (mk0: Bytes, vaultId: Bytes): Promise<Bytes> => deriveEpochKey(mk0, vaultId, 0, "compare");

export function deriveObjectKey(kContent: Bytes, vaultId: Bytes, epoch: bigint | number, objectId: Bytes): Promise<Bytes> {
  expectLength(objectId, 16, "objectId");
  return hkdf(kContent, enc("obj", vaultId, u64(epoch), objectId));
}

export function deriveEntryKey(kMeta: Bytes, vaultId: Bytes, epoch: bigint | number, fileId: Bytes): Promise<Bytes> {
  expectLength(fileId, 16, "fileId");
  return hkdf(kMeta, enc("entry", vaultId, u64(epoch), fileId));
}

/** contentMac = HMAC(K_cmp, contenu) : comparaison de contenus sur le poste (BACKUP-CRYPTO.md §9). */
export const contentMac = (kCmp: Bytes, content: Bytes): Promise<Bytes> => hmac(kCmp, content);

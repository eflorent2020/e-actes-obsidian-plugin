/**
 * Objets (contenus, BACKUP-CRYPTO.md §5.1) :
 *
 *   K_obj = HKDF(K_content_e, info = enc("obj", vaultId, uint64(e), objectId))
 *   blob  = 0x01 ‖ 0x01 ‖ uint64(e) ‖ objectId (16) ‖ nonce (12)
 *           ‖ AES-GCM(K_obj, nonce, contenu, AAD = enc("object", vaultId, uint64(e), objectId))
 *
 * `objectId` est aléatoire et neuf à chaque envoi : chaque K_obj ne chiffre qu'un contenu, une fois.
 */
import { Bytes, ProtocolError, concat, equal, expectLength, randomBytes, readUint64be, toBigUint } from "./bytes";
import { FORMAT, SUITE, checkHeader, enc, u64 } from "./enc";
import { deriveObjectKey } from "./keys";
import { aesGcmDecrypt, aesGcmEncrypt } from "./primitives";

const HEADER = 2 + 8 + 16 + 12;

const objectAad = (vaultId: Bytes, epoch: bigint, objectId: Bytes): Bytes => enc("object", vaultId, u64(epoch), objectId);

export async function encryptObject(kContent: Bytes, vaultId: Bytes, epoch: bigint | number, objectId: Bytes, content: Bytes, nonce: Bytes = randomBytes(12)): Promise<Bytes> {
  const e = toBigUint(epoch);
  expectLength(objectId, 16, "objectId");
  const k = await deriveObjectKey(kContent, vaultId, e, objectId);
  const sealed = await aesGcmEncrypt(k, nonce, content, objectAad(vaultId, e, objectId));
  return concat(Uint8Array.of(FORMAT, SUITE), u64(e), objectId, nonce, sealed);
}

/** En-tête d'un objet (lu avant de choisir la clé de l'époque). */
export function objectHeader(blob: Bytes): { epoch: bigint; objectId: Bytes } {
  checkHeader(blob, HEADER + 16);
  return { epoch: readUint64be(blob, 2), objectId: blob.slice(10, 26) };
}

/**
 * Déchiffre un objet attendu (`objectId` connu par les métadonnées vérifiées) ; `kContent` est la clé de contenu de
 * l'époque inscrite dans l'en-tête. Un objet d'un autre identifiant ou d'une autre époque est refusé.
 */
export async function decryptObject(kContent: Bytes, vaultId: Bytes, expected: { objectId: Bytes; epoch: bigint | number }, blob: Bytes): Promise<Bytes> {
  const h = objectHeader(blob);
  if (!equal(h.objectId, expected.objectId) || h.epoch !== toBigUint(expected.epoch)) throw new ProtocolError("OBJECT_MISMATCH");
  const k = await deriveObjectKey(kContent, vaultId, h.epoch, h.objectId);
  return aesGcmDecrypt(k, blob.subarray(26, 38), blob.subarray(HEADER), objectAad(vaultId, h.epoch, h.objectId));
}

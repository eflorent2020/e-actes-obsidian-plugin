/**
 * Trousseau d'une époque (BACKUP-CRYPTO.md §4.3) :
 *
 *   header_e = enc("keyring", vaultId, uint64(e), SHA-256(RecPub), uint64(nb appareils),
 *                  puis pour chaque appareil, trié par deviceId : deviceId, SHA-256(DevPub))
 *   tag_e    = HMAC(K_cert_e, header_e)
 *   prev_e   = 0x01 ‖ 0x01 ‖ nonce ‖ AES-GCM(K_ring_e, nonce, MK_{e-1}, AAD = enc("prev", vaultId, uint64(e)))   (e > 0)
 */
import { Bytes, ProtocolError, compareBytes, concat, equal, expectLength, randomBytes } from "./bytes";
import { FORMAT, SUITE, checkHeader, enc, u64 } from "./enc";
import { aesGcmDecrypt, aesGcmEncrypt, hmac, sha256 } from "./primitives";

export interface DeviceKey {
  deviceId: Bytes;
  publicKey: Bytes;
}

export async function keyringHeader(vaultId: Bytes, epoch: bigint | number, recPub: Bytes, devices: DeviceKey[]): Promise<Bytes> {
  expectLength(recPub, 65, "RecPub");
  const sorted = [...devices].sort((a, b) => compareBytes(a.deviceId, b.deviceId));
  sorted.forEach((d, i) => {
    expectLength(d.deviceId, 16, "deviceId");
    expectLength(d.publicKey, 65, "DevPub");
    if (i && equal(sorted[i - 1].deviceId, d.deviceId)) throw new ProtocolError("DUPLICATE_DEVICE");
  });
  const fields = await Promise.all(sorted.map(async (d) => [d.deviceId, await sha256(d.publicKey)]));
  return enc("keyring", vaultId, u64(epoch), await sha256(recPub), u64(sorted.length), ...fields.flat());
}

export const keyringTag = (kCert: Bytes, header: Bytes): Promise<Bytes> => hmac(kCert, header);

/** Vérifie `tag_e` avant toute utilisation du trousseau ; un en-tête modifié ou une clé substituée est refusé. */
export async function verifyKeyringTag(kCert: Bytes, header: Bytes, tag: Bytes): Promise<void> {
  if (!equal(await keyringTag(kCert, header), tag)) throw new ProtocolError("KEYRING_TAG");
}

const prevAad = (vaultId: Bytes, epoch: bigint | number) => enc("prev", vaultId, u64(epoch));

export async function sealPrevious(kRing: Bytes, vaultId: Bytes, epoch: bigint | number, previousMk: Bytes, nonce: Bytes = randomBytes(12)): Promise<Bytes> {
  if (BigInt(epoch) < BigInt(1)) throw new ProtocolError("NO_PREVIOUS_EPOCH");
  expectLength(previousMk, 32, "MK");
  return concat(Uint8Array.of(FORMAT, SUITE), nonce, await aesGcmEncrypt(kRing, nonce, previousMk, prevAad(vaultId, epoch)));
}

export async function openPrevious(kRing: Bytes, vaultId: Bytes, epoch: bigint | number, prev: Bytes): Promise<Bytes> {
  checkHeader(prev, 2 + 12 + 32 + 16);
  return aesGcmDecrypt(kRing, prev.subarray(2, 14), prev.subarray(14), prevAad(vaultId, epoch));
}

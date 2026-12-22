/**
 * Enveloppe vers une clé publique P-256 (« ECIES », BACKUP-CRYPTO.md §4.2) :
 *
 *   eph = paire éphémère ; Z = ECDH(eph.priv, Pub)
 *   K   = HKDF(Z, info = enc("ecies", ctx, eph.pub, Pub))
 *   env = 0x01 ‖ 0x01 ‖ eph.pub (65) ‖ nonce (12) ‖ AES-GCM(K, nonce, message, AAD = enc("ecies", ctx))
 *
 * `ctx` lie l'enveloppe à son usage : enc("wrap-rec", vaultId, uint64(e)) ou enc("wrap-dev", vaultId, uint64(e),
 * deviceId).
 */
import { Bytes, concat, randomBytes } from "./bytes";
import { FORMAT, SUITE, checkHeader, enc, u64 } from "./enc";
import { aesGcmDecrypt, aesGcmEncrypt, ecdh, generateKeyPair, hkdf, importScalar } from "./primitives";

/** Aléas fixés par les vecteurs de test ; jamais en production. */
export interface WrapFixed {
  ephScalar?: Bytes;
  nonce?: Bytes;
}

export const recoveryContext = (vaultId: Bytes, epoch: bigint | number): Bytes => enc("wrap-rec", vaultId, u64(epoch));
export const deviceContext = (vaultId: Bytes, epoch: bigint | number, deviceId: Bytes): Bytes => enc("wrap-dev", vaultId, u64(epoch), deviceId);

export async function wrap(recipientPub: Bytes, message: Bytes, ctx: Bytes, fixed: WrapFixed = {}): Promise<Bytes> {
  const eph = fixed.ephScalar ? await importScalar(fixed.ephScalar) : await generateKeyPair();
  const z = await ecdh(eph.privateKey, recipientPub);
  const k = await hkdf(z, enc("ecies", ctx, eph.publicKey, recipientPub));
  const nonce = fixed.nonce ?? randomBytes(12);
  const sealed = await aesGcmEncrypt(k, nonce, message, enc("ecies", ctx));
  return concat(Uint8Array.of(FORMAT, SUITE), eph.publicKey, nonce, sealed);
}

export async function unwrap(privateKey: CryptoKey, ownPub: Bytes, env: Bytes, ctx: Bytes): Promise<Bytes> {
  checkHeader(env, 2 + 65 + 12 + 16);
  const ephPub = env.subarray(2, 67);
  const nonce = env.subarray(67, 79);
  const z = await ecdh(privateKey, ephPub);
  const k = await hkdf(z, enc("ecies", ctx, ephPub, ownPub));
  return aesGcmDecrypt(k, nonce, env.subarray(79), enc("ecies", ctx));
}

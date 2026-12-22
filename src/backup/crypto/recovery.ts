/**
 * Clé de secours (BACKUP-CRYPTO.md §4.1), dérivée de l'entropie de la phrase de récupération et liée au coffre :
 *
 *   pour c = 0, 1, … : d = HKDF(entropie, info = enc("recovery-key", vaultId, uint64(c)), 32 octets), big-endian
 *                      retenir le premier d tel que 1 ≤ d < n
 *   RecPriv = d ; RecPub = d·G (non compressée, 65 octets)
 */
import { Bytes, ProtocolError, expectLength } from "./bytes";
import { enc, u64 } from "./enc";
import { bigFromBytes, isValidScalar } from "./p256";
import { hkdf, importScalar } from "./primitives";

const MAX_TRIES = 64; // probabilité d'un rejet : ~2^-32 par essai

/** Premier candidat valide d'une suite (séparé pour être testé avec des candidats choisis). */
export function pickScalar(candidates: Bytes[]): { d: Bytes; counter: number } {
  const i = candidates.findIndex((c) => isValidScalar(bigFromBytes(c)));
  if (i < 0) throw new ProtocolError("NO_VALID_SCALAR");
  return { d: candidates[i], counter: i };
}

export async function recoveryScalar(entropy: Bytes, vaultId: Bytes): Promise<{ d: Bytes; counter: number }> {
  expectLength(entropy, 16, "entropie");
  expectLength(vaultId, 16, "vaultId");
  for (let c = 0; c < MAX_TRIES; c++) {
    const d = await hkdf(entropy, enc("recovery-key", vaultId, u64(c)));
    if (isValidScalar(bigFromBytes(d))) return { d, counter: c };
  }
  throw new ProtocolError("NO_VALID_SCALAR");
}

/** Paire de secours : clé privée ECDH non exportable (WebCrypto) et clé publique `RecPub`. */
export async function recoveryKeyPair(entropy: Bytes, vaultId: Bytes): Promise<{ privateKey: CryptoKey; publicKey: Bytes }> {
  const { d } = await recoveryScalar(entropy, vaultId);
  return importScalar(d);
}

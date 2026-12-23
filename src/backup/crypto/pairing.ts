/**
 * Appairage d'un nouvel appareil (BACKUP-CRYPTO.md §8.2). Le code (10 caractères, 50 bits, alphabet Crockford sans
 * ambiguïté) est affiché par l'appareil autorisé et saisi par l'avocat sur le nouveau :
 *
 *   K_pair = HKDF(code canonique en ASCII, info = enc("pair", vaultId, requestId))
 *   tag    = HMAC(K_pair, enc("pair-key", vaultId, requestId, deviceId, DevPub))
 */
import { Bytes, ProtocolError, equal, expectLength, randomBytes } from "./bytes";
import { enc } from "./enc";
import { hkdf, hmac } from "./primitives";

export const PAIRING_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford : ni I, L, O, U
export const PAIRING_LENGTH = 10;

/** Code à afficher, groupé par 5 (`ABCDE-FGHJK`) ; 256 étant un multiple de 32, chaque caractère est uniforme. */
export function generatePairingCode(random: Bytes = randomBytes(PAIRING_LENGTH)): string {
  expectLength(random, PAIRING_LENGTH, "aléa du code");
  const code = Array.from(random, (b) => PAIRING_ALPHABET[b & 31]).join("");
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** Code saisi → forme canonique : majuscules, sans espaces ni tirets ; O → 0, I et L → 1 (Crockford). */
export function normalizePairingCode(typed: string): string {
  const c = typed
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (c.length !== PAIRING_LENGTH || [...c].some((ch) => !PAIRING_ALPHABET.includes(ch))) throw new ProtocolError("BAD_PAIRING_CODE");
  return c;
}

export function pairingKey(code: string, vaultId: Bytes, requestId: Bytes): Promise<Bytes> {
  expectLength(vaultId, 16, "vaultId");
  expectLength(requestId, 16, "requestId");
  return hkdf(new TextEncoder().encode(normalizePairingCode(code)), enc("pair", vaultId, requestId));
}

export async function pairingTag(code: string, vaultId: Bytes, requestId: Bytes, deviceId: Bytes, devPub: Bytes): Promise<Bytes> {
  expectLength(deviceId, 16, "deviceId");
  expectLength(devPub, 65, "DevPub");
  return hmac(await pairingKey(code, vaultId, requestId), enc("pair-key", vaultId, requestId, deviceId, devPub));
}

/** Vérification par l'appareil autorisé : un tag faux (code faux, clé substituée) est refusé. */
export async function verifyPairingTag(code: string, vaultId: Bytes, requestId: Bytes, deviceId: Bytes, devPub: Bytes, tag: Bytes): Promise<void> {
  if (!equal(await pairingTag(code, vaultId, requestId, deviceId, devPub), tag)) throw new ProtocolError("PAIRING_TAG");
}

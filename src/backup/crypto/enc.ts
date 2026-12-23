/**
 * Encodage canonique à longueurs préfixées (BACKUP-CRYPTO.md §2) de toute donnée liée : AAD, `info` de HKDF, corps MAC.
 *
 *   enc(label, f1, f2, …) = LP("eab1") ‖ LP(label) ‖ LP(f1) ‖ LP(f2) ‖ …      LP(x) = uint32be(len(x)) ‖ x
 *
 * Champs : octets bruts ; entiers par `u64` (8 octets big-endian), booléens par `bool` (un octet), chaînes par `str`
 * (UTF-8 NFC). Un champ absent est une chaîne d'octets vide (`NONE`), jamais `null`.
 */
import { Bytes, ProtocolError, concat, uint32be, uint64be, utf8 } from "./bytes";

const DOMAIN = utf8("eab1");

export const NONE: Bytes = new Uint8Array(0);

export const lp = (x: Bytes): Bytes => concat(uint32be(x.length), x);

export function enc(label: string, ...fields: Bytes[]): Bytes {
  return concat(lp(DOMAIN), lp(utf8(label)), ...fields.map(lp));
}

/**
 * Relit `enc(label, f1, f2, …)` : les champs, ou un refus si les octets ne sont pas exactement cette étiquette suivie
 * de champs bien formés (tronqué, octets en trop, autre domaine ou étiquette).
 */
export function decodeEnc(label: string, b: Bytes): Bytes[] {
  const parts: Bytes[] = [];
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let pos = 0;
  while (pos < b.length) {
    if (b.length - pos < 4) throw new ProtocolError("BAD_ENC");
    const len = dv.getUint32(pos);
    pos += 4;
    if (len > b.length - pos) throw new ProtocolError("BAD_ENC");
    parts.push(b.slice(pos, pos + len));
    pos += len;
  }
  const same = (x: Bytes | undefined, y: Bytes) => !!x && x.length === y.length && x.every((v, i) => v === y[i]);
  if (!same(parts[0], DOMAIN) || !same(parts[1], utf8(label))) throw new ProtocolError("BAD_ENC");
  return parts.slice(2);
}

export const u64 = uint64be;
export const str = utf8;
export const bool = (b: boolean): Bytes => Uint8Array.of(b ? 1 : 0);

/** Octet de version de format et octet de suite (0x01 = AES-256-GCM / HKDF-SHA-256 / HMAC-SHA-256 / P-256). */
export const FORMAT = 0x01;
export const SUITE = 0x01;

/** Vérifie l'en-tête version ‖ suite d'un chiffré ; toute valeur inconnue est refusée (pas de repli). */
export function checkHeader(b: Uint8Array, minLength: number): void {
  if (b.length < minLength) throw new ProtocolError("TRUNCATED");
  if (b[0] !== FORMAT || b[1] !== SUITE) throw new ProtocolError("UNKNOWN_VERSION");
}

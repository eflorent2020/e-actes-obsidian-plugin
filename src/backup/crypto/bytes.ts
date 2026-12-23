/**
 * Octets du protocole de sauvegarde (BACKUP-CRYPTO.md §2) : concaténation, hexadécimal, entiers big-endian, UTF-8 NFC.
 * Fonctions pures, sans dépendance. Les entiers qui peuvent dépasser 2^53 − 1 sont des `bigint`.
 */

export type Bytes = Uint8Array;

export class ProtocolError extends Error {
  constructor(readonly code: string, message?: string) {
    super(message ? `${code} : ${message}` : code);
    this.name = "ProtocolError";
  }
}

export function concat(...parts: Bytes[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function toHex(b: Bytes): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function fromHex(h: string): Bytes {
  if (h.length % 2 || /[^0-9a-f]/i.test(h)) throw new ProtocolError("BAD_HEX");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(2 * i, 2), 16);
  return out;
}

/** Égalité en temps constant (pour la longueur donnée). */
export function equal(a: Bytes, b: Bytes): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

/** Ordre lexicographique des octets (tri des identifiants). */
export function compareBytes(a: Bytes, b: Bytes): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

const U64_MAX = BigInt("0xffffffffffffffff");

export function uint32be(n: number): Bytes {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new ProtocolError("BAD_UINT32", String(n));
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n);
  return out;
}

/** Entier non signé sur 8 octets big-endian ; `number` accepté s'il est un entier sûr. */
export function uint64be(n: bigint | number): Bytes {
  const v = toBigUint(n);
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, v);
  return out;
}

export function readUint64be(b: Bytes, offset = 0): bigint {
  return new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(offset);
}

export function toBigUint(n: bigint | number): bigint {
  if (typeof n === "number" && !Number.isSafeInteger(n)) throw new ProtocolError("BAD_UINT64", String(n));
  const v = BigInt(n);
  if (v < BigInt(0) || v > U64_MAX) throw new ProtocolError("BAD_UINT64", String(n));
  return v;
}

/** Chaîne en UTF-8 après normalisation NFC (BACKUP-CRYPTO.md §2). */
export function utf8(s: string): Bytes {
  return new TextEncoder().encode(s.normalize("NFC"));
}

/** Décodage UTF-8 strict : une séquence invalide est refusée. */
export function fromUtf8(b: Bytes): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b);
  } catch {
    throw new ProtocolError("BAD_UTF8");
  }
}

export function randomBytes(n: number): Bytes {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

/** Identifiant aléatoire de 16 octets (`fileId`, `objectId`, `requestId`). */
export const randomId = (): Bytes => randomBytes(16);

export function expectLength(b: Bytes, n: number, what: string): Bytes {
  if (!(b instanceof Uint8Array) || b.length !== n) throw new ProtocolError("BAD_LENGTH", `${what} : ${n} octets attendus`);
  return b;
}

/**
 * Profil CBOR du protocole (BACKUP-CRYPTO.md §2) : sous-ensemble strict de RFC 8949 §4.2.1.
 *
 * - Types : entier (bigint ; `number` accepté à l'encodage s'il est un entier sûr), booléen, null, chaîne d'octets,
 *   chaîne de texte (UTF-8, NFC), tableau, map.
 * - Clés de map : petits entiers 0 à 23, en ordre croissant (objet `CborMap` : Map<number, CborValue>).
 * - Interdits : flottants, tags, longueurs indéfinies, `undefined`, valeurs simples autres que true / false / null.
 * - Décodage strict : l'entrée est réencodée et comparée octet à octet (encodage non minimal, clés dans le désordre
 *   ou dupliquées : refus) ; octets en trop refusés.
 */
import { Bytes, ProtocolError, concat, equal, fromUtf8, utf8 } from "./bytes";

export type CborMap = Map<number, CborValue>;
export type CborValue = null | boolean | bigint | number | Bytes | string | CborValue[] | CborMap;

const MAX_DEPTH = 16;
const B = (n: number) => BigInt(n);

function head(major: number, v: bigint): Bytes {
  const m = major << 5;
  if (v < B(24)) return Uint8Array.of(m | Number(v));
  if (v < B(0x100)) return Uint8Array.of(m | 24, Number(v));
  if (v < B(0x10000)) return Uint8Array.of(m | 25, Number(v >> B(8)), Number(v & B(0xff)));
  const big = v >= B(0x100000000);
  const out = new Uint8Array(big ? 9 : 5);
  const dv = new DataView(out.buffer);
  out[0] = m | (big ? 27 : 26);
  if (big) dv.setBigUint64(1, v);
  else dv.setUint32(1, Number(v));
  return out;
}

function encodeInt(v: bigint): Bytes {
  if (v >= B(0)) {
    if (v > BigInt("0xffffffffffffffff")) throw new ProtocolError("CBOR_RANGE");
    return head(0, v);
  }
  const n = -B(1) - v;
  if (n > BigInt("0xffffffffffffffff")) throw new ProtocolError("CBOR_RANGE");
  return head(1, n);
}

function encodeMap(m: CborMap, depth: number): Bytes {
  const keys = [...m.keys()];
  keys.forEach((k, i) => {
    if (!Number.isInteger(k) || k < 0 || k > 23) throw new ProtocolError("CBOR_KEY", String(k));
    if (i && keys[i - 1] >= k) throw new ProtocolError("CBOR_KEY_ORDER");
  });
  return concat(head(5, B(keys.length)), ...keys.flatMap((k) => [head(0, B(k)), encodeAt(m.get(k) as CborValue, depth + 1)]));
}

function encodeText(s: string): Bytes {
  if (s !== s.normalize("NFC")) throw new ProtocolError("CBOR_NOT_NFC");
  const b = utf8(s);
  return concat(head(3, B(b.length)), b);
}

function encodeAt(v: CborValue, depth: number): Bytes {
  if (depth > MAX_DEPTH) throw new ProtocolError("CBOR_DEPTH");
  if (v === null) return Uint8Array.of(0xf6);
  if (v === true) return Uint8Array.of(0xf5);
  if (v === false) return Uint8Array.of(0xf4);
  if (typeof v === "bigint") return encodeInt(v);
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v)) throw new ProtocolError("CBOR_NOT_INTEGER", String(v));
    return encodeInt(B(v));
  }
  if (v instanceof Uint8Array) return concat(head(2, B(v.length)), v);
  if (typeof v === "string") return encodeText(v);
  if (Array.isArray(v)) return concat(head(4, B(v.length)), ...v.map((x) => encodeAt(x, depth + 1)));
  if (v instanceof Map) return encodeMap(v, depth);
  throw new ProtocolError("CBOR_TYPE");
}

export function encodeCbor(v: CborValue): Bytes {
  return encodeAt(v, 0);
}

class Reader {
  pos = 0;
  constructor(readonly b: Bytes) {}

  take(n: number): Bytes {
    if (this.pos + n > this.b.length) throw new ProtocolError("CBOR_TRUNCATED");
    const out = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  /** Argument d'un en-tête (info additionnelle 0 à 27) ; longueurs indéfinies et valeurs réservées refusées. */
  arg(ai: number): bigint {
    if (ai < 24) return B(ai);
    const sizes: Record<number, number> = { 24: 1, 25: 2, 26: 4, 27: 8 };
    const n = sizes[ai];
    if (!n) throw new ProtocolError(ai === 31 ? "CBOR_INDEFINITE" : "CBOR_RESERVED");
    const raw = this.take(n);
    return raw.reduce((acc, x) => (acc << B(8)) | B(x), B(0));
  }

  length(ai: number): number {
    const n = this.arg(ai);
    if (n > B(this.b.length - this.pos)) throw new ProtocolError("CBOR_TRUNCATED");
    return Number(n);
  }
}

function decodeSimple(ai: number): CborValue {
  if (ai === 20) return false;
  if (ai === 21) return true;
  if (ai === 22) return null;
  throw new ProtocolError(ai >= 25 && ai <= 27 ? "CBOR_FLOAT" : "CBOR_SIMPLE");
}

function decodeMap(r: Reader, ai: number, depth: number): CborMap {
  const n = r.length(ai);
  const m: CborMap = new Map();
  for (let i = 0; i < n; i++) {
    const k = decodeAt(r, depth + 1);
    if (typeof k !== "bigint" || k > B(23)) throw new ProtocolError("CBOR_KEY");
    if (m.has(Number(k))) throw new ProtocolError("CBOR_DUPLICATE_KEY");
    m.set(Number(k), decodeAt(r, depth + 1));
  }
  return m;
}

function decodeAt(r: Reader, depth: number): CborValue {
  if (depth > MAX_DEPTH) throw new ProtocolError("CBOR_DEPTH");
  const ib = r.take(1)[0];
  const major = ib >> 5;
  const ai = ib & 0x1f;
  switch (major) {
    case 0:
      return r.arg(ai);
    case 1:
      return -B(1) - r.arg(ai);
    case 2:
      return r.take(r.length(ai)).slice();
    case 3:
      return fromUtf8(r.take(r.length(ai)));
    case 4:
      return Array.from({ length: r.length(ai) }, () => decodeAt(r, depth + 1));
    case 5:
      return decodeMap(r, ai, depth);
    case 6:
      throw new ProtocolError("CBOR_TAG");
    default:
      return decodeSimple(ai);
  }
}

/** Décodage strict : refuse tout ce que le réencodage ne reproduit pas à l'octet près. */
export function decodeCbor(b: Bytes): CborValue {
  const r = new Reader(b);
  const v = decodeAt(r, 0);
  if (r.pos !== b.length) throw new ProtocolError("CBOR_TRAILING");
  if (!equal(encodeCbor(v), b)) throw new ProtocolError("CBOR_NOT_CANONICAL");
  return v;
}

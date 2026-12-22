/**
 * Arithmétique P-256 minimale (multiplication du point de base) : sert seulement à calculer la clé publique d'un
 * scalaire connu (clé de secours dérivée de la phrase de récupération, clés éphémères fixées par les vecteurs de test),
 * pour l'importer ensuite dans WebCrypto en JWK (d, x, y). Tous les échanges de clés passent par WebCrypto.
 * Pas de temps constant : la clé de secours n'est calculée qu'à la création du miroir et à une récupération.
 */
import { Bytes, ProtocolError, concat } from "./bytes";

const H = (h: string) => BigInt("0x" + h);
export const P = H("ffffffff00000001000000000000000000000000ffffffffffffffffffffffff");
export const N = H("ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
const A = P - BigInt(3);
const G = { x: H("6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"), y: H("4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5") };

type Point = { x: bigint; y: bigint } | null;

const mod = (a: bigint, m = P) => ((a % m) + m) % m;

function inv(a: bigint, m = P): bigint {
  let [r0, r1, s0, s1] = [mod(a, m), m, BigInt(1), BigInt(0)];
  while (r1 !== BigInt(0)) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  return mod(s0, m);
}

function add(p: Point, q: Point): Point {
  if (!p) return q;
  if (!q) return p;
  if (p.x === q.x && mod(p.y + q.y) === BigInt(0)) return null;
  const l = p.x === q.x ? mod((BigInt(3) * p.x * p.x + A) * inv(BigInt(2) * p.y)) : mod((q.y - p.y) * inv(q.x - p.x));
  const x = mod(l * l - p.x - q.x);
  return { x, y: mod(l * (p.x - x) - p.y) };
}

function mulG(d: bigint): Point {
  let r: Point = null;
  let q: Point = G;
  for (let k = d; k > BigInt(0); k >>= BigInt(1)) {
    if (k & BigInt(1)) r = add(r, q);
    q = add(q, q);
  }
  return r;
}

export function bigFromBytes(b: Bytes): bigint {
  return b.reduce((acc, x) => (acc << BigInt(8)) | BigInt(x), BigInt(0));
}

export function bytes32(v: bigint): Bytes {
  const out = new Uint8Array(32);
  for (let i = 31, k = v; i >= 0; i--, k >>= BigInt(8)) out[i] = Number(k & BigInt(0xff));
  return out;
}

/** Scalaire valide : 1 ≤ d < n. */
export const isValidScalar = (d: bigint): boolean => d >= BigInt(1) && d < N;

/** Clé publique non compressée (SEC1 : 0x04 ‖ x ‖ y, 65 octets) du scalaire d. */
export function publicFromScalar(d: Bytes): Bytes {
  const k = bigFromBytes(d);
  if (!isValidScalar(k)) throw new ProtocolError("BAD_SCALAR");
  const pt = mulG(k) as { x: bigint; y: bigint };
  return concat(Uint8Array.of(4), bytes32(pt.x), bytes32(pt.y));
}

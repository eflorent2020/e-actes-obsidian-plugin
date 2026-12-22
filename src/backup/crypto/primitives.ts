/**
 * Primitives du protocole (BACKUP-CRYPTO.md §2), toutes par WebCrypto : HKDF-SHA-256 (sel = 32 octets nuls),
 * HMAC-SHA-256, SHA-256, AES-256-GCM (nonce 96 bits, tag 128 bits), ECDH P-256.
 */
import { Bytes, ProtocolError, expectLength } from "./bytes";
import { publicFromScalar } from "./p256";

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;
const ZERO_SALT = new Uint8Array(32);
const buf = (b: Bytes): ArrayBuffer => b.slice().buffer as ArrayBuffer;

export async function hkdf(ikm: Bytes, info: Bytes, length = 32): Promise<Bytes> {
  const key = await subtle().importKey("raw", buf(ikm), "HKDF", false, ["deriveBits"]);
  const bits = await subtle().deriveBits({ name: "HKDF", hash: "SHA-256", salt: buf(ZERO_SALT), info: buf(info) }, key, length * 8);
  return new Uint8Array(bits);
}

export async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  const k = await subtle().importKey("raw", buf(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await subtle().sign("HMAC", k, buf(data)));
}

export async function sha256(data: Bytes): Promise<Bytes> {
  return new Uint8Array(await subtle().digest("SHA-256", buf(data)));
}

async function aesKey(key: Bytes, use: KeyUsage): Promise<CryptoKey> {
  expectLength(key, 32, "clé AES-256");
  return subtle().importKey("raw", buf(key), "AES-GCM", false, [use]);
}

/** AES-256-GCM : chiffré ‖ tag (16 octets). */
export async function aesGcmEncrypt(key: Bytes, nonce: Bytes, plain: Bytes, aad: Bytes): Promise<Bytes> {
  expectLength(nonce, 12, "nonce");
  const ct = await subtle().encrypt({ name: "AES-GCM", iv: buf(nonce), additionalData: buf(aad), tagLength: 128 }, await aesKey(key, "encrypt"), buf(plain));
  return new Uint8Array(ct);
}

export async function aesGcmDecrypt(key: Bytes, nonce: Bytes, sealed: Bytes, aad: Bytes): Promise<Bytes> {
  expectLength(nonce, 12, "nonce");
  try {
    const pt = await subtle().decrypt({ name: "AES-GCM", iv: buf(nonce), additionalData: buf(aad), tagLength: 128 }, await aesKey(key, "decrypt"), buf(sealed));
    return new Uint8Array(pt);
  } catch {
    throw new ProtocolError("DECRYPT_FAILED");
  }
}

const b64url = (b: Bytes): string => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Importe une clé publique P-256 non compressée (65 octets) pour ECDH. */
export async function importPublic(pub: Bytes): Promise<CryptoKey> {
  expectLength(pub, 65, "clé publique P-256");
  if (pub[0] !== 4) throw new ProtocolError("BAD_PUBLIC_KEY");
  try {
    return await subtle().importKey("raw", buf(pub), { name: "ECDH", namedCurve: "P-256" }, true, []);
  } catch {
    throw new ProtocolError("BAD_PUBLIC_KEY");
  }
}

/** Importe un scalaire P-256 connu (32 octets) comme clé privée ECDH non exportable ; renvoie aussi sa clé publique. */
export async function importScalar(d: Bytes): Promise<{ privateKey: CryptoKey; publicKey: Bytes }> {
  expectLength(d, 32, "scalaire P-256");
  const pub = publicFromScalar(d);
  const jwk: JsonWebKey = { kty: "EC", crv: "P-256", d: b64url(d), x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33)), ext: false };
  const privateKey = await subtle().importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  return { privateKey, publicKey: pub };
}

/** Nouvelle paire P-256 ; la clé privée n'est pas exportable (clé d'appareil, clé éphémère). */
export async function generateKeyPair(): Promise<{ privateKey: CryptoKey; publicKey: Bytes }> {
  const kp = (await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])) as CryptoKeyPair;
  return { privateKey: kp.privateKey, publicKey: new Uint8Array(await subtle().exportKey("raw", kp.publicKey)) };
}

/** Secret partagé ECDH (coordonnée x, 32 octets). */
export async function ecdh(privateKey: CryptoKey, pub: Bytes): Promise<Bytes> {
  const bits = await subtle().deriveBits({ name: "ECDH", public: await importPublic(pub) }, privateKey, 256);
  return new Uint8Array(bits);
}

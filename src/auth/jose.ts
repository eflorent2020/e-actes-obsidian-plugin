/**
 * JOSE minimal pour DPoP (RFC 9449) : base64url, empreinte de clé (RFC 7638), `ath`, preuve DPoP signée en ES256.
 * WebCrypto seulement (aucune dépendance) ; sans « obsidian ». Contrat : DESIGN.md du dépôt alex-app.fr, §1.
 */

/** Clé publique P-256 au format JWK (membres utiles seulement). */
export interface EcPublicJwk {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
}

/** Clé DPoP : clé privée non exportable (signature) + sa clé publique en JWK. */
export interface DpopKey {
  privateKey: CryptoKey;
  publicJwk: EcPublicJwk;
}

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

/** Octets → base64url sans remplissage. (fonction pure, testée) */
export function b64url(bytes: Uint8Array | ArrayBuffer): string {
  const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (const b of a) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Texte (UTF-8) → base64url. (fonction pure, testée) */
export const b64urlText = (s: string): string => b64url(new TextEncoder().encode(s));

/** base64url(sha256(texte UTF-8)). */
export async function sha256b64url(s: string): Promise<string> {
  return b64url(await subtle().digest("SHA-256", new TextEncoder().encode(s)));
}

/** Clé publique réduite aux membres requis, dans l'ordre RFC 7638 (crv, kty, x, y). (fonction pure, testée) */
export function publicJwkOf(jwk: JsonWebKey): EcPublicJwk {
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.x || !jwk.y) throw new Error("clé DPoP : P-256 attendue");
  return { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y };
}

/** Empreinte RFC 7638 (`jkt`, `cnf.jkt`) : base64url(sha256('{"crv":…,"kty":"EC","x":…,"y":…}')). */
export function jwkThumbprint(jwk: EcPublicJwk): Promise<string> {
  return sha256b64url(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }));
}

/** `ath` d'une preuve : base64url(sha256(jeton d'accès)). */
export const accessTokenHash = (accessToken: string): Promise<string> => sha256b64url(accessToken);

/**
 * Nouvelle clé DPoP ES256 : clé privée NON exportable (elle signe, ne se lit jamais), clé publique en JWK.
 * À conserver telle quelle (IndexedDB accepte un CryptoKey) : PLAN-auth.md, T2.
 */
export async function generateDpopKey(): Promise<DpopKey> {
  const pair = (await subtle().generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])) as CryptoKeyPair;
  const publicJwk = publicJwkOf(await subtle().exportKey("jwk", pair.publicKey));
  return { privateKey: pair.privateKey, publicJwk };
}

/**
 * `htu` d'une adresse : sans requête ni fragment (RFC 9449 §4.2), le reste à l'identique (pas de barre ajoutée).
 * (fonction pure, testée)
 */
export function htuOf(url: string): string {
  const cut = url.search(/[?#]/);
  return cut < 0 ? url : url.slice(0, cut);
}

export interface ProofInput {
  /** Méthode HTTP (`POST`…). */
  htm: string;
  /** Adresse appelée ; requête et fragment retirés. */
  url: string;
  /** Dernier `DPoP-Nonce` reçu de ce serveur, s'il en envoie. */
  nonce?: string | null;
  /** Jeton d'accès présenté avec la preuve (appel d'un service) : ajoute `ath`. Absent au point de jeton. */
  accessToken?: string | null;
  /** Horloge (ms) et identifiant unique : injectables pour les tests. */
  now?: number;
  jti?: string;
}

/** En-tête et revendications d'une preuve DPoP (avant signature). (fonction pure sauf `ath`, testée) */
export async function proofParts(publicJwk: EcPublicJwk, p: ProofInput): Promise<{ header: Record<string, unknown>; claims: Record<string, unknown> }> {
  const header = { typ: "dpop+jwt", alg: "ES256", jwk: publicJwk };
  const claims: Record<string, unknown> = {
    jti: p.jti ?? globalThis.crypto.randomUUID(),
    htm: p.htm.toUpperCase(),
    htu: htuOf(p.url),
    iat: Math.floor((p.now ?? Date.now()) / 1000),
  };
  if (p.nonce) claims.nonce = p.nonce;
  if (p.accessToken) claims.ath = await accessTokenHash(p.accessToken);
  return { header, claims };
}

/**
 * Preuve DPoP (JWT compact) pour UNE requête, jamais réutilisée. La signature ECDSA de WebCrypto est déjà au format
 * `r||s` (64 octets) attendu par JWS.
 */
export async function dpopProof(key: DpopKey, p: ProofInput): Promise<string> {
  const { header, claims } = await proofParts(key.publicJwk, p);
  const input = `${b64urlText(JSON.stringify(header))}.${b64urlText(JSON.stringify(claims))}`;
  const sig = await subtle().sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, new TextEncoder().encode(input));
  return `${input}.${b64url(sig)}`;
}

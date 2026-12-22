import { test } from "node:test";
import * as assert from "node:assert/strict";
import { accessTokenHash, b64url, b64urlText, dpopProof, generateDpopKey, htuOf, jwkThumbprint, proofParts, publicJwkOf } from "../src/auth/jose";
import { authorizeUrl, checkCallback, pkcePair, randomB64url, redirectUriFor } from "../src/auth/pkce";
import { LOCAL, PRODUCTION } from "../src/auth/config";
import { DeviceCredentials, MemoryKeyStore, MemorySecretStore, MigratingSecretStore } from "../src/auth/credentials";
import { newDeviceId, refreshSecretId } from "../src/auth/storage";

// Compte e-actes.app (src/auth/) : JOSE minimal pour DPoP, PKCE, retour d'autorisation. PLAN-auth.md, T1.

const fromB64url = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const decodePart = (s: string): Record<string, unknown> => JSON.parse(new TextDecoder().decode(fromB64url(s)));

test("b64url : sans remplissage, alphabet URL", () => {
  assert.equal(b64url(new Uint8Array([])), "");
  assert.equal(b64url(new Uint8Array([0xfb, 0xff])), "-_8");
  assert.equal(b64url(new Uint8Array([1, 2, 3, 4]).buffer), "AQIDBA");
  assert.equal(b64urlText('{"a":1}'), "eyJhIjoxfQ");
  assert.match(randomB64url(), /^[A-Za-z0-9_-]{43}$/);
});

test("jwkThumbprint : vecteur de la RFC 9449 (§6.1)", async () => {
  const jwk = publicJwkOf({ kty: "EC", x: "l8tFrhx-34tV3hRICRDY9zCkDlpBhF42UQUfWVAWBFs", y: "9VE4jf_Ok_o64zbTTlcuNJajHmt6v9TDVrU0CdvGRDA", crv: "P-256" });
  assert.equal(await jwkThumbprint(jwk), "0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I");
  assert.throws(() => publicJwkOf({ kty: "RSA", n: "x", e: "AQAB" }), /P-256/);
});

test("pkcePair : vecteur de la RFC 7636 (annexe B)", async () => {
  const p = await pkcePair("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk");
  assert.equal(p.challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  assert.match((await pkcePair()).verifier, /^[A-Za-z0-9_-]{43}$/);
});

test("htuOf : requête et fragment retirés, le reste intact", () => {
  assert.equal(htuOf("https://mcp.e-actes.app/mcp"), "https://mcp.e-actes.app/mcp");
  assert.equal(htuOf("https://ocr.e-actes.app/v1/convert?x=1#f"), "https://ocr.e-actes.app/v1/convert");
  assert.equal(htuOf("https://api.e-actes.app/oauth/token#a?b"), "https://api.e-actes.app/oauth/token");
});

test("proofParts : en-tête dpop+jwt, htm / htu / iat, nonce et ath seulement s'ils sont donnés", async () => {
  const jwk = publicJwkOf({ kty: "EC", crv: "P-256", x: "X", y: "Y" });
  const token = await proofParts(jwk, { htm: "post", url: PRODUCTION.tokenEndpoint, now: 1_700_000_000_999, jti: "j1" });
  assert.deepEqual(token.header, { typ: "dpop+jwt", alg: "ES256", jwk: { kty: "EC", crv: "P-256", x: "X", y: "Y" } });
  assert.deepEqual(token.claims, { jti: "j1", htm: "POST", htu: "https://api.e-actes.app/oauth/token", iat: 1_700_000_000 });
  const call = await proofParts(jwk, { htm: "POST", url: "https://ocr.e-actes.app/v1/convert?a=b", nonce: "n1", accessToken: "tok", jti: "j2", now: 0 });
  assert.equal(call.claims.htu, "https://ocr.e-actes.app/v1/convert");
  assert.equal(call.claims.nonce, "n1");
  assert.equal(call.claims.ath, await accessTokenHash("tok"));
  assert.equal(call.claims.ath, "GnZ0607njffhrEOak8P6jjyUV4TU3sn9jjARc4svHWI", "base64url(sha256('tok'))");
  const fresh = await proofParts(jwk, { htm: "POST", url: "https://x" });
  assert.match(String(fresh.claims.jti), /^[0-9a-f-]{36}$/, "UUID par défaut");
});

test("dpopProof : JWT ES256 vérifiable avec la clé publique de l'en-tête ; jti unique ; clé privée non exportable", async () => {
  const key = await generateDpopKey();
  assert.equal(key.privateKey.extractable, false);
  const a = await dpopProof(key, { htm: "POST", url: PRODUCTION.mcpEndpoint, accessToken: "t" });
  const b = await dpopProof(key, { htm: "POST", url: PRODUCTION.mcpEndpoint, accessToken: "t" });
  const [h, c, s] = a.split(".");
  const header = decodePart(h);
  assert.equal(header.typ, "dpop+jwt");
  assert.equal(header.alg, "ES256");
  assert.deepEqual(Object.keys(header.jwk as object).sort(), ["crv", "kty", "x", "y"], "clé publique seulement");
  const sig = fromB64url(s);
  assert.equal(sig.length, 64, "signature r||s");
  const pub = await crypto.subtle.importKey("jwk", header.jwk as JsonWebKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, sig, new TextEncoder().encode(`${h}.${c}`)));
  assert.notEqual(decodePart(c).jti, decodePart(b.split(".")[1]).jti);
  assert.equal(await jwkThumbprint(header.jwk as never), await jwkThumbprint(key.publicJwk));
});

test("authorizeUrl : page de consentement, PKCE S256, dpop_jkt, les deux ressources", () => {
  const u = new URL(authorizeUrl(PRODUCTION, { redirectUri: redirectUriFor(51234), challenge: "C", state: "S", jkt: "J" }));
  assert.equal(`${u.origin}${u.pathname}`, "https://www.e-actes.app/autoriser");
  const q = u.searchParams;
  assert.equal(q.get("response_type"), "code");
  assert.equal(q.get("client_id"), "eactes-desktop");
  assert.equal(q.get("redirect_uri"), "http://127.0.0.1:51234/callback");
  assert.equal(q.get("code_challenge"), "C");
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.equal(q.get("state"), "S");
  assert.equal(q.get("dpop_jkt"), "J");
  assert.deepEqual(q.getAll("resource"), ["https://ocr.e-actes.app", "https://mcp.e-actes.app"]);
  assert.ok(authorizeUrl(LOCAL, { redirectUri: "r", challenge: "c", state: "s", jkt: "j", resources: ["x"] }).startsWith("http://localhost:8085/autoriser?"));
});

test("checkCallback : state et iss contrôlés, refus, erreur, code", () => {
  const iss = PRODUCTION.issuer;
  const q = (s: string) => new URLSearchParams(s);
  assert.deepEqual(checkCallback(q(`code=K&state=S&iss=${iss}`), "S", iss), { ok: true, code: "K" });
  assert.deepEqual(checkCallback(q(`code=K&state=X&iss=${iss}`), "S", iss), { ok: false, reason: "invalide", detail: "state" });
  assert.deepEqual(checkCallback(q("code=K&state=S&iss=https://evil"), "S", iss), { ok: false, reason: "invalide", detail: "iss" });
  assert.deepEqual(checkCallback(q("code=K&state=S"), "S", iss), { ok: false, reason: "invalide", detail: "iss" });
  assert.deepEqual(checkCallback(q("error=access_denied&state=S"), "S", iss), { ok: false, reason: "refus" });
  assert.deepEqual(checkCallback(q(`error=server_error&state=S&iss=${iss}`), "S", iss), { ok: false, reason: "erreur", detail: "server_error" });
  assert.deepEqual(checkCallback(q(`state=S&iss=${iss}`), "S", iss), { ok: false, reason: "invalide", detail: "code" });
});

test("DeviceCredentials : clé créée une fois puis réutilisée, jeton de rafraîchissement remplacé, effacement complet", async () => {
  const keys = new MemoryKeyStore();
  const secrets = new MemorySecretStore();
  let created = 0;
  const newKey = async () => (created++, generateDpopKey());
  const c = new DeviceCredentials(keys, secrets, newKey);
  assert.equal(await c.existingKey(), null, "pas de clé créée sans connexion");
  assert.equal(await c.isSignedIn(), false);
  const k = await c.ensureKey();
  assert.equal(await c.ensureKey(), k);
  assert.equal(await c.thumbprint(), await jwkThumbprint(k.publicJwk));
  assert.equal(await new DeviceCredentials(keys, secrets, newKey).ensureKey(), k, "clé relue du stockage, pas recréée");
  assert.equal(created, 1);
  assert.equal(await c.isSignedIn(), false, "clé sans jeton");
  await c.setRefreshToken("r1");
  await c.setRefreshToken("r2");
  assert.equal(await c.refreshToken(), "r2");
  assert.equal(await c.isSignedIn(), true);
  await c.clear();
  assert.equal(await c.refreshToken(), null);
  assert.equal(await keys.load(), null);
  assert.notEqual(await c.ensureKey(), k, "nouvelle clé après effacement (nouvel appareil)");
  assert.equal(created, 2);
});

test("stockage : identifiant d'appareil et du secret valides pour le stockage des secrets d'Obsidian", () => {
  const id = newDeviceId((a) => a.fill(0xab));
  assert.equal(id, "ab".repeat(16));
  assert.match(newDeviceId(), /^[0-9a-f]{32}$/);
  assert.match(refreshSecretId(id), /^[a-z0-9-]+$/);
});

test("MigratingSecretStore : jeton repris d'IndexedDB après la mise à jour d'Obsidian, puis seulement dans les secrets", async () => {
  const primary = new MemorySecretStore();
  const legacy = new MemorySecretStore();
  const m = new MigratingSecretStore(primary, legacy);
  assert.equal(await m.get(), null);
  await legacy.set("ancien");
  assert.equal(await m.get(), "ancien");
  assert.equal(await primary.get(), "ancien", "déplacé");
  assert.equal(await legacy.get(), null, "ancienne place vidée");
  await m.set("nouveau");
  assert.equal(await m.get(), "nouveau");
  await legacy.set("reste");
  assert.equal(await m.get(), "nouveau", "les secrets l'emportent");
  await m.clear();
  assert.equal(await primary.get(), null);
  assert.equal(await legacy.get(), null, "déconnexion : les deux places vidées");
});

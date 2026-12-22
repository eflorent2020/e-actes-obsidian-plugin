import { test } from "node:test";
import * as assert from "node:assert/strict";
import { accessTokenHash, b64url, b64urlText, dpopProof, generateDpopKey, htuOf, jwkThumbprint, proofParts, publicJwkOf } from "../src/auth/jose";
import { authorizeUrl, checkCallback, deviceHint, pkcePair, randomB64url, redirectUriFor } from "../src/auth/pkce";
import { LOCAL, PRODUCTION } from "../src/auth/config";
import { DeviceCredentials, MemoryKeyStore, MemorySecretStore, MigratingSecretStore } from "../src/auth/credentials";
import { newDeviceId, refreshSecretId } from "../src/auth/storage";
import { HttpFn, HttpRequest, TokenClient, TokenError, formBody, parseTokenResponse } from "../src/auth/token-client";
import { callbackPage, startLoopback } from "../src/auth/loopback";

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
  assert.equal(q.get("device_hint"), null, "pas de nom proposé sans deviceHint");
  const hinted = new URL(authorizeUrl(PRODUCTION, { redirectUri: "r", challenge: "c", state: "s", jkt: "j", deviceHint: "Cabinet — PC" }));
  assert.equal(hinted.searchParams.get("device_hint"), "Cabinet — PC");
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

// ------------------------------------------------------------------ T3 : point de jeton, adresse de bouclage

/** Faux point de jeton : exige un nonce, vérifie la preuve, renvoie un jeton par ressource. */
function fakeTokenServer() {
  const calls: { form: URLSearchParams; proof: Record<string, unknown> }[] = [];
  let nonce = "n1";
  const http: HttpFn = async (req) => {
    const form = new URLSearchParams(req.body);
    const proof = decodePart(req.headers.DPoP.split(".")[1]);
    calls.push({ form, proof });
    const reply = (status: number, body: unknown) => ({ status, text: JSON.stringify(body), header: (n: string) => (n.toLowerCase() === "dpop-nonce" ? nonce : null) });
    if (proof.nonce !== nonce) return reply(400, { error: "use_dpop_nonce", error_description: "nonce" });
    nonce = `n${calls.length + 1}`;
    if (form.get("refresh_token") === "mort") return reply(400, { error: "invalid_grant", error_description: "The grant is invalid, expired or revoked." });
    return reply(200, { access_token: `at-${form.get("resource")}`, token_type: "DPoP", expires_in: 300, refresh_token: `rt${calls.length}`, scope: "ocr:convert" });
  };
  return { http, calls };
}

test("parseTokenResponse : jetons, expiration, erreurs OAuth et réponses inattendues", () => {
  const ok = parseTokenResponse(200, JSON.stringify({ access_token: "a", token_type: "DPoP", expires_in: 300, refresh_token: "r", scope: "" }), 1000);
  assert.deepEqual(ok, { accessToken: "a", refreshToken: "r", expiresAt: 301_000, scope: "" });
  assert.throws(() => parseTokenResponse(400, '{"error":"invalid_grant","error_description":"x"}', 0), (e: TokenError) => e.code === "invalid_grant" && e.mustSignIn && e.message === "invalid_grant : x");
  assert.throws(() => parseTokenResponse(503, "<html>", 0), (e: TokenError) => e.code === "http_503" && !e.mustSignIn);
  assert.throws(() => parseTokenResponse(200, '{"access_token":"a","token_type":"Bearer","expires_in":1,"refresh_token":"r"}', 0), (e: TokenError) => e.code === "bad_response");
  assert.equal(formBody({ a: "x y", b: "é&" }), "a=x+y&b=%C3%A9%26");
});

test("TokenClient : nonce demandé puis repris, formulaire de l'échange et du rafraîchissement, preuve du point de jeton", async () => {
  const { http, calls } = fakeTokenServer();
  const key = await generateDpopKey();
  const client = new TokenClient(LOCAL, http, () => 5000);
  const t = await client.exchange(key, { code: "C", verifier: "V", redirectUri: "http://127.0.0.1:1/callback", resource: "https://ocr.e-actes.app" });
  assert.equal(calls.length, 2, "use_dpop_nonce : un seul nouvel essai");
  assert.equal(calls[0].proof.nonce, undefined);
  assert.equal(calls[1].proof.nonce, "n1");
  assert.deepEqual(Object.fromEntries(calls[1].form), { grant_type: "authorization_code", code: "C", redirect_uri: "http://127.0.0.1:1/callback", code_verifier: "V", client_id: "eactes-desktop", resource: "https://ocr.e-actes.app" });
  assert.equal(calls[1].proof.htu, "http://localhost:8085/api/oauth/token");
  assert.equal(calls[1].proof.htm, "POST");
  assert.equal(calls[1].proof.ath, undefined, "pas d'ath au point de jeton");
  assert.deepEqual(t, { accessToken: "at-https://ocr.e-actes.app", refreshToken: "rt2", expiresAt: 305_000, scope: "ocr:convert" });
  const r = await client.refresh(key, t.refreshToken, "https://mcp.e-actes.app");
  assert.equal(calls.length, 3, "nonce déjà connu : pas de nouvel essai");
  assert.equal(calls[2].proof.nonce, "n3");
  assert.deepEqual(Object.fromEntries(calls[2].form), { grant_type: "refresh_token", refresh_token: "rt2", client_id: "eactes-desktop", resource: "https://mcp.e-actes.app" });
  assert.equal(r.accessToken, "at-https://mcp.e-actes.app");
  await assert.rejects(client.refresh(key, "mort", "https://ocr.e-actes.app"), (e: TokenError) => e.mustSignIn);
});

test("TokenClient : serveur injoignable, nonce refusé deux fois, révocation", async () => {
  const key = await generateDpopKey();
  const down = new TokenClient(PRODUCTION, async () => { throw new Error("ECONNREFUSED"); });
  await assert.rejects(down.refresh(key, "r", "x"), (e: TokenError) => e.code === "network" && /ECONNREFUSED/.test(e.message));
  assert.equal(await down.revoke("r"), false);
  let n = 0;
  const stubborn = new TokenClient(PRODUCTION, async () => ({ status: 400, text: '{"error":"use_dpop_nonce"}', header: () => `x${++n}` }));
  await assert.rejects(stubborn.refresh(key, "r", "x"), (e: TokenError) => e.code === "use_dpop_nonce");
  assert.equal(n, 2);
  const seen: HttpRequest[] = [];
  const rev = new TokenClient(PRODUCTION, async (req) => (seen.push(req), { status: 200, text: "", header: () => null }));
  assert.equal(await rev.revoke("r1"), true);
  assert.equal(seen[0].url, "https://api.e-actes.app/oauth/revoke");
  assert.equal(seen[0].body, "token=r1&client_id=eactes-desktop");
  assert.equal(seen[0].headers.DPoP, undefined);
});

test("startLoopback : 127.0.0.1, port libre, /callback seulement, une réponse puis fermeture", async () => {
  const lb = await startLoopback(5000);
  assert.ok(lb.port > 0);
  const miss = await fetch(`http://127.0.0.1:${lb.port}/autre?code=x`);
  assert.equal(miss.status, 404);
  const hit = await fetch(`http://127.0.0.1:${lb.port}/callback?code=K&state=S`);
  assert.equal(hit.status, 200);
  assert.match(await hit.text(), /Connexion réussie/);
  const q = await lb.result;
  assert.equal(q.get("code"), "K");
  await assert.rejects(fetch(`http://127.0.0.1:${lb.port}/callback?code=K`), "fermé après le retour");
});

test("startLoopback : délai dépassé, annulation ; page d'échec", async () => {
  const slow = await startLoopback(20);
  await assert.rejects(slow.result, /délai dépassé/);
  const c = await startLoopback(5000);
  c.close();
  await assert.rejects(c.result, /annulée/);
  assert.match(callbackPage(false), /Connexion interrompue/);
});

test("deviceHint : « coffre — poste », suffixe réseau retiré, repli, 64 caractères au plus", () => {
  assert.equal(deviceHint("Cabinet Dupont", "PC-ACCUEIL"), "Cabinet Dupont — PC-ACCUEIL");
  assert.equal(deviceHint("  Cabinet   Dupont ", "macbook-de-marie.local"), "Cabinet Dupont — macbook-de-marie");
  assert.equal(deviceHint("Cabinet", ""), "Cabinet");
  assert.equal(deviceHint("", "PC"), "PC");
  assert.equal(deviceHint("", ""), "Obsidian");
  const long = deviceHint("C".repeat(80), "PC");
  assert.equal(long.length, 64);
  assert.ok(long.endsWith("…"));
});

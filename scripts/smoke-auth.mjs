#!/usr/bin/env node
/**
 * Essai réel du compte e-actes.app et des services, sans compte ni appareil connecté (PLAN-auth.md, T11) :
 *   npm run smoke-auth                 production (api, www, ocr, mcp .e-actes.app)
 *   npm run smoke-auth -- --local      pile locale (src/auth/config.ts LOCAL)
 * Site en mode privé : SITE_AUTH=utilisateur:mot-de-passe (identifiant du site privé, documenté avec le déploiement du dépôt e-actes.app).
 *
 * Contrôlé avec le vrai code du plugin (src/auth/, empaqueté par esbuild) :
 *  - métadonnées OAuth (RFC 8414) et clés publiques (JWKS) de l'API ;
 *  - point de jeton : preuve DPoP du plugin acceptée (nonce demandé, puis invalid_grant pour un jeton bidon) ;
 *  - client eactes-assistant (assistants MCP) connu du point de jeton, sans preuve ;
 *  - page de consentement /autoriser servie ;
 *  - mcp : 401 avec les défis DPoP ET Bearer ; ocr : 401 avec le défi DPoP.
 * Aucune donnée n'est envoyée ; code de sortie ≠ 0 si un contrôle échoue. Pas lancé par `npm run build` (réseau).
 */
import esbuild from "esbuild";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const local = process.argv.includes("--local");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "smoke-auth-"));
const bundle = path.join(out, "auth.cjs");
await esbuild.build({
  stdin: {
    contents: 'export * from "./src/auth/config"; export * from "./src/auth/jose"; export * from "./src/auth/token-client";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: bundle,
  logLevel: "error",
});
const auth = await import(bundle);
const ep = local ? auth.LOCAL : auth.PRODUCTION;
const siteAuth = process.env.SITE_AUTH ? { Authorization: `Basic ${Buffer.from(process.env.SITE_AUTH).toString("base64")}` } : {};

let failed = false;
const step = (ok, label, detail = "") => {
  console.log(`${ok ? "✔" : "✖"} ${label}${detail ? " — " + detail : ""}`);
  if (!ok) failed = true;
};
const attempt = async (label, fn) => {
  try {
    await fn();
  } catch (e) {
    step(false, label, e instanceof Error ? e.message : String(e));
  }
};
const http = async (req) => {
  const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
  const text = await r.text();
  return { status: r.status, text, header: (n) => r.headers.get(n) };
};
const form = (fields) => new URLSearchParams(fields).toString();

console.log(`Environnement : ${local ? "pile locale" : "production"} (${ep.issuer})`);

await attempt("métadonnées OAuth", async () => {
  const r = await fetch(`${ep.issuer}/.well-known/oauth-authorization-server`);
  const m = await r.json();
  step(r.status === 200 && m.issuer === ep.issuer && m.token_endpoint === ep.tokenEndpoint && m.code_challenge_methods_supported?.includes("S256"), "métadonnées OAuth (RFC 8414)", `issuer ${m.issuer}`);
});

await attempt("clés publiques", async () => {
  const r = await fetch(ep.jwksUri);
  const jwks = await r.json();
  const keys = jwks.keys ?? [];
  step(r.status === 200 && keys.length > 0 && keys.every((k) => k.kty === "EC" && k.crv === "P-256" && !("d" in k)), "clés publiques (JWKS)", `${keys.length} clé(s) ES256, aucune privée`);
});

await attempt("preuve DPoP du plugin", async () => {
  let calls = 0;
  const counted = async (req) => (calls++, http(req));
  const client = new auth.TokenClient(ep, counted);
  try {
    await client.refresh(await auth.generateDpopKey(), "jeton-bidon-smoke-auth", auth.RESOURCES.ocr);
    step(false, "preuve DPoP du plugin", "un jeton bidon a été accepté");
  } catch (e) {
    step(e instanceof auth.TokenError && e.code === "invalid_grant" && calls === 2, "preuve DPoP du plugin acceptée", `nonce demandé puis ${e.code ?? e.message} (${calls} appels)`);
  }
});

await attempt("client eactes-assistant", async () => {
  const r = await http({
    url: ep.tokenEndpoint,
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form({ grant_type: "refresh_token", refresh_token: "jeton-bidon-smoke-auth", client_id: "eactes-assistant" }),
  });
  const error = JSON.parse(r.text || "{}").error;
  step(error === "invalid_grant", "client eactes-assistant connu (sans preuve)", `réponse ${r.status} ${error}`);
});

await attempt("page de consentement", async () => {
  const r = await fetch(`${ep.consentPage}/`, { headers: siteAuth });
  step(r.status === 200, "page de consentement /autoriser", r.status === 401 ? "401 : site privé, définir SITE_AUTH" : `réponse ${r.status}`);
});

await attempt("mcp", async () => {
  const r = await fetch(ep.mcpEndpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' });
  const challenges = r.headers.get("www-authenticate") ?? "";
  step(r.status === 401 && /DPoP error="invalid_token"/.test(challenges) && /Bearer error="invalid_token"/.test(challenges), "mcp : 401, défis DPoP et Bearer", challenges);
});

await attempt("ocr", async () => {
  const r = await fetch(`${ep.services.ocr}/v1/convert`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const challenge = r.headers.get("www-authenticate") ?? "";
  step(r.status === 401 && /DPoP/.test(challenge), "ocr : 401, défi DPoP", challenge);
});

fs.rmSync(out, { recursive: true, force: true });
process.exit(failed ? 1 : 0);

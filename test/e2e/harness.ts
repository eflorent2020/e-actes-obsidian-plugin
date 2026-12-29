/**
 * Outillage des essais de bout en bout de la sauvegarde (scénario fonctionnel, mesure de charge) : compte et connexion
 * contre la vraie API, postes simulés avec le code du plugin.
 */
import { execFileSync } from "child_process";
import * as assert from "node:assert/strict";
import { backupClientHeader } from "../../src/auth/config";
import type { AuthEndpoints } from "../../src/auth/config";
import { DeviceCredentials, MemoryKeyStore, MemorySecretStore } from "../../src/auth/credentials";
import { pkcePair, randomB64url } from "../../src/auth/pkce";
import { ServiceClient, ServiceTokens } from "../../src/auth/session";
import { HttpFn, TokenClient } from "../../src/auth/token-client";
import { BackupApi, BackupApiError, Transport, uuidBytes } from "../../src/backup/api";
import { Bytes, decryptObject, generateKeyPair } from "../../src/backup/crypto";
import { acceptPairing, approvePairing, finishPairing, joinWithRecovery, requestPairing, sendPairingCode } from "../../src/backup/join";
import { LocalIndex, MemoryKeyValue } from "../../src/backup/local-index";
import { DeviceKey, OpenMirror, createMirror, keysOf, openMirror } from "../../src/backup/mirror";
import { reencryptBatch, rotateMirror } from "../../src/backup/rotation";
import { Puller, VaultWriter } from "../../src/backup/pull";
import { Pusher, VaultFiles, pushWithPull } from "../../src/backup/push";

export const BASE = "http://localhost:39095/api";
export const BACKUP = "https://api.alex-app.fr/backup";
export const EP: AuthEndpoints = {
  issuer: BASE,
  tokenEndpoint: `${BASE}/oauth/token`,
  revocationEndpoint: `${BASE}/oauth/revoke`,
  jwksUri: `${BASE}/.well-known/jwks.json`,
  consentPage: "http://localhost:39095/autoriser",
  accountPage: "http://localhost:39095/compte",
  services: { ocr: "http://unused", mcp: "http://unused", backup: `${BASE}/backup/v1`, account: `${BASE}/desktop/v1`, llm: `${BASE}/desktop/llm/v1` },
  mcpEndpoint: "http://unused",
};
export const te = new TextEncoder();
/** Octets aléatoires de toute taille (getRandomValues : 64 Kio au plus par appel). */
export const randomBytes = (n: number): Uint8Array => {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)));
  return out;
};
export const td = new TextDecoder();

export const sql = (q: string): string =>
  execFileSync("docker", ["compose", "-f", process.env.E2E_COMPOSE as string, "exec", "-T", "db", "psql", "-U", "alex", "-d", "alex", "-tA", "-c", q]).toString().trim();

export const http: HttpFn = async (req) => {
  const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
  const text = await r.text();
  return { status: r.status, text, header: (n) => r.headers.get(n) };
};

/** Le site : jeton CSRF et cookies, comme le navigateur. */
export class Browser {
  private cookies = new Map<string, string>();
  async call(method: string, path: string, body?: unknown): Promise<Response> {
    if (!this.cookies.has("XSRF-TOKEN")) await this.raw("GET", "/auth/csrf");
    return this.raw(method, path, body);
  }
  private async raw(method: string, path: string, body?: unknown): Promise<Response> {
    const r = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        "X-XSRF-TOKEN": this.cookies.get("XSRF-TOKEN") ?? "",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of r.headers.getSetCookie()) {
      const [kv] = c.split(";");
      const i = kv.indexOf("=");
      const value = kv.slice(i + 1);
      // cookie effacé (valeur vide ou Max-Age=0) : retiré, le jeton CSRF sera redemandé
      if (!value || /max-age=0/i.test(c)) this.cookies.delete(kv.slice(0, i));
      else this.cookies.set(kv.slice(0, i), value);
    }
    if (r.status === 403) console.error(`site : ${method} ${path} → 403 ${await r.clone().text()}`);
    return r;
  }
}

/** Compte de la bêta, confirmé, avec un volume de sauvegarde. */
export async function account(site: Browser): Promise<void> {
  const email = `e2e-${randomB64url(6).toLowerCase()}@example.fr`;
  const password = "correct horse battery staple";
  await site.call("POST", "/auth/register", { email, password, acceptTerms: true });
  const link = sql(`SELECT params->>'link' FROM alex.email_outbox WHERE recipient = '${email}' ORDER BY id DESC LIMIT 1`);
  assert.equal((await site.call("POST", "/auth/verify-email", { token: link.slice(link.indexOf("token=") + 6) })).status, 200);
  sql(`UPDATE alex.app_user SET roles = '{USER,CUSTOMER,BACKUP_BETA}', backup_quota_bytes = 1073741824 WHERE email = '${email}'`);
}

/** Un poste : consentement (avec la sauvegarde), échange du code, jetons DPoP ; transport de la sauvegarde. */
export async function device(site: Browser, name: string): Promise<{ api: BackupApi; grantId: string; key: DeviceKey }> {
  const creds = new DeviceCredentials(new MemoryKeyStore(), new MemorySecretStore());
  const dpop = await creds.ensureKey();
  const { verifier, challenge } = await pkcePair();
  const redirectUri = "http://127.0.0.1:53682/callback";
  const r = await site.call("POST", "/oauth/authorize", {
    response_type: "code", client_id: "alex-desktop", redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256",
    state: randomB64url(), dpop_jkt: await creds.thumbprint(), resource: ["https://ocr.alex-app.fr", "https://mcp.alex-app.fr", BACKUP], approve: true, deviceName: name,
  });
  assert.equal(r.status, 200, `consentement : ${r.status}`);
  const code = new URL(((await r.json()) as { redirectTo: string }).redirectTo).searchParams.get("code") as string;
  const client = new TokenClient(EP, http);
  const tokens = await client.exchange(dpop, { code, verifier, redirectUri, resource: BACKUP });
  await creds.setRefreshToken(tokens.refreshToken);
  const service = new ServiceTokens(creds, client);
  service.seed(BACKUP, tokens);
  const services = new ServiceClient(service, http);
  const transport: Transport = async (method, path, body, headers) => {
    const res = await services.fetch(BACKUP, {
      url: `${EP.services.backup}${path}`,
      method,
      headers: { "X-Alex-Client": backupClientHeader("0.2.0"), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(headers ?? {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, text: res.text };
  };
  const sid = JSON.parse(Buffer.from(tokens.accessToken.split(".")[1], "base64url").toString()).sid as string;
  const kp = await generateKeyPair();
  return { api: new BackupApi(transport), grantId: sid, key: { privateKey: kp.privateKey, publicKey: kp.publicKey } };
}

/** Un coffre en mémoire, vu par l'envoi et par la réception. */
export class Vault {
  files = new Map<string, Bytes>();
  readonly disk: VaultFiles = { read: async (p) => (this.files.has(p) ? { data: this.files.get(p) as Bytes, mtime: 1_766_400_000_000 } : null) };
  readonly writer: VaultWriter = {
    read: async (p) => this.files.get(p) ?? null,
    write: async (p, d) => void this.files.set(p, d),
    rename: async (a, b) => {
      this.files.set(b, this.files.get(a) as Bytes);
      this.files.delete(a);
    },
    trash: async (p) => void this.files.delete(p),
    removeIfEmpty: async () => undefined,
  };
}

export const putObject = async (url: string, headers: Record<string, string[]>, body: Bytes): Promise<number> => {
  const h: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) if (!["host", "content-length"].includes(k.toLowerCase())) h[k] = v.join(",");
  return (await fetch(url, { method: "PUT", headers: h, body: body.slice() })).status;
};
export const getObject = async (url: string): Promise<Bytes> => new Uint8Array(await (await fetch(url)).arrayBuffer());

/** Un poste relié au miroir : son coffre, son index, ses envois et réceptions (coffre et index repris après une rotation). */
export async function station(d: { api: BackupApi; grantId: string }, mirror: OpenMirror, keep?: { vault: Vault; kv: MemoryKeyValue }) {
  const vault = keep?.vault ?? new Vault();
  const kv = keep?.kv ?? new MemoryKeyValue();
  const older = await Promise.all([...Array(mirror.epoch).keys()].reverse().map(async (e) => (await keysOf(mirror, e)).local));
  const index = await LocalIndex.open(kv, mirror.keys.local, older);
  const pusher = new Pusher(d.api, mirror, index, vault.disk, putObject, d.grantId);
  const puller = new Puller(d.api, mirror, index, vault.writer, getObject);
  const sync = () => pushWithPull(() => pusher.pushAll(), () => puller.pullAll());
  return { vault, kv, index, pusher, puller, sync };
}

export const done = (r: { status: string }) => assert.equal(r.status, "done", JSON.stringify(r));

export const same = (a: Vault, b: Vault, step: string) => {
  assert.deepEqual([...a.files.keys()].sort(), [...b.files.keys()].sort(), `${step} : mêmes fichiers`);
  for (const [p, d] of a.files) assert.deepEqual(b.files.get(p), d, `${step} : ${p}`);
};


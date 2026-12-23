/**
 * Scénario de bout en bout de la sauvegarde (lancé par scripts/e2e-backup.mjs) contre la vraie API, Postgres et
 * Garage, avec le code du plugin : compte, connexion (PKCE + DPoP), création du miroir, envoi, appairage d'un second
 * poste, réception, modifications croisées, poste neuf rejoint par la phrase de récupération et reconstitué, poste
 * retiré (refus immédiat, rotation, rechiffrement).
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

const BASE = "http://localhost:39095/api";
const BACKUP = "https://api.e-actes.app/backup";
const EP: AuthEndpoints = {
  issuer: BASE,
  tokenEndpoint: `${BASE}/oauth/token`,
  revocationEndpoint: `${BASE}/oauth/revoke`,
  jwksUri: `${BASE}/.well-known/jwks.json`,
  consentPage: "http://localhost:39095/autoriser",
  services: { ocr: "http://unused", mcp: "http://unused", backup: `${BASE}/backup/v1` },
  mcpEndpoint: "http://unused",
};
const te = new TextEncoder();
/** Octets aléatoires de toute taille (getRandomValues : 64 Kio au plus par appel). */
const randomBytes = (n: number): Uint8Array => {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)));
  return out;
};
const td = new TextDecoder();

const sql = (q: string): string =>
  execFileSync("docker", ["compose", "-f", process.env.E2E_COMPOSE as string, "exec", "-T", "db", "psql", "-U", "eactes", "-d", "eactes", "-tA", "-c", q]).toString().trim();

const http: HttpFn = async (req) => {
  const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
  const text = await r.text();
  return { status: r.status, text, header: (n) => r.headers.get(n) };
};

/** Le site : jeton CSRF et cookies, comme le navigateur. */
class Browser {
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
async function account(site: Browser): Promise<void> {
  const email = `e2e-${randomB64url(6).toLowerCase()}@example.fr`;
  const password = "correct horse battery staple";
  await site.call("POST", "/auth/register", { email, password, acceptTerms: true });
  const link = sql(`SELECT params->>'link' FROM eactes.email_outbox WHERE recipient = '${email}' ORDER BY id DESC LIMIT 1`);
  assert.equal((await site.call("POST", "/auth/verify-email", { token: link.slice(link.indexOf("token=") + 6) })).status, 200);
  sql(`UPDATE eactes.app_user SET roles = '{USER,CUSTOMER,BACKUP_BETA}', backup_quota_bytes = 1073741824 WHERE email = '${email}'`);
}

/** Un poste : consentement (avec la sauvegarde), échange du code, jetons DPoP ; transport de la sauvegarde. */
async function device(site: Browser, name: string): Promise<{ api: BackupApi; grantId: string; key: DeviceKey }> {
  const creds = new DeviceCredentials(new MemoryKeyStore(), new MemorySecretStore());
  const dpop = await creds.ensureKey();
  const { verifier, challenge } = await pkcePair();
  const redirectUri = "http://127.0.0.1:53682/callback";
  const r = await site.call("POST", "/oauth/authorize", {
    response_type: "code", client_id: "eactes-desktop", redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256",
    state: randomB64url(), dpop_jkt: await creds.thumbprint(), resource: ["https://ocr.e-actes.app", "https://mcp.e-actes.app", BACKUP], approve: true, deviceName: name,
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
      headers: { "X-Eactes-Client": backupClientHeader("0.2.0"), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(headers ?? {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, text: res.text };
  };
  const sid = JSON.parse(Buffer.from(tokens.accessToken.split(".")[1], "base64url").toString()).sid as string;
  const kp = await generateKeyPair();
  return { api: new BackupApi(transport), grantId: sid, key: { privateKey: kp.privateKey, publicKey: kp.publicKey } };
}

/** Un coffre en mémoire, vu par l'envoi et par la réception. */
class Vault {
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

const putObject = async (url: string, headers: Record<string, string[]>, body: Bytes): Promise<number> => {
  const h: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) if (!["host", "content-length"].includes(k.toLowerCase())) h[k] = v.join(",");
  return (await fetch(url, { method: "PUT", headers: h, body: body.slice() })).status;
};
const getObject = async (url: string): Promise<Bytes> => new Uint8Array(await (await fetch(url)).arrayBuffer());

/** Un poste relié au miroir : son coffre, son index, ses envois et réceptions (coffre et index repris après une rotation). */
async function station(d: { api: BackupApi; grantId: string }, mirror: OpenMirror, keep?: { vault: Vault; kv: MemoryKeyValue }) {
  const vault = keep?.vault ?? new Vault();
  const kv = keep?.kv ?? new MemoryKeyValue();
  const older = await Promise.all([...Array(mirror.epoch).keys()].reverse().map(async (e) => (await keysOf(mirror, e)).local));
  const index = await LocalIndex.open(kv, mirror.keys.local, older);
  const pusher = new Pusher(d.api, mirror, index, vault.disk, putObject, d.grantId);
  const puller = new Puller(d.api, mirror, index, vault.writer, getObject);
  const sync = () => pushWithPull(() => pusher.pushAll(), () => puller.pullAll());
  return { vault, kv, index, pusher, puller, sync };
}

const done = (r: { status: string }) => assert.equal(r.status, "done", JSON.stringify(r));

const same = (a: Vault, b: Vault, step: string) => {
  assert.deepEqual([...a.files.keys()].sort(), [...b.files.keys()].sort(), `${step} : mêmes fichiers`);
  for (const [p, d] of a.files) assert.deepEqual(b.files.get(p), d, `${step} : ${p}`);
};

async function main(): Promise<void> {
  const site = new Browser();
  await account(site);

  // poste A : crée le miroir et envoie un coffre d'exemple
  const a = await device(site, "Poste A");
  const { mirror, words } = await createMirror(a.api, a.key, a.grantId);
  const A = await station(a, mirror);
  A.vault.files.set("10 Dossiers/Dupont c. Société Générale/Notes.md", te.encode("# Notes\n" + "Conclusions récapitulatives.\n".repeat(200)));
  A.vault.files.set("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation.pdf", randomBytes(300_000));
  A.vault.files.set("10 Dossiers/Martin/Courriel.eml", te.encode("From: a@b.fr\n\n" + "Bonjour,\n".repeat(500)));
  A.vault.files.set("20 Tableaux de bord/Agenda.base", te.encode("views: []\n"));
  for (const p of A.vault.files.keys()) await A.index.markDirty(p, () => crypto.randomUUID());
  done(await A.sync());
  console.log("✔ poste A : miroir créé, coffre envoyé");

  // la base ne contient aucun chemin en clair (zero-knowledge) ; ici psql est superutilisateur (pas de Row Level Security)
  assert.equal(sql("SELECT count(*) FROM eactes.backup_file"), "4");
  assert.equal(sql("SELECT count(*) FROM eactes.backup_file WHERE position('Dupont'::bytea IN meta_ciphertext) > 0 OR position('Notes'::bytea IN meta_ciphertext) > 0"), "0", "chemins en clair dans la base");

  // poste B : appairage depuis A, puis réception
  const b = await device(site, "Poste B");
  const requestId = await requestPairing(b.api, b.key);
  const code = await acceptPairing(a.api, requestId);
  await sendPairingCode(b.api, b.key, b.grantId, requestId, code);
  const pending = (await a.api.openPairings()).find((p) => p.requestId === requestId);
  assert.ok(pending && (await approvePairing(a.api, mirror, pending, code)), "appairage approuvé");
  const mirrorB = await finishPairing(b.api, b.key, b.grantId, requestId);
  assert.ok(mirrorB);
  const B = await station(b, mirrorB);
  done(await B.puller.pullAll());
  same(A.vault, B.vault, "poste B après appairage");
  console.log("✔ poste B : appairé, coffre reçu à l'identique");

  // modifications croisées : B renomme et modifie, A supprime et ajoute ; chacun synchronise
  const pdf = B.vault.files.get("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation.pdf") as Bytes;
  B.vault.files.delete("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation.pdf");
  B.vault.files.set("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation du 12 mars.pdf", pdf);
  await B.index.rename("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation.pdf", "10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation du 12 mars.pdf", () => crypto.randomUUID());
  B.vault.files.set("10 Dossiers/Dupont c. Société Générale/Notes.md", te.encode("# Notes (B)\n"));
  await B.index.markDirty("10 Dossiers/Dupont c. Société Générale/Notes.md", () => crypto.randomUUID());
  done(await B.sync());
  A.vault.files.delete("10 Dossiers/Martin/Courriel.eml");
  await A.index.markDirty("10 Dossiers/Martin/Courriel.eml", () => crypto.randomUUID());
  A.vault.files.set("10 Dossiers/Dupont c. Société Générale/Pièces/02 Conclusions.md", te.encode("Conclusions"));
  await A.index.markDirty("10 Dossiers/Dupont c. Société Générale/Pièces/02 Conclusions.md", () => crypto.randomUUID());
  done(await A.sync());
  done(await B.puller.pullAll());
  same(A.vault, B.vault, "modifications croisées");
  assert.equal(td.decode(A.vault.files.get("10 Dossiers/Dupont c. Société Générale/Notes.md")), "# Notes (B)\n");
  console.log("✔ modifications croisées : les deux postes identiques");

  // poste C : neuf, rejoint par la phrase de récupération, reconstitue le coffre
  const c = await device(site, "Poste C");
  const mirrorC = await joinWithRecovery(c.api, c.key, c.grantId, words.join(" "));
  const C = await station(c, mirrorC);
  done(await C.puller.pullAll());
  same(A.vault, C.vault, "poste neuf");
  console.log("✔ poste C : rejoint par la phrase de récupération, coffre reconstitué à l'identique");

  // poste B perdu : A le retire (avec effacement) ; B est refusé aussitôt, avant l'expiration de son jeton
  await a.api.revokeDevice(b.grantId, true);
  const refused = await b.api.head().then(() => null, (e: BackupApiError) => e);
  assert.ok(refused instanceof BackupApiError && refused.code === "DEVICE_REVOKED" && refused.body.wipe === true, "B refusé");
  await b.api.wiped();
  // écritures refusées tant que la rotation n'est pas faite
  assert.equal((await a.api.head()).rotationRequired, true);
  A.vault.files.set("10 Dossiers/Dupont c. Société Générale/Pièces/03 Jugement.pdf", randomBytes(50_000));
  await A.index.markDirty("10 Dossiers/Dupont c. Société Générale/Pièces/03 Jugement.pdf", () => crypto.randomUUID());
  assert.equal((await A.sync()).status, "error");
  // rotation par A (sans saisie), puis envoi à la nouvelle époque ; son index se relit
  const mirror1 = await rotateMirror(a.api, mirror, a.key, a.grantId);
  assert.equal(mirror1.epoch, 1);
  const A1 = await station(a, mirror1, { vault: A.vault, kv: A.kv });
  done(await A1.sync());
  const jugement = A1.index.byPath("10 Dossiers/Dupont c. Société Générale/Pièces/03 Jugement.pdf")?.synced;
  assert.equal(jugement?.objectEpoch, 1);
  // l'objet écrit après la rotation : illisible avec la clé que B connaissait
  const [dl] = await a.api.download([jugement!.objectId!]);
  const blob = await getObject(dl.url);
  await assert.rejects(decryptObject(mirrorB.keys.content, uuidBytes(mirror.vaultId), { objectId: jugement!.objectId!, epoch: 1 }, blob));
  // rechiffrement progressif des objets de l'époque 0
  const started = Date.now();
  for (let batch = reencryptBatch(A1.index.all(), 1, 50); batch.length; batch = reencryptBatch(A1.index.all(), 1, 50)) {
    for (const r of batch) await A1.index.put({ ...r, dirty: true });
    done(await A1.sync());
  }
  console.log(`  rechiffrement : ${A1.index.all().length} fichiers en ${Date.now() - started} ms`);
  // plus aucun fichier courant sous l'époque 0 (les anciens objets, orphelins, sont effacés après le délai de grâce)
  assert.equal(sql("SELECT count(*) FROM eactes.backup_file f JOIN eactes.backup_object o ON o.user_id = f.user_id AND o.object_id = f.object_id WHERE o.epoch = 0"), "0");
  // C (resté relié) suit la rotation et reçoit tout
  const C1 = await station(c, await openMirror(c.api, c.key, c.grantId), { vault: C.vault, kv: C.kv });
  done(await C1.puller.pullAll());
  same(A.vault, C.vault, "après rotation");
  console.log("✔ poste B retiré : refusé aussitôt, rotation, nouvel objet illisible pour lui, rechiffrement fait");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(`✖ ${(e as Error).stack ?? e}`);
    process.exit(1);
  }
);

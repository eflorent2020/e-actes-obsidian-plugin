import { test } from "node:test";
import * as assert from "node:assert/strict";
import { BackupApi, Transport, b64u, fromB64u, uuidBytes } from "../src/backup/api";
import { Bytes, decryptMeta, decryptObject, generateKeyPair, sha256, toHex, unpackContent } from "../src/backup/crypto";
import { LocalIndex, MemoryKeyValue } from "../src/backup/local-index";
import { DeviceKey, createMirror, headFingerprint, openMirror } from "../src/backup/mirror";
import { Pusher, VaultFiles } from "../src/backup/push";

// Envoi de bout en bout contre un serveur en mémoire qui applique les règles de l'API (BACKUP-SPEC.md §5) : ce que le
// serveur reçoit doit redonner, avec les clés du coffre, exactement les fichiers du poste.

type Json = Record<string, any>;

class FakeServer {
  vault: Json | null = null;
  keyring: Json | null = null;
  devices: { grantId: string; devicePub: string; envDev: string }[] = [];
  objects = new Map<string, { size: number; sha: string; status: string }>();
  s3 = new Map<string, Bytes>();
  files = new Map<string, Json>();
  commits: Json[] = [];
  headN = 0;
  headToken: string | null = null;
  seq = 0;

  constructor(private grantId: string) {}

  transport: Transport = async (method, path, body, headers) => {
    try {
      return { status: 200, text: JSON.stringify(this.route(method, path, body as Json, headers ?? {})) };
    } catch (e) {
      const [status, code, extra] = e as [number, string, Json?];
      return { status, text: JSON.stringify({ code, ...(extra ?? {}) }) };
    }
  };

  private route(method: string, path: string, body: Json, headers: Record<string, string>): Json {
    const key = `${method} ${path.replace(/\/objects\/[0-9a-f]{32}:complete/, "/objects/:id:complete")}`;
    switch (key) {
      case "PUT /vault":
        if (this.vault) throw [409, "VAULT_EXISTS"];
        this.vault = { vaultId: body.vaultId, recoveryPub: body.recoveryPub, epoch: 0 };
        this.keyring = body.keyring;
        this.devices = [{ grantId: this.grantId, devicePub: body.device.devicePub, envDev: body.device.envDev }];
        return {};
      case "GET /vault":
        if (!this.vault) throw [404, "NO_VAULT"];
        return { ...this.vault, headN: this.headN, headToken: this.headToken, seq: this.seq, rotationRequired: false, formatVersion: 1, allowedFormat: 1, usage: { quotaBytes: 1e9, storedBytes: 0, reservedBytes: 0 } };
      case "GET /keyring":
        return { epoch: 0, ...this.keyring, prevKey: null, devices: this.devices.map(({ grantId, devicePub }) => ({ grantId, devicePub })), envDev: this.devices.find((d) => d.grantId === this.grantId)?.envDev ?? null };
      case "POST /objects:prepare":
        this.checkWrite(headers);
        return {
          uploads: body.objects.map((o: Json) => {
            const exists = this.s3.get(o.objectId);
            this.objects.set(o.objectId, { size: o.encryptedSize, sha: o.sha256, status: exists ? "AVAILABLE" : "PENDING" });
            return exists ? { objectId: o.objectId, url: null, headers: null, alreadyUploaded: true } : { objectId: o.objectId, url: `s3://${o.objectId}`, headers: { "x-amz-checksum-sha256": [o.sha256] }, alreadyUploaded: false };
          }),
          usage: {},
        };
      case "POST /objects/:id:complete": {
        const id = b64u(Uint8Array.from(Buffer.from(path.slice(9, 41), "hex")));
        const o = this.objects.get(id);
        if (!o || !this.s3.has(id)) throw [409, "OBJECT_NOT_UPLOADED"];
        o.status = "AVAILABLE";
        return {};
      }
      case "POST /files:commit":
        return this.commit(body, headers);
      default:
        throw [404, `NO_ROUTE ${key}`];
    }
  }

  private checkWrite(headers: Record<string, string>): void {
    if (headers["X-Vault-Id"] !== this.vault?.vaultId || headers["X-Vault-Epoch"] !== "0") throw [409, "VAULT_MISMATCH"];
  }

  private commit(body: Json, headers: Record<string, string>): Json {
    this.checkWrite(headers);
    if (body.n !== this.headN + 1 || (body.prevToken ?? null) !== this.headToken) throw [409, "HEAD_MOVED"];
    for (const e of body.entries) {
      if ((this.files.get(e.fileId)?.revision ?? 0) !== e.baseRevision) throw [409, "REVISION_CONFLICT", { conflicts: [] }];
      if (e.objectId && this.objects.get(e.objectId)?.status !== "AVAILABLE") throw [409, "OBJECT_NOT_AVAILABLE"];
    }
    for (const e of body.entries) this.files.set(e.fileId, { ...e, revision: e.baseRevision + 1, commitN: body.n, seq: ++this.seq });
    this.commits.push(body);
    this.headN = body.n;
    this.headToken = body.token;
    return { n: body.n, token: body.token, seq: this.seq, entries: [] };
  }

  put = async (url: string, headers: Record<string, string[]>, data: Bytes): Promise<number> => {
    const id = url.slice(5);
    if (b64u(await sha256(data)) !== headers["x-amz-checksum-sha256"][0]) return 400;
    this.s3.set(id, data);
    return 200;
  };
}

class Disk implements VaultFiles {
  files = new Map<string, Bytes>();
  /** Fichiers « à la demande » : présents, contenu absent du disque. */
  placeholders = new Set<string>();
  async read(path: string) {
    if (this.placeholders.has(path)) return "placeholder" as const;
    const data = this.files.get(path);
    return data ? { data, mtime: 1_766_400_000_000 } : null;
  }
}

const te = new TextEncoder();
const newId = () => crypto.randomUUID();

async function setup() {
  const grantId = newId();
  const server = new FakeServer(grantId);
  const api = new BackupApi(server.transport);
  const kp = await generateKeyPair();
  const device: DeviceKey = { privateKey: kp.privateKey, publicKey: kp.publicKey };
  const disk = new Disk();
  return { grantId, server, api, device, disk };
}

/** Ce que le serveur détient, déchiffré avec les clés du coffre : chemin → contenu. */
async function restored(server: FakeServer, mirror: Awaited<ReturnType<typeof openMirror>>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const vid = uuidBytes(mirror.vaultId);
  for (const f of server.files.values()) {
    const visible = { vaultId: vid, epoch: BigInt(0), fileId: uuidBytes(f.fileId), revision: BigInt(f.revision), commit: BigInt(f.commitN), deleted: f.deleted, objectId: f.objectId ? fromB64u(f.objectId) : null };
    const m = await decryptMeta(mirror.keys.meta, visible, fromB64u(f.meta));
    if (m.deleted) continue;
    const blob = server.s3.get(f.objectId) as Bytes;
    assert.deepEqual(await sha256(blob), m.blobSha256);
    const clear = await decryptObject(mirror.contentKeys.get(0) as Bytes, vid, { objectId: m.objectId as Bytes, epoch: 0 }, blob);
    out.set(m.path, new TextDecoder().decode(await unpackContent(clear, m.size as bigint, mirror.kCmp, m.contentMac as Bytes)));
  }
  return out;
}

test("sauvegarde : création du miroir, ouverture par l'appareil, phrase de récupération", async () => {
  const { api, device, grantId, server } = await setup();
  const created = await createMirror(api, device, grantId);
  assert.equal(created.words.length, 12);
  const opened = await openMirror(api, device, grantId);
  assert.equal(toHex(opened.mk), toHex(created.mirror.mk));
  assert.equal(toHex(opened.kCmp), toHex(created.mirror.kCmp));
  // un serveur qui substitue la clé de l'appareil dans la liste servie : refusé avant toute utilisation
  const other = await generateKeyPair();
  server.devices[0].devicePub = b64u(other.publicKey);
  await assert.rejects(openMirror(api, device, grantId));
});

test("sauvegarde : envoi, renommage sans nouvel objet, modification, suppression, réécriture identique", async () => {
  const { api, device, grantId, server, disk } = await setup();
  const { mirror } = await createMirror(api, device, grantId);
  const index = await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local);
  const pusher = new Pusher(api, mirror, index, disk, server.put, grantId);

  disk.files.set("10 Dossiers/Dupont/Notes.md", te.encode("# Notes\n" + "Conclusions récapitulatives.\n".repeat(100)));
  disk.files.set("10 Dossiers/Dupont/Pièce.pdf", crypto.getRandomValues(new Uint8Array(3000)));
  disk.files.set("vide.md", new Uint8Array(0));
  for (const p of disk.files.keys()) await index.markDirty(p, newId);
  assert.deepEqual(await pusher.pushAll(), { status: "done", sent: 3, committed: 3 });
  assert.equal(server.headN, 1);
  assert.equal(server.s3.size, 3);
  assert.equal(index.dirty().length, 0);
  assert.equal((await restored(server, mirror)).get("10 Dossiers/Dupont/Notes.md")?.length, "# Notes\n".length + "Conclusions récapitulatives.\n".length * 100);
  // la note se compresse : son objet est bien plus petit que le fichier
  const notesObject = server.files.get(index.byPath("10 Dossiers/Dupont/Notes.md")!.fileId)!.objectId;
  assert.ok(server.s3.get(notesObject)!.length < 600);

  // renommage : même identifiant, même objet, nouveau chemin
  const pdf = index.byPath("10 Dossiers/Dupont/Pièce.pdf")!;
  disk.files.set("10 Dossiers/Dupont/Pièces/Pièce 1.pdf", disk.files.get("10 Dossiers/Dupont/Pièce.pdf")!);
  disk.files.delete("10 Dossiers/Dupont/Pièce.pdf");
  await index.rename("10 Dossiers/Dupont/Pièce.pdf", "10 Dossiers/Dupont/Pièces/Pièce 1.pdf", newId);
  assert.deepEqual(await pusher.pushAll(), { status: "done", sent: 0, committed: 1 });
  assert.equal(server.s3.size, 3);
  assert.equal(server.files.get(pdf.fileId)!.revision, 2);

  // modification : nouvel objet ; suppression : marque sans objet ; réécriture identique : rien
  disk.files.set("10 Dossiers/Dupont/Notes.md", te.encode("# Notes v2\n"));
  await index.markDirty("10 Dossiers/Dupont/Notes.md", newId);
  disk.files.delete("vide.md");
  await index.markDirty("vide.md", newId);
  assert.deepEqual(await pusher.pushAll(), { status: "done", sent: 1, committed: 2 });
  await index.markDirty("10 Dossiers/Dupont/Pièces/Pièce 1.pdf", newId);
  assert.deepEqual(await pusher.pushAll(), { status: "nothing" });
  assert.equal(server.headN, 3);

  const now = await restored(server, mirror);
  assert.deepEqual([...now.keys()].sort(), ["10 Dossiers/Dupont/Notes.md", "10 Dossiers/Dupont/Pièces/Pièce 1.pdf"]);
  assert.equal(now.get("10 Dossiers/Dupont/Notes.md"), "# Notes v2\n");

  // la métadonnée ne montre au serveur ni chemin ni taille en clair ; un nouvel index (même clé) relit tout
  assert.ok(!JSON.stringify([...server.files.values()]).includes("Dupont"));
  const reopened = await LocalIndex.open((index as unknown as { kv: MemoryKeyValue }).kv, mirror.keys.local);
  assert.equal(reopened.head?.n, 3);
  assert.equal(reopened.byPath("10 Dossiers/Dupont/Pièces/Pièce 1.pdf")?.fileId, pdf.fileId);
  assert.notEqual(await headFingerprint(reopened.head!.token), "—");
});

test("sauvegarde : un autre appareil a écrit d'abord : rien n'est perdu, les fichiers restent en attente", async () => {
  const { api, device, grantId, server, disk } = await setup();
  const { mirror } = await createMirror(api, device, grantId);
  const index = await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local);
  const pusher = new Pusher(api, mirror, index, disk, server.put, grantId);
  disk.files.set("a.md", te.encode("a"));
  await index.markDirty("a.md", newId);
  server.headN = 5;
  server.headToken = b64u(crypto.getRandomValues(new Uint8Array(32)));
  const r = await pusher.pushAll();
  assert.equal(r.status, "head-moved");
  assert.equal(index.dirty().length, 1);
  assert.equal(index.head, null);
});

test("index local : chiffré au repos, un enregistrement illisible est ignoré", async () => {
  const kv = new MemoryKeyValue();
  const key = crypto.getRandomValues(new Uint8Array(32));
  const idx = await LocalIndex.open(kv, key);
  await idx.markDirty("10 Dossiers/Secret/Notes.md", newId);
  const stored = [...kv.map.values()].map((v) => Buffer.from(v).toString("latin1")).join("");
  assert.ok(!stored.includes("Secret"));
  await kv.put("f:corrompu", new Uint8Array(40));
  const again = await LocalIndex.open(kv, key);
  assert.equal(again.all().length, 1);
  assert.equal((await LocalIndex.open(kv, crypto.getRandomValues(new Uint8Array(32)))).all().length, 0);
});

test("sauvegarde : un fichier « à la demande » n'est ni lu ni pris pour une suppression", async () => {
  const { api, device, grantId, server, disk } = await setup();
  const { mirror } = await createMirror(api, device, grantId);
  const index = await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local);
  const pusher = new Pusher(api, mirror, index, disk, server.put, grantId);
  disk.files.set("Pièces/scan.pdf", te.encode("%PDF scan"));
  await index.markDirty("Pièces/scan.pdf", newId);
  await pusher.pushAll();
  // OneDrive libère l'espace : le fichier reste, son contenu n'est plus sur le disque
  disk.placeholders.add("Pièces/scan.pdf");
  await index.markDirty("Pièces/scan.pdf", newId);
  assert.deepEqual(await pusher.pushAll(), { status: "nothing" });
  assert.equal(server.headN, 1);
  assert.equal(index.dirty().length, 0);
  assert.equal(index.byPath("Pièces/scan.pdf")?.synced?.deleted, false);
});

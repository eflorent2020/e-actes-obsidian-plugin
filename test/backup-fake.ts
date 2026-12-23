// Serveur de sauvegarde en mémoire qui applique les règles de l'API (BACKUP-SPEC.md §5), et coffre en mémoire, pour les
// tests de bout en bout de l'envoi et de la réception (backup-push.test.ts, backup-pull.test.ts).
import { BackupApi, Transport, b64u } from "../src/backup/api";
import { Bytes, generateKeyPair, sha256 } from "../src/backup/crypto";
import type { DeviceKey } from "../src/backup/mirror";
import type { VaultFiles } from "../src/backup/push";
import type { VaultWriter } from "../src/backup/pull";

type Json = Record<string, any>;

export class FakeServer {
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

  constructor(readonly grantId: string) {}

  transport: Transport = async (method, path, body, headers) => {
    try {
      return { status: 200, text: JSON.stringify(this.route(method, path, body as Json, headers ?? {})) };
    } catch (e) {
      const [status, code, extra] = e as [number, string, Json?];
      return { status, text: JSON.stringify({ code, ...(extra ?? {}) }) };
    }
  };

  private route(method: string, path: string, body: Json, headers: Record<string, string>): Json {
    if (method === "GET" && path.startsWith("/changes?")) return this.changes(Number(new URLSearchParams(path.slice(9)).get("since")));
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
      case "POST /objects:download":
        return { downloads: body.objectIds.map((id: string) => ({ objectId: id, url: `s3://${id}`, encryptedSize: this.s3.get(id)?.length ?? 0, epoch: 0 })) };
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
    this.commits.push({ ...body, epoch: 0, lastSeq: this.seq, grantId: this.grantId });
    this.headN = body.n;
    this.headToken = body.token;
    return { n: body.n, token: body.token, seq: this.seq, entries: [] };
  }

  /** Le journal après `since` : entrées à leur dernier état, commits qui les ont écrites (en une page). */
  private changes(since: number): Json {
    const commits = this.commits.filter((c) => c.lastSeq > since);
    const entries = [...this.files.values()].filter((f) => f.seq > since).sort((a, b) => a.seq - b.seq);
    return {
      entries: entries.map((f) => ({ fileId: f.fileId, revision: f.revision, commitN: f.commitN, seq: f.seq, meta: f.meta, objectId: f.objectId, deleted: f.deleted, encryptedSize: f.objectId ? this.s3.get(f.objectId)?.length ?? null : null })),
      commits: commits.map((c) => ({ n: c.n, epoch: 0, prevToken: c.prevToken, token: c.token, body: c.body, grantId: c.grantId })),
      seq: this.seq, more: false, headN: this.headN, headToken: this.headToken,
    };
  }

  /** Téléchargement direct d'un objet (URL « s3:// »). */
  get = async (url: string): Promise<Bytes> => this.s3.get(url.slice(5)) as Bytes;

  put = async (url: string, headers: Record<string, string[]>, data: Bytes): Promise<number> => {
    const id = url.slice(5);
    if (b64u(await sha256(data)) !== headers["x-amz-checksum-sha256"][0]) return 400;
    this.s3.set(id, data);
    return 200;
  };
}

export class Disk implements VaultFiles {
  files = new Map<string, Bytes>();
  /** Fichiers « à la demande » : présents, contenu absent du disque. */
  placeholders = new Set<string>();
  async read(path: string) {
    if (this.placeholders.has(path)) return "placeholder" as const;
    const data = this.files.get(path);
    return data ? { data, mtime: 1_766_400_000_000 } : null;
  }
}

export const te = new TextEncoder();
export const newId = (): string => crypto.randomUUID();

export async function setup() {
  const grantId = newId();
  const server = new FakeServer(grantId);
  const api = new BackupApi(server.transport);
  const kp = await generateKeyPair();
  const device: DeviceKey = { privateKey: kp.privateKey, publicKey: kp.publicKey };
  const disk = new Disk();
  return { grantId, server, api, device, disk };
}


/** Coffre en mémoire : un seul stockage, vu par l'envoi (`files`) et par la réception (`writer`). */
export class MemoryVault {
  readonly disk = new Disk();
  trashed: string[] = [];
  removed: string[] = [];
  get files(): Map<string, Bytes> {
    return this.disk.files;
  }
  readonly writer: VaultWriter = {
    read: async (path) => this.files.get(path) ?? null,
    write: async (path, data) => void this.files.set(path, data),
    rename: async (from, to) => {
      this.files.set(to, this.files.get(from) as Bytes);
      this.files.delete(from);
    },
    trash: async (path) => {
      this.files.delete(path);
      this.trashed.push(path);
    },
    removeIfEmpty: async (folder) => {
      if (![...this.files.keys()].some((p) => p.startsWith(`${folder}/`))) this.removed.push(folder);
    },
  };
}

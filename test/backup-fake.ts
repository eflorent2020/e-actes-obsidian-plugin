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
  objects = new Map<string, { size: number; sha: string; status: string; epoch?: number }>();
  s3 = new Map<string, Bytes>();
  files = new Map<string, Json>();
  commits: Json[] = [];
  headN = 0;
  headToken: string | null = null;
  seq = 0;
  /** Quarantaine en cours (premier commit, décision) : posée par les tests, comme le ferait le serveur. */
  quarantine: { n: number; decision: "PENDING" | "RESTORE" } | null = null;
  /** Époque courante, trousseaux des époques passées, appareils révoqués (effacement demandé ou non). */
  epoch = 0;
  past = new Map<number, { keyring: Json; devices: { grantId: string; devicePub: string; envDev: string }[] }>();
  revoked = new Map<string, boolean>();
  rotationRequired = false;
  wiped = new Set<string>();
  /** Événements signalés par les postes ; libellé d'affichage du coffre. */
  events: { kind: string; files: number | null; grantId: string }[] = [];
  label: string | null = null;
  /** Demandes de remplacement ou de suppression du miroir, en attente du site. */
  confirmations = new Map<string, Json>();

  constructor(readonly grantId: string) {}

  pairings = new Map<string, Json>();
  /** Appareil qui appelle (son grant) : `as(grantId)` donne le transport d'un autre appareil du compte. */
  private caller = "";

  as(grantId: string): Transport {
    return async (method, path, body, headers) => {
      this.caller = grantId;
      return this.handle(method, path, body, headers);
    };
  }

  transport: Transport = async (method, path, body, headers) => {
    this.caller = this.grantId;
    return this.handle(method, path, body, headers);
  };

  private async handle(method: string, path: string, body: unknown, headers?: Record<string, string>) {
    try {
      if (this.revoked.has(this.caller)) {
        const wipe = this.revoked.get(this.caller) === true;
        if (wipe && method === "POST" && path === "/devices/self:wiped") {
          this.wiped.add(this.caller);
          this.revoked.set(this.caller, false);
          return { status: 204, text: "" };
        }
        throw [403, "DEVICE_REVOKED", wipe ? { wipe: true } : {}];
      }
      return { status: 200, text: JSON.stringify(this.route(method, path, body as Json, headers ?? {})) };
    } catch (e) {
      const [status, code, extra] = e as [number, string, Json?];
      return { status, text: JSON.stringify({ code, ...(extra ?? {}) }) };
    }
  }

  private holds = () => this.devices.some((d) => d.grantId === this.caller);

  private pairingRoute(method: string, path: string, body: Json): Json | undefined {
    const m = /^\/pairing(?:\/([0-9a-f-]{36}))?(:accept|:refuse|:approve|\/tag)?$/.exec(path);
    if (!m) return undefined;
    const [, id, action] = m;
    if (!id && method === "POST") {
      const p = { requestId: body.requestId, grantId: this.caller, deviceName: "Nouveau poste", devicePub: body.devicePub, tag: null, status: "PENDING", expiresAt: "" };
      this.pairings.set(body.requestId, p);
      return p;
    }
    if (!id) {
      if (!this.holds()) throw [403, "NOT_A_KEY_HOLDER"];
      return [...this.pairings.values()].filter((p) => ["PENDING", "ACCEPTED", "CODE_SENT"].includes(p.status)) as unknown as Json;
    }
    const p = this.pairings.get(id);
    if (!p) throw [404, "NO_PAIRING"];
    const step = (from: string, to: string, holder: boolean) => {
      if (holder !== this.holds() || (holder && p.grantId === this.caller)) throw [403, "FORBIDDEN"];
      if (p.status !== from) throw [409, `PAIRING_${p.status}`];
      p.status = to;
    };
    if (action === ":accept") step("PENDING", "ACCEPTED", true);
    else if (action === ":refuse") {
      if (!this.holds()) throw [403, "FORBIDDEN"];
      p.status = "REFUSED";
    } else if (action === "/tag") {
      if (p.grantId !== this.caller) throw [403, "FORBIDDEN"];
      step("ACCEPTED", "CODE_SENT", false);
      p.tag = body.tag;
    } else if (action === ":approve") {
      step("CODE_SENT", "APPROVED", true);
      this.putDevice(p.grantId, { header: body.header, tag: body.tag, devicePub: p.devicePub, envDev: body.envDev });
    }
    return p;
  }

  private putDevice(grantId: string, b: Json): void {
    this.keyring = { ...this.keyring, header: b.header, tag: b.tag };
    this.devices = [...this.devices.filter((d) => d.grantId !== grantId), { grantId, devicePub: b.devicePub, envDev: b.envDev }];
  }

  private keyringAt(e: number): Json {
    const at = e === this.epoch ? { keyring: this.keyring, devices: this.devices } : this.past.get(e);
    if (!at) throw [404, "NO_EPOCH"];
    return { epoch: e, ...at.keyring, prevKey: at.keyring?.prevKey ?? null, devices: at.devices.map(({ grantId, devicePub }) => ({ grantId, devicePub })), envDev: at.devices.find((d) => d.grantId === this.caller)?.envDev ?? null };
  }

  /** Appareils, révocation, rotation (BACKUP-SPEC.md §7.7). */
  private devicesRoute(method: string, path: string, body: Json): Json | undefined {
    const atEpoch = /^\/keyring\?epoch=(\d+)$/.exec(path);
    if (method === "GET" && atEpoch) return this.keyringAt(Number(atEpoch[1]));
    if (method === "GET" && path === "/devices") {
      return this.devices.filter((d) => !this.revoked.has(d.grantId)).map((d) => ({ grantId: d.grantId, name: `Poste ${d.grantId.slice(0, 4)}`, self: d.grantId === this.caller, holdsKey: true })) as unknown as Json;
    }
    if (method === "POST" && path === "/events") {
      if (!["ROLLBACK_DETECTED", "MASS_DELETE"].includes(body.kind)) throw [400, "VALIDATION_FAILED"];
      this.events.push({ kind: body.kind, files: body.files ?? null, grantId: this.caller });
      return {};
    }
    if (method === "PUT" && path === "/vault/label") {
      if (body.displayLabel !== null && (typeof body.displayLabel !== "string" || body.displayLabel.length > 64)) throw [400, "VALIDATION_FAILED"];
      this.label = body.displayLabel;
      return {};
    }
    const revoke = /^\/devices\/([0-9a-f-]{36}):revoke$/.exec(path);
    if (method === "POST" && revoke) {
      if (revoke[1] === this.caller) throw [409, "SELF_REVOKE"];
      this.revoked.set(revoke[1], !!body?.wipe);
      if (this.devices.some((d) => d.grantId === revoke[1])) this.rotationRequired = true;
      return {};
    }
    const rotate = /^\/keyring\/(\d+)$/.exec(path);
    if (method === "PUT" && rotate) {
      if (Number(rotate[1]) !== this.epoch + 1) throw [409, "EPOCH_CHANGED"];
      if (!this.holds()) throw [403, "NOT_A_KEY_HOLDER"];
      const remaining = this.devices.filter((d) => !this.revoked.has(d.grantId));
      const wrapped = new Map((body.devices as Json[]).map((d) => [d.grantId as string, d.envDev as string]));
      if (wrapped.size !== remaining.length || remaining.some((d) => !wrapped.has(d.grantId))) throw [400, "DEVICES_MISMATCH"];
      this.past.set(this.epoch, { keyring: this.keyring as Json, devices: this.devices });
      this.keyring = { header: body.header, tag: body.tag, envRec: body.envRec, prevKey: body.prevKey };
      this.devices = remaining.map((d) => ({ ...d, envDev: wrapped.get(d.grantId) as string }));
      this.epoch++;
      this.rotationRequired = false;
      return this.keyringAt(this.epoch);
    }
    return undefined;
  }

  private route(method: string, path: string, body: Json, headers: Record<string, string>): Json {
    if (method === "GET" && path.startsWith("/changes?")) return this.changes(Number(new URLSearchParams(path.slice(9)).get("since")));
    const pairing = this.pairingRoute(method, path, body);
    if (pairing) return pairing;
    const conf = /^\/confirmations\/([0-9a-f-]{36})$/.exec(path);
    if (method === "GET" && conf) return this.confirmations.get(conf[1]) ?? (() => { throw [404, "CONFIRMATION_NOT_FOUND"]; })();
    const devicesRoute = this.devicesRoute(method, path, body);
    if (devicesRoute) return devicesRoute;
    const keyringDevice = /^\/keyring\/(\d+)\/devices\/([0-9a-f-]{36})$/.exec(path);
    if (method === "PUT" && keyringDevice) {
      if (Number(keyringDevice[1]) !== this.epoch) throw [409, "EPOCH_CHANGED"];
      keyringDevice.splice(1, 1);
      if (keyringDevice[1] !== this.caller && !this.holds()) throw [403, "NOT_A_KEY_HOLDER"];
      this.putDevice(keyringDevice[1], body);
      return {};
    }
    const key = `${method} ${path.replace(/\/objects\/[0-9a-f]{32}:complete/, "/objects/:id:complete")}`;
    switch (key) {
      case "PUT /vault":
        if (this.vault) throw [409, "VAULT_EXISTS"];
        this.vault = { vaultId: body.vaultId, recoveryPub: body.recoveryPub, epoch: 0 };
        this.keyring = body.keyring;
        this.devices = [{ grantId: this.grantId, devicePub: body.device.devicePub, envDev: body.device.envDev }];
        return {};
      case "GET /head":
        return { headN: this.headN, headToken: this.headToken, seq: this.seq, epoch: this.epoch, rotationRequired: this.rotationRequired, formatVersion: 1 };
      case "GET /vault":
        if (!this.vault) throw [404, "NO_VAULT"];
        return { ...this.vault, epoch: this.epoch, headN: this.headN, headToken: this.headToken, seq: this.seq, rotationRequired: this.rotationRequired, formatVersion: 1, allowedFormat: 1, usage: { quotaBytes: 1e9, storedBytes: 0, reservedBytes: 0 } };
      case "GET /keyring":
        return this.keyringAt(this.epoch);
      case "POST /objects:prepare":
        this.checkWrite(headers);
        return {
          uploads: body.objects.map((o: Json) => {
            const exists = this.s3.get(o.objectId);
            this.objects.set(o.objectId, { size: o.encryptedSize, sha: o.sha256, status: exists ? "AVAILABLE" : "PENDING", epoch: this.epoch });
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
      case "GET /quarantine": {
        const q = this.quarantine;
        if (!q) return {};
        const entries = [...this.files.entries()].filter(([, f]) => f.commitN >= q.n && f.prevMeta).map(([fileId, f]) => ({ fileId, revision: f.revision, ...Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith("prev"))) }));
        return { n: q.n, decision: q.decision, entries };
      }
      case "POST /quarantine:restored":
        if (this.quarantine?.decision !== "RESTORE" || this.quarantine.n !== body.n) throw [409, "RESTORE_NOT_ASKED"];
        this.quarantine = null;
        return {};
      case "POST /vault:replace":
      case "DELETE /vault": {
        const id = crypto.randomUUID();
        const c = { id, kind: key === "DELETE /vault" ? "DELETE" : "REPLACE", status: "PENDING", expiresAt: "", body };
        this.confirmations.set(id, c);
        return c;
      }
      case "POST /objects:complete": {
        for (const id of body.objectIds as string[]) {
          const o = this.objects.get(id);
          if (!o) throw [404, "UNKNOWN_OBJECT"];
          if (!this.s3.has(id)) throw [409, "OBJECT_NOT_UPLOADED"];
        }
        for (const id of body.objectIds as string[]) (this.objects.get(id) as { status: string }).status = "AVAILABLE";
        return {};
      }
      case "POST /files:commit":
        return this.commit(body, headers);
      case "POST /objects:download":
        return { downloads: body.objectIds.map((id: string) => ({ objectId: id, url: `s3://${id}`, encryptedSize: this.s3.get(id)?.length ?? 0, epoch: this.objects.get(id)?.epoch ?? 0 })) };
      default:
        throw [404, `NO_ROUTE ${key}`];
    }
  }

  private checkWrite(headers: Record<string, string>): void {
    if (headers["X-Vault-Id"] !== this.vault?.vaultId) throw [409, "VAULT_MISMATCH"];
    if (this.rotationRequired) throw [409, "ROTATION_REQUIRED"];
    if (headers["X-Vault-Epoch"] !== String(this.epoch)) throw [409, "EPOCH_CHANGED"];
  }

  private commit(body: Json, headers: Record<string, string>): Json {
    this.checkWrite(headers);
    if (body.n !== this.headN + 1 || (body.prevToken ?? null) !== this.headToken) throw [409, "HEAD_MOVED"];
    for (const e of body.entries) {
      if ((this.files.get(e.fileId)?.revision ?? 0) !== e.baseRevision) throw [409, "REVISION_CONFLICT", { conflicts: [] }];
      if (e.objectId && this.objects.get(e.objectId)?.status !== "AVAILABLE") throw [409, "OBJECT_NOT_AVAILABLE"];
    }
    for (const e of body.entries) {
      const old = this.files.get(e.fileId);
      const prev = old ? { prevMeta: old.meta, prevObjectId: old.objectId ?? null, prevDeleted: !!old.deleted, prevRevision: old.revision, prevCommitN: old.commitN, prevEpoch: old.epoch ?? 0 } : {};
      this.files.set(e.fileId, { ...e, ...prev, revision: e.baseRevision + 1, commitN: body.n, seq: ++this.seq, epoch: this.epoch });
    }
    this.commits.push({ ...body, epoch: this.epoch, lastSeq: this.seq, grantId: this.caller });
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
      commits: commits.map((c) => ({ n: c.n, epoch: c.epoch, prevToken: c.prevToken, token: c.token, body: c.body, grantId: c.grantId })),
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

/** Ce que ferait le site quand l'avocat confirme une demande : remplacement (nouveau miroir vide) ou suppression. */
export function confirmOnSite(server: FakeServer, id: string): void {
  const c = server.confirmations.get(id) as Json;
  c.status = "CONFIRMED";
  Object.assign(server, { files: new Map(), commits: [], headN: 0, headToken: null, seq: 0, vault: null, keyring: null, devices: [] });
  if (c.kind === "REPLACE") {
    server.vault = { vaultId: c.body.vaultId, recoveryPub: c.body.recoveryPub, epoch: 0 };
    server.keyring = c.body.keyring;
    server.devices = [{ grantId: server.grantId, devicePub: c.body.device.devicePub, envDev: c.body.device.envDev }];
  }
}

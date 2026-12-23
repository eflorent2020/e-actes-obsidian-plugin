/**
 * Client des routes /backup/v1 de l'API (BACKUP-SPEC.md §5). Les octets voyagent en base64url sans remplissage ;
 * le transport (jeton DPoP, en-tête X-Eactes-Client) est celui du compte (`Account.fetch("backup", …)`), injecté ici.
 */
import { Bytes, fromHex, toHex } from "./crypto";

export type Transport = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; text: string }>;

/** Refus de l'API, avec son `code` stable (problem details). */
export class BackupApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly body: Record<string, unknown>) {
    super(`${status} ${code}`);
    this.name = "BackupApiError";
  }
}

export function b64u(b: Bytes): string {
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromB64u(s: string): Bytes {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const opt = (s: string | null | undefined): Bytes | null => (s ? fromB64u(s) : null);

export interface Head {
  headN: number;
  headToken: Bytes | null;
  seq: number;
  epoch: number;
  rotationRequired: boolean;
  formatVersion: number;
}

export interface VaultInfo extends Head {
  vaultId: string;
  recoveryPub: Bytes;
  allowedFormat: number;
  usage: Usage;
  /** Restauration de la base annoncée par le service (BACKUP-SPEC.md §10.2), ou null. */
  restoredAt: string | null;
}

export interface Usage {
  quotaBytes: number;
  storedBytes: number;
  reservedBytes: number;
}

export interface KeyringInfo {
  epoch: number;
  header: Bytes;
  tag: Bytes;
  envRec: Bytes;
  prevKey: Bytes | null;
  devices: { grantId: string; devicePub: Bytes }[];
  envDev: Bytes | null;
}

export interface Announce {
  objectId: Bytes;
  encryptedSize: number;
  sha256: Bytes;
}

export interface Upload {
  objectId: Bytes;
  url: string | null;
  headers: Record<string, string[]>;
  alreadyUploaded: boolean;
}

export interface CommitEntryOut {
  fileId: string;
  baseRevision: number;
  meta: Bytes;
  objectId: Bytes | null;
  deleted: boolean;
}

export interface Conflict {
  fileId: string;
  revision: number;
  meta: Bytes | null;
  objectId: Bytes | null;
  deleted: boolean;
}

export interface ChangeEntry {
  fileId: string;
  revision: number;
  commitN: number;
  seq: number;
  meta: Bytes;
  objectId: Bytes | null;
  deleted: boolean;
  encryptedSize: number | null;
}

export interface ChangeCommit {
  n: number;
  epoch: number;
  prevToken: Bytes;
  token: Bytes;
  body: Bytes;
  grantId: string;
}

export interface ChangesPage {
  entries: ChangeEntry[];
  commits: ChangeCommit[];
  seq: number;
  more: boolean;
  headN: number;
  headToken: Bytes | null;
}

export type PairingStatus = "PENDING" | "ACCEPTED" | "CODE_SENT" | "APPROVED" | "REFUSED" | "EXPIRED";

export interface Pairing {
  requestId: string;
  grantId: string;
  deviceName: string;
  devicePub: Bytes;
  tag: Bytes | null;
  status: PairingStatus;
  expiresAt: string;
}

/** Un nouveau miroir : identité, clé de secours, trousseau d'époque 0, clé et enveloppe de ce poste. */
export interface NewVault {
  vaultId: string;
  recoveryPub: Bytes;
  header: Bytes;
  tag: Bytes;
  envRec: Bytes;
  devicePub: Bytes;
  envDev: Bytes;
}

/** Un appareil du compte relié à la sauvegarde (`GET /devices`). */
export interface BackupDevice {
  grantId: string;
  name: string;
  self: boolean;
  holdsKey: boolean;
  os: string | null;
  diskEncryption: string | null;
  lastUsedAt: string | null;
}

/** Remplacement ou suppression du miroir demandé par ce poste, en attente de confirmation sur le site. */
export interface Confirmation {
  id: string;
  kind: "REPLACE" | "DELETE";
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED";
  expiresAt: string;
}

/** Une quarantaine : l'état précédent de chaque entrée touchée (métadonnées scellées avec leur révision d'alors). */
export interface QuarantineState {
  n: number;
  decision: "PENDING" | "RESTORE";
  entries: { fileId: string; revision: number; prevRevision: number; prevCommitN: number; prevEpoch: number; prevMeta: Bytes; prevObjectId: Bytes | null; prevDeleted: boolean }[];
}

export class BackupApi {
  constructor(private transport: Transport) {}

  private async call<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    const r = await this.transport(method, path, body, headers);
    const json = r.text ? (JSON.parse(r.text) as Record<string, unknown>) : {};
    if (r.status >= 400) throw new BackupApiError(r.status, typeof json.code === "string" ? json.code : `HTTP_${r.status}`, json);
    return json as T;
  }

  private static head(j: Record<string, unknown>): Head {
    return { headN: Number(j.headN), headToken: opt(j.headToken as string), seq: Number(j.seq), epoch: Number(j.epoch), rotationRequired: !!j.rotationRequired, formatVersion: Number(j.formatVersion) };
  }

  async head(): Promise<Head> {
    return BackupApi.head(await this.call("GET", "/head"));
  }

  async vault(): Promise<VaultInfo> {
    const j = await this.call<Record<string, unknown>>("GET", "/vault");
    return { ...BackupApi.head(j), vaultId: String(j.vaultId), recoveryPub: fromB64u(String(j.recoveryPub)), allowedFormat: Number(j.allowedFormat), usage: j.usage as Usage, restoredAt: typeof j.restoredAt === "string" ? j.restoredAt : null };
  }

  async createVault(v: NewVault): Promise<void> {
    await this.call("PUT", "/vault", BackupApi.vaultBody(v));
  }

  private static vaultBody(v: NewVault) {
    return {
      vaultId: v.vaultId,
      recoveryPub: b64u(v.recoveryPub),
      keyring: { header: b64u(v.header), tag: b64u(v.tag), envRec: b64u(v.envRec) },
      device: { devicePub: b64u(v.devicePub), envDev: b64u(v.envDev) },
    };
  }

  async keyring(epoch?: number): Promise<KeyringInfo> {
    const j = await this.call<Record<string, unknown>>("GET", epoch === undefined ? "/keyring" : `/keyring?epoch=${epoch}`);
    const devices = (j.devices as { grantId: string; devicePub: string }[]).map((d) => ({ grantId: d.grantId, devicePub: fromB64u(d.devicePub) }));
    return { epoch: Number(j.epoch), header: fromB64u(String(j.header)), tag: fromB64u(String(j.tag)), envRec: fromB64u(String(j.envRec)), prevKey: opt(j.prevKey as string), devices, envDev: opt(j.envDev as string) };
  }

  async putDeviceKey(epoch: number, grantId: string, v: { header: Bytes; tag: Bytes; devicePub: Bytes; envDev: Bytes }): Promise<void> {
    await this.call("PUT", `/keyring/${epoch}/devices/${grantId}`, { header: b64u(v.header), tag: b64u(v.tag), devicePub: b64u(v.devicePub), envDev: b64u(v.envDev) });
  }

  private static writing(vaultId: string, epoch: number): Record<string, string> {
    return { "X-Vault-Id": vaultId, "X-Vault-Epoch": String(epoch) };
  }

  async prepare(vaultId: string, epoch: number, objects: Announce[]): Promise<{ uploads: Upload[]; usage: Usage }> {
    const j = await this.call<{ uploads: { objectId: string; url: string | null; headers: Record<string, string[]> | null; alreadyUploaded: boolean }[]; usage: Usage }>(
      "POST",
      "/objects:prepare",
      { objects: objects.map((o) => ({ objectId: b64u(o.objectId), encryptedSize: o.encryptedSize, sha256: b64u(o.sha256) })) },
      BackupApi.writing(vaultId, epoch)
    );
    return { uploads: j.uploads.map((u) => ({ objectId: fromB64u(u.objectId), url: u.url, headers: u.headers ?? {}, alreadyUploaded: u.alreadyUploaded })), usage: j.usage };
  }

  async complete(objectId: Bytes): Promise<Usage> {
    return this.call("POST", `/objects/${toHex(objectId)}:complete`);
  }

  /** Confirme plusieurs envois d'un coup (500 au plus) : une transaction, vérifications du stockage en parallèle. */
  async completeAll(objectIds: Bytes[]): Promise<Usage> {
    return this.call<Usage>("POST", "/objects:complete", { objectIds: objectIds.map(b64u) });
  }

  async download(objectIds: Bytes[]): Promise<{ objectId: Bytes; url: string; encryptedSize: number; epoch: number }[]> {
    const j = await this.call<{ downloads: { objectId: string; url: string; encryptedSize: number; epoch: number }[] }>("POST", "/objects:download", { objectIds: objectIds.map(b64u) });
    return j.downloads.map((d) => ({ ...d, objectId: fromB64u(d.objectId) }));
  }

  /** Lot atomique ; 409 HEAD_MOVED ou REVISION_CONFLICT (avec l'état courant des entrées en conflit) en BackupApiError. */
  async commit(vaultId: string, epoch: number, c: { n: number; prevToken: Bytes | null; token: Bytes; body: Bytes; entries: CommitEntryOut[] }): Promise<{ n: number; seq: number }> {
    return this.call(
      "POST",
      "/files:commit",
      {
        n: c.n,
        prevToken: c.prevToken && c.prevToken.length ? b64u(c.prevToken) : null,
        token: b64u(c.token),
        body: b64u(c.body),
        entries: c.entries.map((e) => ({ fileId: e.fileId, baseRevision: e.baseRevision, meta: b64u(e.meta), objectId: e.objectId ? b64u(e.objectId) : null, deleted: e.deleted })),
      },
      BackupApi.writing(vaultId, epoch)
    );
  }

  // ---------------------------------------------------------------- appairage (BACKUP-CRYPTO.md §8.2)

  private static pairing(j: Record<string, any>): Pairing {
    return { requestId: String(j.requestId), grantId: String(j.grantId), deviceName: String(j.deviceName ?? ""), devicePub: fromB64u(String(j.devicePub)), tag: opt(j.tag), status: j.status as PairingStatus, expiresAt: String(j.expiresAt) };
  }

  /** Nouvel appareil : demande à rejoindre (identifiant aléatoire, clé publique). */
  async requestPairing(requestId: string, devicePub: Bytes): Promise<Pairing> {
    return BackupApi.pairing(await this.call("POST", "/pairing", { requestId, devicePub: b64u(devicePub) }));
  }

  async pairing(requestId: string): Promise<Pairing> {
    return BackupApi.pairing(await this.call("GET", `/pairing/${requestId}`));
  }

  /** Appareil autorisé : demandes en cours. */
  async openPairings(): Promise<Pairing[]> {
    return (await this.call<Record<string, any>[]>("GET", "/pairing")).map(BackupApi.pairing);
  }

  async acceptPairing(requestId: string): Promise<Pairing> {
    return BackupApi.pairing(await this.call("POST", `/pairing/${requestId}:accept`));
  }

  async refusePairing(requestId: string): Promise<Pairing> {
    return BackupApi.pairing(await this.call("POST", `/pairing/${requestId}:refuse`));
  }

  /** Nouvel appareil : le tag calculé avec le code saisi. */
  async sendPairingTag(requestId: string, tag: Bytes): Promise<Pairing> {
    return BackupApi.pairing(await this.call("PUT", `/pairing/${requestId}/tag`, { tag: b64u(tag) }));
  }

  /** Appareil autorisé, tag vérifié : la clé du nouvel appareil entre au trousseau, avec son enveloppe. */
  async approvePairing(requestId: string, v: { header: Bytes; tag: Bytes; envDev: Bytes }): Promise<void> {
    await this.call("POST", `/pairing/${requestId}:approve`, { header: b64u(v.header), tag: b64u(v.tag), envDev: b64u(v.envDev) });
  }

  /** Une page du journal après `since` (par commits entiers). */
  async changes(since: number, limit = 1000): Promise<ChangesPage> {
    const j = await this.call<Record<string, any>>("GET", `/changes?since=${since}&limit=${limit}`);
    return {
      entries: (j.entries as Record<string, any>[]).map((e) => ({
        fileId: String(e.fileId), revision: Number(e.revision), commitN: Number(e.commitN), seq: Number(e.seq), meta: fromB64u(e.meta),
        objectId: opt(e.objectId), deleted: !!e.deleted, encryptedSize: e.encryptedSize == null ? null : Number(e.encryptedSize),
      })),
      commits: (j.commits as Record<string, any>[]).map((c) => ({
        n: Number(c.n), epoch: Number(c.epoch), prevToken: opt(c.prevToken) ?? new Uint8Array(0), token: fromB64u(c.token), body: fromB64u(c.body), grantId: String(c.grantId),
      })),
      seq: Number(j.seq),
      more: !!j.more,
      headN: Number(j.headN),
      headToken: opt(j.headToken),
    };
  }

  /** Les appareils du compte reliés à la sauvegarde. */
  async devices(): Promise<BackupDevice[]> {
    const j = await this.call<Record<string, any>[]>("GET", "/devices");
    return (j as unknown as Record<string, any>[]).map((d) => ({
      grantId: String(d.grantId), name: String(d.name ?? ""), self: !!d.self, holdsKey: !!d.holdsKey, os: d.os ?? null,
      diskEncryption: d.diskEncryption ?? null, lastUsedAt: d.lastUsedAt ?? null,
    }));
  }

  /** Retire un autre appareil (perdu, volé) ; `wipe` : effacer son coffre s'il se reconnecte (au mieux). */
  async revokeDevice(grantId: string, wipe: boolean): Promise<void> {
    await this.call("POST", `/devices/${grantId}:revoke`, { wipe });
  }

  /** Rotation : nouvelle époque, clé enveloppée pour la clé de secours et pour chaque appareil restant. */
  async rotate(epoch: number, r: { header: Bytes; tag: Bytes; envRec: Bytes; prevKey: Bytes; devices: { grantId: string; envDev: Bytes }[] }): Promise<void> {
    await this.call("PUT", `/keyring/${epoch}`, {
      header: b64u(r.header), tag: b64u(r.tag), envRec: b64u(r.envRec), prevKey: b64u(r.prevKey),
      devices: r.devices.map((d) => ({ grantId: d.grantId, envDev: b64u(d.envDev) })),
    });
  }

  /** Ce que ce poste a vu et que l'avocat doit savoir (journal du compte, courriel) : jamais un nom de fichier. */
  async reportEvent(kind: "ROLLBACK_DETECTED" | "MASS_DELETE", files?: number): Promise<void> {
    await this.call("POST", "/events", files === undefined ? { kind } : { kind, files });
  }

  /** Libellé d'affichage du coffre sur le site, en clair (le nom du coffre reste chiffré) ; null l'efface. */
  async setLabel(displayLabel: string | null): Promise<void> {
    await this.call("PUT", "/vault/label", { displayLabel });
  }

  /** Appareil révoqué : son coffre a été effacé, comme demandé. */
  async wiped(): Promise<void> {
    await this.call("POST", "/devices/self:wiped");
  }

  /** Demande de remplacement du miroir : exécutée seulement après confirmation sur le site. */
  async replaceVault(v: NewVault): Promise<Confirmation> {
    return this.call<Confirmation>("POST", "/vault:replace", BackupApi.vaultBody(v));
  }

  /** Demande de suppression du miroir : exécutée seulement après confirmation sur le site. */
  async deleteVault(): Promise<Confirmation> {
    return this.call<Confirmation>("DELETE", "/vault");
  }

  async confirmation(id: string): Promise<Confirmation> {
    return this.call<Confirmation>("GET", `/confirmations/${id}`);
  }

  /** La destruction massive en quarantaine, s'il y en a une (BACKUP-SPEC.md §7.6). */
  async quarantine(): Promise<QuarantineState | null> {
    const j = await this.call<Record<string, any>>("GET", "/quarantine");
    if (j.n === undefined) return null;
    return {
      n: Number(j.n),
      decision: j.decision,
      entries: (j.entries as Record<string, any>[]).map((e) => ({
        fileId: String(e.fileId), revision: Number(e.revision), prevRevision: Number(e.prevRevision), prevCommitN: Number(e.prevCommitN), prevEpoch: Number(e.prevEpoch),
        prevMeta: fromB64u(e.prevMeta), prevObjectId: opt(e.prevObjectId), prevDeleted: !!e.prevDeleted,
      })),
    };
  }

  async quarantineRestored(n: number): Promise<void> {
    await this.call("POST", "/quarantine:restored", { n });
  }

  async deviceStatus(diskEncryption: "ON" | "OFF" | "UNKNOWN", os: "windows" | "macos" | "linux" | null): Promise<void> {
    await this.call("PUT", "/devices/self/status", { diskEncryption, os });
  }
}

/** Les conflits d'un 409 REVISION_CONFLICT. */
export function conflictsOf(e: BackupApiError): Conflict[] {
  const list = Array.isArray(e.body.conflicts) ? (e.body.conflicts as Record<string, unknown>[]) : [];
  return list.map((c) => ({ fileId: String(c.fileId), revision: Number(c.revision), meta: opt(c.meta as string), objectId: opt(c.objectId as string), deleted: !!c.deleted }));
}

export const uuidBytes = (uuid: string): Bytes => fromHex(uuid.replace(/-/g, ""));
export function uuidOf(b: Bytes): string {
  const h = toHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

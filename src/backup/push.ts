/**
 * Envoi (BACKUP-SPEC.md §7.5, « Envoi : étapes ») des fichiers marqués `dirty` dans l'index local :
 *
 * 1. pour chacun : lu sur le disque ; `contentMac` comparé au dernier état confirmé : contenu inchangé (renommage
 *    seul, ou réécriture à l'identique) → pas de nouvel objet ; disparu du disque → suppression ;
 * 2. contenus nouveaux : compression (content.ts), chiffrement sous un `objectId` aléatoire neuf, annonce
 *    (`objects:prepare` : adoption si S3 l'a déjà), envoi direct vers S3, confirmation (`complete`) ;
 * 3. métadonnées chiffrées, corps du commit, jeton de la chaîne, `files:commit` sur la tête connue ;
 * 4. l'index n'est mis à jour (et les fichiers ne quittent `dirty`) qu'une fois le commit accepté.
 *
 * Un 409 HEAD_MOVED (un autre appareil a écrit) ou REVISION_CONFLICT arrête l'envoi sans rien perdre : les fichiers
 * restent `dirty` ; la réception et la fusion (phases 4 et 5) passent d'abord.
 */
import { Announce, BackupApi, BackupApiError, CommitEntryOut, uuidBytes } from "./api";
import { ChainEntry, MetaPlain, commitBody, commitToken, contentMac, encryptMeta, encryptObject, equal, packContent, randomBytes, sha256 } from "./crypto";
import type { Bytes } from "./crypto";
import type { FileRecord, LocalIndex, Synced } from "./local-index";
import { massDeletion } from "./merge";
import { MAX_PATH } from "./names";
import type { OpenMirror } from "./mirror";

export interface VaultFiles {
  /**
   * Contenu et date de modification (ms) ; null si le fichier n'existe plus ; « placeholder » si son contenu n'est
   * pas sur le disque (fichier « à la demande » d'un service cloud : ni lu, ce qui le téléchargerait, ni supprimé).
   */
  read(path: string): Promise<{ data: Bytes; mtime: number } | null | "placeholder">;
}

/** Envoi direct d'un objet vers S3 (URL présignée, en-têtes imposés) ; renvoie le statut HTTP. */
export type PutObject = (url: string, headers: Record<string, string[]>, body: Bytes) => Promise<number>;

export type PushOutcome = { status: "done"; sent: number; committed: number } | { status: "nothing" } | { status: "head-moved" | "conflict" | "quota" | "error" | "confirm"; detail: string };

/** Ce qu'une entrée du lot va écrire. */
interface Planned {
  record: FileRecord;
  next: Synced;
  blob: Bytes | null;
}

const MAX_CONTENTS = 500;

/**
 * Envoie ; si un autre appareil a écrit d'abord (409 HEAD_MOVED), reçoit ses commits puis envoie à nouveau. Une
 * réception arrêtée (miroir reculé ou altéré) arrête tout.
 */
export async function pushWithPull<P extends { status: string }>(push: () => Promise<PushOutcome>, pull: () => Promise<P>): Promise<PushOutcome | P> {
  const first = await push();
  // un autre appareil a écrit (tête dépassée) ou modifié ces fichiers (révision dépassée) : réception et fusion d'abord
  if (first.status !== "head-moved" && first.status !== "conflict") return first;
  const received = await pull();
  return received.status === "done" ? push() : received;
}

/** Envois simultanés vers le stockage (assez pour masquer la latence, sans saturer la connexion d'un cabinet). */
const UPLOADS_IN_PARALLEL = 4;

/**
 * Applique `fn` à chaque élément, au plus `limit` à la fois ; la première erreur est renvoyée une fois les tâches en
 * cours terminées (aucune n'est abandonnée en route). (fonction testée)
 */
export async function inParallel<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failure: unknown = null;
  const worker = async () => {
    while (next < items.length && failure === null) {
      const item = items[next++];
      try {
        await fn(item);
      } catch (e) {
        failure ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  if (failure !== null) throw failure;
}

export class Pusher {
  constructor(
    private api: BackupApi,
    private mirror: OpenMirror,
    private index: LocalIndex,
    private files: VaultFiles,
    private putObject: PutObject,
    private grantId: string,
    private log: (msg: string) => void = () => undefined
  ) {}

  /** Envoie tout ce qui est `dirty`, par lots d'au plus 500 nouveaux contenus. */
  /** Autorise une fois le prochain envoi d'une suppression massive (confirmée par l'avocat). */
  allowMassDeletion = false;

  async pushAll(): Promise<PushOutcome> {
    let sent = 0;
    let committed = 0;
    for (;;) {
      const batch = await this.plan(this.index.dirty());
      if (!batch.length) return sent || committed ? { status: "done", sent, committed } : { status: "nothing" };
      const stop = this.massDeletionStop(batch);
      if (stop) return stop;
      const r = await this.pushBatch(batch);
      if (r.status !== "done") return r;
      sent += r.sent;
      committed += r.committed;
    }
  }

  private massDeletionStop(batch: Planned[]): PushOutcome | null {
    const deletions = batch.filter((p) => p.next.deleted && p.record.synced && !p.record.synced.deleted).length;
    const total = this.index.all().filter((r) => r.synced && !r.synced.deleted).length;
    if (!massDeletion(deletions, total)) return null;
    if (this.allowMassDeletion) {
      this.allowMassDeletion = false;
      return null;
    }
    return { status: "confirm", detail: `${deletions} fichier(s) supprimé(s) ici : à confirmer avant d'envoyer la suppression` };
  }

  /** Lit les fichiers et décide, pour chacun, de ce qui part (au plus 500 nouveaux contenus). */
  private async plan(dirty: FileRecord[]): Promise<Planned[]> {
    const out: Planned[] = [];
    let contents = 0;
    for (const record of dirty) {
      if (contents >= MAX_CONTENTS) break;
      const p = await this.planOne(record);
      if (!p) continue;
      out.push(p);
      if (p.blob) contents++;
    }
    return out;
  }

  private async planOne(record: FileRecord): Promise<Planned | null> {
    const base = record.synced;
    if (record.path.length > MAX_PATH) {
      // chemin trop long pour Windows : refusé (PATH_REFUSED), à raccourcir sur le poste ; rien n'est perdu
      await this.index.put({ ...record, dirty: false });
      this.log(`sauvegarde : chemin trop long (${record.path.length} caractères, au plus ${MAX_PATH}) : à raccourcir pour être sauvegardé`);
      return null;
    }
    const file = await this.files.read(record.path);
    if (file === "placeholder") {
      await this.index.put({ ...record, dirty: false });
      this.log(`sauvegarde : fichier « à la demande » laissé de côté (contenu absent du disque)`);
      return null;
    }
    if (!file) {
      if (!base || base.deleted) {
        await this.index.forget(record.fileId);
        return null;
      }
      return { record, blob: null, next: { ...base, revision: base.revision, objectId: null, objectEpoch: null, blobSha256: null, encryptedSize: null, contentMac: null, size: null, mtime: null, deleted: true } };
    }
    const mac = await contentMac(this.mirror.kCmp, file.data);
    // même contenu : rien à envoyer, sauf un objet d'une époque antérieure (rechiffrement après une rotation)
    const current = base?.objectEpoch == null || base.objectEpoch >= this.mirror.epoch;
    if (base && !base.deleted && base.contentMac && equal(base.contentMac, mac) && current) {
      if (base.path === record.path) {
        await this.index.put({ ...record, dirty: false });
        return null;
      }
      return { record, blob: null, next: { ...base, path: record.path } };
    }
    const objectId = randomBytes(16);
    const blob = await encryptObject(this.mirror.keys.content, uuidBytes(this.mirror.vaultId), this.mirror.epoch, objectId, await packContent(record.path, file.data));
    return {
      record,
      blob,
      next: { path: record.path, revision: base?.revision ?? 0, objectId, objectEpoch: this.mirror.epoch, blobSha256: await sha256(blob), encryptedSize: blob.length, contentMac: mac, size: file.data.length, mtime: Math.max(0, Math.trunc(file.mtime)), deleted: false },
    };
  }

  private async pushBatch(batch: Planned[]): Promise<PushOutcome> {
    try {
      const sent = await this.upload(batch.filter((p) => p.blob));
      await this.commit(batch);
      return { status: "done", sent, committed: batch.length };
    } catch (e) {
      return this.failure(e);
    }
  }

  /** Annonce, envoie (sauf objets adoptés) et confirme les nouveaux contenus. */
  private async upload(withContent: Planned[]): Promise<number> {
    if (!withContent.length) return 0;
    const announce: Announce[] = withContent.map((p) => ({ objectId: p.next.objectId as Bytes, encryptedSize: (p.blob as Bytes).length, sha256: p.next.blobSha256 as Bytes }));
    const { uploads } = await this.api.prepare(this.mirror.vaultId, this.mirror.epoch, announce);
    let sent = 0;
    // quelques envois en parallèle vers le stockage, puis une seule confirmation pour tout le lot
    await inParallel([...uploads.entries()], UPLOADS_IN_PARALLEL, async ([i, u]) => {
      if (u.alreadyUploaded || !u.url) return;
      const status = await this.putObject(u.url, u.headers, withContent[i].blob as Bytes);
      if (status < 200 || status >= 300) throw new Error(`envoi vers le stockage refusé (HTTP ${status})`);
      sent++;
    });
    await this.api.completeAll(uploads.map((u) => u.objectId));
    return sent;
  }

  /** Métadonnées, corps et jeton du commit, chaîné sur la tête connue ; index mis à jour une fois accepté. */
  private async commit(batch: Planned[]): Promise<void> {
    const head = this.index.head;
    const n = (head?.n ?? 0) + 1;
    const vid = uuidBytes(this.mirror.vaultId);
    const entries: CommitEntryOut[] = [];
    const chain: ChainEntry[] = [];
    for (const p of batch) {
      const revision = p.next.revision + 1;
      const meta = await encryptMeta(this.mirror.keys.meta, this.metaPlain(p, vid, revision, n));
      entries.push({ fileId: p.record.fileId, baseRevision: p.next.revision, meta, objectId: p.next.objectId, deleted: p.next.deleted });
      chain.push({ fileId: uuidBytes(p.record.fileId), revision, deleted: p.next.deleted, objectId: p.next.objectId, meta });
    }
    const prevToken = head?.token ?? new Uint8Array(0);
    const body = await commitBody({ vaultId: vid, epoch: this.mirror.epoch, n, prevToken, deviceId: uuidBytes(this.grantId), entries: chain });
    const token = await commitToken(this.mirror.keys.chain, body);
    const r = await this.api.commit(this.mirror.vaultId, this.mirror.epoch, { n, prevToken, token, body, entries });
    for (const p of batch) await this.index.put({ ...p.record, dirty: false, synced: { ...p.next, revision: p.next.revision + 1 } });
    await this.index.setHead({ vaultId: this.mirror.vaultId, n, token, seq: r.seq });
    this.log(`sauvegarde : commit ${n}, ${batch.length} fichier(s)`);
  }

  private metaPlain(p: Planned, vid: Bytes, revision: number, n: number): MetaPlain {
    const s = p.next;
    const big = (x: number | null) => (x === null ? null : BigInt(x));
    return {
      vaultId: vid,
      epoch: BigInt(this.mirror.epoch),
      fileId: uuidBytes(p.record.fileId),
      revision: BigInt(revision),
      commit: BigInt(n),
      deleted: s.deleted,
      objectId: s.objectId,
      objectEpoch: big(s.objectEpoch),
      blobSha256: s.blobSha256,
      path: s.path.normalize("NFC"),
      size: big(s.size),
      mtime: big(s.mtime),
      contentMac: s.contentMac,
    };
  }

  private failure(e: unknown): PushOutcome {
    if (e instanceof BackupApiError) {
      if (e.code === "HEAD_MOVED") return { status: "head-moved", detail: "un autre appareil a écrit : réception d'abord" };
      if (e.code === "REVISION_CONFLICT") return { status: "conflict", detail: "fichier modifié sur un autre appareil" };
      if (e.code === "QUOTA_EXCEEDED") return { status: "quota", detail: "espace de sauvegarde plein" };
      return { status: "error", detail: e.code };
    }
    return { status: "error", detail: (e as Error).message };
  }
}

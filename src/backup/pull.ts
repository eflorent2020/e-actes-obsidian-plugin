/**
 * Réception (BACKUP-SPEC.md §7.5, « Réception ») : le journal du miroir après le curseur, page par page.
 *
 * 1. **Vérifications avant toute application** (BACKUP-CRYPTO.md §6 et §7) : la tête du serveur ne recule pas ; chaque
 *    commit suit le précédent (numéro, jeton précédent) et son jeton est le HMAC de son corps ; chaque entrée est
 *    citée par le corps de son commit (révision, suppression, objet, empreinte des métadonnées) ; les métadonnées
 *    déchiffrées redonnent les champs visibles ; les révisions ne reculent pas. Un échec arrête tout, rien n'est
 *    appliqué.
 * 2. **Application** dans l'ordre : renommages et déplacements, puis contenus (téléchargés, `sha256` vérifié,
 *    déchiffrés, décompressés, `contentMac` vérifié), puis suppressions (corbeille) ; dossiers vidés retirés.
 * 3. Le curseur et la tête vérifiée n'avancent qu'une fois la page appliquée.
 *
 * Un fichier modifié ici et pas encore envoyé (`dirty`) n'est pas écrasé : laissé en conflit (fusion : phase 5).
 */
import { BackupApi, ChangeCommit, ChangeEntry, QuarantineState, uuidBytes, uuidOf } from "./api";
import { Bytes, MetaPlain, ParsedCommit, ProtocolError, commitToken, contentMac, decryptMeta, decryptObject, equal, parseCommitBody, sha256, toHex, unpackContent } from "./crypto";
import type { FileRecord, LocalIndex, Synced } from "./local-index";
import { OpenMirror, keysOf } from "./mirror";
import { freeName } from "./names";
import { conflictName, massDeletion, resolve } from "./merge";

/** Écritures dans le coffre (Obsidian en production, mémoire en test). */
export interface VaultWriter {
  /** Contenu actuel du fichier, ou null s'il n'existe pas (comparaison avant d'écraser un fichier inconnu). */
  read(path: string): Promise<Bytes | null>;
  write(path: string, data: Bytes, mtime: number): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Vers la corbeille d'Obsidian. */
  trash(path: string): Promise<void>;
  /** Retire le dossier s'il est vide. */
  removeIfEmpty(folder: string): Promise<void>;
}

/** Téléchargement d'un objet par son URL présignée. */
export type GetObject = (url: string) => Promise<Bytes>;

export type PullOutcome =
  | { status: "done"; applied: number; conflicts: number }
  | { status: "rollback"; detail: string }
  /** Suppression massive à confirmer avant de l'appliquer (BACKUP-SPEC.md §7.6). */
  | { status: "confirm"; detail: string; deletions: number }
  | { status: "error"; detail: string };

interface Verified {
  entry: ChangeEntry;
  meta: MetaPlain;
}

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

const toSynced = (m: MetaPlain): Synced => ({
  path: m.path,
  revision: Number(m.revision),
  objectId: m.objectId,
  objectEpoch: m.objectEpoch === null ? null : Number(m.objectEpoch),
  blobSha256: m.blobSha256,
  encryptedSize: null,
  contentMac: m.contentMac,
  size: m.size === null ? null : Number(m.size),
  mtime: m.mtime === null ? null : Number(m.mtime),
  deleted: m.deleted,
});

const NOTE = /\.(md|base|canvas)$/i;

/**
 * Ordre d'application (BACKUP-SPEC.md §7.5 et §7.8) : renommages, puis contenus (notes et vues d'abord, qui rendent
 * le coffre consultable vite, puis du plus petit au plus gros), puis suppressions. (fonction pure, testée)
 */
export function applyOrder(a: { meta: MetaPlain }, b: { meta: MetaPlain }, aRename: boolean, bRename: boolean): number {
  const rank = (v: { meta: MetaPlain }, rename: boolean) => (v.meta.deleted ? 3 : rename ? 0 : NOTE.test(v.meta.path) ? 1 : 2);
  const d = rank(a, aRename) - rank(b, bRename);
  return d !== 0 ? d : Number((a.meta.size ?? BigInt(0)) - (b.meta.size ?? BigInt(0)));
}

export class Puller {
  constructor(
    private api: BackupApi,
    private mirror: OpenMirror,
    private index: LocalIndex,
    private vault: VaultWriter,
    private getObject: GetObject,
    private log: (msg: string) => void = () => undefined,
    /** Avancement (fichiers appliqués / à appliquer dans la page) : reconstitution d'un poste neuf. */
    private progress: (done: number, total: number) => void = () => undefined,
    /** Nom de ce poste, dans le nom des copies de conflit. */
    private deviceLabel = "ce poste",
    /**
     * Fichier de départ du plugin encore intact à ce chemin (coffre neuf qui rejoint la sauvegarde) : la version reçue
     * le remplace au lieu d'être enregistrée à côté.
     */
    private isStarter: (path: string, data: Bytes) => boolean = () => false
  ) {}

  /**
   * État actuel du miroir, vérifié comme pour une réception mais sans rien appliquer : chemin → métadonnées des fichiers
   * présents (comparaison à la connexion, BACKUP-SPEC.md §7.3 ; place disque d'une reconstitution).
   */
  async remoteState(): Promise<{ files: Map<string, MetaPlain>; head: { n: number; token: Bytes | null; seq: number } }> {
    const out = new Map<string, MetaPlain>();
    let head: { n: number; token: Bytes | null; seq: number } = { n: 0, token: null, seq: 0 };
    for (;;) {
      const page = await this.api.changes(head.seq);
      const last = await this.verifyChain(head, page.commits);
      for (const v of await this.verifyEntries(page.entries, page.commits, false)) {
        for (const [k, m] of out) if (equal(m.fileId, v.meta.fileId)) out.delete(k);
        if (!v.meta.deleted) out.set(v.meta.path, v.meta);
      }
      if (!page.more) {
        if (page.headN !== last.n) throw new ProtocolError("INCOMPLETE_JOURNAL", "journal incomplet");
        return { files: out, head: { n: last.n, token: last.token, seq: page.seq } };
      }
      head = { n: last.n, token: last.token, seq: page.seq };
    }
  }

  /** Reçoit tout ce qui a été écrit depuis la tête vérifiée. */
  async pullAll(): Promise<PullOutcome> {
    let applied = 0;
    let conflicts = 0;
    try {
      for (;;) {
        const head = this.index.head ?? { vaultId: this.mirror.vaultId, n: 0, token: null, seq: 0 };
        const page = await this.api.changes(head.seq);
        if (page.headN < head.n) return { status: "rollback", detail: `tête du miroir ${page.headN} < tête vérifiée ${head.n}` };
        const last = await this.verifyChain(head, page.commits);
        const verified = await this.verifyEntries(page.entries, page.commits);
        const r = await this.apply(verified);
        applied += r.applied;
        conflicts += r.conflicts;
        if (page.commits.length) await this.index.setHead({ vaultId: this.mirror.vaultId, n: last.n, token: last.token, seq: page.seq });
        // dernière page : la tête annoncée doit être celle que la chaîne vérifiée atteint (sinon journal incomplet)
        if (!page.more && page.headN !== last.n) throw new ProtocolError("INCOMPLETE_JOURNAL", `le miroir annonce la tête ${page.headN} sans en fournir les commits`);
        if (!page.more) return { status: "done", applied, conflicts };
      }
    } catch (e) {
      if (e instanceof ProtocolError && e.code === "ROLLBACK") return { status: "rollback", detail: e.message };
      if (e instanceof ProtocolError && e.code === "MASS_DELETE") {
        const n = Number(e.message.split(" : ")[1]);
        return { status: "confirm", detail: `${n} fichier(s) supprimé(s) sur un autre appareil : à confirmer avant de les supprimer ici`, deletions: n };
      }
      return { status: "error", detail: (e as Error).message };
    }
  }

  /** Chaque commit suit le précédent et son jeton authentifie son corps. */
  private async verifyChain(head: { n: number; token: Bytes | null }, commits: ChangeCommit[]): Promise<{ n: number; token: Bytes | null }> {
    let cur = { n: head.n, token: head.token };
    const vid = uuidBytes(this.mirror.vaultId);
    for (const c of commits) {
      const p = parseCommitBody(c.body);
      const prev = cur.token ?? new Uint8Array(0);
      const linked = c.n === cur.n + 1 && Number(p.n) === c.n && Number(p.epoch) === c.epoch && equal(p.vaultId, vid) && equal(p.prevToken, prev) && equal(c.prevToken, prev);
      if (!linked) throw new ProtocolError("ROLLBACK", `chaîne rompue au commit ${c.n} (retour en arrière ou miroir altéré)`);
      if (!equal(await commitToken((await keysOf(this.mirror, c.epoch)).chain, c.body), c.token)) throw new ProtocolError("CHAIN_TOKEN", `jeton du commit ${c.n} invalide`);
      cur = { n: c.n, token: c.token };
    }
    return cur;
  }

  /** Chaque entrée est citée par son commit, ses métadonnées redonnent ses champs visibles, sa révision ne recule pas. */
  private async verifyEntries(entries: ChangeEntry[], commits: ChangeCommit[], againstIndex = true): Promise<Verified[]> {
    const byN = new Map<number, { c: ChangeCommit; p: ParsedCommit }>(commits.map((c) => [c.n, { c, p: parseCommitBody(c.body) }]));
    const vid = uuidBytes(this.mirror.vaultId);
    const out: Verified[] = [];
    for (const e of entries) {
      const w = byN.get(e.commitN);
      const fid = uuidBytes(e.fileId);
      const cited = w?.p.entries.find((x) => equal(x.fileId, fid));
      const ok = !!cited && Number(cited.revision) === e.revision && cited.deleted === e.deleted && (cited.objectId === null ? e.objectId === null : !!e.objectId && equal(cited.objectId, e.objectId)) && equal(cited.metaSha256, await sha256(e.meta));
      if (!ok || !w) throw new ProtocolError("ENTRY_NOT_CITED", `entrée absente de son commit ${e.commitN}`);
      const visible = { vaultId: vid, epoch: BigInt(w.c.epoch), fileId: fid, revision: BigInt(e.revision), commit: BigInt(e.commitN), deleted: e.deleted, objectId: e.objectId };
      const meta = await decryptMeta((await keysOf(this.mirror, w.c.epoch)).meta, visible, e.meta);
      const known = againstIndex ? this.index.byId(e.fileId)?.synced?.revision ?? 0 : 0;
      if (e.revision < known) throw new ProtocolError("ROLLBACK", `révision de ${e.fileId} en recul`);
      out.push({ entry: e, meta });
    }
    return out;
  }

  /** Applique les entrées vérifiées : renommages, contenus, suppressions, puis dossiers vidés. */
  private async apply(verified: Verified[]): Promise<{ applied: number; conflicts: number }> {
    let applied = 0;
    let conflicts = 0;
    const todo: Verified[] = [];
    for (const v of verified) {
      const local = this.index.byId(v.entry.fileId);
      if ((local?.synced?.revision ?? 0) >= v.entry.revision) continue; // déjà là (nos propres envois)
      todo.push(v);
    }
    this.checkMassDeletion(todo);
    await this.prepareDownloads(todo.filter((v) => !v.meta.deleted && !this.isRenameOnly(v)).map((v) => v.meta.objectId as Bytes));
    const emptied = new Set<string>();
    for (const v of [...todo].sort((a, b) => applyOrder(a, b, this.isRenameOnly(a), this.isRenameOnly(b)))) {
      const local = this.index.byId(v.entry.fileId);
      if (local?.dirty && local.synced) {
        const note = await this.mergeOne(v, local, emptied);
        if (note) {
          conflicts++;
          this.log(`sauvegarde : « ${v.meta.path} » : ${note}`);
        }
      } else await this.applyOne(v, emptied);
      this.progress(++applied, todo.length);
    }
    for (const folder of [...emptied].sort((a, b) => b.length - a.length)) if (folder) await this.vault.removeIfEmpty(folder);
    return { applied, conflicts };
  }

  /**
   * Reprendre après un retour en arrière du miroir (BACKUP-SPEC.md §7.6), sur choix explicite de l'avocat ; rien n'est
   * perdu dans les deux cas :
   * - `republish` : l'état de ce poste l'emporte ; tout ce qui diffère du miroir (fichiers modifiés, ajoutés, ou absents
   *   d'ici) repart dans de nouveaux commits, chaînés sur la tête actuelle du miroir ;
   * - `accept` : l'état du miroir l'emporte ; un fichier d'ici différent est gardé à côté (copie de conflit, envoyée),
   *   un fichier seulement ici est envoyé.
   */
  async rebase(mode: "republish" | "accept"): Promise<void> {
    const { files, head } = await this.remoteState();
    const byId = new Map([...files.values()].map((m) => [uuidOf(m.fileId), m]));
    for (const rec of this.index.all()) {
      const m = byId.get(rec.fileId);
      byId.delete(rec.fileId);
      if (mode === "republish" || !m) await this.index.put({ ...rec, synced: m ? toSynced(m) : null, dirty: true });
      else await this.acceptRemote(rec, m);
    }
    for (const [fileId, m] of byId) {
      // dans le miroir, inconnu ici : republier le supprime (absent d'ici) ; accepter le télécharge
      if (mode === "republish") await this.index.put({ fileId, path: m.path, synced: toSynced(m), dirty: true });
      else await this.acceptRemote({ fileId, path: m.path, synced: null, dirty: false }, m);
    }
    await this.index.setHead({ vaultId: this.mirror.vaultId, n: head.n, token: head.token, seq: head.seq });
  }

  /** L'état du miroir pour ce fichier ; la version d'ici, si elle diffère, est gardée à côté. */
  private async acceptRemote(rec: FileRecord, m: MetaPlain): Promise<void> {
    const here = await this.vault.read(rec.path);
    const differs = here !== null && !equal(await contentMac(this.mirror.kCmp, here), m.contentMac as Bytes);
    if (differs) {
      const copy = await this.freePath(conflictName(rec.path, this.deviceLabel, new Date().toLocaleDateString("sv")));
      await this.vault.rename(rec.path, copy);
      await this.index.put({ fileId: crypto.randomUUID(), path: copy, synced: null, dirty: true });
    }
    if (here === null || differs || rec.path !== m.path) await this.vault.write(m.path, await this.download(m), Number(m.mtime ?? 0));
    await this.index.put({ fileId: rec.fileId, path: m.path, synced: toSynced(m), dirty: false });
  }

  /**
   * Rétablit l'état d'avant une destruction massive mise en quarantaine, demandé sur le site (BACKUP-SPEC.md §7.6) :
   * chaque entrée touchée reprend ses métadonnées précédentes (vérifiées comme à la réception) et son contenu
   * précédent (encore dans le stockage), sur le disque ; elle est marquée à envoyer, l'envoi la republie. Renvoie le
   * nombre de fichiers rétablis.
   */
  async restoreQuarantine(q: QuarantineState): Promise<number> {
    const vid = uuidBytes(this.mirror.vaultId);
    let restored = 0;
    for (const e of q.entries) {
      const fid = uuidBytes(e.fileId);
      const visible = { vaultId: vid, epoch: BigInt(e.prevEpoch), fileId: fid, revision: BigInt(e.prevRevision), commit: BigInt(e.prevCommitN), deleted: e.prevDeleted, objectId: e.prevObjectId };
      const prev = await decryptMeta((await keysOf(this.mirror, e.prevEpoch)).meta, visible, e.prevMeta);
      const rec = this.index.byId(e.fileId);
      if (rec && rec.path !== prev.path) await this.vault.trash(rec.path);
      if (prev.deleted) await this.vault.trash(prev.path);
      else await this.vault.write(prev.path, await this.download(prev), Number(prev.mtime ?? 0));
      await this.index.put({ fileId: e.fileId, path: prev.path, synced: rec?.synced ?? null, dirty: true });
      restored++;
    }
    return restored;
  }

  /** Autorise une fois la prochaine suppression massive (confirmée par l'avocat). */
  allowMassDeletion = false;

  private checkMassDeletion(todo: Verified[]): void {
    const deletions = todo.filter((v) => v.meta.deleted && this.index.byId(v.entry.fileId)?.synced && !this.index.byId(v.entry.fileId)?.synced?.deleted).length;
    const total = this.index.all().filter((r) => r.synced && !r.synced.deleted).length;
    if (!massDeletion(deletions, total)) return;
    if (this.allowMassDeletion) {
      this.allowMassDeletion = false;
      return;
    }
    throw new ProtocolError("MASS_DELETE", String(deletions));
  }

  /**
   * Fichier modifié ici et sur un autre appareil : fusion champ par champ (merge.ts). Renvoie ce qui est signalé à
   * l'avocat, ou null si la fusion est sans histoire.
   */
  private async mergeOne(v: Verified, local: FileRecord, emptied: Set<string>): Promise<string | null> {
    const m = v.meta;
    const base = local.synced as Synced;
    const data = await this.vault.read(local.path);
    const here = { path: local.path, mac: data ? await contentMac(this.mirror.kCmp, data) : null, deleted: data === null };
    const r = resolve({ path: base.path, mac: base.contentMac, deleted: base.deleted }, here, { path: m.path, mac: m.contentMac, deleted: m.deleted });
    const remote = { ...toSynced(m), encryptedSize: v.entry.encryptedSize };
    switch (r.kind) {
      case "remote":
        await this.applyOne(v, emptied);
        return null;
      case "keep-local":
        await this.index.put({ ...local, synced: remote, dirty: true });
        return r.note;
      case "restore-remote":
        await this.vault.write(m.path, await this.download(m), Number(m.mtime ?? 0));
        await this.index.put({ fileId: local.fileId, path: m.path, synced: remote, dirty: false });
        return r.note;
      case "conflict-copy": {
        const copy = await this.freePath(conflictName(m.path, this.deviceLabel, new Date().toLocaleDateString("sv")));
        await this.vault.rename(local.path, copy);
        await this.index.forget(local.fileId);
        await this.index.put({ fileId: crypto.randomUUID(), path: copy, synced: null, dirty: true });
        await this.vault.write(m.path, await this.download(m), Number(m.mtime ?? 0));
        await this.index.put({ fileId: local.fileId, path: m.path, synced: remote, dirty: false });
        return r.note;
      }
      default:
        if (local.path !== r.path) await this.vault.rename(local.path, r.path);
        if (r.content === "remote") await this.vault.write(r.path, await this.download(m), Number(m.mtime ?? 0));
        if (local.path !== r.path) emptied.add(parentOf(local.path));
        await this.index.put({ fileId: local.fileId, path: r.path, synced: remote, dirty: r.send });
        return r.note;
    }
  }

  private isRenameOnly(v: Verified): boolean {
    const s = this.index.byId(v.entry.fileId)?.synced;
    return !!s && !v.meta.deleted && !!s.objectId && !!v.meta.objectId && equal(s.objectId, v.meta.objectId);
  }

  private async applyOne(v: Verified, emptied: Set<string>): Promise<void> {
    const local = this.index.byId(v.entry.fileId);
    const m = v.meta;
    if (m.deleted) {
      if (local && (await this.vault.read(local.path)) !== null) await this.vault.trash(local.path);
      if (local) emptied.add(parentOf(local.path));
    } else if (this.isRenameOnly(v)) {
      if (local && local.path !== m.path) {
        await this.vault.rename(local.path, m.path);
        emptied.add(parentOf(local.path));
      }
    } else {
      await this.writeContent(v, local);
    }
    await this.index.put({ fileId: v.entry.fileId, path: m.path, synced: { ...toSynced(m), encryptedSize: v.entry.encryptedSize }, dirty: false });
  }

  /**
   * Télécharge, vérifie et écrit le contenu ; un fichier inconnu au même chemin, différent, n'est pas écrasé, sauf un
   * fichier de départ du plugin resté intact (isStarter).
   */
  private async writeContent(v: Verified, local: FileRecord | undefined): Promise<void> {
    const m = v.meta;
    const data = await this.download(m);
    if (local && local.path !== m.path && (await this.vault.read(local.path)) !== null) await this.vault.rename(local.path, m.path);
    let target = m.path;
    const existing = local && local.path === m.path ? null : await this.vault.read(m.path);
    if (existing !== null && !this.isStarter(m.path, existing) && !equal(await contentMac(this.mirror.kCmp, existing), m.contentMac as Bytes)) {
      target = await this.freePath(m.path.replace(/(\.[^./]+)?$/, " (reçu)$1"));
      this.log(`sauvegarde : « ${m.path} » existe ici avec un autre contenu ; la version reçue est enregistrée à côté`);
    }
    await this.vault.write(target, data, Number(m.mtime ?? 0));
  }

  /** Premier chemin libre sur le disque : le voulu, sinon ` (2)`, ` (3)`… */
  private async freePath(wanted: string): Promise<string> {
    const taken = new Set<string>();
    let candidate = wanted;
    while ((await this.vault.read(candidate)) !== null) {
      taken.add(candidate);
      candidate = freeName(wanted, (p) => taken.has(p));
    }
    return candidate;
  }

  /** URL présignées des objets à télécharger, demandées par lots de 500. */
  private urls = new Map<string, string>();

  private async prepareDownloads(ids: Bytes[]): Promise<void> {
    this.urls.clear();
    for (let i = 0; i < ids.length; i += 500) {
      for (const d of await this.api.download(ids.slice(i, i + 500))) this.urls.set(toHex(d.objectId), d.url);
    }
  }

  private async download(m: MetaPlain): Promise<Bytes> {
    const objectId = m.objectId as Bytes;
    const url = this.urls.get(toHex(objectId)) ?? (await this.api.download([objectId]))[0].url;
    const blob = await this.getObject(url);
    if (!equal(await sha256(blob), m.blobSha256 as Bytes)) throw new ProtocolError("BLOB_SHA256", "objet altéré");
    const epoch = Number(m.objectEpoch);
    const key = this.mirror.contentKeys.get(epoch) ?? (await keysOf(this.mirror, epoch)).content;
    const clear = await decryptObject(key, uuidBytes(this.mirror.vaultId), { objectId, epoch }, blob);
    return unpackContent(clear, m.size as bigint, this.mirror.kCmp, m.contentMac as Bytes);
  }
}

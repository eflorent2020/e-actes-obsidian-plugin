/**
 * Déclenchement de l'envoi dans Obsidian (BACKUP-SPEC.md §7.5) : événements du coffre, délai de calme par fichier,
 * comparaison au démarrage et rescan horaire, « Sauvegarder maintenant ». Inactif tant que la sauvegarde n'est pas
 * activée et le coffre relié à un miroir (`state.backupEnabled`, `state.backupVaultId` : réglages, phase 3c).
 *
 * Les noms non conformes sont renommés à l'enregistrement (names.ts) ; les fichiers exclus (exclusions.ts) sont
 * ignorés ; les dossiers ne sont pas des entrées. L'envoi lui-même est push.ts.
 */
import { Notice, TAbstractFile, TFile, requestUrl } from "obsidian";
import type EActesPlugin from "../main";
import { BackupApi, BackupApiError, QuarantineState } from "./api";
import { isSynced } from "./exclusions";
import { LocalIndex } from "./local-index";
import { DeviceKey, OpenMirror, headFingerprint, keysOf, openMirror } from "./mirror";
import { reencryptBatch, rotateMirror } from "./rotation";
import { caseKey, freeName, normalizePathName } from "./names";
import { PushOutcome, Pusher, pushWithPull } from "./push";
import { PullOutcome, Puller, type VaultWriter } from "./pull";
import { headMoved, obsidianWriter, getObject } from "./obsidian-io";
import { Pending, due, touch } from "./schedule";
import { IndexedDbKeyValue, deviceKey, forgetDevice } from "./storage";
import { DiskEncryption, shouldRemindDisk, syncPause } from "./guards";
import { BackupStatus, changedPaths, diskChanged, isCopiedVault, osName, pullStop, keysChanged, pushSucceeded, reopenOn, serviceRestored, statusOf } from "./decisions";
import { vaultAppId } from "../core/obsidian-internals";

/** Le résultat vient-il de la réception (arrêtée) plutôt que de l'envoi ? */
const isPull = (r: PushOutcome | PullOutcome): r is PullOutcome => r.status === "rollback" || (r.status === "done" && "applied" in r);
import { isPlaceholder, systemChecks, windowsPlaceholders } from "./system";
import { statusText } from "./ui";
import { isStarterContent, seedPaths, starterFiles } from "../vault-init";
import { SHARED_SETTINGS_PATH, mergeSharedSettings, sharedSettingsJson } from "../shared-settings";

const RESCAN_MS = 60 * 60_000;
const POLL_MS = 10 * 60_000;
/** Durée pendant laquelle les événements d'un fichier reçu sont ignorés (cache des métadonnées compris). */
const RECEIVED_MS = 10_000;

export type { BackupStatus } from "./decisions";

/** Fichiers rechiffrés par relevé (toutes les 10 minutes) : 50, soit 7 200 par jour. */
const REENCRYPT_BATCH = 50;

export class BackupController {
  private pending = new Map<string, Pending>();
  private timer: number | null = null;
  private running = false;
  private ready: { api: BackupApi; mirror: OpenMirror; index: LocalIndex; pusher: Pusher; puller: Puller } | null = null;
  /** Autre synchronisation apparue après l'activation : envoi en pause (BACKUP-SPEC.md §7.10). */
  private paused: string | null = null;
  /** Dossier cloud détecté au dernier contrôle (pour « Reprendre, je comprends le risque »). */
  private cloud: string | null = null;
  /** Chiffrement du disque au dernier contrôle. */
  disk: DiskEncryption | null = null;
  /** Fichiers « à la demande » (Windows), relevés au dernier contrôle. */
  private placeholders: Set<string> | null = null;
  /** Chemins écrits par la synchronisation elle-même (réception, phase 4) : leurs événements sont ignorés. */
  readonly suppressed = new Set<string>();
  private lastPushAt: number | null = null;
  private blocked: string | null = null;
  private listeners = new Set<(s: BackupStatus) => void>();
  private statusEl: HTMLElement | null = null;
  /** Suppression massive en attente de confirmation (côté envoi ou réception). */
  confirmPending: "push" | "pull" | null = null;
  /**
   * Retour en arrière détecté : signalé une fois au compte (journal, courriel) ; si le service annonce une
   * restauration de sa base, « republier » est recommandé (rien n'est perdu : ce poste ne publie que son état).
   */
  private async rolledBack(): Promise<void> {
    const api = this.ready?.api;
    if (!api) return;
    await api.reportEvent("ROLLBACK_DETECTED").catch(() => undefined);
    const v = await api.vault().catch(() => null);
    this.serviceRestored = serviceRestored(v?.restoredAt ?? null, Date.now());
    if (this.serviceRestored) {
      new Notice("Sauvegarde : le service e-actes.app a été restauré. Dans les réglages, choisissez « Republier l'état de ce poste » (recommandé) : vos dernières modifications repartent vers la sauvegarde.", 0);
    }
    this.changed();
  }

  /** La base du service a été restaurée récemment : « republier » est l'action recommandée. */
  serviceRestored = false;

  /** Nombre de fichiers de la suppression massive à confirmer à l'envoi. */
  private pendingDeletions = 0;
  /** Retour en arrière du miroir détecté : choix de l'avocat attendu (republier, accepter). */
  rollbackPending = false;
  /** Avancement d'une réception (reconstitution d'un poste neuf). */
  private progress: { done: number; total: number } | null = null;

  constructor(private plugin: EActesPlugin) {}

  get active(): boolean {
    return this.plugin.state.backupEnabled && !!this.plugin.state.backupVaultId;
  }

  onStatus(cb: (s: BackupStatus) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  status(): BackupStatus {
    const waiting = this.pending.size + (this.ready?.index.dirty().length ?? 0);
    return statusOf({ active: this.active, running: this.running, paused: this.paused, blocked: this.blocked, waiting, lastPushAt: this.lastPushAt, progress: this.progress });
  }

  private changed(): void {
    const s = this.status();
    for (const cb of this.listeners) cb(s);
    if (this.statusEl) {
      this.statusEl.setText(statusText(s));
      this.statusEl.toggle(s.state !== "off");
      this.statusEl.title = s.state === "blocked" ? s.reason : "";
    }
  }

  /** Événements du coffre (toujours enregistrés ; sans effet tant que la sauvegarde est inactive). */
  register(): void {
    const { vault } = this.plugin.app;
    this.plugin.registerEvent(vault.on("create", (f) => void this.onChange(f)));
    this.plugin.registerEvent(vault.on("modify", (f) => void this.onChange(f)));
    this.plugin.registerEvent(vault.on("delete", (f) => void this.onChange(f)));
    this.plugin.registerEvent(vault.on("rename", (f, old) => void this.onRename(f, old)));
    this.plugin.registerInterval(window.setInterval(() => void this.rescan(), RESCAN_MS));
    this.plugin.registerInterval(window.setInterval(() => void this.poll(), POLL_MS));
    this.plugin.addCommand({ id: "backup-now", name: "Sauvegarder maintenant", callback: () => void this.now() });
    this.statusEl = this.plugin.addStatusBarItem();
    this.statusEl.onClickEvent(() => void this.now());
    this.changed();
  }

  private synced(path: string): boolean {
    const s = this.plugin.settings;
    return isSynced(path, { configDir: this.plugin.app.vault.configDir, icsPath: s.icsPath, inboxFolder: s.inboxFolder, extra: [] });
  }

  /** Ouvre le miroir (clé de l'appareil, trousseau vérifié) et l'index local ; null si ce n'est pas possible. */
  private async open(): Promise<NonNullable<BackupController["ready"]>> {
    if (this.ready) return this.ready;
    const deviceId = this.plugin.state.authDeviceId;
    const key = await this.deviceKeyOrStop(deviceId);
    const api = new BackupApi(this.plugin.account.backupTransport());
    const grantId = await this.plugin.account.backupGrantId();
    let mirror = await openMirror(api, key, grantId);
    if (mirror.vaultId !== this.plugin.state.backupVaultId) throw new Error("ce coffre n'est pas celui du miroir du compte");
    if ((await api.head()).rotationRequired) {
      // un appareil a été retiré : nouvelle clé, faite ici, sans saisie (BACKUP-SPEC.md §7.7)
      mirror = await rotateMirror(api, mirror, key, grantId);
      await this.plugin.log("warn", "sauvegarde", `clés renouvelées (époque ${mirror.epoch}) après le retrait d'un appareil`);
    }
    const older = await Promise.all([...Array(mirror.epoch).keys()].reverse().map(async (e) => (await keysOf(mirror, e)).local));
    const index = await LocalIndex.open(new IndexedDbKeyValue(deviceId), mirror.keys.local, older);
    const files = {
      read: async (path: string) => {
        // réglages du cabinet partagés : entrée virtuelle, copie filtrée de data.json (src/shared-settings.ts)
        if (path === SHARED_SETTINGS_PATH) return { data: this.sharedBytes(), mtime: Date.now() };
        const adapter = this.plugin.app.vault.adapter;
        if (!(await adapter.exists(path))) return null;
        if (this.placeholders?.has(path) || isPlaceholder(this.plugin.app, path)) return "placeholder" as const;
        const stat = await adapter.stat(path);
        return { data: new Uint8Array(await adapter.readBinary(path)), mtime: stat?.mtime ?? 0 };
      },
    };
    const log = (m: string) => void this.plugin.log("info", "sauvegarde", m);
    const pusher = new Pusher(api, mirror, index, files, putObject, grantId, log);
    const onProgress = (done: number, total: number) => {
      this.progress = done < total ? { done, total } : null;
      this.changed();
    };
    // fichiers de départ du plugin encore intacts (coffre neuf qui rejoint la sauvegarde) : remplacés par la version reçue
    const puller = new Puller(api, mirror, index, this.writer(), getObject, log, onProgress, undefined, (p, d) => this.isStarter(p, d));
    return (this.ready = { api, mirror, index, pusher, puller });
  }

  /** Clé de ce poste ; arrêt si elle manque ou si ce dossier est la copie d'un coffre sauvegardé. */
  private async deviceKeyOrStop(deviceId: string): Promise<DeviceKey> {
    const key = deviceId ? await deviceKey(deviceId, false) : null;
    if (!key) throw new Error("clé d'appareil absente : appairez cet appareil");
    if (isCopiedVault(this.plugin.state.backupAppId, vaultAppId(this.plugin.app))) {
      throw new Error("ce dossier est une copie d'un coffre sauvegardé : désactivez puis réactivez la sauvegarde sur ce coffre pour le relier comme un nouvel appareil");
    }
    return key;
  }

  private async onChange(f: TAbstractFile): Promise<void> {
    if (!this.active || !(f instanceof TFile) || this.suppressed.has(f.path) || !this.synced(f.path)) return;
    if (await this.normalize(f)) return;
    this.pending.set(f.path, touch(this.pending.get(f.path), Date.now()));
    this.schedule();
  }

  private async onRename(f: TAbstractFile, oldPath: string): Promise<void> {
    if (!this.active || !(f instanceof TFile) || this.suppressed.has(f.path) || (await this.normalize(f))) return;
    await this.recordRename(f.path, oldPath).catch((e) => this.block(e));
  }

  /** Même fichier, nouveau chemin (ou sorti de la sauvegarde par une exclusion : envoyé comme supprimé). */
  private async recordRename(path: string, oldPath: string): Promise<void> {
    const { index } = await this.open();
    const newId = () => crypto.randomUUID();
    if (this.synced(path)) await index.rename(oldPath, path, newId);
    else if (index.byPath(oldPath)) await index.markDirty(oldPath, newId);
    this.pending.set(path, touch(this.pending.get(path), Date.now()));
    this.schedule();
  }

  /** Nom non conforme : renommé (les liens suivent) ; l'événement de renommage relancera la sauvegarde. */
  private async normalize(f: TFile): Promise<boolean> {
    const wanted = normalizePathName(f.path);
    if (wanted === f.path) return false;
    const taken = (p: string) => caseKey(p) !== caseKey(f.path) && !!this.plugin.app.vault.getAbstractFileByPath(p);
    const target = freeName(wanted, taken);
    await this.plugin.app.fileManager.renameFile(f, target);
    new Notice(`« ${f.name} » renommé en « ${target.slice(target.lastIndexOf("/") + 1)} » pour être sauvegardé.`, 8000);
    return true;
  }

  private schedule(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    const { next } = due(this.pending, Date.now());
    this.timer = next === null ? null : window.setTimeout(() => void this.flush(false), Math.max(0, next - Date.now()) + 50);
    this.changed();
  }

  /** Envoie les fichiers prêts (ou tous si `all`). */
  private async flush(all: boolean): Promise<void> {
    if (!this.active || this.running || this.paused) return;
    const { ready } = due(this.pending, all ? Number.MAX_SAFE_INTEGER : Date.now());
    this.running = true;
    this.changed();
    try {
      await this.sendReady(ready);
    } catch (e) {
      this.block(e);
    } finally {
      this.running = false;
      this.schedule();
    }
  }

  /** Marque les fichiers prêts, puis envoie (en recevant d'abord si un autre appareil a écrit). */
  private async sendReady(ready: string[]): Promise<void> {
    const { index, pusher, puller } = await this.open();
    for (const path of ready) {
      this.pending.delete(path);
      await index.markDirty(path, () => crypto.randomUUID());
    }
    const r = await pushWithPull(() => pusher.pushAll(), () => puller.pullAll());
    if (isPull(r)) this.reportPull(r);
    else this.report(r);
  }

  /** Réception : compte rendu ; false si elle est arrêtée (miroir reculé ou altéré : rien n'a été appliqué). */
  private reportPull(r: PullOutcome): boolean {
    const stop = pullStop(r);
    if (!stop) return this.received_(r);
    this.confirmPending = stop.confirm ? "pull" : this.confirmPending;
    // retour en arrière : signalé une fois au compte (journal, courriel à l'avocat)
    if (stop.alert && !this.rollbackPending) void this.rolledBack();
    this.rollbackPending ||= stop.alert;
    this.blocked = stop.reason;
    void this.plugin.log("error", "sauvegarde", stop.reason);
    if (stop.alert) new Notice(`Sauvegarde : ${stop.reason}.`, 0);
    return false;
  }

  private received_(r: PullOutcome): true {
    if (r.status === "done" && r.applied) void this.plugin.log("info", "sauvegarde", `réception : ${r.applied} fichier(s) appliqué(s), ${r.conflicts} en conflit`);
    return true;
  }

  /** Reçoit ce que les autres appareils ont écrit. */
  async pull(): Promise<void> {
    if (!this.active || this.running || this.paused) return;
    this.running = true;
    this.changed();
    try {
      this.reportPull(await (await this.open()).puller.pullAll());
    } catch (e) {
      this.block(e);
    } finally {
      this.running = false;
      this.changed();
    }
  }

  /**
   * L'avocat a demandé sur le site l'état d'avant une destruction massive en quarantaine : ce poste le rétablit (il
   * détient la clé), l'envoie, puis le signale au serveur. Un autre poste qui l'aurait fait avant : rien à faire.
   */
  private async restoreIfAsked(): Promise<void> {
    const { api } = await this.open();
    const q = await api.quarantine();
    if (q?.decision !== "RESTORE" || this.running) return;
    this.running = true;
    try {
      await this.restore(q);
    } finally {
      this.running = false;
      this.changed();
    }
  }

  private async restore(q: QuarantineState): Promise<void> {
    const { api, puller, pusher } = await this.open();
    if (!this.reportPull(await puller.pullAll())) return;
    const n = await puller.restoreQuarantine(q);
    const r = await pushWithPull(() => pusher.pushAll(), () => puller.pullAll());
    if (!pushSucceeded(r)) return void (isPull(r) ? this.reportPull(r) : this.report(r));
    await api.quarantineRestored(q.n);
    await this.plugin.log("warn", "sauvegarde", `quarantaine : ${n} fichier(s) rétabli(s) dans leur état d'avant, à la demande du site`);
    new Notice(`Sauvegarde : ${n} fichier(s) rétabli(s) dans leur état d'avant la suppression massive.`, 10000);
  }

  /** Relevé léger de la tête (toutes les 10 minutes) : réception seulement si elle a avancé. */
  async poll(): Promise<void> {
    if (!this.active || this.running || this.paused) return;
    try {
      const { api, mirror } = await this.open();
      const h = await api.head();
      if (keysChanged(h, mirror.epoch)) this.forget(); // rouvert (et rotation faite) ci-dessous
      const { index } = await this.open();
      if (headMoved(h.headN, h.headToken, index.head)) await this.pull();
      await this.restoreIfAsked();
      await this.reencrypt();
    } catch (e) {
      this.block(e);
      this.changed();
    }
  }

  /**
   * Rechiffrement progressif après une rotation (BACKUP-CRYPTO.md §8.3) : à chaque relevé, un lot limité de fichiers
   * dont l'objet est d'une époque antérieure est renvoyé sous la clé courante.
   */
  private async reencrypt(): Promise<void> {
    const { mirror, index } = await this.open();
    const batch = reencryptBatch(index.all(), mirror.epoch, REENCRYPT_BATCH);
    if (!batch.length || this.running) return;
    for (const r of batch) await index.put({ ...r, dirty: true });
    await this.flush(false);
  }

  /** Effacement demandé au retrait de cet appareil, appris au rafraîchissement du jeton (auth/session.ts). */
  async remoteWipe(): Promise<void> {
    if (this.active) await this.revoked(true);
  }

  /**
   * Cet appareil a été retiré de la sauvegarde (BACKUP-SPEC.md §7.7) : clé d'appareil et index effacés, sauvegarde
   * désactivée ici. Si l'avocat l'a demandé au retrait, le coffre est mis à la corbeille du système (au mieux : seul un
   * appareil légitime révoqué par erreur, ou un voleur qui laisse Obsidian se connecter, passe par ici).
   */
  private async revoked(wipe: boolean): Promise<void> {
    const api = this.ready?.api;
    this.forget();
    const st = this.plugin.state;
    await forgetDevice(st.authDeviceId);
    Object.assign(st, { backupEnabled: false, backupVaultId: "" });
    await this.plugin.saveSettings();
    await this.plugin.log("error", "sauvegarde", `cet appareil a été retiré de la sauvegarde${wipe ? " ; effacement du coffre demandé" : ""}`);
    if (wipe) {
      for (const f of this.plugin.app.vault.getFiles()) await this.plugin.app.vault.trash(f, true).catch(() => undefined);
      await api?.wiped().catch(() => undefined);
    }
    new Notice("Sauvegarde : cet appareil a été retiré de la sauvegarde. Appairez-le à nouveau pour reprendre.", 0);
    this.changed();
  }

  /** Le chemin est-il sauvegardé (exclusions) ? */
  isSyncedPath(path: string): boolean {
    return this.synced(path);
  }

  /** Client de l'API et miroir ouvert (appairer un nouveau poste depuis celui-ci). */
  async connection(): Promise<{ api: BackupApi; mirror: OpenMirror }> {
    const { api, mirror } = await this.open();
    return { api, mirror };
  }

  /** Fichiers que la réception vient d'écrire : leurs événements ne sont pas des modifications de ce poste. */
  received(path: string): boolean {
    return this.suppressed.has(path);
  }

  private receiving(path: string): void {
    this.suppressed.add(path);
    window.setTimeout(() => this.suppressed.delete(path), RECEIVED_MS);
  }

  /** L'avocat confirme la suppression massive en attente : elle est appliquée ou envoyée, une fois. */
  async confirmMassDeletion(): Promise<void> {
    const { api, pusher, puller } = await this.open();
    if (this.confirmPending === "push") {
      pusher.allowMassDeletion = true;
      // confirmée ici : signalée au compte (journal, courriel), avec le nombre de fichiers seulement
      await api.reportEvent("MASS_DELETE", this.pendingDeletions).catch(() => undefined);
    }
    if (this.confirmPending === "pull") puller.allowMassDeletion = true;
    this.confirmPending = null;
    this.blocked = null;
    await this.rescan();
  }

  /** Après un retour en arrière du miroir : republier l'état de ce poste, ou accepter celui du miroir (rien n'est perdu). */
  async resolveRollback(mode: "republish" | "accept"): Promise<void> {
    const { puller } = await this.open();
    await puller.rebase(mode);
    await this.plugin.log("warn", "sauvegarde", `retour en arrière du miroir : ${mode === "republish" ? "état de ce poste republié" : "état du miroir accepté"}`);
    this.rollbackPending = false;
    this.blocked = null;
    await this.rescan();
  }

  /** Copie filtrée des réglages du cabinet (contenu de l'entrée virtuelle SHARED_SETTINGS_PATH). */
  private sharedBytes(): Uint8Array {
    return new TextEncoder().encode(sharedSettingsJson(this.plugin.settings));
  }

  /**
   * Écritures de la réception : celles du coffre (obsidian-io.ts), sauf l'entrée virtuelle des réglages du cabinet,
   * reprise réglage par réglage dans data.json (aucun fichier écrit, jamais renommée ni supprimée).
   */
  private writer(): VaultWriter {
    const vault = obsidianWriter(this.plugin, (p) => this.receiving(p));
    const isShared = (p: string) => p === SHARED_SETTINGS_PATH;
    return {
      read: (p) => (isShared(p) ? Promise.resolve(this.sharedBytes()) : vault.read(p)),
      write: async (p, data, mtime) => {
        if (!isShared(p)) return vault.write(p, data, mtime);
        const changed = mergeSharedSettings(this.plugin.settings, new TextDecoder().decode(data));
        if (!changed.length) return;
        await this.plugin.applySharedSettings();
        await this.plugin.log("info", "sauvegarde", `réglages du cabinet reçus : ${changed.join(", ")}`);
      },
      rename: (from, to) => (isShared(from) || isShared(to) ? Promise.resolve() : vault.rename(from, to)),
      trash: (p) => (isShared(p) ? Promise.resolve() : vault.trash(p)),
      removeIfEmpty: (f) => vault.removeIfEmpty(f),
    };
  }

  /** Réglages enregistrés sur ce poste : l'entrée virtuelle part au prochain envoi (rien si elle n'a pas changé). */
  sharedSettingsChanged(): void {
    if (!this.active) return;
    this.pending.set(SHARED_SETTINGS_PATH, touch(this.pending.get(SHARED_SETTINGS_PATH), Date.now()));
    this.schedule();
  }

  /** Fichiers de départ du plugin (calculés une fois). */
  private starters: Map<string, Uint8Array> | null = null;

  /** Fichier de départ du plugin resté intact à ce chemin : la version de la sauvegarde peut le remplacer. */
  isStarter(path: string, data: Uint8Array): boolean {
    // réglages du cabinet partagés : ceux de la sauvegarde l'emportent à la jonction (src/shared-settings.ts)
    if (path === SHARED_SETTINGS_PATH) return true;
    this.starters ??= starterFiles(this.plugin.settings);
    return isStarterContent(this.starters.get(path), data);
  }

  /** Contenu de départ (modèles, catalogues) resté intact à ce chemin : jamais recréé par le plugin une fois supprimé. */
  isIntactSeed(path: string, data: Uint8Array): boolean {
    return seedPaths(this.plugin.settings).has(path) && this.isStarter(path, data);
  }

  /** Oublie le miroir ouvert (remplacé) : le prochain cycle ouvre le nouveau. */
  forget(): void {
    this.ready = null;
  }

  /** Empreinte courte de la tête vérifiée (à comparer avec celle du site et des autres postes). */
  async headPrint(): Promise<string> {
    return headFingerprint(this.ready?.index.head?.token ?? null);
  }

  private report(r: PushOutcome): void {
    if (r.status === "confirm") this.askConfirmation(r.detail);
    if (r.status === "done") this.lastPushAt = Date.now();
    if (this.reopened(r)) return;
    if (pushSucceeded(r)) return void (this.blocked = null);
    this.blocked = "detail" in r ? r.detail : r.status;
    void this.plugin.log("warn", "sauvegarde", `envoi arrêté (${r.status}) : ${this.blocked}`);
  }

  /** Suppression massive à l'envoi : à confirmer, avec son nombre de fichiers (« 55 fichier(s) supprimé(s)… »). */
  private askConfirmation(detail: string): void {
    this.confirmPending = "push";
    this.pendingDeletions = parseInt(detail, 10) || 0;
  }

  /** Clés changées (rotation faite ailleurs, ou à faire) : le miroir est rouvert au prochain passage. */
  private reopened(r: PushOutcome): boolean {
    if (r.status !== "error" || !reopenOn(r.detail)) return false;
    this.forget();
    return true;
  }

  private block(e: unknown): void {
    if (e instanceof BackupApiError && e.code === "DEVICE_REVOKED") return void this.revoked(e.body.wipe === true);
    if (e instanceof BackupApiError && reopenOn(e.code)) return this.forget();
    this.blocked = (e as Error).message;
    void this.plugin.log("warn", "sauvegarde", `envoi impossible : ${this.blocked}`, e);
  }

  /**
   * Garde-fous après l'activation (démarrage, puis à chaque rescan horaire) : chiffrement du disque (déclaré au
   * serveur, rappelé à l'avocat tant qu'il n'est pas activé), autre synchronisation (pause), fichiers « à la demande ».
   */
  async guard(): Promise<void> {
    if (!this.active) return;
    const { disk, sync } = await systemChecks(this.plugin.app);
    await this.remindDisk(disk);
    if (diskChanged(disk, this.disk)) await this.ready?.api.deviceStatus(disk, osName(process.platform)).catch(() => undefined);
    this.disk = disk;
    this.cloud = sync.cloud;
    this.setPause(syncPause(sync, this.plugin.state.backupCloudAccepted));
    this.placeholders = sync.cloud ? await windowsPlaceholders(this.plugin.app) : null;
    this.changed();
  }

  /** Rappel du chiffrement du disque, au rythme de shouldRemindDisk. */
  private async remindDisk(disk: DiskEncryption): Promise<void> {
    const st = this.plugin.state;
    const today = new Date().toLocaleDateString("sv");
    if (disk === "ON" || !shouldRemindDisk(today, st.backupActivatedAt, st.backupDiskRemindedAt)) return;
    new Notice("Sauvegarde : le disque de ce poste n'est pas chiffré (ou pas vérifiable). En cas de vol, vos dossiers et la sauvegarde sont lisibles : activez BitLocker, FileVault ou LUKS.", 15000);
    st.backupDiskRemindedAt = today;
    await this.plugin.saveSettings();
  }

  private setPause(pause: string | null): void {
    if (pause && pause !== this.paused) {
      new Notice(`Sauvegarde en pause : ${pause}.`, 15000);
      void this.plugin.log("warn", "sauvegarde", `en pause : ${pause}`);
    }
    this.paused = pause;
  }

  /** Pause due à un dossier cloud : l'avocat accepte le risque (réglages) ; l'envoi reprend. */
  async acceptCloud(): Promise<void> {
    this.plugin.state.backupCloudAccepted = this.cloud ?? "";
    await this.plugin.saveSettings();
    this.paused = null;
    await this.rescan();
  }

  /** La pause vient-elle d'un dossier cloud (que l'avocat peut accepter) plutôt que d'une autre synchronisation ? */
  get pausedByCloud(): boolean {
    return !!this.paused && !!this.cloud && this.paused.includes(this.cloud);
  }

  /** Comparaison du coffre avec l'index (démarrage, toutes les heures) : ce qui a changé hors d'Obsidian part. */
  async rescan(): Promise<void> {
    if (!this.active || this.running) return;
    await this.rescanOnce().catch((e) => {
      this.block(e);
      this.changed();
    });
  }

  /** Garde-fous, réception, puis tout ce qui diffère entre le coffre et l'index part. */
  private async rescanOnce(): Promise<void> {
    await this.guard();
    const { index, puller } = await this.open();
    if (this.paused || !this.reportPull(await puller.pullAll())) return;
    const onDisk = this.plugin.app.vault.getFiles().filter((f) => this.synced(f.path)).map((f) => ({ path: f.path, size: f.stat.size, mtime: f.stat.mtime }));
    // entrée virtuelle des réglages du cabinet : toujours présente (jamais envoyée comme supprimée) ; taille comparée
    const shared = index.byPath(SHARED_SETTINGS_PATH)?.synced;
    onDisk.push({ path: SHARED_SETTINGS_PATH, size: this.sharedBytes().length, mtime: shared?.mtime ?? 0 });
    for (const path of changedPaths(onDisk, index.all())) await index.markDirty(path, () => crypto.randomUUID());
    await this.flush(true);
  }

  /** « Sauvegarder maintenant » : tout ce qui attend part sans délai. */
  async now(): Promise<void> {
    if (!this.active) return void new Notice("Sauvegarde : non activée sur ce coffre.");
    await this.flush(true);
    const s = this.status();
    new Notice(s.state === "blocked" ? `Sauvegarde : ${s.reason}.` : "Sauvegarde à jour.");
  }
}

/** Envoi direct vers S3 par requestUrl (pas de CORS depuis app://obsidian.md), en-têtes signés transmis tels quels. */
async function putObject(url: string, headers: Record<string, string[]>, body: Uint8Array): Promise<number> {
  const h: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) if (!["host", "content-length"].includes(k.toLowerCase())) h[k] = v.join(",");
  const r = await requestUrl({ url, method: "PUT", headers: h, body: body.slice().buffer, throw: false });
  return r.status;
}

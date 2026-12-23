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
import { BackupApi } from "./api";
import { isSynced } from "./exclusions";
import { LocalIndex } from "./local-index";
import { OpenMirror, openMirror } from "./mirror";
import { caseKey, freeName, normalizePathName } from "./names";
import { PushOutcome, Pusher } from "./push";
import { Pending, due, touch } from "./schedule";
import { IndexedDbKeyValue, deviceKey } from "./storage";
import { statusText } from "./ui";

const RESCAN_MS = 60 * 60_000;

export type BackupStatus = { state: "off" } | { state: "idle"; lastPushAt: number | null } | { state: "pending"; files: number } | { state: "sending" } | { state: "blocked"; reason: string };

export class BackupController {
  private pending = new Map<string, Pending>();
  private timer: number | null = null;
  private running = false;
  private ready: { mirror: OpenMirror; index: LocalIndex; pusher: Pusher } | null = null;
  /** Chemins écrits par la synchronisation elle-même (réception, phase 4) : leurs événements sont ignorés. */
  readonly suppressed = new Set<string>();
  private lastPushAt: number | null = null;
  private blocked: string | null = null;
  private listeners = new Set<(s: BackupStatus) => void>();
  private statusEl: HTMLElement | null = null;

  constructor(private plugin: EActesPlugin) {}

  get active(): boolean {
    return this.plugin.state.backupEnabled && !!this.plugin.state.backupVaultId;
  }

  onStatus(cb: (s: BackupStatus) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  status(): BackupStatus {
    if (!this.active) return { state: "off" };
    if (this.running) return { state: "sending" };
    if (this.blocked) return { state: "blocked", reason: this.blocked };
    const waiting = this.pending.size + (this.ready?.index.dirty().length ?? 0);
    return waiting ? { state: "pending", files: waiting } : { state: "idle", lastPushAt: this.lastPushAt };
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
    const key = deviceId ? await deviceKey(deviceId, false) : null;
    if (!key) throw new Error("clé d'appareil absente : appairez cet appareil");
    const api = new BackupApi(this.plugin.account.backupTransport());
    const grantId = await this.plugin.account.backupGrantId();
    const mirror = await openMirror(api, key, grantId);
    if (mirror.vaultId !== this.plugin.state.backupVaultId) throw new Error("ce coffre n'est pas celui du miroir du compte");
    const index = await LocalIndex.open(new IndexedDbKeyValue(deviceId), mirror.keys.local);
    const files = {
      read: async (path: string) => {
        const adapter = this.plugin.app.vault.adapter;
        if (!(await adapter.exists(path))) return null;
        const stat = await adapter.stat(path);
        return { data: new Uint8Array(await adapter.readBinary(path)), mtime: stat?.mtime ?? 0 };
      },
    };
    const pusher = new Pusher(api, mirror, index, files, putObject, grantId, (m) => void this.plugin.log("info", "sauvegarde", m));
    return (this.ready = { mirror, index, pusher });
  }

  private async onChange(f: TAbstractFile): Promise<void> {
    if (!this.active || !(f instanceof TFile) || this.suppressed.has(f.path) || !this.synced(f.path)) return;
    if (await this.normalize(f)) return;
    this.pending.set(f.path, touch(this.pending.get(f.path), Date.now()));
    this.schedule();
  }

  private async onRename(f: TAbstractFile, oldPath: string): Promise<void> {
    if (!this.active || !(f instanceof TFile) || this.suppressed.has(f.path)) return;
    if (await this.normalize(f)) return;
    try {
      const { index } = await this.open();
      if (this.synced(f.path)) await index.rename(oldPath, f.path, () => crypto.randomUUID());
      else if (index.byPath(oldPath)) await index.markDirty(oldPath, () => crypto.randomUUID());
      this.pending.set(f.path, touch(this.pending.get(f.path), Date.now()));
      this.schedule();
    } catch (e) {
      this.block(e);
    }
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
    if (!this.active || this.running) return;
    const { ready } = due(this.pending, all ? Number.MAX_SAFE_INTEGER : Date.now());
    this.running = true;
    this.changed();
    try {
      const { index, pusher } = await this.open();
      for (const path of ready) {
        this.pending.delete(path);
        await index.markDirty(path, () => crypto.randomUUID());
      }
      this.report(await pusher.pushAll());
    } catch (e) {
      this.block(e);
    } finally {
      this.running = false;
      this.schedule();
    }
  }

  private report(r: PushOutcome): void {
    if (r.status === "done" || r.status === "nothing") {
      this.blocked = null;
      if (r.status === "done") this.lastPushAt = Date.now();
      return;
    }
    this.blocked = r.detail;
    void this.plugin.log("warn", "sauvegarde", `envoi arrêté (${r.status}) : ${r.detail}`);
  }

  private block(e: unknown): void {
    this.blocked = (e as Error).message;
    void this.plugin.log("warn", "sauvegarde", `envoi impossible : ${this.blocked}`, e);
  }

  /** Comparaison du coffre avec l'index (démarrage, toutes les heures) : ce qui a changé hors d'Obsidian part. */
  async rescan(): Promise<void> {
    if (!this.active || this.running) return;
    try {
      const { index } = await this.open();
      const onDisk = new Set<string>();
      for (const f of this.plugin.app.vault.getFiles()) {
        if (!this.synced(f.path)) continue;
        onDisk.add(f.path);
        const s = index.byPath(f.path)?.synced;
        if (!s || s.path !== f.path || s.size !== f.stat.size || s.mtime !== Math.trunc(f.stat.mtime)) await index.markDirty(f.path, () => crypto.randomUUID());
      }
      for (const r of index.all()) if (!onDisk.has(r.path) && r.synced && !r.synced.deleted) await index.markDirty(r.path, () => crypto.randomUUID());
      await this.flush(true);
    } catch (e) {
      this.block(e);
      this.changed();
    }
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

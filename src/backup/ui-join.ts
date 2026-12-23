/**
 * Rejoindre une sauvegarde existante depuis ce poste (BACKUP-SPEC.md §7.2, §7.3, §7.8) et appairer un nouveau poste
 * depuis un poste déjà relié (BACKUP-CRYPTO.md §8.2).
 *
 * Nouveau poste : appairage (code affiché sur un poste relié, saisi ici) ou phrase de récupération ; puis, si ce coffre
 * n'est pas vide, comparaison avec la sauvegarde et choix (rejoindre en fusionnant, ou ne pas synchroniser) ; place
 * disque vérifiée ; reconstitution (notes d'abord, avancement affiché, reprise après coupure).
 */
import { Modal, Notice, Setting } from "obsidian";
import type EActesPlugin from "../main";
import { vaultAppId } from "../core/obsidian-internals";
import { BackupApi, BackupDevice, Pairing } from "./api";
import { compare, describe } from "./compare";
import { contentMac } from "./crypto";
import { acceptPairing, approvePairing, finishPairing, joinWithRecovery, requestPairing, sendPairingCode } from "./join";
import { LocalIndex, MemoryKeyValue } from "./local-index";
import type { DiskEncryption } from "./guards";
import { DeviceKey, OpenMirror } from "./mirror";
import { Puller } from "./pull";
import { deviceKey } from "./storage";
import { vaultPath } from "./system";

const POLL_MS = 2000;
const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/**
 * Relit `read` jusqu'à ce que `done` soit vrai (au plus `tries` fois, `wait` entre deux) ; renvoie la dernière valeur,
 * ou undefined si le délai est dépassé. (fonction testée)
 */
export async function pollUntil<T>(read: () => Promise<T>, done: (v: T) => boolean, tries: number, wait: () => Promise<unknown>): Promise<T | undefined> {
  for (let i = 0; i < tries; i++) {
    const v = await read();
    if (done(v)) return v;
    await wait();
  }
  return undefined;
}

/** Place nécessaire (fichiers + 10 %) disponible sur le disque du coffre ? (fonction pure, testée) */
export const enoughSpace = (needed: number, free: number | null): boolean => free === null || free >= needed * 1.1;

function freeSpace(path: string): number | null {
  try {
    const st = (require("fs") as typeof import("fs")).statfsSync(path);
    return Number(st.bavail) * Number(st.bsize);
  } catch {
    return null;
  }
}

/** Assistant « rejoindre » (ouvert par l'activation quand le compte a déjà une sauvegarde). */
export class JoinBackupModal extends Modal {
  private api: BackupApi;
  private device: DeviceKey | null = null;
  private grantId = "";

  constructor(
    private plugin: EActesPlugin,
    private disk: DiskEncryption,
    private cloud: string,
    private done: () => void,
    /** Remplacer la sauvegarde par ce coffre (assistant d'activation, nouvelle phrase de récupération). */
    private replace: () => void = () => undefined
  ) {
    super(plugin.app);
    this.api = new BackupApi(plugin.account.backupTransport());
  }

  onOpen(): void {
    this.titleEl.setText("Rejoindre la sauvegarde du compte");
    const el = this.contentEl;
    el.createEl("p", { text: "Ce compte a déjà une sauvegarde, faite depuis un autre poste. Pour que ce poste la rejoigne, il doit recevoir la clé du coffre :" });
    new Setting(el)
      .setName("Depuis un poste déjà relié")
      .setDesc("Le plus simple : un code s'affiche sur l'autre poste, vous le saisissez ici.")
      .addButton((b) => b.setButtonText("Appairer").setCta().onClick(() => void this.pairing()));
    new Setting(el)
      .setName("Avec la phrase de récupération")
      .setDesc("Si aucun autre poste n'est disponible (poste perdu, volé, remplacé) : les 12 mots notés à la création.")
      .addButton((b) => b.setButtonText("Saisir les 12 mots").onClick(() => this.recovery()));
    new Setting(el)
      .setName("Remplacer la sauvegarde par ce coffre")
      .setDesc("Seulement si la sauvegarde existante n'est plus utile (phrase perdue, aucun poste relié) : elle sera effacée, après confirmation sur le site ; les autres postes devront rejoindre la nouvelle.")
      .addButton((b) =>
        b
          .setButtonText("Remplacer…")
          .setWarning()
          .onClick(() => {
            this.close();
            this.replace();
          })
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async prepare(): Promise<void> {
    this.device ??= await deviceKey(this.plugin.state.authDeviceId, true);
    this.grantId ||= await this.plugin.account.backupGrantId();
    if (!this.device) throw new Error("clé d'appareil impossible à créer");
  }

  private async pairing(): Promise<void> {
    const el = this.contentEl;
    el.empty();
    await this.prepare();
    const device = this.device as DeviceKey;
    const requestId = await requestPairing(this.api, device);
    el.createEl("p", { text: "Sur un poste déjà relié : réglages d'e-actes, section « Sauvegarde chiffrée », bouton « Appairer un nouveau poste ». Acceptez la demande : un code s'affiche. Saisissez-le ici (10 minutes)." });
    let code = "";
    new Setting(el).setName("Code affiché").addText((t) => t.setPlaceholder("XXXXX-XXXXX").onChange((v) => (code = v)));
    new Setting(el).addButton((b) =>
      b.setButtonText("Valider").setCta().onClick(async () => {
        b.setDisabled(true);
        try {
          await sendPairingCode(this.api, device, this.grantId, requestId, code);
          el.createEl("p", { text: "Code envoyé : l'autre poste vérifie…" });
          await this.waitApproval(requestId);
        } catch (e) {
          new Notice(`Appairage : ${(e as Error).message}.`, 10000);
          b.setDisabled(false);
        }
      })
    );
  }

  private async waitApproval(requestId: string): Promise<void> {
    const mirror = await pollUntil(() => finishPairing(this.api, this.device as DeviceKey, this.grantId, requestId), (m) => m !== null, 300, () => sleep(POLL_MS));
    if (!mirror) throw new Error("pas de réponse de l'autre poste");
    await this.joined(mirror);
  }

  private recovery(): void {
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { text: "Saisissez les 12 mots dans l'ordre (les quatre premières lettres de chacun suffisent, accents facultatifs)." });
    let phrase = "";
    new Setting(el).addTextArea((t) => {
      t.inputEl.rows = 3;
      t.onChange((v) => (phrase = v));
    });
    new Setting(el).addButton((b) =>
      b.setButtonText("Rejoindre").setCta().onClick(async () => {
        b.setDisabled(true);
        try {
          await this.prepare();
          await this.joined(await joinWithRecovery(this.api, this.device as DeviceKey, this.grantId, phrase));
        } catch (e) {
          new Notice(`Phrase de récupération : ${(e as Error).message}.`, 10000);
          b.setDisabled(false);
        }
      })
    );
  }

  /** Clé reçue : comparaison si ce coffre n'est pas vide, place disque, puis activation et reconstitution. */
  private async joined(mirror: OpenMirror): Promise<void> {
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { text: "Lecture de la sauvegarde…" });
    const { files: remote } = await new Puller(this.api, mirror, await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local), null as never, async () => new Uint8Array(0)).remoteState();
    const needed = [...remote.values()].reduce((n, m) => n + Number(m.size ?? 0), 0);
    el.empty();
    if (!enoughSpace(needed, freeSpace(vaultPath(this.app)))) {
      el.createEl("p", { text: `Place insuffisante sur ce disque : la sauvegarde occupe ${(needed / 1e9).toFixed(1)} Go (plus 10 %). Libérez de la place, puis recommencez.` });
      return;
    }
    this.orphanSeeds = [];
    const local = await this.localMacs(mirror, new Set(remote.keys()));
    if (local.size) {
      const c = compare(local, new Map([...remote].map(([p, m]) => [p, m.contentMac])));
      el.createEl("p", { text: describe(c) });
      el.createEl("p", { text: "Rejoindre fusionne : rien de ce que vous avez écrit n'est écrasé ; une version différente de la sauvegarde est enregistrée à côté de la vôtre, « (reçu) ». Les fichiers de départ du plugin restés intacts (modèles, vues, catalogues) sont remplacés par ceux de la sauvegarde, ou retirés s'ils n'y sont plus." });
      new Setting(el)
        .addButton((b) => b.setButtonText("Ne pas synchroniser").onClick(() => this.close()))
        .addButton((b) => b.setButtonText("Rejoindre et fusionner").setCta().onClick(() => void this.activate(mirror)));
      return;
    }
    el.createEl("p", { text: `${remote.size} fichier(s) à reconstituer (${(needed / 1e6).toFixed(0)} Mo).` });
    new Setting(el).addButton((b) => b.setButtonText("Reconstituer le coffre").setCta().onClick(() => void this.activate(mirror)));
  }

  /** Contenu de départ intact absent de la sauvegarde (relevé par localMacs) : mis à la corbeille à l'activation. */
  private orphanSeeds: string[] = [];

  /**
   * Empreintes des fichiers d'ici. Un fichier de départ du plugin resté intact, que la sauvegarde contient aussi, est
   * laissé de côté : la version de la sauvegarde le remplacera (src/backup/pull.ts, isStarter).
   */
  private async localMacs(mirror: OpenMirror, remotePaths: Set<string>): Promise<Map<string, Uint8Array>> {
    const out = new Map<string, Uint8Array>();
    for (const f of this.app.vault.getFiles()) {
      if (!this.plugin.backup.isSyncedPath(f.path)) continue;
      const data = new Uint8Array(await this.app.vault.readBinary(f));
      if (remotePaths.has(f.path) && this.plugin.backup.isStarter(f.path, data)) continue;
      // contenu de départ intact absent de la sauvegarde : supprimé sur les autres postes, retiré ici (pas renvoyé)
      if (!remotePaths.has(f.path) && this.plugin.backup.isIntactSeed(f.path, data)) {
        this.orphanSeeds.push(f.path);
        continue;
      }
      out.set(f.path, await contentMac(mirror.kCmp, data));
    }
    return out;
  }

  private async activate(mirror: OpenMirror): Promise<void> {
    const st = this.plugin.state;
    const today = new Date().toLocaleDateString("sv");
    Object.assign(st, { backupVaultId: mirror.vaultId, backupEnabled: true, backupActivatedAt: today, backupDiskRemindedAt: today, backupCloudAccepted: this.cloud, backupAppId: vaultAppId(this.app) });
    await this.plugin.saveSettings();
    await this.api.deviceStatus(this.disk, process.platform === "win32" ? "windows" : process.platform === "darwin" ? "macos" : "linux").catch(() => undefined);
    for (const path of this.orphanSeeds) {
      const f = this.app.vault.getFileByPath(path);
      if (f) await this.app.fileManager.trashFile(f).catch(() => undefined);
    }
    if (this.orphanSeeds.length) await this.plugin.log("info", "sauvegarde", `jonction : ${this.orphanSeeds.length} fichier(s) de départ absent(s) de la sauvegarde mis à la corbeille (${this.orphanSeeds.join(", ")})`);
    await this.plugin.log("info", "sauvegarde", "poste relié à la sauvegarde ; reconstitution lancée");
    new Notice("Sauvegarde rejointe : réception en cours (Obsidian reste utilisable ; l'avancement est dans la barre d'état).", 10000);
    this.close();
    this.done();
    void this.plugin.backup.rescan();
  }
}

/** Poste déjà relié : les demandes d'appairage, le code à montrer, la vérification et la certification. */
export class PairDeviceModal extends Modal {
  private timer: number | null = null;

  constructor(private plugin: EActesPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Appairer un nouveau poste");
    void this.list();
  }

  onClose(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.contentEl.empty();
  }

  private async list(): Promise<void> {
    const el = this.contentEl;
    el.empty();
    const { api } = await this.plugin.backup.connection();
    const open = (await api.openPairings()).filter((p) => p.status === "PENDING");
    if (!open.length) el.createEl("p", { text: "Aucune demande pour l'instant. Sur le nouveau poste : réglages d'e-actes, « Activer la sauvegarde… », puis « Appairer ». La demande apparaîtra ici." });
    for (const p of open) {
      new Setting(el)
        .setName(p.deviceName || "Nouveau poste")
        .setDesc("Demande à rejoindre la sauvegarde.")
        .addButton((b) => b.setButtonText("Refuser").onClick(() => void api.refusePairing(p.requestId).then(() => this.list())))
        .addButton((b) => b.setButtonText("Accepter").setCta().onClick(() => void this.accept(p)));
    }
    this.timer = window.setTimeout(() => void this.list(), POLL_MS * 2);
  }

  private async accept(p: Pairing): Promise<void> {
    if (this.timer !== null) window.clearTimeout(this.timer);
    const el = this.contentEl;
    el.empty();
    const { api, mirror } = await this.plugin.backup.connection();
    const code = await acceptPairing(api, p.requestId);
    el.createEl("p", { text: `Saisissez ce code sur « ${p.deviceName || "le nouveau poste"} » (10 minutes) :` });
    el.createEl("h2", { text: code, cls: "eactes-pairing-code" });
    const read = async () => (await api.openPairings()).find((x) => x.requestId === p.requestId);
    const now = await pollUntil(read, (x) => !x || x.status === "CODE_SENT", 300, () => sleep(POLL_MS));
    if (now?.status !== "CODE_SENT") return void el.createEl("p", { text: "La demande a expiré ou a été annulée." });
    const ok = await approvePairing(api, mirror, now, code);
    el.createEl("p", { text: ok ? "Poste appairé : il reçoit maintenant la sauvegarde." : "Le code saisi ne correspond pas : demande refusée. Recommencez depuis le nouveau poste." });
  }
}

/** Libellé d'un appareil dans la liste (système, disque chiffré ou non). (fonction pure, testée) */
export function deviceLabel(d: BackupDevice): string {
  const os = d.os === "windows" ? "Windows" : d.os === "macos" ? "macOS" : d.os === "linux" ? "Linux" : null;
  const disk = d.diskEncryption === "ON" ? "disque chiffré" : d.diskEncryption === "OFF" ? "disque NON chiffré" : null;
  return [d.self ? "ce poste" : null, os, disk].filter(Boolean).join(" · ") || "poste";
}

/** Les postes reliés à la sauvegarde ; retirer un poste perdu ou volé (BACKUP-SPEC.md §7.7). */
export class DevicesModal extends Modal {
  constructor(private plugin: EActesPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Postes reliés à la sauvegarde");
    void this.list();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async list(): Promise<void> {
    const el = this.contentEl;
    el.empty();
    const { api } = await this.plugin.backup.connection();
    for (const d of await api.devices()) {
      const row = new Setting(el).setName(d.name || "Poste").setDesc(deviceLabel(d));
      if (!d.self) row.addButton((b) => b.setButtonText("Retirer…").setWarning().onClick(() => this.confirm(d)));
    }
    el.createEl("p", { cls: "setting-item-description", text: "Poste perdu ou volé, sans autre poste sous la main : retirez-le depuis le site, page « Mon compte »." });
  }

  private confirm(d: BackupDevice): void {
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { text: `Retirer « ${d.name || "ce poste"} » : il perd aussitôt l'accès à la sauvegarde, et les clés sont renouvelées par ce poste-ci.` });
    el.createEl("p", { text: "Ce que le retrait ne fait pas : les fichiers déjà présents sur ce poste ne sont protégés que par le chiffrement de son disque." });
    let wipe = false;
    new Setting(el).setName("Effacer aussi le coffre sur ce poste s'il se reconnecte").setDesc("Au mieux : seulement si Obsidian y est encore ouvert et connecté.").addToggle((t) => t.onChange((v) => (wipe = v)));
    new Setting(el)
      .addButton((b) => b.setButtonText("Annuler").onClick(() => void this.list()))
      .addButton((b) =>
        b
          .setButtonText("Retirer ce poste")
          .setWarning()
          .onClick(async () => {
            b.setDisabled(true);
            const { api } = await this.plugin.backup.connection();
            await api.revokeDevice(d.grantId, wipe);
            await this.plugin.log("warn", "sauvegarde", `poste retiré : ${d.name}${wipe ? " (effacement demandé)" : ""}`);
            new Notice(`« ${d.name} » retiré. Les clés de la sauvegarde vont être renouvelées.`, 8000);
            void this.plugin.backup.poll();
            void this.list();
          })
      );
  }
}

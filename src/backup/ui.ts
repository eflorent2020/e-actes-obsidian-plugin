/**
 * Interface de la sauvegarde (BACKUP-PLAN.md, phase 3c) : section des réglages, assistant d'activation (garde-fous,
 * noms à corriger, phrase de récupération montrée puis vérifiée AVANT de créer le miroir), barre d'état.
 */
import { App, FileSystemAdapter, Modal, Notice, Platform, Setting } from "obsidian";
import type EActesPlugin from "../main";
import { pluginManager, internalPluginEnabled } from "../core/obsidian-internals";
import { runProcess } from "../core/process";
import { BackupApi, BackupApiError } from "./api";
import type { BackupStatus } from "./controller";
import { entropyToWords, randomBytes, wordIndex } from "./crypto";
import { FRENCH_WORDS } from "./crypto/wordlist-fr";
import { DiskEncryption, OtherSync, diskEncryption, otherSync } from "./guards";
import { createMirror } from "./mirror";
import { normalizePathName } from "./names";
import { deviceKey } from "./storage";

/** Texte de la barre d'état ; vide quand la sauvegarde est inactive. (fonction pure, testée) */
export function statusText(s: BackupStatus): string {
  switch (s.state) {
    case "off":
      return "";
    case "sending":
      return "Sauvegarde : envoi…";
    case "pending":
      return `Sauvegarde : ${s.files} fichier${s.files > 1 ? "s" : ""} en attente`;
    case "blocked":
      return "Sauvegarde : en pause";
    default:
      return "Sauvegarde à jour";
  }
}

/** Trois positions distinctes (0 à 11) à faire ressaisir. (fonction pure, testée avec un aléa fixé) */
export function pickPositions(random: Uint8Array = randomBytes(16)): number[] {
  const out: number[] = [];
  for (const b of random) {
    const i = b % 12;
    if (!out.includes(i)) out.push(i);
    if (out.length === 3) break;
  }
  for (let i = 0; out.length < 3; i++) if (!out.includes(i)) out.push(i);
  return out.sort((a, b) => a - b);
}

/** Le mot saisi est-il celui attendu (4 premières lettres sans accents, majuscules ou non) ? (fonction pure, testée) */
export function wordMatches(typed: string, expected: string): boolean {
  try {
    return FRENCH_WORDS[wordIndex(typed)] === expected;
  } catch {
    return false;
  }
}

const vaultPath = (app: App): string => (app.vault.adapter instanceof FileSystemAdapter ? app.vault.adapter.getBasePath() : "");

async function checks(app: App): Promise<{ disk: DiskEncryption; sync: OtherSync }> {
  const path = vaultPath(app);
  const run = async (cmd: string, args: string[]) => {
    const r = await runProcess(cmd, args, { timeoutMs: 10000, stdout: true });
    return r.code === 0 ? r.stdout ?? "" : null;
  };
  const fs = require("fs") as typeof import("fs");
  const os = require("os") as typeof import("os");
  const list = (dir: string) => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  };
  const enabled = (id: string) => pluginManager(app)?.enabledPlugins?.has(id) === true;
  const disk = path ? await diskEncryption(process.platform, path, run) : "UNKNOWN";
  return { disk, sync: otherSync(internalPluginEnabled(app, "sync"), enabled, { vaultPath: path, home: os.homedir(), env: process.env, list }) };
}

/** Section « Sauvegarde » des réglages. */
export function backupSection(containerEl: HTMLElement, plugin: EActesPlugin, redraw: () => void): void {
  new Setting(containerEl).setName("Sauvegarde chiffrée").setHeading();
  containerEl.createEl("p", {
    cls: "setting-item-description",
    text: "Tout le coffre, chiffré sur ce poste avant d'être envoyé : e-actes.app ne peut lire ni vos fichiers, ni leurs noms. Un autre poste du cabinet pourra ensuite le retrouver.",
  });
  const row = new Setting(containerEl).setName("État").setDesc("…");
  const render = async () => {
    row.controlEl.empty();
    if (!Platform.isDesktopApp) return void row.setDesc("Application de bureau seulement.");
    const b = plugin.backup;
    if (b.active) {
      const s = b.status();
      row.setDesc(s.state === "blocked" ? `En pause : ${s.reason}.` : statusText(s) || "Activée.");
      row.addButton((x) => x.setButtonText("Sauvegarder maintenant").onClick(() => void b.now().then(() => void render())));
      row.addButton((x) =>
        x.setButtonText("Désactiver sur ce poste").onClick(async () => {
          plugin.state.backupEnabled = false;
          await plugin.saveSettings();
          redraw();
        })
      );
      return;
    }
    let access: Awaited<ReturnType<typeof plugin.account.backupAccess>>;
    try {
      access = await plugin.account.backupAccess();
    } catch (e) {
      return void row.setDesc(`Compte injoignable (${(e as Error).message}).`);
    }
    if (access === "signed-out") return void row.setDesc("Connectez d'abord ce coffre au compte e-actes.app (section ci-dessus).");
    if (access === "not-included") return void row.setDesc("La sauvegarde est en bêta fermée et n'est pas encore incluse dans votre offre. Écrivez-nous pour y participer.");
    if (access === "needs-consent") {
      row.setDesc("Votre offre inclut la sauvegarde, mais ce poste a été autorisé avant : autorisez-la dans le navigateur (un clic), puis revenez ici.");
      row.addButton((x) => x.setButtonText("Autoriser la sauvegarde").setCta().onClick(() => void plugin.account.signIn().then(() => void render())));
      return;
    }
    row.setDesc("Non activée sur ce coffre.");
    row.addButton((x) => x.setButtonText("Activer la sauvegarde…").setCta().onClick(() => new EnableBackupModal(plugin, redraw).open()));
  };
  void render();
}

/**
 * Activation : garde-fous (synchronisation concurrente refusée ; disque non chiffré ou dossier cloud : risque
 * accepté explicitement), noms à corriger, phrase de récupération montrée, imprimée et vérifiée, puis création du
 * miroir et premier envoi.
 */
class EnableBackupModal extends Modal {
  private entropy = randomBytes(16);
  private words: string[] = [];

  constructor(private plugin: EActesPlugin, private done: () => void) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText("Activer la sauvegarde chiffrée");
    void this.stepChecks();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async stepChecks(): Promise<void> {
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { text: "Vérifications du poste…" });
    const { disk, sync } = await checks(this.app);
    el.empty();
    if (sync.blocking.length) {
      el.createEl("p", { text: `Ce coffre est déjà synchronisé par ${sync.blocking.join(", ")}. Deux synchronisations du même coffre se renverraient sans fin leurs modifications : désactivez-la d'abord.` });
      return;
    }
    const risks: string[] = [];
    if (disk !== "ON") {
      risks.push(
        disk === "OFF"
          ? "Le disque de ce poste n'est pas chiffré : en cas de vol, toute personne qui le démarre lit vos dossiers et peut ouvrir la sauvegarde. Activez BitLocker (Windows), FileVault (macOS) ou LUKS (Linux)."
          : "Le chiffrement du disque de ce poste n'a pas pu être vérifié. En cas de vol d'un disque non chiffré, vos dossiers et la sauvegarde sont lisibles."
      );
    }
    if (sync.cloud) risks.push(`Le coffre est dans un dossier ${sync.cloud}. Deux synchronisations sur les mêmes fichiers peuvent créer des conflits ou propager des suppressions : mieux vaut le déplacer hors de ce dossier.`);
    if (sync.git) el.createEl("p", { cls: "setting-item-description", text: "Le coffre est aussi un dépôt git : il est ignoré par la sauvegarde (.git/)." });
    for (const r of risks) el.createEl("p", { text: `⚠ ${r}` });
    let accepted = risks.length === 0;
    if (risks.length) new Setting(el).setName("Je comprends le risque").addToggle((t) => t.onChange((v) => (accepted = v)));
    new Setting(el).addButton((b) =>
      b.setButtonText("Continuer").setCta().onClick(() => {
        if (!accepted) return void new Notice("Cochez « Je comprends le risque » pour continuer.");
        void this.stepMirror(disk);
      })
    );
  }

  private async stepMirror(disk: DiskEncryption): Promise<void> {
    const el = this.contentEl;
    el.empty();
    const api = new BackupApi(this.plugin.account.backupTransport());
    try {
      await api.head();
      el.createEl("p", { text: "Ce compte a déjà une sauvegarde, faite depuis un autre poste. Rejoindre une sauvegarde existante (appairage, ou phrase de récupération) arrive avec la prochaine version." });
      return;
    } catch (e) {
      if (!(e instanceof BackupApiError) || e.code !== "NO_VAULT") return void el.createEl("p", { text: `Service de sauvegarde injoignable (${(e as Error).message}).` });
    }
    const toRename = this.app.vault.getFiles().filter((f) => normalizePathName(f.path) !== f.path);
    if (toRename.length) {
      el.createEl("p", { text: `${toRename.length} nom(s) seront corrigés pour être reproductibles sur Windows, macOS et Linux (accents, caractères interdits sous Windows) ; les liens suivent :` });
      const ul = el.createEl("ul");
      for (const f of toRename.slice(0, 8)) ul.createEl("li", { text: `${f.path} → ${normalizePathName(f.path)}` });
      if (toRename.length > 8) ul.createEl("li", { text: "…" });
    }
    this.words = await entropyToWords(this.entropy);
    this.stepWords(disk);
  }

  private stepWords(disk: DiskEncryption): void {
    const el = this.contentEl;
    el.createEl("h3", { text: "Votre phrase de récupération" });
    el.createEl("p", { text: "Ces 12 mots sont le seul moyen de retrouver la sauvegarde si vous perdez tous vos postes. Ils ne sont enregistrés nulle part : ni sur ce poste, ni chez e-actes.app. Imprimez-les ou recopiez-les, et rangez la feuille en lieu sûr." });
    const grid = el.createDiv({ cls: "eactes-recovery-words" });
    this.words.forEach((w, i) => grid.createDiv({ text: `${i + 1}. ${w}` }));
    new Setting(el)
      .addButton((b) => b.setButtonText("Imprimer").onClick(() => printWords(this.words, this.app.vault.getName())))
      .addButton((b) => b.setButtonText("Je les ai notés").setCta().onClick(() => this.stepVerify(disk)));
  }

  private stepVerify(disk: DiskEncryption): void {
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { text: "Pour vérifier que la phrase est bien notée, saisissez ces trois mots (les quatre premières lettres suffisent) :" });
    const positions = pickPositions();
    const typed: Record<number, string> = {};
    for (const i of positions) new Setting(el).setName(`Mot n° ${i + 1}`).addText((t) => t.onChange((v) => (typed[i] = v)));
    new Setting(el).addButton((b) =>
      b.setButtonText("Créer la sauvegarde").setCta().onClick(async () => {
        if (!positions.every((i) => wordMatches(typed[i] ?? "", this.words[i]))) return void new Notice("Un mot ne correspond pas : vérifiez votre feuille.");
        b.setDisabled(true);
        await this.create(disk);
      })
    );
  }

  private async create(disk: DiskEncryption): Promise<void> {
    const plugin = this.plugin;
    try {
      const deviceId = plugin.state.authDeviceId;
      const key = await deviceKey(deviceId, true);
      if (!key) throw new Error("clé d'appareil impossible à créer");
      const api = new BackupApi(plugin.account.backupTransport());
      const grantId = await plugin.account.backupGrantId();
      const { mirror } = await createMirror(api, key, grantId, this.entropy);
      this.entropy = new Uint8Array(16);
      plugin.state.backupVaultId = mirror.vaultId;
      plugin.state.backupEnabled = true;
      await plugin.saveSettings();
      const os = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "macos" : "linux";
      await api.deviceStatus(disk, os).catch(() => undefined);
      for (const f of this.app.vault.getFiles()) {
        const wanted = normalizePathName(f.path);
        if (wanted !== f.path && !this.app.vault.getAbstractFileByPath(wanted)) await this.app.fileManager.renameFile(f, wanted);
      }
      await plugin.log("info", "sauvegarde", "miroir créé ; premier envoi lancé");
      new Notice("Sauvegarde activée : premier envoi en cours (Obsidian reste utilisable).", 8000);
      this.close();
      this.done();
      void plugin.backup.rescan();
    } catch (e) {
      new Notice(`Sauvegarde : création impossible (${(e as Error).message}).`, 10000);
      await plugin.log("error", "sauvegarde", `création du miroir impossible : ${(e as Error).message}`, e);
    }
  }
}

/** Impression de la feuille de récupération (cadre caché, rien n'est écrit sur le disque). */
function printWords(words: string[], vaultName: string): void {
  const frame = document.body.createEl("iframe");
  frame.style.display = "none";
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) return;
  const add = (parent: HTMLElement, tag: string, text?: string) => {
    const e = doc.createElement(tag);
    if (text) e.textContent = text;
    parent.appendChild(e);
    return e;
  };
  add(doc.body, "h1", "e-actes.app — phrase de récupération de la sauvegarde");
  add(doc.body, "p", `Coffre : ${vaultName}. À conserver en lieu sûr ; à ne jamais transmettre (e-actes.app ne vous la demandera jamais).`);
  const ol = add(doc.body, "ol");
  for (const w of words) add(ol, "li", w);
  add(doc.body, "p", "Appareil perdu ou volé : révoquez-le sur www.e-actes.app, page « Mon compte ».");
  frame.contentWindow.print();
  window.setTimeout(() => frame.remove(), 60_000);
}

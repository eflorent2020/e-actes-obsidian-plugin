/**
 * Interface de la sauvegarde (BACKUP-PLAN.md, phase 3c) : section des réglages, assistant d'activation (garde-fous,
 * noms à corriger, phrase de récupération montrée puis vérifiée AVANT de créer le miroir), barre d'état.
 */
import { App, ButtonComponent, Modal, Notice, Platform, Setting } from "obsidian";
import type EActesPlugin from "../main";
import { vaultAppId } from "../core/obsidian-internals";
import { BackupApi, BackupApiError } from "./api";
import type { BackupStatus } from "./decisions";
import { entropyToWords, randomBytes, wordIndex } from "./crypto";
import { FRENCH_WORDS } from "./crypto/wordlist-fr";
import type { DiskEncryption, OtherSync } from "./guards";
import { osName } from "./decisions";
import type { BackupAccess } from "../auth";
import { systemChecks } from "./system";
import { DevicesModal, JoinBackupModal, PairDeviceModal, pollUntil } from "./ui-join";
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
    case "receiving":
      return `Sauvegarde : réception ${s.done} / ${s.total}`;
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

/** Bandeau tant que le disque n'est pas chiffré ; null s'il l'est (ou pas encore contrôlé). (fonction pure, testée) */
export function diskWarning(disk: DiskEncryption | null): string | null {
  if (!disk || disk === "ON") return null;
  return disk === "OFF"
    ? "⚠ Le disque de ce poste n'est pas chiffré : en cas de vol, vos dossiers et la sauvegarde sont lisibles. Activez BitLocker (Windows), FileVault (macOS) ou LUKS (Linux)."
    : "⚠ Le chiffrement du disque de ce poste n'a pas pu être vérifié.";
}

/** Ce que dit la section selon l'accès, et le bouton proposé. (fonction pure, testée) */
export function accessView(access: BackupAccess): { desc: string; action: "consent" | "activate" | null } {
  switch (access) {
    case "signed-out":
      return { desc: "Connectez d'abord ce coffre au compte e-actes.app (section ci-dessus).", action: null };
    case "not-included":
      return { desc: "La sauvegarde est en bêta fermée et n'est pas encore incluse dans votre offre. Écrivez-nous pour y participer.", action: null };
    case "needs-consent":
      return { desc: "Votre offre inclut la sauvegarde, mais ce poste a été autorisé avant : autorisez-la dans le navigateur (un clic), puis revenez ici.", action: "consent" };
    default:
      return { desc: "Non activée sur ce coffre.", action: "activate" };
  }
}

/**
 * Section « Sauvegarde » des réglages ; redessinée quand la connexion au compte change (connexion, déconnexion,
 * autorisation). Rend la fonction qui arrête cette écoute (à la fermeture des réglages).
 */
export function backupSection(containerEl: HTMLElement, plugin: EActesPlugin, redraw: () => void): () => void {
  new Setting(containerEl).setName("Sauvegarde chiffrée").setHeading();
  containerEl.createEl("p", {
    cls: "setting-item-description",
    text: "Tout le coffre, chiffré sur ce poste avant d'être envoyé : e-actes.app ne peut lire ni vos fichiers, ni leurs noms. Un autre poste du cabinet pourra ensuite le retrouver.",
  });
  const row = new Setting(containerEl).setName("État").setDesc("…");
  const banner = containerEl.createDiv();
  // un rendu plus récent l'emporte : l'état du compte arrive après une requête, deux rendus peuvent se croiser
  let seq = 0;
  const render = async (): Promise<void> => {
    const n = ++seq;
    if (!Platform.isDesktopApp) return void row.setDesc("Application de bureau seulement.");
    if (plugin.backup.active) {
      row.controlEl.empty();
      banner.empty();
      return renderActive(plugin, row, banner, render, redraw);
    }
    const access = await plugin.account.backupAccess().catch((e: Error) => e);
    if (n !== seq) return;
    row.controlEl.empty();
    banner.empty();
    renderAccess(plugin, access, row, render, redraw);
  };
  void render();
  return plugin.account.onChange(() => void render());
}

function renderActive(plugin: EActesPlugin, row: Setting, banner: HTMLElement, render: () => Promise<void>, redraw: () => void): void {
  const b = plugin.backup;
  const s = b.status();
  row.setDesc(s.state === "blocked" ? `En pause : ${s.reason}.` : statusText(s) || "Activée.");
  void b.headPrint().then((print) => banner.createEl("p", { cls: "setting-item-description", text: `Empreinte de la sauvegarde : ${print} (la même doit s'afficher sur le site et sur vos autres postes).` }));
  decisionButtons(plugin, row, render);
  const warning = diskWarning(b.disk);
  if (warning) banner.createEl("p", { cls: "mod-warning", text: warning });
  // actions courantes sur deux lignes (le texte d'état garde la largeur)
  const actions = row.controlEl.createDiv({ cls: "lcm-backup-actions" });
  const line1 = actions.createDiv({ cls: "lcm-backup-actions-line" });
  const line2 = actions.createDiv({ cls: "lcm-backup-actions-line" });
  new ButtonComponent(line1).setButtonText("Sauvegarder maintenant").onClick(() => void b.now().then(render));
  new ButtonComponent(line1).setButtonText("Appairer un nouveau poste").onClick(() => new PairDeviceModal(plugin).open());
  new ButtonComponent(line2).setButtonText("Postes reliés…").onClick(() => new DevicesModal(plugin).open());
  new ButtonComponent(line2).setButtonText("Désactiver sur ce poste").onClick(async () => {
    plugin.state.backupEnabled = false;
    await plugin.saveSettings();
    redraw();
  });
  labelSetting(plugin, banner);
}

/** Libellé du coffre sur le site (en clair : le nom du coffre, lui, reste chiffré). */
function labelSetting(plugin: EActesPlugin, el: HTMLElement): void {
  let label = "";
  new Setting(el)
    .setName("Libellé sur le site")
    .setDesc("Facultatif, affiché sur la page « Mon compte » (ex. « Cabinet ») ; visible d'e-actes.app, n'y mettez pas de nom de client.")
    .addText((t) => t.setPlaceholder("Coffre sauvegardé").onChange((v) => (label = v)))
    .addButton((b) =>
      b.setButtonText("Enregistrer").onClick(async () => {
        const { api } = await plugin.backup.connection();
        await api.setLabel(label.trim() || null).then(
          () => new Notice("Libellé enregistré."),
          (e) => new Notice(`Libellé refusé (${(e as Error).message}).`)
        );
      })
    );
}

/** Décisions attendues de l'avocat : suppression massive, retour en arrière du miroir, dossier cloud. */
function decisionButtons(plugin: EActesPlugin, row: Setting, render: () => Promise<void>): void {
  const b = plugin.backup;
  if (b.confirmPending) row.addButton((x) => x.setButtonText("Confirmer la suppression").setWarning().onClick(() => void b.confirmMassDeletion().then(render)));
  if (b.rollbackPending) {
    const label = b.serviceRestored ? "Republier l'état de ce poste (recommandé)" : "Republier l'état de ce poste";
    row.addButton((x) => x.setButtonText(label).setCta().onClick(() => void b.resolveRollback("republish").then(render)));
    row.addButton((x) => x.setButtonText("Accepter l'état de la sauvegarde").onClick(() => void b.resolveRollback("accept").then(render)));
  }
  if (b.pausedByCloud) row.addButton((x) => x.setButtonText("Reprendre (je comprends le risque)").onClick(() => void b.acceptCloud().then(render)));
}

function renderAccess(plugin: EActesPlugin, access: BackupAccess | Error, row: Setting, render: () => Promise<void>, redraw: () => void): void {
  if (access instanceof Error) return void row.setDesc(`Compte injoignable (${access.message}).`);
  const view = accessView(access);
  row.setDesc(view.desc);
  if (view.action === "consent") row.addButton((x) => x.setButtonText("Autoriser la sauvegarde").setCta().onClick(() => void plugin.account.signIn().then(render)));
  if (view.action === "activate") row.addButton((x) => x.setButtonText("Activer la sauvegarde…").setCta().onClick(() => new EnableBackupModal(plugin, redraw).open()));
}

/** Synchronisation concurrente : message de refus ; null s'il n'y en a pas. (fonction pure, testée) */
export function blockingMessage(sync: OtherSync): string | null {
  return sync.blocking.length
    ? `Ce coffre est déjà synchronisé par ${sync.blocking.join(", ")}. Deux synchronisations du même coffre se renverraient sans fin leurs modifications : désactivez-la d'abord.`
    : null;
}

/** Risques à accepter explicitement avant d'activer (disque, dossier cloud). (fonction pure, testée) */
export function riskMessages(disk: DiskEncryption, sync: OtherSync): string[] {
  const risks: string[] = [];
  if (disk === "OFF") risks.push("Le disque de ce poste n'est pas chiffré : en cas de vol, toute personne qui le démarre lit vos dossiers et peut ouvrir la sauvegarde. Activez BitLocker (Windows), FileVault (macOS) ou LUKS (Linux).");
  if (disk === "UNKNOWN") risks.push("Le chiffrement du disque de ce poste n'a pas pu être vérifié. En cas de vol d'un disque non chiffré, vos dossiers et la sauvegarde sont lisibles.");
  if (sync.cloud) risks.push(`Le coffre est dans un dossier ${sync.cloud}. Deux synchronisations sur les mêmes fichiers peuvent créer des conflits ou propager des suppressions : mieux vaut le déplacer hors de ce dossier.`);
  return risks;
}

/** Noms à corriger avant le premier envoi : [actuel, corrigé]. (fonction pure, testée) */
export const renames = (paths: string[]): [string, string][] => paths.map((p): [string, string] => [p, normalizePathName(p)]).filter(([a, b]) => a !== b);

/**
 * Activation : garde-fous (synchronisation concurrente refusée ; disque non chiffré ou dossier cloud : risque
 * accepté explicitement), noms à corriger, phrase de récupération montrée, imprimée et vérifiée, puis création du
 * miroir et premier envoi.
 */
export class EnableBackupModal extends Modal {
  private entropy = randomBytes(16);
  private words: string[] = [];
  /** Dossier cloud accepté (« Je comprends le risque ») à l'activation. */
  private cloud = "";
  /** Remplacer la sauvegarde existante du compte (choisi dans l'assistant « rejoindre »). */
  private replace = false;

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
    const { disk, sync } = await systemChecks(this.app);
    el.empty();
    const refused = blockingMessage(sync);
    if (refused) return void el.createEl("p", { text: refused });
    const risks = riskMessages(disk, sync);
    if (sync.git) el.createEl("p", { cls: "setting-item-description", text: "Le coffre est aussi un dépôt git : il est ignoré par la sauvegarde (.git/)." });
    for (const r of risks) el.createEl("p", { text: `⚠ ${r}` });
    let accepted = risks.length === 0;
    if (risks.length) new Setting(el).setName("Je comprends le risque").addToggle((t) => t.onChange((v) => (accepted = v)));
    new Setting(el).addButton((b) =>
      b.setButtonText("Continuer").setCta().onClick(() => {
        if (!accepted) return void new Notice("Cochez « Je comprends le risque » pour continuer.");
        this.cloud = sync.cloud ?? "";
        void this.stepMirror(disk);
      })
    );
  }

  private async stepMirror(disk: DiskEncryption): Promise<void> {
    const el = this.contentEl;
    el.empty();
    const exists = await new BackupApi(this.plugin.account.backupTransport()).head().then(
      () => true,
      (e) => (e instanceof BackupApiError && e.code === "NO_VAULT" ? false : (e as Error))
    );
    if (exists instanceof Error) return void el.createEl("p", { text: `Service de sauvegarde injoignable (${exists.message}).` });
    if (exists && !this.replace) {
      this.close();
      const replace = () => {
        this.replace = true;
        this.open();
      };
      new JoinBackupModal(this.plugin, disk, this.cloud, this.done, replace).open();
      return;
    }
    this.showRenames(renames(this.app.vault.getFiles().map((f) => f.path)));
    this.words = await entropyToWords(this.entropy);
    this.stepWords(disk);
  }

  private showRenames(list: [string, string][]): void {
    if (!list.length) return;
    const el = this.contentEl;
    el.createEl("p", { text: `${list.length} nom(s) seront corrigés pour être reproductibles sur Windows, macOS et Linux (accents, caractères interdits sous Windows) ; les liens suivent :` });
    const ul = el.createEl("ul");
    for (const [from, to] of list.slice(0, 8)) ul.createEl("li", { text: `${from} → ${to}` });
    if (list.length > 8) ul.createEl("li", { text: "…" });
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
    try {
      const api = new BackupApi(this.plugin.account.backupTransport());
      const key = await deviceKey(this.plugin.state.authDeviceId, true);
      if (!key) throw new Error("clé d'appareil impossible à créer");
      const { mirror, confirmation } = await createMirror(api, key, await this.plugin.account.backupGrantId(), this.entropy, this.replace);
      this.entropy = new Uint8Array(16);
      if (confirmation && !(await this.waitSite(api, confirmation.id))) return;
      await this.saveActivation(mirror.vaultId);
      await api.deviceStatus(disk, osName(process.platform)).catch(() => undefined);
      await this.normalizeNames();
      await this.plugin.log("info", "sauvegarde", "miroir créé ; premier envoi lancé");
      new Notice("Sauvegarde activée : premier envoi en cours (Obsidian reste utilisable).", 8000);
      this.close();
      this.done();
      void this.plugin.backup.rescan();
    } catch (e) {
      new Notice(`Sauvegarde : création impossible (${(e as Error).message}).`, 10000);
      await this.plugin.log("error", "sauvegarde", `création du miroir impossible : ${(e as Error).message}`, e);
    }
  }

  /** Remplacement : exécuté seulement une fois confirmé sur le site (ce poste pourrait être compromis). */
  private async waitSite(api: BackupApi, id: string): Promise<boolean> {
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { text: "Pour remplacer la sauvegarde, confirmez sur le site : e-actes.app, « Mon compte », bloc « La sauvegarde chiffrée ». Cette fenêtre attend votre confirmation (30 minutes)." });
    const c = await pollUntil(() => api.confirmation(id), (x) => x.status !== "PENDING", 900, () => new Promise((r) => window.setTimeout(r, 2000)));
    if (c?.status === "CONFIRMED") {
      this.plugin.backup.forget();
      return true;
    }
    el.createEl("p", { text: c ? "Remplacement refusé sur le site : la sauvegarde existante est inchangée." : "Pas de confirmation : la sauvegarde existante est inchangée. Recommencez quand vous voulez." });
    return false;
  }

  private async saveActivation(vaultId: string): Promise<void> {
    const st = this.plugin.state;
    const today = new Date().toLocaleDateString("sv");
    Object.assign(st, { backupVaultId: vaultId, backupEnabled: true, backupActivatedAt: today, backupDiskRemindedAt: today, backupCloudAccepted: this.cloud, backupAppId: vaultAppId(this.app) });
    await this.plugin.saveSettings();
  }

  /** Première passe : noms corrigés (les liens suivent) ; un nom déjà pris est laissé (corrigé à son prochain enregistrement). */
  private async normalizeNames(): Promise<void> {
    for (const [from, to] of renames(this.app.vault.getFiles().map((f) => f.path))) {
      const f = this.app.vault.getFileByPath(from);
      if (f && !this.app.vault.getAbstractFileByPath(to)) await this.app.fileManager.renameFile(f, to);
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

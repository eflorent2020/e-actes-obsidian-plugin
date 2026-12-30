import { App, Component, MarkdownRenderer, Modal, Notice, Setting, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import { addSuggestField } from "./suggest";
import type AlexPlugin from "./main";
import { caseLinkFull, ensureFolder, inFolder, listCases } from "./agenda";
import { formatDate, normalizeDate } from "./dates";
import { asList } from "./mail";
import { EcheanceModal } from "./modals";
import { createPiece } from "./pieces";
import { acteOfPath, actesFolderOf } from "./bordereau";
import { CaseMatch, caseCandidates, linkedName, matchCases } from "./import";
import { CORRESPONDANCE_DIR, CORRESPONDANCE_FOLDER_NOTE, ORIGINAL_MESSAGE } from "./schema";

/**
 * Assistant « Classer dans un dossier… » d'un courriel de « 00 A classer » :
 *   1. le dossier : suggéré d'après l'adresse de l'expéditeur (destinataires pour un courriel envoyé), comparée aux
 *      fiches liées à chaque affaire (client(s), avocat adverse du dossier et des procédures, parties adverses, tiers) ;
 *   2. les pièces : les pièces jointes, avec un aperçu (PDF, images), à cocher pour en COPIER dans les pièces du
 *      dossier (Pièces/<pièce>/ avec sa note, sans numéro : c'est le bordereau qui numérote).
 * Le dossier du courriel (forme d'une correspondance : _Correspondance.md, original.eml|msg, pièces jointes à plat)
 * est ensuite déplacé tel quel dans Correspondance/ du dossier ; les pièces cochées y restent, leur copie va dans Pièces/.
 */

// ------------------------------------------------------------------ types

export interface Bundle {
  note: TFile;
  /** Dossier du courriel dans « 00 A classer » (déplacé tel quel dans Correspondance/). */
  folder: TFolder;
  /** Pièces jointes : fichiers du dossier hors notes et message d'origine (images comprises). */
  attachments: TFile[];
  /** Message d'origine (original.eml / original.msg). */
  msg: TFile | null;
}

type Partie = "nous" | "adverse";

interface Plan {
  file: TFile;
  /** Devient une pièce du dossier (sinon : pièce jointe de la correspondance). */
  piece: boolean;
  partie: Partie;
}

// ------------------------------------------------------------------ pure helpers (tested)

/** Fichier technique (winmail.dat, invitation .ics, carte .vcf, signature .p7s) : jamais proposé comme pièce. (fonction pure, testée) */
export function isTechnicalFile(name: string): boolean {
  return /^winmail\.dat$/i.test(name) || /\.(ics|vcf|p7s)$/i.test(name);
}

/** Description d'une pièce d'après le nom du fichier : sans extension, ni date en tête, ni « _ ». (fonction pure, testée) */
export function pieceDescription(name: string): string {
  return name
    .replace(/\.[^.]+$/, "")
    .replace(/_+/g, " ")
    .replace(/^\d{4}-\d{2}-\d{2}\s+/, "")
    .replace(/\s+/g, " ")
    .trim() || name;
}

/** Partie qui produit la pièce : « adverse » si l'expéditeur est l'avocat adverse ou une partie adverse, sinon « nous ». (fonction pure, testée) */
export function defaultPartie(incoming: boolean, match: Pick<CaseMatch, "role"> | null): Partie {
  return incoming && (match?.role === "avocat adverse" || match?.role === "partie adverse") ? "adverse" : "nous";
}

/** Aperçu possible dans la fenêtre (rendu d'Obsidian). (fonction pure, testée) */
export function previewable(ext: string): boolean {
  return /^(pdf|png|jpe?g|gif|webp|bmp|svg)$/i.test(ext);
}

// ------------------------------------------------------------------ bundle resolution

function isCorrespondance(app: App, f: TAbstractFile): f is TFile {
  return f instanceof TFile && f.extension === "md" && app.metadataCache.getFileCache(f)?.frontmatter?.type === "correspondance";
}

function resolveLink(app: App, v: string, from: string): TFile | null {
  const m = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(v.trim());
  return app.metadataCache.getFirstLinkpathDest(m ? m[1] : v, from);
}

export function resolveBundle(plugin: AlexPlugin, target: TAbstractFile): Bundle | null {
  const { app, settings } = plugin;
  const inbox = normalizePath(settings.inboxFolder);
  if (!inFolder(target.path, inbox) || target.path === inbox) return null;

  let note: TFile | null = null;
  if (target instanceof TFolder) note = target.children.find((c) => isCorrespondance(app, c)) as TFile | undefined ?? null;
  else if (isCorrespondance(app, target)) note = target;
  else if (target instanceof TFile && target.parent && target.parent.path !== inbox) {
    note = target.parent.children.find((c) => isCorrespondance(app, c)) as TFile | undefined ?? null;
  }
  if (!note) return null;

  // un courriel importé est un dossier (une note seule à la racine de « 00 A classer » n'est pas classable ici)
  const folder = note.parent && note.parent.path !== inbox && inFolder(note.parent.path, inbox) ? note.parent : null;
  if (!folder) return null;
  const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  const linked = fm.copie_msg ? resolveLink(app, String(fm.copie_msg), note.path) : null;
  const files = folder.children.filter((c): c is TFile => c instanceof TFile && c.extension !== "md");
  const msg = (linked && linked.parent === folder ? linked : null) ?? files.find((f) => f.basename === ORIGINAL_MESSAGE) ?? null;
  const attachments = files.filter((f) => f !== msg).sort((a, b) => a.name.localeCompare(b.name));
  return { note, folder, attachments, msg };
}

export function resolveBundles(plugin: AlexPlugin, targets: TAbstractFile[]): Bundle[] {
  const seen = new Map<string, Bundle>();
  for (const t of targets) {
    const b = resolveBundle(plugin, t);
    if (b && !seen.has(b.note.path)) seen.set(b.note.path, b);
  }
  return [...seen.values()];
}

// ------------------------------------------------------------------ wizard

interface WizardResult {
  caseFolder: string;
}

export async function startClassement(plugin: AlexPlugin, bundles: Bundle[]): Promise<void> {
  let lastCase: string | null = null;
  for (let i = 0; i < bundles.length; i++) {
    const res = await new Promise<WizardResult | null | "stop">((resolve) =>
      new ClassementModal(plugin, bundles[i], i + 1, bundles.length, lastCase, resolve).open()
    );
    if (res === "stop") break;
    if (res) lastCase = res.caseFolder;
  }
}

class ClassementModal extends Modal {
  private step = 1;
  private caseFolder: string | null;
  private matches: CaseMatch[];
  private plans: Plan[];
  private echeance = false;
  private finished = false;
  private date: string;
  private incoming: boolean;
  private fm: Record<string, unknown>;
  /** Composant des aperçus (rendus d'Obsidian), libéré à chaque redessin et à la fermeture. */
  private previews = new Component();
  private open_ = new Set<string>();

  constructor(
    private plugin: AlexPlugin,
    private b: Bundle,
    private index: number,
    private total: number,
    lastCase: string | null,
    private resolve: (r: WizardResult | null | "stop") => void
  ) {
    super(plugin.app);
    this.fm = plugin.app.metadataCache.getFileCache(b.note)?.frontmatter ?? {};
    this.incoming = String(this.fm.sens ?? "entrant") !== "sortant";
    this.date =
      normalizeDate(this.incoming ? this.fm.date_reception : this.fm.date_envoi) ??
      /^(\d{4}-\d{2}-\d{2})/.exec(b.note.basename)?.[1] ??
      new Date().toISOString().slice(0, 10);
    // correspondants qui désignent l'affaire : l'expéditeur (reçu) ou les destinataires (envoyé)
    const people = (this.incoming ? [this.fm.de] : [...asList(this.fm.a), ...asList(this.fm.cc)]).map(linkedName).filter(Boolean);
    this.matches = matchCases(people, caseCandidates(plugin));
    const cases = listCases(plugin.app, plugin.settings).map((c) => c.folder);
    const sugg = linkedName(this.fm.dossier_suggere);
    const suggFolder = cases.find((c) => c.startsWith(sugg + " ") || c === sugg) ?? null;
    this.caseFolder = this.matches[0]?.folder ?? suggFolder ?? (lastCase && cases.includes(lastCase) ? lastCase : null);
    this.plans = b.attachments.map((f) => ({ file: f, piece: false, partie: "nous" }));
    this.applyPartie();
  }

  /** Partie par défaut des pièces d'après le rôle de l'expéditeur dans le dossier choisi. */
  private applyPartie(): void {
    const m = this.matches.find((x) => x.folder === this.caseFolder) ?? null;
    const partie = defaultPartie(this.incoming, m);
    for (const p of this.plans) p.partie = partie;
  }

  /** Pièces jointes qui peuvent devenir des pièces (pas les fichiers techniques). */
  private get candidates(): Plan[] {
    return this.plans.filter((p) => !isTechnicalFile(p.file.name));
  }

  private get lastStep(): number {
    return this.candidates.length ? 2 : 1;
  }

  onOpen(): void {
    this.modalEl.addClass("lcm-classer");
    this.render();
  }

  private render(): void {
    this.previews.unload();
    this.previews = new Component();
    this.previews.load();
    const el = this.contentEl;
    el.empty();
    const prefix = this.total > 1 ? `Courriel ${this.index}/${this.total} : ` : "";
    this.titleEl.setText(`${prefix}Classer dans un dossier${this.lastStep > 1 ? ` (étape ${this.step}/2)` : ""}`);
    el.createDiv({ cls: "lcm-muted", text: `${this.b.note.basename} · ${formatDate(this.date)} · ${String(this.fm.objet ?? "")}` });

    if (this.step === 1) this.renderCase(el);
    else this.renderPieces(el);

    const nav = new Setting(el);
    if (this.total > 1)
      nav.addButton((b) =>
        b.setButtonText("Arrêter").onClick(() => {
          this.finished = true;
          this.resolve("stop");
          this.close();
        })
      );
    nav.addButton((b) => b.setButtonText(this.total > 1 ? "Passer ce courriel" : "Annuler").onClick(() => this.close()));
    if (this.step > 1) nav.addButton((b) => b.setButtonText("← Précédent").onClick(() => this.go(1)));
    if (this.step < this.lastStep)
      nav.addButton((b) =>
        b
          .setButtonText("Suivant →")
          .setCta()
          .onClick(() => (this.caseFolder ? this.go(2) : void new Notice("Choisis un dossier.")))
      );
    else nav.addButton((b) => b.setButtonText("Classer").setCta().onClick(() => void this.execute()));
  }

  private go(step: number): void {
    this.step = step;
    this.render();
  }

  private renderCase(el: HTMLElement): void {
    const m = this.matches.find((x) => x.folder === this.caseFolder);
    const who = this.incoming ? "Expéditeur" : "Destinataire";
    new Setting(el)
      .setName("Dossier")
      .setDesc(m ? `${who} : ${m.reason}.` : this.matches.length ? "" : `${who} inconnu dans les dossiers : choisis le dossier.`)
      .then((setting) =>
        // dossiers reconnus d'après l'expéditeur / les destinataires d'abord, puis tous les autres
        addSuggestField(this.app, setting, {
          values: () => {
            const matched = this.matches.map((x) => x.folder);
            return [...matched, ...listCases(this.app, this.plugin.settings).map((c) => c.folder).filter((f) => !matched.includes(f))];
          },
          value: this.caseFolder ?? "",
          placeholder: "Numéro ou nom du dossier…",
          onChange: (v) => {
            if ((v || null) === this.caseFolder) return;
            this.caseFolder = v || null;
            this.applyPartie();
            this.render();
          },
        })
      );
    const n = this.b.attachments.length;
    el.createDiv({
      cls: "lcm-muted",
      text:
        `Le courriel est rangé dans ${CORRESPONDANCE_DIR}/ du dossier, dans son propre dossier « ${this.b.folder.name} » : ${CORRESPONDANCE_FOLDER_NOTE}` +
        `${this.b.msg ? `, le message d'origine (${this.b.msg.name})` : ""}${n ? ` et ${n} pièce(s) jointe(s)` : ""}.` +
        (this.candidates.length ? " Étape suivante : choisir celles qui deviennent des pièces du dossier." : ""),
    });
    new Setting(el)
      .setName("Créer une échéance ensuite")
      .setDesc("Ouvre « Nouvelle action » sur ce dossier après le classement (ex. délai pour répondre).")
      .addToggle((t) => t.setValue(this.echeance).onChange((v) => (this.echeance = v)));
  }

  private renderPieces(el: HTMLElement): void {
    el.createDiv({
      cls: "lcm-muted",
      text: "Coche les pièces jointes à copier comme pièces du dossier (Pièces/<pièce>/ avec sa note, sans numéro : c'est le bordereau d'un acte qui numérote). Toutes les pièces jointes restent dans le dossier de la correspondance.",
    });
    for (const p of this.candidates) {
      const box = el.createDiv({ cls: "lcm-plan" });
      const s = new Setting(box)
        .setName(`📎 ${p.file.name}`)
        .setDesc(`${(p.file.stat.size / 1024).toFixed(0)} Ko${p.piece ? ` → Pièces/${pieceDescription(p.file.name)}${p.partie === "adverse" ? " (adverse)" : ""}/` : ""}`)
        .addToggle((t) =>
          t.setTooltip("Pièce du dossier").setValue(p.piece).onChange((v) => {
            p.piece = v;
            this.render();
          })
        );
      if (p.piece)
        s.addDropdown((d) =>
          d
            .addOptions({ nous: "Notre pièce", adverse: "Pièce adverse" })
            .setValue(p.partie)
            .onChange((v) => {
              p.partie = v as Partie;
              this.render();
            })
        );
      const isOpen = this.open_.has(p.file.path);
      if (previewable(p.file.extension))
        s.addExtraButton((b) =>
          b.setIcon(isOpen ? "eye-off" : "eye").setTooltip(isOpen ? "Masquer l'aperçu" : "Aperçu").onClick(() => {
            if (isOpen) this.open_.delete(p.file.path);
            else this.open_.add(p.file.path);
            this.render();
          })
        );
      s.addExtraButton((b) => b.setIcon("external-link").setTooltip("Ouvrir dans un onglet").onClick(() => void this.app.workspace.getLeaf("tab").openFile(p.file)));
      if (isOpen) {
        const view = box.createDiv({ cls: "lcm-preview" });
        void MarkdownRenderer.render(this.app, `![[${p.file.path}]]`, view, this.b.note.path, this.previews);
      }
    }
    const tech = this.plans.filter((p) => isTechnicalFile(p.file.name));
    if (tech.length) el.createDiv({ cls: "lcm-muted", text: `Fichiers techniques (restent dans le dossier de la correspondance) : ${tech.map((p) => p.file.name).join(", ")}.` });
  }

  /** Chemin libre `<parent>/<name>`, puis `<name> (2)`… */
  private freePath(parent: string, name: string): string {
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let p = normalizePath(`${parent}/${name}`);
    for (let i = 2; this.app.vault.getAbstractFileByPath(p); i++) p = normalizePath(`${parent}/${base} (${i})${ext}`);
    return p;
  }

  private async execute(): Promise<void> {
    if (!this.caseFolder) return void new Notice("Choisis un dossier.");
    const caseFolder = this.caseFolder;
    const { app } = this;
    const corr = `${this.plugin.settings.casesFolder}/${caseFolder}/${CORRESPONDANCE_DIR}`;
    const { note, folder } = this.b;
    const done: string[] = [];
    try {
      // 1. pièces cochées → COPIE dans Pièces/<pièce>/ (l'original reste une pièce jointe de la correspondance)
      let pieces = 0;
      for (const p of this.plans) {
        if (!p.piece || isTechnicalFile(p.file.name)) continue;
        // pièce déjà présente dans le dossier (même fichier) : passée, notifiée par createPiece
        if (!(await createPiece(this.plugin, caseFolder, { partie: p.partie, description: pieceDescription(p.file.name) }, p.file, true))) continue;
        pieces++;
        done.push(p.file.path);
      }
      // 2. le dossier du courriel, tel quel, dans Correspondance/ du dossier
      await ensureFolder(app, corr);
      const target = this.freePath(corr, folder.name);
      await app.fileManager.renameFile(folder, target);
      done.push(target);
      // noms fixes (courriel importé avant cette version : note et original nommés autrement)
      if (note.name !== CORRESPONDANCE_FOLDER_NOTE) await app.fileManager.renameFile(note, this.freePath(target, CORRESPONDANCE_FOLDER_NOTE));
      const msg = this.b.msg;
      if (msg && msg.basename !== ORIGINAL_MESSAGE) await app.fileManager.renameFile(msg, this.freePath(target, `${ORIGINAL_MESSAGE}.${msg.extension}`));

      // 3. liens de la note (chemins complets, à jour après le déplacement)
      const linkOf = (f: TFile) => `[[${f.path}|${f.name}]]`;
      const attached = this.plans.map((p) => p.file); // toutes restent dans le dossier de la correspondance
      await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => {
        f.dossier = caseLinkFull(caseFolder).replace(/^"|"$/g, ""); // numéro + nom
        delete f.dossier_suggere;
        delete f.raison_suggestion;
        f.pieces_jointes = attached.map(linkOf);
        if (msg) f.copie_msg = linkOf(msg);
      });
      await app.vault.process(note, (text) => {
        const list = attached.length ? attached.map((f) => `- ${linkOf(f)}`).join("\n") : "Aucune.";
        return text
          .replace(/(^## Pièces jointes\s*\n)([\s\S]*?)(?=^## |(?![\s\S]))/m, `$1${list}\n\n`)
          .replace(/^> \[!tip\] Dossier suggéré.*\n\n?/m, "");
      });

      await this.plugin.log("info", "classement", `${target} : ${caseFolder} (${pieces} pièce(s) copiée(s))`);
      new Notice(`✔ Courriel classé dans ${caseFolder}${pieces ? ` · ${pieces} pièce(s) copiée(s) dans Pièces/ (à numéroter dans un bordereau)` : ""}.`, 8000);
      this.finished = true;
      this.resolve({ caseFolder });
      this.close();
      await app.workspace.getLeaf(false).openFile(note);
      if (this.echeance) new EcheanceModal(this.plugin, caseFolder).open();
    } catch (e) {
      await this.plugin.log("error", "classement", `${note.path} : interrompu. Déjà déplacé : ${done.join(" ; ") || "rien"}`, e);
      new Notice(`Classement interrompu : ${(e as Error).message}\nDéjà déplacé :\n${done.join("\n") || "rien"}\n(détails dans le journal du plugin)`, 0);
    }
  }

  onClose(): void {
    this.previews.unload();
    this.contentEl.empty();
    if (!this.finished) this.resolve(null);
  }
}

// ------------------------------------------------------------------ fichier d'une correspondance → pièce du dossier

/**
 * Fichier (hors note, message d'origine et fichiers techniques) rangé sous Correspondance/ d'un dossier d'affaire, à
 * n'importe quelle profondeur (pièce jointe, sous-dossier d'une correspondance) : renvoie le dossier d'affaire, sinon null.
 */
export function correspondanceFileCase(plugin: AlexPlugin, file: TAbstractFile): string | null {
  if (!(file instanceof TFile) || file.extension === "md" || (file.basename === ORIGINAL_MESSAGE && ["eml", "msg"].includes(file.extension.toLowerCase())) || isTechnicalFile(file.name)) return null;
  const root = normalizePath(plugin.settings.casesFolder);
  if (!inFolder(file.path, root)) return null;
  const [caseFolder, zone] = file.path.slice(root.length + 1).split("/");
  return zone === CORRESPONDANCE_DIR ? caseFolder : null;
}

/**
 * Fichier (hors note et fichiers techniques) rangé sous Actes/ du dossier ou Procédures/<procédure>/Actes/, à
 * n'importe quelle profondeur (fichier propre d'un acte, pièce reçue avec lui…) : renvoie le dossier d'affaire, sinon null.
 */
export function acteFileCase(plugin: AlexPlugin, file: TAbstractFile): string | null {
  if (!(file instanceof TFile) || file.extension === "md" || isTechnicalFile(file.name)) return null;
  return actesFolderOf(file.path, plugin.settings)?.caseFolder ?? null;
}

/** Partie proposée pour un fichier d'acte : celle de l'acte (`partie` de _Acte.md) si nous / adverse, sinon « nous ». */
export function acteFilePartie(plugin: AlexPlugin, file: TFile): Partie {
  return acteOfPath(plugin.app, plugin.settings, file.path)?.partie === "adverse" ? "adverse" : "nous";
}

/**
 * « Ajouter comme pièce au dossier… » : COPIE du fichier dans Pièces/<pièce>/ (l'original reste où il est :
 * correspondance ou acte, `origine` pour le texte d'aide).
 */
export class AddAsPieceModal extends Modal {
  private description: string;

  constructor(private plugin: AlexPlugin, private file: TFile, private caseFolder: string, private origine = "la correspondance", private partie: Partie = "nous") {
    super(plugin.app);
    this.description = pieceDescription(file.name);
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(`Ajouter « ${this.file.name} » comme pièce`);
    new Setting(el).setName("Description").addText((t) => t.setValue(this.description).onChange((v) => (this.description = v)));
    new Setting(el)
      .setName("Pièce produite par")
      .addDropdown((d) => d.addOptions({ nous: "Notre pièce", adverse: "Pièce adverse" }).setValue(this.partie).onChange((v) => (this.partie = v as Partie)));
    el.createEl("p", {
      cls: "setting-item-description",
      text: `Le fichier est copié dans Pièces/ de « ${this.caseFolder} », sans numéro (c'est le bordereau d'un acte qui numérote). L'original reste dans ${this.origine}.`,
    });
    new Setting(el).addButton((b) => b.setButtonText("Ajouter").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const description = this.description.trim();
    if (!description) return void new Notice("Indiquer une description.");
    this.close();
    try {
      const note = await createPiece(this.plugin, this.caseFolder, { partie: this.partie, description }, this.file, true);
      if (!note) return; // déjà présente : notifiée par createPiece
      await this.plugin.log("info", "pièce", `${this.file.path} → ${note.parent?.path}`);
      new Notice(`✔ Pièce ajoutée : ${note.parent?.name}.`);
      this.plugin.scheduleSync();
    } catch (e) {
      new Notice(`Pièce non ajoutée : ${(e as Error).message}`, 0);
      await this.plugin.log("error", "pièce", `ajout de ${this.file.path} comme pièce impossible`, e);
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

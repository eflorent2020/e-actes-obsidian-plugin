import { App, Modal, Notice, Setting, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseLink, ensureFolder, inFolder, linkText, listCases, sanitizeFileName } from "./agenda";
import { formatDate, normalizeDate } from "./dates";
import { asList, insertChronologieLine } from "./mail";
import { EcheanceModal } from "./modals";
import { defaultProcedure, listProcedures, procedureDropdown, procedureLink } from "./procedure";
import { createActe, createPiece } from "./pieces";
import { ACTES_DIR, NATURES_ACTE, PIECES_DIR, pieceName } from "./schema";

/** Nature d'acte devinée d'après le nom du fichier (« Conclusions n°3 » → conclusions), « conclusions » par défaut. */
export function guessNature(name: string): string {
  const n = name.toLowerCase();
  return [...NATURES_ACTE].sort((a, b) => b.length - a.length).find((x) => n.includes(x)) ?? (/ordonnance/.test(n) ? "ordonnance de mise en état" : /d[ée]cision/.test(n) ? "jugement" : "conclusions");
}

// ------------------------------------------------------------------ types

export type Dest = "pj" | "ecritures" | "piece" | "adverse" | "skip";

export interface Bundle {
  note: TFile;
  /** Inbox sub-folder holding the email, or null when the note sits at the inbox root. */
  folder: TFolder | null;
  attachments: TFile[];
  msg: TFile | null;
}

interface Plan {
  file: TFile;
  dest: Dest;
  desc: string;
  num: string;
  numEdited: boolean;
  name: string;
  partie: string;
}

const DEST_LABELS: Record<Dest, string> = {
  pj: "Pièces jointes de la correspondance",
  ecritures: "Acte du dossier (dossier Actes/<acte>/ : _Acte.md, Bordereau des pièces.md, Correspondances.md + le fichier)",
  piece: "Notre pièce (Pièces/<pièce>/ du dossier)",
  adverse: "Pièce adverse (Pièces/<pièce>/ du dossier)",
  skip: "Ne pas classer",
};

// ------------------------------------------------------------------ pure helpers (tested)

export function cleanStem(name: string): string {
  return name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Detects an exhibit number in a file name ("Pièce n°5", "P5", "05 - ..."). */
export function detectPieceNumber(name: string): { num: number; desc: string } | null {
  const stem = cleanStem(name);
  const patterns = [
    /^(?:pi[eè]ce|pce)s?\s*(?:adverse\s*)?(?:n\s*[°o]\.?\s*)?(\d{1,3})\b\s*[-–_.:)]*\s*(.*)$/i,
    /^p\.?\s?(\d{1,3})\b\s*[-–_.:)]*\s*(.*)$/i,
    /^(\d{1,3})\s*[-–_.)]+\s*(.*)$/,
    /^(.*?)\s*[-–(]\s*(?:pi[eè]ce|pce)\s*(?:n\s*[°o]\.?\s*)?(\d{1,3})\)?$/i,
  ];
  for (let i = 0; i < patterns.length; i++) {
    const m = patterns[i].exec(stem);
    if (!m) continue;
    const [num, desc] = i === 3 ? [m[2], m[1]] : [m[1], m[2]];
    return { num: parseInt(num, 10), desc: (desc || "").trim() };
  }
  return null;
}

// ------------------------------------------------------------------ bundle resolution

function isCorrespondance(app: App, f: TAbstractFile): f is TFile {
  return f instanceof TFile && f.extension === "md" && app.metadataCache.getFileCache(f)?.frontmatter?.type === "correspondance";
}

function resolveLink(app: App, v: string, from: string): TFile | null {
  const m = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(v.trim());
  return app.metadataCache.getFirstLinkpathDest(m ? m[1] : v, from);
}

export function resolveBundle(plugin: FallkastenPlugin, target: TAbstractFile): Bundle | null {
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

  const folder = note.parent && note.parent.path !== inbox && inFolder(note.parent.path, inbox) ? note.parent : null;
  const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  const msg = fm.copie_msg ? resolveLink(app, String(fm.copie_msg), note.path) : null;
  const set = new Map<string, TFile>();
  for (const v of asList(fm.pieces_jointes)) {
    const f = resolveLink(app, v, note.path);
    if (f && inFolder(f.path, inbox)) set.set(f.path, f);
  }
  if (folder) for (const c of folder.children) if (c instanceof TFile && c.extension !== "md" && c !== msg) set.set(c.path, c);
  if (msg) set.delete(msg.path);
  return { note, folder, attachments: [...set.values()].sort((a, b) => a.name.localeCompare(b.name)), msg };
}

export function resolveBundles(plugin: FallkastenPlugin, targets: TAbstractFile[]): Bundle[] {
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

export async function startClassement(plugin: FallkastenPlugin, bundles: Bundle[]): Promise<void> {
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
  private procFolder: string | null = null;
  private noteName: string;
  private plans: Plan[];
  private chrono = true;
  private echeance = false;
  private finished = false;
  private date: string;
  private incoming: boolean;
  private who: string;
  private fm: Record<string, unknown>;

  constructor(
    private plugin: FallkastenPlugin,
    private b: Bundle,
    private index: number,
    private total: number,
    lastCase: string | null,
    private resolve: (r: WizardResult | null | "stop") => void
  ) {
    super(plugin.app);
    this.fm = plugin.app.metadataCache.getFileCache(b.note)?.frontmatter ?? {};
    this.incoming = this.fm.sens !== "sortant";
    this.date =
      normalizeDate(this.incoming ? this.fm.date_reception : this.fm.date_envoi) ??
      /^(\d{4}-\d{2}-\d{2})/.exec(b.note.basename)?.[1] ??
      new Date().toISOString().slice(0, 10);
    const whoRaw = this.incoming ? String(this.fm.de ?? "") : asList(this.fm.a)[0] ?? "";
    this.who = linkText(whoRaw).replace(/\s*<[^>]*>\s*$/, "").trim() || (this.incoming ? "expéditeur" : "destinataire");
    const sugg = linkText(this.fm.dossier_suggere);
    const cases = listCases(plugin.app, plugin.settings).map((c) => c.folder);
    const suggFolder = cases.find((c) => c.startsWith(sugg + " ") || c === sugg) ?? null;
    this.caseFolder = suggFolder ?? (lastCase && cases.includes(lastCase) ? lastCase : null);
    this.procFolder = this.defaultProc();
    this.noteName = sanitizeFileName(`${this.date} Courriel ${this.incoming ? "de" : "à"} ${this.who}`);
    const partie = this.defaultPartie();
    this.plans = b.attachments.map((f) => this.defaultPlan(f, partie));
  }

  private defaultPartie(): string {
    if (!this.incoming) return "nous";
    const de = String(this.fm.de ?? "");
    const dest = /^\[\[/.test(de) ? resolveLink(this.app, de, this.b.note.path) : null;
    const type = dest ? this.app.metadataCache.getFileCache(dest)?.frontmatter?.type : null;
    return type === "juridiction" ? "juridiction" : "adverse";
  }

  private defaultPlan(f: TFile, partie: string): Plan {
    const stem = cleanStem(f.name);
    const det = detectPieceNumber(f.name);
    let dest: Dest = "pj";
    if (/conclusions|jugement|ordonnance|arr[eê]t|assignation|requ[eê]te|d[ée]cision/i.test(stem)) dest = "ecritures";
    else if (det && this.incoming && partie === "adverse") dest = "adverse";
    return {
      file: f,
      dest,
      desc: det?.desc || stem,
      num: det && dest === "adverse" ? String(det.num) : "",
      numEdited: !!det,
      name: stem.replace(/^\d{4}-\d{2}-\d{2}\s+/, ""),
      partie,
    };
  }

  onOpen(): void {
    this.modalEl.addClass("lcm-classer");
    void this.render();
  }

  private defaultProc(): string | null {
    return defaultProcedure(listProcedures(this.app, this.plugin.settings, this.caseFolder))?.folder ?? null;
  }

  /** Nom du sous-dossier créé (pièce, acte) ou du fichier (pièce jointe). Une pièce n'a pas de numéro : le bordereau numérote. */
  private finalName(p: Plan): string {
    const ext = p.file.extension ? `.${p.file.extension}` : "";
    switch (p.dest) {
      case "piece":
      case "adverse": {
        const n = sanitizeFileName(pieceName(p.dest === "adverse" ? "adverse" : "nous", p.desc));
        return `${n}/${n}${ext}`;
      }
      case "ecritures": {
        const n = this.acteName(p);
        return `${n}/${n}${ext}`; // le fichier de l'acte, rangé dans le dossier Actes/<acte>/ (avec _Acte.md, Bordereau des pièces.md, Correspondances.md)
      }
      case "pj":
        return sanitizeFileName(/^\d{4}-\d{2}-\d{2}/.test(p.name) ? p.name : `${this.date} ${p.name}`) + ext;
      default:
        return p.file.name;
    }
  }

  private acteName(p: Plan): string {
    return sanitizeFileName(`${this.date} ${p.name} (${p.partie})`);
  }

  private destFolder(p: Plan): string {
    const root = `${this.plugin.settings.casesFolder}/${this.caseFolder}`;
    if (p.dest === "piece" || p.dest === "adverse") return `${root}/${PIECES_DIR}`;
    if (p.dest === "ecritures") return `${root}/${ACTES_DIR}`;
    return `${root}/Correspondance/pièces jointes`;
  }

  private validate(): string[] {
    const errs: string[] = [];
    if (!this.caseFolder) errs.push("Choisis un dossier.");
    if (!this.noteName.trim()) errs.push("Nom de la note manquant.");
    for (const p of this.plans.filter((x) => (x.dest === "piece" || x.dest === "adverse") && !x.desc.trim())) errs.push(`${p.file.name} : description manquante.`);
    return errs;
  }

  private async render(): Promise<void> {
    const el = this.contentEl;
    el.empty();
    const prefix = this.total > 1 ? `Courriel ${this.index}/${this.total} : ` : "";
    this.titleEl.setText(`${prefix}Classer dans un dossier (étape ${this.step}/3)`);
    el.createDiv({ cls: "lcm-muted", text: `${this.b.note.basename} · ${formatDate(this.date)} · ${String(this.fm.objet ?? "")}` });

    if (this.step === 1) this.renderStep1(el);
    else if (this.step === 2) await this.renderStep2(el);
    else this.renderStep3(el);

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
    if (this.step > 1) nav.addButton((b) => b.setButtonText("← Précédent").onClick(() => this.go(this.step - 1)));
    if (this.step < 3)
      nav.addButton((b) =>
        b
          .setButtonText("Suivant →")
          .setCta()
          .onClick(() => {
            if (this.step === 1 && !this.caseFolder) return void new Notice("Choisis un dossier.");
            this.go(this.step + 1);
          })
      );
    else nav.addButton((b) => b.setButtonText("Classer").setCta().onClick(() => void this.execute()));
  }

  private go(step: number): void {
    this.step = step;
    void this.render();
  }

  private renderStep1(el: HTMLElement): void {
    const sugg = String(this.fm.raison_suggestion ?? "");
    new Setting(el)
      .setName("Dossier")
      .setDesc(sugg && this.caseFolder ? `Suggéré : ${sugg}` : "")
      .addDropdown((d) => {
        d.addOption("", "— choisir —");
        for (const c of listCases(this.app, this.plugin.settings)) d.addOption(c.folder, c.folder);
        d.setValue(this.caseFolder ?? "").onChange((v) => {
          this.caseFolder = v || null;
          this.procFolder = this.defaultProc();
          void this.render();
        });
      });
    if (this.caseFolder) {
      const ps = new Setting(el)
        .setName("Procédure")
        .setDesc(
          listProcedures(this.app, this.plugin.settings, this.caseFolder).length
            ? "Les actes et pièces joints seront rangés dans cette procédure ; le courriel y est rattaché."
            : "Ce dossier n'a pas de procédure : seules les pièces jointes de correspondance sont possibles."
        );
      procedureDropdown(this.app, this.plugin.settings, ps, this.caseFolder, this.procFolder, (v) => (this.procFolder = v));
    }
    new Setting(el)
      .setName("Nom de la note")
      .setDesc("Rangée dans Correspondance/ du dossier.")
      .addText((t) => {
        t.setValue(this.noteName).onChange((v) => (this.noteName = v));
        t.inputEl.style.width = "100%";
      });
    el.createDiv({
      cls: "lcm-muted",
      text: `${this.b.attachments.length} pièce(s) jointe(s)${this.b.msg ? " + le message d'origine (.msg)" : ""}.`,
    });
  }

  private async renderStep2(el: HTMLElement): Promise<void> {
    if (!this.plans.length) {
      el.createEl("p", { text: "Aucune pièce jointe à classer." });
      return;
    }
    el.createDiv({
      cls: "lcm-muted",
      text: "Une pièce devient un sous-dossier de Pièces/ (sans numéro : c'est le bordereau de l'acte qui numérote). Un acte devient une note de Actes/ ; son fichier (PDF…) est rangé dans Actes/ à côté de la note (même nom). Le fichier de l'acte n'est pas une pièce : le bordereau ne numérote que les pièces de Pièces/.",
    });

    for (const p of this.plans) {
      const box = el.createDiv({ cls: "lcm-plan" });
      box.createDiv({ cls: "lcm-plan-file", text: `📎 ${p.file.name} (${(p.file.stat.size / 1024).toFixed(0)} Ko)` });
      const preview = box.createDiv({ cls: "lcm-calc" });
      const refresh = () => {
        preview.setText(p.dest === "skip" ? "Reste dans la boîte de réception." : `→ ${this.destFolder(p).split("/").slice(-1)[0]}/${this.finalName(p)}`);
      };

      new Setting(box).setName("Destination").addDropdown((d) => {
        for (const k of Object.keys(DEST_LABELS) as Dest[]) d.addOption(k, DEST_LABELS[k]);
        d.setValue(p.dest).onChange((v) => {
          p.dest = v as Dest;
          void this.render();
        });
      });

      if (p.dest === "piece" || p.dest === "adverse") {
        const det = p.dest === "adverse" ? detectPieceNumber(p.file.name) : null;
        new Setting(box)
          .setName("Description")
          .setDesc(det ? `Numéro ${det.num} détecté dans le nom du fichier : il appartient au bordereau de l'acte adverse, pas à la pièce.` : "")
          .addText((t) => {
          t.setValue(p.desc).onChange((v) => {
            p.desc = v;
            refresh();
          });
          t.inputEl.style.width = "100%";
        });
      } else if (p.dest === "ecritures" || p.dest === "pj") {
        const s = new Setting(box).setName("Nom").addText((t) => {
          t.setValue(p.name).onChange((v) => {
            p.name = v;
            refresh();
          });
          t.inputEl.style.width = "100%";
        });
        if (p.dest === "ecritures")
          s.addDropdown((d) =>
            d
              .addOptions({ nous: "nous", adverse: "adverse", juridiction: "juridiction" })
              .setValue(p.partie)
              .onChange((v) => {
                p.partie = v;
                refresh();
              })
          );
      }
      refresh();
    }
  }

  private renderStep3(el: HTMLElement): void {
    const errs = this.validate();
    const root = `${this.plugin.settings.casesFolder}/${this.caseFolder}`;
    const ul = el.createEl("ul", { cls: "lcm-summary" });
    ul.createEl("li", { text: `Note → ${this.caseFolder}/Correspondance/${sanitizeFileName(this.noteName)}.md` });
    if (this.b.msg) ul.createEl("li", { text: `Message d'origine → Correspondance/pièces jointes/${sanitizeFileName(this.noteName)}.msg` });
    for (const p of this.plans) {
      if (p.dest === "skip") {
        ul.createEl("li", { text: `${p.file.name} : reste dans la boîte de réception` });
        continue;
      }
      const rel = this.destFolder(p).slice(root.length + 1);
      let extra = "";
      if (p.dest === "piece" || p.dest === "adverse") extra = " + note de la pièce (à numéroter dans le bordereau d'un acte)";
      if (p.dest === "ecritures") extra = ` + _Acte.md, Bordereau des pièces.md (vide), Correspondances.md (${this.procFolder ? `procédure ${this.procFolder}` : "hors procédure"}) ; fichier rangé dans le dossier (pas une pièce)`;
      ul.createEl("li", { text: `${p.file.name} → ${rel}/${this.finalName(p)}${extra}` });
    }
    ul.createEl("li", {
      text: `Propriété dossier = ${this.caseFolder?.split(" ")[0]}${this.procFolder ? ` ; procédure = ${this.procFolder}` : ""} ; suggestion retirée`,
    });

    // seulement si le dossier a une Chronologie.md (dossiers importés de REDACTES ; « Nouveau dossier » n'en crée plus)
    const hasChrono = !!this.caseFolder && this.app.vault.getAbstractFileByPath(normalizePath(`${this.plugin.settings.casesFolder}/${this.caseFolder}/Chronologie.md`)) instanceof TFile;
    this.chrono = this.chrono && hasChrono;
    if (hasChrono) new Setting(el).setName("Ajouter à la chronologie").addToggle((t) => t.setValue(this.chrono).onChange((v) => (this.chrono = v)));
    new Setting(el)
      .setName("Créer une échéance ensuite")
      .setDesc("Ouvre « Nouvelle échéance » sur ce dossier après le classement (ex. délai pour répondre).")
      .addToggle((t) => t.setValue(this.echeance).onChange((v) => (this.echeance = v)));

    if (errs.length) {
      const box = el.createDiv({ cls: "lcm-errors" });
      box.createEl("strong", { text: "À corriger avant de classer :" });
      const l = box.createEl("ul");
      for (const e of errs) l.createEl("li", { text: e });
    }
  }

  private async uniquePath(folder: string, name: string): Promise<string> {
    await ensureFolder(this.app, folder);
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let p = normalizePath(`${folder}/${name}`);
    for (let i = 2; this.app.vault.getAbstractFileByPath(p); i++) p = normalizePath(`${folder}/${base} (${i})${ext}`);
    return p;
  }

  private async execute(): Promise<void> {
    const errs = this.validate();
    if (errs.length) return void new Notice("Corrige d'abord : " + errs[0]);
    const caseFolder = this.caseFolder as string;
    const { app } = this;
    const root = `${this.plugin.settings.casesFolder}/${caseFolder}`;
    const done: string[] = [];
    try {
      // 1. attachments
      const moved: { plan: Plan; file: TFile }[] = [];
      for (const p of this.plans) {
        if (p.dest === "skip") continue;
        if (p.dest === "piece" || p.dest === "adverse") {
          // une pièce = un sous-dossier de Pièces/ avec sa note (sans numéro)
          await createPiece(this.plugin, caseFolder, { partie: p.dest === "adverse" ? "adverse" : "nous", description: p.desc.trim() }, p.file);
        } else if (p.dest === "ecritures") {
          // un acte = une note de <dossier>/Actes/ + son fichier rangé à côté (même nom) ; procédure (facultative) = celle choisie à l'étape 1
          await createActe(this.plugin, caseFolder, this.procFolder, { name: this.acteName(p), nature: guessNature(p.name), partie: p.partie, date: this.date }, p.file);
        } else {
          await app.fileManager.renameFile(p.file, await this.uniquePath(this.destFolder(p), this.finalName(p)));
        }
        moved.push({ plan: p, file: p.file });
        done.push(p.file.path);
      }
      // 2. original message
      const noteBase = sanitizeFileName(this.noteName);
      let msgFile: TFile | null = null;
      if (this.b.msg) {
        const target = await this.uniquePath(`${root}/Correspondance/pièces jointes`, `${noteBase}.msg`);
        await app.fileManager.renameFile(this.b.msg, target);
        msgFile = this.b.msg;
        done.push(target);
      }
      // 3. note
      const noteTarget = await this.uniquePath(`${root}/Correspondance`, `${noteBase}.md`);
      await app.fileManager.renameFile(this.b.note, noteTarget);
      const note = this.b.note;
      done.push(noteTarget);

      const linkOf = (f: TFile) => `[[${f.path}|${f.name}]]`;
      const remaining = this.plans.filter((p) => p.dest === "skip").map((p) => p.file);
      await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => {
        f.dossier = caseLink(caseFolder).replace(/^"|"$/g, "");
        if (this.procFolder) f.procedure = procedureLink(caseFolder, this.procFolder).replace(/^"|"$/g, "");
        delete f.dossier_suggere;
        delete f.raison_suggestion;
        f.pieces_jointes = [...moved.map((m) => linkOf(m.file)), ...remaining.map(linkOf)];
        if (msgFile) f.copie_msg = linkOf(msgFile);
      });
      await app.vault.process(note, (text) => {
        const list = moved.length || remaining.length ? [...moved.map((m) => `- ${linkOf(m.file)}`), ...remaining.map((f) => `- ${linkOf(f)} (non classé)`)].join("\n") : "Aucune.";
        return text
          .replace(/(^## Pièces jointes\s*\n)([\s\S]*?)(?=^## |(?![\s\S]))/m, `$1${list}\n\n`)
          .replace(/^> \[!tip\] Dossier suggéré.*\n\n?/m, "");
      });

      // 4. chronology
      const ours = moved.filter((m) => m.plan.dest === "piece");
      const adv = moved.filter((m) => m.plan.dest === "adverse");
      if (this.chrono) {
        const objet = String(this.fm.objet ?? "").trim();
        const extra: string[] = [];
        if (adv.length) extra.push(`${adv.length} pièce(s) adverse(s) reçue(s) : ${adv.map((m) => m.plan.desc.trim()).join(", ")}.`);
        if (ours.length) extra.push(`${ours.length} pièce(s) ajoutée(s) au dossier : ${ours.map((m) => m.plan.desc.trim()).join(", ")}.`);
        const line = `- **${this.date}** Courriel ${this.incoming ? "de" : "à"} ${this.who}${objet ? ` : ${objet}` : ""}. ${extra.join(" ")}${extra.length ? " " : ""}[[${note.basename}]]`;
        await insertChronologieLine(this.plugin, caseFolder, this.date, line, `[[${note.basename}]]`);
      }

      // 6. remove the empty inbox sub-folder (never blocking: Windows may keep a short lock on it)
      if (this.b.folder) await this.removeEmptyFolder(this.b.folder);

      await this.plugin.log("info", "classement", `${this.b.note.path} -> ${caseFolder} (${done.length} fichier(s) déplacé(s))`);
      new Notice(`✔ Courriel classé dans ${caseFolder}${ours.length + adv.length ? ` · ${ours.length + adv.length} pièce(s) ajoutée(s) dans Pièces/ (à numéroter dans un bordereau)` : ""}.`, 8000);
      this.finished = true;
      this.resolve({ caseFolder });
      this.close();
      await app.workspace.getLeaf(false).openFile(note);
      if (this.echeance) new EcheanceModal(this.plugin, caseFolder).open();
    } catch (e) {
      await this.plugin.log("error", "classement", `${this.b.note.path} : interrompu. Déjà déplacé : ${done.join(" ; ") || "rien"}`, e);
      new Notice(`Classement interrompu : ${(e as Error).message}\nDéjà déplacé :\n${done.join("\n") || "rien"}\n(détails dans le journal du plugin)`, 0);
    }
  }

  private async removeEmptyFolder(folder: TFolder): Promise<void> {
    for (let attempt = 1; attempt <= 6; attempt++) {
      if (folder.children.length > 0) return; // something was left (e.g. "Ne pas classer")
      try {
        await this.app.vault.delete(folder, true);
        return;
      } catch (e) {
        if (attempt === 6) {
          await this.plugin.log("warn", "classement", `Dossier vide non supprimé (verrouillé) : ${folder.path}`, e);
          new Notice(`Classement terminé, mais le dossier vide « ${folder.name} » n'a pas pu être supprimé (verrouillé par Windows). Tu peux le supprimer plus tard.`, 10000);
          return;
        }
        await new Promise((r) => window.setTimeout(r, 500 * attempt));
      }
    }
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.finished) this.resolve(null);
  }
}

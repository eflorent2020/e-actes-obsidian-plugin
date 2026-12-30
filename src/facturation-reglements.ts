import { invoiceTexts } from "./facturation-modele";
import { Modal, Notice, Setting, TFile, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import type { Anomaly } from "./checks";
import { caseLink, caseLinkFull, caseOfPath, ensureFolder, inFolder, q, sanitizeFileName } from "./agenda";
import { todayISO } from "./dates";
import { caseClients, parseAmount, round2 } from "./facturation";
import { frDate, frMoney, invoiceNoteOf, linkPath } from "./facturation-emission";
import { mailFolderName } from "./imap-import";
import { attachmentLinks, freeFileName } from "./mail";
import { CORRESPONDANCE_DIR, CORRESPONDANCE_FOLDER_NOTE, FACTURATION_DIR, FACTURE_NOTE, MODES_REGLEMENT, REGLEMENTS_DIR, asLink, renderFrontmatter } from "./schema";
import { ETAT_PAIEMENT, STATUT_FACTURE } from "./vocabulaire";

/**
 * Facturation, étape 3 (TODO) : règlements, imputations, état de paiement, relances.
 *  - règlement = une note `reglement` dans Facturation/Règlements/ (« <AAAA-MM-JJ> <mode> <montant>.md »), créée par
 *    « Nouveau règlement … » (dossier) ou « Enregistrer un règlement … » (facture émise) ; `imputations` = une ligne
 *    par facture réglée, « [[<facture>/_Facture|<n°>]]: <montant> » (montant facultatif s'il n'y a qu'une facture :
 *    tout le règlement) ;
 *  - propriétés CALCULÉES à chaque synchronisation (syncPayments), écrites seulement si elles changent : sur chaque
 *    facture émise `regle`, `reste_du`, `etat_paiement` (impayée | partielle | payée) ; sur _Dossier.md
 *    `facture_total_ht`, `regle_total`, `reste_du` ; hors empreinte (facture figée : voir facturation-emission.ts) ;
 *  - contrôles (paymentAnomalies) : imputation vers une facture introuvable ou non émise, montant illisible, somme des
 *    imputations ≠ montant du règlement (inférieure : « non imputé » ; supérieure : erreur), trop-perçu sur une facture ;
 *  - « Relancer le client » (facture émise, reste dû) : courriel sortant au(x) client(s), modèle du réglage, PDF de la
 *    facture joint ; `derniere_relance` et `relances` mis à jour. Le courriel n'est jamais envoyé par le plugin seul.
 */

// ---------------------------------------------------------------- fonctions pures (testées)

export interface Imputation {
  /** Cible : chemin du lien `[[…]]` (sans .md), ou texte (n° de facture) s'il n'y a pas de lien. */
  target: string;
  /** Montant imputé ; null s'il n'est pas écrit (règlement entier si seule imputation) ; NaN s'il est illisible. */
  amount: number | null;
}

/** « [[chemin|n°]]: 200 », « [[chemin]] », « 2026-0403: 1 200,50 ». */
export function parseImputation(s: string): Imputation {
  const v = s.trim();
  const link = /^\[\[([^\]]+)\]\]\s*(?::\s*(.*))?$/.exec(v);
  const [target, rest] = link ? [linkPath(`[[${link[1]}]]`), link[2]] : [v.split(":")[0].trim(), v.includes(":") ? v.slice(v.indexOf(":") + 1) : undefined];
  if (rest === undefined || !rest.trim()) return { target, amount: null };
  const n = parseAmount(rest);
  return { target, amount: n === null ? NaN : n };
}

/** Ligne d'imputation. */
export const imputationLine = (invoicePath: string, numero: string, amount: number): string => `[[${invoicePath.replace(/\.md$/, "")}|${numero}]]: ${round2(amount)}`;

export interface PaymentState {
  regle: number;
  reste_du: number;
  etat_paiement: string;
}

/** État de paiement d'une facture émise : réglé, reste dû, impayée / partielle / payée (au centime près). */
export function paymentState(ttc: number, regle: number): PaymentState {
  const r = round2(regle);
  const reste = round2(ttc - r);
  const etat = Math.abs(reste) < 0.005 || (ttc >= 0 ? reste < 0 : reste > 0) ? ETAT_PAIEMENT.PAYEE : Math.abs(r) < 0.005 ? ETAT_PAIEMENT.IMPAYEE : ETAT_PAIEMENT.PARTIELLE;
  return { regle: r, reste_du: reste, etat_paiement: etat };
}

/** Répartition d'un montant sur des factures, dans l'ordre donné (la plus ancienne d'abord), sans dépasser leur reste dû. */
export function allocate(amount: number, invoices: { key: string; reste: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  let left = round2(amount);
  for (const i of invoices) {
    if (left <= 0) break;
    const a = round2(Math.min(left, Math.max(0, i.reste)));
    if (a > 0) {
      out.set(i.key, a);
      left = round2(left - a);
    }
  }
  return out;
}

/** Nom d'une note de règlement : « <date> <mode> <montant> ». */
export function paymentFileName(date: string, mode: string, montant: number): string {
  const m = Number.isInteger(round2(montant)) ? String(round2(montant)) : round2(montant).toFixed(2).replace(".", ",");
  return sanitizeFileName(`${date} ${mode || "règlement"} ${m}`);
}

/** Message de relance : variables {numero} {date} {ttc} {echeance} {reste} remplacées. */
export function reminderText(template: string, v: { numero: string; date: string; ttc: number; echeance: string; reste: number }): string {
  const vars: Record<string, string> = { numero: v.numero, date: frDate(v.date), ttc: frMoney(v.ttc), echeance: frDate(v.echeance), reste: frMoney(v.reste) };
  return template.replace(/\{(numero|date|ttc|echeance|reste)\}/g, (_, k: string) => vars[k]);
}

// ---------------------------------------------------------------- calcul sur le coffre

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: unknown): number => (typeof v === "number" ? v : (parseAmount(str(v)) ?? 0));
const same = (a: unknown, b: number): boolean => typeof a === "number" && Math.abs(a - b) < 0.005;

interface InvoiceInfo {
  file: TFile;
  fm: Record<string, unknown>;
  caseFolder: string;
  statut: string;
  nature: string;
  numero: string;
  ttc: number;
  /** Encaissé (règlements imputés). */
  regle: number;
  /** Avoirs émis sur cette facture (valeur absolue, TTC). */
  credit: number;
}

const isImported = (fm: Record<string, unknown>): boolean => ([] as unknown[]).concat(fm.origine_redactes ?? []).some((o) => /^FACTURE\//.test(str(o)));

/**
 * État calculé d'une facture non brouillon (étapes 3 et 4) :
 *  - avoir : rien à encaisser (il s'impute sur la facture d'origine) → reste 0, pas d'état ;
 *  - annulée : reste = TTC − encaissé − avoirs (0 si rien n'avait été payé ; négatif = à rembourser), pas d'état ;
 *  - soldée sans règlement (`soldee_le`) : reste 0, « soldée » ;
 *  - émise : reste = TTC − encaissé − avoirs partiels ; impayée / partielle / payée. (fonction pure, testée)
 */
export function invoiceState(i: { statut: string; nature: string; ttc: number; regle: number; credit: number; soldee: boolean }): PaymentState {
  const regle = round2(i.regle);
  if (i.nature === "avoir") return { regle, reste_du: 0, etat_paiement: "" };
  const reste = round2(i.ttc - i.regle - i.credit);
  if (i.statut === STATUT_FACTURE.ANNULEE) return { regle, reste_du: Math.abs(reste) < 0.005 ? 0 : reste, etat_paiement: "" };
  if (i.soldee && reste > 0.005) return { regle, reste_du: 0, etat_paiement: ETAT_PAIEMENT.SOLDEE };
  return { ...paymentState(i.ttc - i.credit, i.regle), regle };
}

export interface PaymentsPass {
  invoices: Map<string, InvoiceInfo>;
  /** Règlements par dossier : total encaissé. */
  paidByCase: Map<string, number>;
  anomalies: Anomaly[];
}

/** Factures et règlements des dossiers ouverts, imputations résolues (une passe, partagée par le calcul et le contrôle). */
export function collectPayments(plugin: AlexPlugin): PaymentsPass {
  const { app } = plugin;
  const s = plugin.settings;
  const files = app.vault.getMarkdownFiles().filter((f) => inFolder(f.path, s.casesFolder));
  const invoices = new Map<string, InvoiceInfo>();
  const byNumber = new Map<string, InvoiceInfo>();
  for (const f of files) {
    if (f.name !== FACTURE_NOTE) continue;
    const fm = (app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
    if (fm.type !== "facture") continue;
    const info: InvoiceInfo = { file: f, fm, caseFolder: caseOfPath(f.path, s) ?? "", statut: str(fm.statut) || STATUT_FACTURE.BROUILLON, nature: str(fm.nature) || "facture", numero: str(fm.numero_facture), ttc: num(fm.montant_ttc), regle: 0, credit: 0 };
    invoices.set(f.path, info);
    if (info.numero) byNumber.set(info.numero, info);
  }
  const paidByCase = new Map<string, number>();
  const anomalies: Anomaly[] = [];
  for (const f of files) {
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (fm?.type !== "reglement") continue;
    const caseFolder = caseOfPath(f.path, s) ?? undefined;
    const montant = num(fm.montant);
    if (caseFolder) paidByCase.set(caseFolder, round2((paidByCase.get(caseFolder) ?? 0) + montant));
    const lines = ([] as unknown[]).concat(fm.imputations ?? []).map(str).filter(Boolean);
    let imputed = 0;
    for (const line of lines) {
      const imp = parseImputation(line);
      const amount = imp.amount === null && lines.length === 1 ? montant : imp.amount;
      if (amount === null || Number.isNaN(amount)) {
        anomalies.push({ file: f, key: "imputations", caseFolder, message: `imputation « ${line} » : montant ${amount === null ? "absent (obligatoire quand le règlement couvre plusieurs factures)" : "illisible"}.` });
        continue;
      }
      const dest = app.metadataCache.getFirstLinkpathDest(imp.target, f.path);
      const inv = (dest && invoices.get(dest.path)) || byNumber.get(imp.target);
      if (!inv) {
        anomalies.push({ file: f, key: "imputations", caseFolder, message: `imputation « ${line} » : facture introuvable dans les dossiers ouverts.` });
        continue;
      }
      if (inv.statut === STATUT_FACTURE.BROUILLON) anomalies.push({ file: f, key: "imputations", caseFolder, message: `imputation « ${line} » : la facture n'est pas émise (brouillon).` });
      inv.regle = round2(inv.regle + amount);
      imputed = round2(imputed + amount);
    }
    if (imputed > montant + 0.005) anomalies.push({ file: f, key: "imputations", caseFolder, message: `imputations (${frMoney(imputed)}) supérieures au montant du règlement (${frMoney(montant)}).` });
    else if (imputed < montant - 0.005) anomalies.push({ file: f, key: "imputations", caseFolder, message: `${frMoney(montant - imputed)} non imputé(s) sur une facture : compléter \`imputations\` (« [[…/_Facture|n°]]: montant »).` });
  }
  // avoirs émis → crédit sur la facture d'origine ; provisions déduites
  const deducted = new Map<string, TFile[]>();
  for (const inv of invoices.values()) {
    if (inv.statut === STATUT_FACTURE.BROUILLON) continue;
    for (const p of ([] as unknown[]).concat(inv.fm.provisions_deduites ?? []).map(str).filter(Boolean)) {
      const dest = app.metadataCache.getFirstLinkpathDest(linkPath(p), inv.file.path);
      if (dest) deducted.set(dest.path, [...(deducted.get(dest.path) ?? []), inv.file]);
    }
    if (inv.nature !== "avoir") continue;
    const target = linkPath(str(inv.fm.avoir_de));
    const origin = target ? invoices.get(app.metadataCache.getFirstLinkpathDest(target, inv.file.path)?.path ?? "") : undefined;
    if (!origin) {
      if (!isImported(inv.fm)) anomalies.push({ file: inv.file, key: "avoir_de", caseFolder: inv.caseFolder, message: target ? "avoir : la facture d'origine (`avoir_de`) est introuvable." : "avoir sans facture d'origine (`avoir_de`)." });
      continue;
    }
    origin.credit = round2(origin.credit + Math.abs(inv.ttc));
  }
  for (const [prov, by] of deducted)
    if (by.length > 1) anomalies.push({ file: by[1], key: "provisions_deduites", caseFolder: caseOfPath(by[1].path, s) ?? undefined, message: `provision ${prov.split("/").slice(-2, -1)[0]} déduite dans ${by.length} factures.` });
  for (const inv of invoices.values()) {
    if (inv.nature === "avoir" || inv.statut === STATUT_FACTURE.BROUILLON) continue;
    if (inv.credit > Math.abs(inv.ttc) + 0.005) anomalies.push({ file: inv.file, key: "avoir_de", caseFolder: inv.caseFolder, message: `avoirs émis (${frMoney(inv.credit)}) supérieurs au montant de la facture (${frMoney(inv.ttc)}).` });
    const due = round2(inv.ttc - inv.credit);
    if (inv.regle > due + 0.005)
      anomalies.push({ file: inv.file, key: "regle", caseFolder: inv.caseFolder, message: `trop-perçu : ${frMoney(inv.regle)} encaissés pour ${frMoney(due)} dus${inv.credit ? " (avoirs déduits)" : ""} : rembourser le client ou réimputer le règlement.` });
  }
  return { invoices, paidByCase, anomalies };
}

/** Contrôles des règlements et imputations (sync/index.ts). */
export const paymentAnomalies = (plugin: AlexPlugin): Anomaly[] => collectPayments(plugin).anomalies;

/** Propriétés calculées des factures émises et des dossiers, réécrites seulement si elles changent. */
/**
 * Règlements → factures (réglé, reste dû, état) et totaux des _Dossier.md, réécrits seulement s'ils changent. Tout le
 * coffre est relu (lecture du cache seulement) : un règlement peut être imputé à une facture d'une autre affaire, non
 * marquée modifiée. Une note pas encore lue par Obsidian (indexation) n'est jamais écrite.
 */
export async function syncPayments(plugin: AlexPlugin): Promise<void> {
  const { app } = plugin;
  const pass = collectPayments(plugin);
  const perCase = new Map<string, { ht: number; reste: number }>();
  for (const inv of pass.invoices.values()) {
    if (inv.statut === STATUT_FACTURE.BROUILLON) continue;
    const st = invoiceState({ ...inv, soldee: !!str(inv.fm.soldee_le) });
    const c = perCase.get(inv.caseFolder) ?? { ht: 0, reste: 0 };
    c.ht = round2(c.ht + num(inv.fm.montant_ht)); // émises, annulées et avoirs (négatifs) : facturé net
    c.reste = round2(c.reste + st.reste_du);
    perCase.set(inv.caseFolder, c);
    if (same(inv.fm.regle, st.regle) && same(inv.fm.reste_du, st.reste_du) && str(inv.fm.etat_paiement) === st.etat_paiement) continue;
    await app.fileManager.processFrontMatter(inv.file, (f: Record<string, unknown>) => {
      f.regle = st.regle;
      f.reste_du = st.reste_du;
      if (st.etat_paiement) f.etat_paiement = st.etat_paiement;
      else delete f.etat_paiement;
    });
  }
  const s = plugin.settings;
  for (const caseFolder of new Set([...perCase.keys(), ...pass.paidByCase.keys()])) {
    const note = app.vault.getAbstractFileByPath(normalizePath(`${s.casesFolder}/${caseFolder}/_Dossier.md`));
    if (!(note instanceof TFile)) continue;
    const cache = app.metadataCache.getFileCache(note);
    if (!cache) continue;
    const fm = cache.frontmatter ?? {};
    const v = { facture_total_ht: perCase.get(caseFolder)?.ht ?? 0, regle_total: pass.paidByCase.get(caseFolder) ?? 0, reste_du: perCase.get(caseFolder)?.reste ?? 0 };
    if (same(fm.facture_total_ht, v.facture_total_ht) && same(fm.regle_total, v.regle_total) && same(fm.reste_du, v.reste_du)) continue;
    await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => Object.assign(f, v));
  }
}

// ---------------------------------------------------------------- facture émise : règlement, relance

/** Facture émise (statut émise) d'un chemin, sinon null. */
export function emittedInvoiceOf(plugin: AlexPlugin, path: string): TFile | null {
  const f = invoiceNoteOf(plugin, path);
  const fm = f ? plugin.app.metadataCache.getFileCache(f)?.frontmatter : null;
  return f && fm?.statut === STATUT_FACTURE.EMISE && fm.nature !== "avoir" ? f : null; // un avoir ne s'encaisse pas
}

/** Facture émise avec un reste dû, sinon null. */
export function unpaidInvoiceOf(plugin: AlexPlugin, path: string): TFile | null {
  const f = emittedInvoiceOf(plugin, path);
  const fm = f ? plugin.app.metadataCache.getFileCache(f)?.frontmatter : null;
  return f && fm && (typeof fm.reste_du === "number" ? fm.reste_du : num(fm.montant_ttc)) > 0.005 ? f : null;
}

/** « Nouveau règlement » : date, montant, mode, payeur, référence, répartition sur les factures du dossier qui restent dues. */
export class NewPaymentModal extends Modal {
  private date = todayISO();
  private montant = "";
  private mode = "virement";
  private payeur: string;
  private reference = "";
  private dues: { file: TFile; numero: string; date: string; reste: number }[];
  private amounts = new Map<string, string>();
  private touched = false;
  private listEl!: HTMLElement;
  private errorsEl!: HTMLElement;

  constructor(private plugin: AlexPlugin, private caseFolder: string, private invoice: TFile | null = null) {
    super(plugin.app);
    const { app } = plugin;
    const caseNote = app.vault.getAbstractFileByPath(normalizePath(`${plugin.settings.casesFolder}/${caseFolder}/_Dossier.md`));
    const cfm = ((caseNote instanceof TFile && app.metadataCache.getFileCache(caseNote)?.frontmatter) || {}) as Record<string, unknown>;
    this.payeur = caseClients(cfm)[0] ?? "";
    const pass = collectPayments(plugin);
    this.dues = [...pass.invoices.values()]
      .filter((i) => i.caseFolder === caseFolder && i.statut === STATUT_FACTURE.EMISE)
      .filter((i) => i.nature !== "avoir")
      .map((i) => ({ file: i.file, numero: i.numero, date: str(i.fm.date), reste: invoiceState({ ...i, soldee: !!str(i.fm.soldee_le) }).reste_du }))
      .filter((i) => i.reste > 0.005 || i.file === invoice)
      .sort((a, b) => (a.file === invoice ? -1 : b.file === invoice ? 1 : a.date.localeCompare(b.date) || a.numero.localeCompare(b.numero)));
    if (invoice) {
      const inv = this.dues.find((i) => i.file === invoice);
      const cl = ([] as unknown[]).concat(app.metadataCache.getFileCache(invoice)?.frontmatter?.clients ?? []).map(str)[0];
      if (cl) this.payeur = linkPath(cl);
      if (inv) {
        this.montant = String(inv.reste).replace(".", ",");
        this.amounts.set(invoice.path, this.montant);
      }
    }
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(`Nouveau règlement — ${this.caseFolder}`);
    new Setting(el).setName("Date *").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.date).onChange((v) => (this.date = v));
    });
    new Setting(el).setName("Montant (€) *").addText((t) => {
      t.setValue(this.montant).onChange((v) => {
        this.montant = v;
        if (!this.touched) this.autoAllocate();
      });
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(el).setName("Mode").addDropdown((d) => {
      for (const m of MODES_REGLEMENT) d.addOption(m, m);
      d.setValue(this.mode).onChange((v) => (this.mode = v));
    });
    new Setting(el).setName("Payeur").setDesc("Fiche de 40 Personnes ou texte.").addText((t) => t.setValue(this.payeur).onChange((v) => (this.payeur = v.trim())));
    new Setting(el).setName("Référence").setDesc("N° de chèque, libellé du virement, n° CARPA.").addText((t) => t.onChange((v) => (this.reference = v.trim())));
    el.createEl("h4", { text: "Imputation sur les factures" });
    this.listEl = el.createDiv();
    this.renderList();
    this.errorsEl = el.createDiv({ cls: "lcm-errors" });
    new Setting(el).addButton((b) => b.setButtonText("Enregistrer le règlement").setCta().onClick(() => void this.submit()));
  }

  private autoAllocate(): void {
    const total = parseAmount(this.montant) ?? 0;
    const alloc = allocate(total, this.dues.map((i) => ({ key: i.file.path, reste: i.reste })));
    this.amounts = new Map([...alloc].map(([k, v]) => [k, String(v).replace(".", ",")]));
    this.renderList();
  }

  private renderList(): void {
    this.listEl.empty();
    if (!this.dues.length) return void this.listEl.createDiv({ cls: "setting-item-description", text: "Aucune facture émise ne reste due dans ce dossier : le règlement sera enregistré sans imputation (provision, trop-perçu…) et signalé « non imputé »." });
    for (const i of this.dues)
      new Setting(this.listEl)
        .setName(`Facture n° ${i.numero || "?"} du ${i.date ? frDate(i.date) : "?"}`)
        .setDesc(`Reste dû : ${frMoney(i.reste)}`)
        .addText((t) =>
          t.setPlaceholder("0").setValue(this.amounts.get(i.file.path) ?? "").onChange((v) => {
            this.touched = true;
            this.amounts.set(i.file.path, v);
          })
        );
  }

  private async submit(): Promise<void> {
    const { app } = this.plugin;
    this.errorsEl.empty();
    const err = (m: string) => void this.errorsEl.createDiv({ text: `⚠ ${m}` });
    const montant = parseAmount(this.montant);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.date)) return err("Date invalide.");
    if (montant === null || montant <= 0) return err("Montant invalide.");
    const imputations: string[] = [];
    let sum = 0;
    for (const i of this.dues) {
      const raw = (this.amounts.get(i.file.path) ?? "").trim();
      if (!raw) continue;
      const a = parseAmount(raw);
      if (a === null || a < 0) return err(`Montant imputé illisible sur la facture n° ${i.numero}.`);
      if (a === 0) continue;
      imputations.push(imputationLine(i.file.path, i.numero, a));
      sum = round2(sum + a);
    }
    if (sum > montant + 0.005) return err(`Imputations (${frMoney(sum)}) supérieures au montant (${frMoney(montant)}).`);
    const dir = normalizePath(`${this.plugin.settings.casesFolder}/${this.caseFolder}/${FACTURATION_DIR}/${REGLEMENTS_DIR}`);
    await ensureFolder(app, dir);
    const base = paymentFileName(this.date, this.mode, montant);
    let path = `${dir}/${base}.md`;
    for (let i = 2; app.vault.getAbstractFileByPath(path); i++) path = `${dir}/${base} (${i}).md`;
    const fm = renderFrontmatter("reglement", {
      dossier: caseLink(this.caseFolder).replace(/^"|"$/g, ""),
      date: this.date,
      montant: round2(montant),
      mode: this.mode,
      payeur: this.payeur ? (app.metadataCache.getFirstLinkpathDest(linkPath(asLink(this.payeur)), path) ? asLink(linkPath(asLink(this.payeur))) : this.payeur) : "",
      reference: this.reference,
      imputations,
    });
    await app.vault.create(path, `${fm}\n\n## Notes\n\n`);
    await this.plugin.log("info", "facturation", `règlement enregistré : ${path} (${imputations.length} imputation(s))`);
    new Notice(`Règlement de ${frMoney(montant)} enregistré${sum < montant - 0.005 ? ` — ${frMoney(montant - sum)} non imputé(s)` : ""}.`, 6000);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/**
 * « Relancer le client » : courriel sortant (Correspondance/ du dossier) aux clients de la facture, message du réglage
 * message de relance (propriété message_relance du modèle de facture), PDF de la facture joint (copie) ; `derniere_relance` et `relances` mis à jour sur la facture.
 * Format de la note : celui de NewMailModal (mail.ts), GARDER ALIGNÉ. Le courriel est envoyé par l'utilisateur.
 */
export async function remindInvoice(plugin: AlexPlugin, invoice: TFile): Promise<void> {
  const { app } = plugin;
  const s = plugin.settings;
  const fm = (app.metadataCache.getFileCache(invoice)?.frontmatter ?? {}) as Record<string, unknown>;
  const caseFolder = caseOfPath(invoice.path, s);
  if (!caseFolder || fm.statut !== STATUT_FACTURE.EMISE) return void new Notice("Seule une facture émise peut faire l'objet d'une relance.");
  const numero = str(fm.numero_facture);
  const ttc = num(fm.montant_ttc);
  const reste = typeof fm.reste_du === "number" ? fm.reste_du : ttc;
  if (reste <= 0.005) return void new Notice(`La facture n° ${numero} est réglée : pas de relance.`);
  const to = ([] as unknown[]).concat(fm.clients ?? []).map(str).filter(Boolean).map((c) => asLink(linkPath(c.startsWith("[[") ? c : asLink(c))));
  if (!to.length) return void new Notice("La facture n'a pas de client (`clients`) : relance impossible.");
  const objet = `${caseFolder.replace(/^\S+\s+/, "")} - Relance facture n° ${numero}`;
  const message = reminderText(invoiceTexts(app, s.invoiceModel).relance, { numero, date: str(fm.date), ttc, echeance: str(fm.date_echeance), reste });
  const firstName = linkPath(to[0]);
  const person = app.metadataCache.getFirstLinkpathDest(firstName, invoice.path);
  const email = person ? str(app.metadataCache.getFileCache(person)?.frontmatter?.email) : "";
  const yamlList = (l: string[]) => (l.length ? "\n" + l.map((x) => `  - ${q(x)}`).join("\n") : " []");
  const content = [
    "---",
    "type: correspondance",
    `dossier: ${caseLinkFull(caseFolder)}`,
    "support: email",
    "sens: sortant",
    "envoye: false",
    "date_reception:",
    "date_envoi:",
    "de: nous",
    `a:${yamlList(to)}`,
    "cc: []",
    `objet: ${q(objet)}`,
    "pieces_jointes: []",
    "---",
    "",
    `# Courriel à ${firstName}`,
    "",
    "## Objet",
    objet,
    "",
    "## Message",
    "",
    "Madame, Monsieur,",
    "",
    message,
    "",
    "Je vous prie d'agréer l'expression de mes salutations distinguées.",
    "",
  ].join("\n");
  const corr = normalizePath(`${s.casesFolder}/${caseFolder}/${CORRESPONDANCE_DIR}`);
  const wanted = mailFolderName(todayISO(), email || firstName, objet, true);
  let dir = normalizePath(`${corr}/${wanted}`);
  for (let i = 2; app.vault.getAbstractFileByPath(dir); i++) dir = normalizePath(`${corr}/${wanted} (${i})`);
  await ensureFolder(app, dir);
  const note = await app.vault.create(`${dir}/${CORRESPONDANCE_FOLDER_NOTE}`, content);
  const pdf = app.metadataCache.getFirstLinkpathDest(linkPath(str(fm.pdf)), invoice.path);
  if (pdf) {
    const copy = await app.vault.copy(pdf, freeFileName(dir, pdf.name, (p) => !!app.vault.getAbstractFileByPath(p)));
    await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => (f.pieces_jointes = attachmentLinks([copy])));
  }
  // relance comptée à la préparation du courriel (relances, derniere_relance : hors empreinte)
  await app.fileManager.processFrontMatter(invoice, (f: Record<string, unknown>) => {
    f.derniere_relance = todayISO();
    f.relances = (typeof f.relances === "number" ? f.relances : 0) + 1;
  });
  await plugin.log("info", "facturation", `relance de la facture ${numero} préparée : ${dir}`);
  await app.workspace.getLeaf(false).openFile(note);
  new Notice(`Relance de la facture n° ${numero} préparée${pdf ? " (facture jointe)" : " — PDF de la facture introuvable, non joint"}. Relis le message, puis envoie-le.`, 8000);
}

/**
 * « Solder sans règlement » : créance abandonnée (client insolvable, geste commercial sans avoir…). Pose `soldee_le`
 * (aujourd'hui) et `motif_solde` sur la facture émise : reste dû 0, état « soldée » (hors empreinte). Aucun
 * encaissement n'est inventé : le livre des recettes n'en tient pas compte. Pour réduire le montant facturé, émettre
 * plutôt un avoir.
 */
export class SettleModal extends Modal {
  private motif = "";
  constructor(private plugin: AlexPlugin, private invoice: TFile) {
    super(plugin.app);
  }
  onOpen(): void {
    const fm = this.plugin.app.metadataCache.getFileCache(this.invoice)?.frontmatter ?? {};
    this.titleEl.setText(`Solder sans règlement la facture n° ${str(fm.numero_facture)}`);
    this.contentEl.createEl("p", { text: `Reste dû : ${frMoney(num(fm.reste_du))}. La facture passera à l'état « soldée » (créance abandonnée) ; aucun encaissement n'est enregistré. Pour réduire ce qui a été facturé, émets plutôt un avoir.` });
    new Setting(this.contentEl).setName("Motif").addText((t) => {
      t.setPlaceholder("ex. client insolvable").onChange((v) => (this.motif = v.trim()));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(this.contentEl)
      .addButton((b) =>
        b
          .setButtonText("Solder")
          .setWarning()
          .onClick(async () => {
            await this.plugin.app.fileManager.processFrontMatter(this.invoice, (f: Record<string, unknown>) => {
              f.soldee_le = todayISO();
              f.motif_solde = this.motif;
            });
            await this.plugin.log("info", "facturation", `facture ${str(fm.numero_facture)} soldée sans règlement (${this.motif || "sans motif"})`);
            this.close();
          })
      )
      .addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()));
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

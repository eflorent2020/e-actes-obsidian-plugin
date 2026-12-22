import { Modal, Notice, Setting, TFile, normalizePath } from "obsidian";
import type EActesPlugin from "./main";
import { caseOfPath, ensureFolder, inFolder } from "./agenda";
import { todayISO } from "./dates";
import { parseAmount, round2 } from "./facturation";
import { linkPath } from "./facturation-emission";

/** Exports CSV pour le comptable (racine du coffre). */
const EXPORTS_DIR = "Facturation/Exports";
import { parseImputation } from "./facturation-reglements";
import { FACTURE_NOTE } from "./schema";
import { STATUT_FACTURE } from "./vocabulaire";

/**
 * Facturation, étape 5 (TODO) : exports CSV pour le comptable (comptabilité recettes-dépenses, BNC), dans
 * Facturation/Exports/ (racine du coffre), jamais écrasés :
 *  - livre des recettes : un ENCAISSEMENT par ligne (note `reglement`), dans l'ordre des dates, ventilé d'après les
 *    factures réglées (part HT, TVA, débours au prorata de chaque imputation : la TVA des prestations de services est
 *    due à l'encaissement) ; un montant non imputé reste en colonne « Non ventilé » ;
 *  - journal des factures : factures émises, annulées et avoirs de la période (n°, date, montants, état).
 * Dossiers ouverts ET archivés (70 Archives : lecture seule) : un dossier clos garde ses recettes de l'année.
 * CSV pour Excel en français : séparateur « ; », virgule décimale, UTF-8 avec BOM.
 */

// ---------------------------------------------------------------- fonctions pures (testées)

/** Cellule CSV (« ; ») : nombre à virgule décimale, texte entre guillemets si besoin. */
export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return round2(v).toFixed(2).replace(".", ",");
  return /[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Fichier CSV complet (BOM, CRLF). */
export const toCsv = (rows: (string | number | null)[][]): string => "\ufeff" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";

export interface InvoiceAmounts {
  numero: string;
  ht: number;
  tva: number;
  debours: number;
  ttc: number;
}

export interface Receipt {
  date: string;
  dossier: string;
  payeur: string;
  mode: string;
  reference: string;
  montant: number;
  /** Imputations résolues : facture (ou null si introuvable) et montant. */
  imputations: { invoice: InvoiceAmounts | null; label: string; amount: number }[];
}

export const RECEIPTS_HEADER = ["Date", "Dossier", "Payeur", "Mode", "Référence", "Factures", "Montant encaissé", "dont honoraires HT", "dont TVA", "dont débours", "Non ventilé"];

/** Livre des recettes : encaissements de la période [from, to], ventilés au prorata des factures réglées. */
export function receiptRows(receipts: Receipt[], from: string, to: string): (string | number)[][] {
  const rows: (string | number)[][] = [RECEIPTS_HEADER];
  const tot = { m: 0, ht: 0, tva: 0, deb: 0, nv: 0 };
  for (const r of receipts.filter((x) => x.date >= from && x.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.dossier.localeCompare(b.dossier))) {
    let ht = 0;
    let tva = 0;
    let deb = 0;
    let ventile = 0;
    for (const i of r.imputations) {
      if (!i.invoice || !i.invoice.ttc) continue;
      const k = i.amount / i.invoice.ttc;
      ht += i.invoice.ht * k;
      tva += i.invoice.tva * k;
      deb += i.invoice.debours * k;
      ventile += i.amount;
    }
    const nv = round2(r.montant - ventile);
    rows.push([r.date, r.dossier, r.payeur, r.mode, r.reference, r.imputations.map((i) => i.label).join(", "), round2(r.montant), round2(ht), round2(tva), round2(deb), nv]);
    tot.m += r.montant;
    tot.ht += ht;
    tot.tva += tva;
    tot.deb += deb;
    tot.nv += nv;
  }
  rows.push(["Total", "", "", "", "", "", round2(tot.m), round2(tot.ht), round2(tot.tva), round2(tot.deb), round2(tot.nv)]);
  return rows;
}

export interface JournalInvoice extends InvoiceAmounts {
  date: string;
  nature: string;
  statut: string;
  dossier: string;
  clients: string;
  tauxTva: number | null;
  avoirDe: string;
  echeance: string;
  regle: number | null;
  resteDu: number | null;
  etat: string;
}

export const JOURNAL_HEADER = ["N°", "Date", "Nature", "Statut", "Dossier", "Clients", "Taux TVA", "HT", "TVA", "Débours", "TTC", "Avoir de", "Échéance", "Réglé", "Reste dû", "État"];

/** Journal des factures (émises, annulées, avoirs) de la période, par numéro. */
export function journalRows(invoices: JournalInvoice[], from: string, to: string): (string | number | null)[][] {
  const rows: (string | number | null)[][] = [JOURNAL_HEADER];
  const tot = { ht: 0, tva: 0, deb: 0, ttc: 0 };
  for (const i of invoices.filter((x) => x.date >= from && x.date <= to).sort((a, b) => a.numero.localeCompare(b.numero))) {
    rows.push([i.numero, i.date, i.nature, i.statut, i.dossier, i.clients, i.tauxTva, i.ht, i.tva, i.debours, i.ttc, i.avoirDe, i.echeance, i.regle, i.resteDu, i.etat]);
    tot.ht += i.ht;
    tot.tva += i.tva;
    tot.deb += i.debours;
    tot.ttc += i.ttc;
  }
  rows.push(["Total", "", "", "", "", "", null, round2(tot.ht), round2(tot.tva), round2(tot.deb), round2(tot.ttc), "", "", null, null, ""]);
  return rows;
}

// ---------------------------------------------------------------- coffre

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: unknown): number => (typeof v === "number" ? v : (parseAmount(str(v)) ?? 0));
const numOrNull = (v: unknown): number | null => (typeof v === "number" ? v : parseAmount(str(v)));
const plain = (v: unknown): string => {
  const s = str(v);
  return s.startsWith("[[") ? (/\|([^\]]+)\]\]/.exec(s)?.[1] ?? linkPath(s).split("/").pop() ?? s) : s;
};

/** Notes des dossiers ouverts et archivés. */
function billingNotes(plugin: EActesPlugin): { file: TFile; fm: Record<string, unknown> }[] {
  const s = plugin.settings;
  return plugin.app.vault
    .getMarkdownFiles()
    .filter((f) => inFolder(f.path, s.casesFolder) || inFolder(f.path, s.archivesFolder))
    .map((file) => ({ file, fm: (plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown> }))
    .filter((x) => x.fm.type === "facture" || x.fm.type === "reglement");
}

const caseNumber = (plugin: EActesPlugin, f: TFile): string => {
  const c = caseOfPath(f.path, plugin.settings) ?? f.path.split("/").slice(-5, -4)[0] ?? "";
  return c.split(" ")[0];
};

export function collectExport(plugin: EActesPlugin): { receipts: Receipt[]; invoices: JournalInvoice[] } {
  const { app } = plugin;
  const notes = billingNotes(plugin);
  const byPath = new Map<string, InvoiceAmounts>();
  const byNumber = new Map<string, InvoiceAmounts>();
  const invoices: JournalInvoice[] = [];
  for (const { file, fm } of notes) {
    if (fm.type !== "facture" || file.name !== FACTURE_NOTE) continue;
    const statut = str(fm.statut) || STATUT_FACTURE.BROUILLON;
    if (statut === STATUT_FACTURE.BROUILLON) continue;
    const a: InvoiceAmounts = { numero: str(fm.numero_facture), ht: num(fm.montant_ht), tva: num(fm.montant_tva), debours: num(fm.montant_debours), ttc: num(fm.montant_ttc) };
    byPath.set(file.path, a);
    if (a.numero) byNumber.set(a.numero, a);
    invoices.push({
      ...a,
      date: str(fm.date).slice(0, 10),
      nature: str(fm.nature) || "facture",
      statut,
      dossier: caseNumber(plugin, file),
      clients: ([] as unknown[]).concat(fm.clients ?? []).map(plain).filter(Boolean).join(", "),
      tauxTva: numOrNull(fm.taux_tva),
      avoirDe: plain(fm.avoir_de),
      echeance: str(fm.date_echeance).slice(0, 10),
      regle: numOrNull(fm.regle),
      resteDu: numOrNull(fm.reste_du),
      etat: str(fm.etat_paiement),
    });
  }
  const receipts: Receipt[] = [];
  for (const { file, fm } of notes) {
    if (fm.type !== "reglement") continue;
    const montant = num(fm.montant);
    const lines = ([] as unknown[]).concat(fm.imputations ?? []).map(str).filter(Boolean);
    receipts.push({
      date: str(fm.date).slice(0, 10),
      dossier: caseNumber(plugin, file),
      payeur: plain(fm.payeur),
      mode: str(fm.mode),
      reference: str(fm.reference),
      montant,
      imputations: lines.map((l) => {
        const imp = parseImputation(l);
        const dest = app.metadataCache.getFirstLinkpathDest(imp.target, file.path);
        const invoice = (dest && byPath.get(dest.path)) || byNumber.get(imp.target) || null;
        const amount = imp.amount === null && lines.length === 1 ? montant : Number.isNaN(imp.amount) ? 0 : (imp.amount ?? 0);
        return { invoice, label: invoice?.numero || imp.target.split("/").slice(-2, -1)[0] || imp.target, amount };
      }),
    });
  }
  return { receipts, invoices };
}

async function writeExport(plugin: EActesPlugin, name: string, content: string): Promise<string> {
  const dir = normalizePath(EXPORTS_DIR);
  await ensureFolder(plugin.app, dir);
  let path = `${dir}/${name}.csv`;
  for (let i = 2; plugin.app.vault.getAbstractFileByPath(path); i++) path = `${dir}/${name} (${i}).csv`;
  await plugin.app.vault.create(path, content);
  return path;
}

/** « Exporter le livre des recettes » : période, puis les deux CSV. */
export class ExportModal extends Modal {
  private from = `${todayISO().slice(0, 4)}-01-01`;
  private to = todayISO();

  constructor(private plugin: EActesPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText("Exporter le livre des recettes et le journal des factures");
    el.createEl("p", { text: "Deux fichiers CSV (Excel) dans Facturation/Exports : encaissements de la période ventilés HT / TVA / débours, et factures émises de la période. Dossiers ouverts et archivés." });
    new Setting(el).setName("Du").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.from).onChange((v) => (this.from = v));
    });
    new Setting(el).setName("Au").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.to).onChange((v) => (this.to = v));
    });
    new Setting(el).addButton((b) => b.setButtonText("Exporter").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.from) || !/^\d{4}-\d{2}-\d{2}$/.test(this.to) || this.from > this.to) return void new Notice("Période invalide.");
    const data = collectExport(this.plugin);
    const period = `${this.from} au ${this.to}`;
    const receipts = receiptRows(data.receipts, this.from, this.to);
    const journal = journalRows(data.invoices, this.from, this.to);
    const a = await writeExport(this.plugin, `Livre des recettes ${period}`, toCsv(receipts));
    const b = await writeExport(this.plugin, `Journal des factures ${period}`, toCsv(journal));
    await this.plugin.log("info", "facturation", `exports : ${a} (${receipts.length - 2} encaissement(s)), ${b} (${journal.length - 2} facture(s))`);
    new Notice(`Exporté dans ${EXPORTS_DIR} : ${receipts.length - 2} encaissement(s), ${journal.length - 2} facture(s).`, 8000);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

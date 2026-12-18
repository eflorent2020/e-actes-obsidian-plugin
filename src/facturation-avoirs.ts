import { Modal, Notice, Setting, TFile, normalizePath } from "obsidian";
import type EActesPlugin from "./main";
import { caseLink, caseOfPath, ensureFolder } from "./agenda";
import { INVOICE_BODY, draftFolderName, invoiceTotals, parseAmount, round2 } from "./facturation";
import { draftInvoiceOf, frDate, frMoney, invoiceNoteOf, linkPath } from "./facturation-emission";
import { FACTURATION_DIR, FACTURES_DIR, FACTURE_NOTE, renderFrontmatter } from "./schema";
import { STATUT_FACTURE } from "./vocabulaire";

/**
 * Facturation, étape 4 (TODO) : avoirs et provisions.
 *  - « Annuler par un avoir … » (facture émise, hors avoir) : brouillon `nature: avoir`, `avoir_de` = la facture,
 *    mêmes clients et taux de TVA, lignes en moins : total (HT et débours de la facture, moins les avoirs déjà émis)
 *    ou partiel (montant HT + motif). Il s'émet comme une facture (même suite de numéros) ; à l'émission, s'il couvre
 *    tout ce qui reste de la facture, elle passe « annulée » (facturation-emission.ts) ; sinon son reste dû est réduit
 *    (facturation-reglements.ts).
 *  - « Déduire des provisions … » (brouillon de facture) : factures de provision émises du dossier, pas encore déduites
 *    ailleurs, au même taux de TVA ; une ligne en moins par provision (HT dans « ## Lignes », débours dans
 *    « ## Débours ») et `provisions_deduites` complété. Le total du brouillon devient le net à payer ; la facture
 *    imprimée mentionne les provisions déduites. (Écart au projet : déduction par lignes négatives plutôt qu'en pied,
 *    pour que HT, TVA et chiffre d'affaires restent justes.)
 */

// ---------------------------------------------------------------- fonctions pures (testées)

const num = (v: number): string => (Number.isInteger(round2(v)) ? String(round2(v)) : round2(v).toFixed(2).replace(".", ","));
const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

/** Lignes d'avoir : honoraires et débours en moins (montants positifs donnés, écrits négatifs). */
export function creditNoteRows(label: string, ht: number, debours: number): { lignes: string[]; debours: string[] } {
  return {
    lignes: ht ? [`| ${cell(label)} | 1 | forfait | ${num(-Math.abs(ht))} | ${num(-Math.abs(ht))} |`] : [],
    debours: debours ? [`| ${cell(`${label} (débours)`)} | ${num(-Math.abs(debours))} |`] : [],
  };
}

/** Lignes ajoutées sous le titre `## <heading>`, à la fin de son tableau (corps inchangé ailleurs). */
export function insertTableRows(body: string, heading: string, rows: string[]): string {
  if (!rows.length) return body;
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => l.trim().toLowerCase() === `## ${heading}`.toLowerCase());
  if (start < 0) return body;
  let last = -1;
  for (let i = start + 1; i < lines.length && !/^#{1,6}\s/.test(lines[i]); i++) if (lines[i].trim().startsWith("|")) last = i;
  if (last < 0) return body;
  lines.splice(last + 1, 0, ...rows);
  return lines.join(eol);
}

export interface ProvisionRef {
  numero: string;
  date: string;
  ht: number;
  debours: number;
}

/** Lignes de déduction des provisions (HT et débours en moins). */
export function provisionRows(provs: ProvisionRef[]): { lignes: string[]; debours: string[] } {
  const out = { lignes: [] as string[], debours: [] as string[] };
  for (const p of provs) {
    const r = creditNoteRows(`Provision facturée n° ${p.numero} du ${frDate(p.date)}, à déduire`, p.ht, p.debours);
    out.lignes.push(...r.lignes);
    out.debours.push(...r.debours);
  }
  return out;
}

// ---------------------------------------------------------------- coffre

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const n = (v: unknown): number => (typeof v === "number" ? v : (parseAmount(str(v)) ?? 0));

interface InvoiceRef {
  file: TFile;
  fm: Record<string, unknown>;
}

function caseInvoices(plugin: EActesPlugin, caseFolder: string): InvoiceRef[] {
  const prefix = normalizePath(`${plugin.settings.casesFolder}/${caseFolder}/${FACTURATION_DIR}/${FACTURES_DIR}`) + "/";
  return plugin.app.vault
    .getMarkdownFiles()
    .filter((f) => f.name === FACTURE_NOTE && f.path.startsWith(prefix))
    .map((file) => ({ file, fm: (plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown> }))
    .filter((x) => x.fm.type === "facture");
}

const pointsTo = (plugin: EActesPlugin, link: unknown, from: TFile, target: TFile): boolean =>
  !!str(link) && plugin.app.metadataCache.getFirstLinkpathDest(linkPath(str(link)), from.path)?.path === target.path;

/** Facture émise qui peut recevoir un avoir (pas un avoir, pas annulée), sinon null. */
export function creditableInvoiceOf(plugin: EActesPlugin, path: string): TFile | null {
  const f = invoiceNoteOf(plugin, path);
  const fm = f ? plugin.app.metadataCache.getFileCache(f)?.frontmatter : null;
  return f && fm && fm.statut === STATUT_FACTURE.EMISE && fm.nature !== "avoir" ? f : null;
}

/** Brouillon de facture (pas un avoir ni une provision) qui peut déduire des provisions, sinon null. */
export function provisionTargetOf(plugin: EActesPlugin, path: string): TFile | null {
  const f = draftInvoiceOf(plugin, path);
  return f && (plugin.app.metadataCache.getFileCache(f)?.frontmatter?.nature ?? "facture") === "facture" ? f : null;
}

async function createDraft(plugin: EActesPlugin, caseFolder: string, objet: string, fields: Record<string, unknown>, body: string): Promise<TFile> {
  const { app } = plugin;
  const root = normalizePath(`${plugin.settings.casesFolder}/${caseFolder}/${FACTURATION_DIR}/${FACTURES_DIR}`);
  await ensureFolder(app, root);
  const base = draftFolderName(objet);
  let dir = `${root}/${base}`;
  for (let i = 2; app.vault.getAbstractFileByPath(dir); i++) dir = `${root}/${base} (${i})`;
  await ensureFolder(app, dir);
  const taux = typeof fields.taux_tva === "number" ? fields.taux_tva : 20;
  const fm = renderFrontmatter("facture", { dossier: caseLink(caseFolder).replace(/^"|"$/g, ""), statut: STATUT_FACTURE.BROUILLON, objet, ...fields, ...invoiceTotals(body, taux) });
  return app.vault.create(`${dir}/${FACTURE_NOTE}`, `${fm}\n${body}`);
}

/** « Annuler par un avoir » : total ou partiel. */
export class CreditNoteModal extends Modal {
  private partial = false;
  private amount = "";
  private motif = "";
  private errorsEl!: HTMLElement;

  constructor(private plugin: EActesPlugin, private invoice: TFile) {
    super(plugin.app);
  }

  private get fm(): Record<string, unknown> {
    return (this.app.metadataCache.getFileCache(this.invoice)?.frontmatter ?? {}) as Record<string, unknown>;
  }

  /** HT, débours et TTC restant à annuler (facture moins les avoirs déjà émis ou en brouillon). */
  private remaining(): { ht: number; debours: number; ttc: number; drafts: number } {
    const caseFolder = caseOfPath(this.invoice.path, this.plugin.settings) ?? "";
    const avoirs = caseInvoices(this.plugin, caseFolder).filter((x) => x.fm.nature === "avoir" && x.fm.statut !== STATUT_FACTURE.ANNULEE && pointsTo(this.plugin, x.fm.avoir_de, x.file, this.invoice));
    const sum = (k: string) => avoirs.reduce((t, x) => t + Math.abs(n(x.fm[k])), 0);
    return {
      ht: round2(n(this.fm.montant_ht) - sum("montant_ht")),
      debours: round2(n(this.fm.montant_debours) - sum("montant_debours")),
      ttc: round2(n(this.fm.montant_ttc) - sum("montant_ttc")),
      drafts: avoirs.filter((x) => (x.fm.statut ?? STATUT_FACTURE.BROUILLON) === STATUT_FACTURE.BROUILLON).length,
    };
  }

  onOpen(): void {
    const el = this.contentEl;
    const numero = str(this.fm.numero_facture);
    const rest = this.remaining();
    this.titleEl.setText(`Avoir sur la facture n° ${numero}`);
    el.createEl("p", { text: `Facture du ${frDate(str(this.fm.date).slice(0, 10))} : ${frMoney(n(this.fm.montant_ttc))} TTC. Reste à annuler : ${frMoney(rest.ttc)} TTC (${frMoney(rest.ht)} HT${rest.debours ? `, débours ${frMoney(rest.debours)}` : ""}).` });
    if (rest.drafts) el.createEl("p", { cls: "mod-warning", text: `${rest.drafts} avoir(s) en brouillon existe(nt) déjà pour cette facture : compté(s) dans le reste à annuler.` });
    new Setting(el).setName("Avoir partiel").setDesc("Désactivé : annule tout ce qui reste de la facture (elle passera « annulée » à l'émission de l'avoir).").addToggle((t) =>
      t.setValue(this.partial).onChange((v) => {
        this.partial = v;
        amountSetting.settingEl.toggle(v);
      })
    );
    const amountSetting = new Setting(el).setName("Montant HT de l'avoir (€)").addText((t) => t.setPlaceholder("ex. 200").onChange((v) => (this.amount = v)));
    amountSetting.settingEl.toggle(false);
    new Setting(el).setName("Motif").addText((t) => t.setPlaceholder("ex. erreur de taux horaire").onChange((v) => (this.motif = v.trim())));
    this.errorsEl = el.createDiv({ cls: "lcm-errors" });
    new Setting(el).addButton((b) => b.setButtonText("Créer le brouillon d'avoir").setCta().onClick(() => void this.submit(rest)));
  }

  private async submit(rest: { ht: number; debours: number }): Promise<void> {
    this.errorsEl.empty();
    const fm = this.fm;
    const numero = str(fm.numero_facture);
    let ht = rest.ht;
    let debours = rest.debours;
    if (this.partial) {
      const a = parseAmount(this.amount);
      if (a === null || a <= 0) return void this.errorsEl.createDiv({ text: "⚠ Montant HT invalide." });
      if (a > rest.ht + 0.005) return void this.errorsEl.createDiv({ text: `⚠ Montant supérieur au HT restant (${frMoney(rest.ht)}).` });
      ht = a;
      debours = 0;
    }
    if (ht <= 0 && debours <= 0) return void this.errorsEl.createDiv({ text: "⚠ Plus rien à annuler sur cette facture." });
    const label = `${this.partial ? "Avoir partiel" : "Annulation"} de la facture n° ${numero} du ${frDate(str(fm.date).slice(0, 10))}${this.motif ? ` : ${this.motif}` : ""}`;
    const rows = creditNoteRows(label, ht, debours);
    const body = insertTableRows(insertTableRows(INVOICE_BODY, "Lignes", rows.lignes), "Débours", rows.debours);
    const caseFolder = caseOfPath(this.invoice.path, this.plugin.settings);
    if (!caseFolder) return;
    const note = await createDraft(
      this.plugin,
      caseFolder,
      `Avoir sur facture n° ${numero}`,
      { nature: "avoir", avoir_de: `[[${this.invoice.path.replace(/\.md$/, "")}|${numero}]]`, clients: ([] as unknown[]).concat(fm.clients ?? []), taux_tva: typeof fm.taux_tva === "number" ? fm.taux_tva : 20 },
      body
    );
    this.close();
    new Notice("Brouillon d'avoir créé : vérifie-le, puis « Émettre la facture » (il prend le numéro suivant de la suite).", 8000);
    await this.app.workspace.getLeaf(false).openFile(note);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** « Déduire des provisions » : provisions émises du dossier à déduire du brouillon. */
export class ProvisionModal extends Modal {
  private chosen = new Set<string>();

  constructor(private plugin: EActesPlugin, private draft: TFile) {
    super(plugin.app);
  }

  onOpen(): void {
    const { app } = this;
    const el = this.contentEl;
    this.titleEl.setText("Déduire des provisions");
    const caseFolder = caseOfPath(this.draft.path, this.plugin.settings) ?? "";
    const all = caseInvoices(this.plugin, caseFolder);
    const dfm = (app.metadataCache.getFileCache(this.draft)?.frontmatter ?? {}) as Record<string, unknown>;
    const taux = typeof dfm.taux_tva === "number" ? dfm.taux_tva : 20;
    const used = (prov: TFile) =>
      all.some((x) => x.fm.statut !== STATUT_FACTURE.ANNULEE && ([] as unknown[]).concat(x.fm.provisions_deduites ?? []).some((l) => pointsTo(this.plugin, l, x.file, prov)));
    const provs = all.filter((x) => x.fm.nature === "provision" && x.fm.statut === STATUT_FACTURE.EMISE);
    if (!provs.length) return void el.createEl("p", { text: "Aucune facture de provision émise dans ce dossier." });
    for (const p of provs) {
      const label = `Provision n° ${str(p.fm.numero_facture)} du ${frDate(str(p.fm.date).slice(0, 10))} — ${frMoney(n(p.fm.montant_ttc))} TTC`;
      const s = new Setting(el).setName(label);
      if (used(p.file)) s.setDesc("Déjà déduite dans une facture.");
      else if ((typeof p.fm.taux_tva === "number" ? p.fm.taux_tva : 20) !== taux) s.setDesc(`Taux de TVA différent (${p.fm.taux_tva} % / ${taux} %) : à déduire à la main.`);
      else s.addToggle((t) => t.onChange((v) => (v ? this.chosen.add(p.file.path) : this.chosen.delete(p.file.path))));
    }
    new Setting(el).addButton((b) =>
      b
        .setButtonText("Déduire")
        .setCta()
        .onClick(() => void this.submit(provs))
    );
  }

  private async submit(provs: InvoiceRef[]): Promise<void> {
    const picked = provs.filter((p) => this.chosen.has(p.file.path));
    if (!picked.length) return void new Notice("Coche au moins une provision.");
    const refs = picked.map((p) => ({ numero: str(p.fm.numero_facture), date: str(p.fm.date).slice(0, 10), ht: n(p.fm.montant_ht), debours: n(p.fm.montant_debours) }));
    const rows = provisionRows(refs);
    await this.app.vault.process(this.draft, (c) => insertTableRows(insertTableRows(c, "Lignes", rows.lignes), "Débours", rows.debours));
    await this.app.fileManager.processFrontMatter(this.draft, (f: Record<string, unknown>) => {
      const prev = ([] as unknown[]).concat(f.provisions_deduites ?? []).map(str).filter(Boolean);
      f.provisions_deduites = [...prev, ...picked.map((p) => `[[${p.file.path.replace(/\.md$/, "")}|${str(p.fm.numero_facture)}]]`)];
    });
    new Notice(`${picked.length} provision(s) déduite(s) : le total du brouillon est le net à payer.`, 6000);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

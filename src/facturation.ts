import { Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type EActesPlugin from "./main";
import { caseLink, ensureFolder, listCases, sanitizeFileName } from "./agenda";
import { todayISO } from "./dates";
import { FACTURATION_DIR, FACTURES_DIR, FACTURE_NOTE, NATURES_FACTURE, TEMPS_NOTE, asLink, renderFrontmatter } from "./schema";
import { STATUT_FACTURE } from "./vocabulaire";

/**
 * Facturation d'un dossier (étape 1 du projet, TODO) :
 *  - facture = UN DOSSIER Facturation/Factures/<facture>/ avec sa note _Facture.md (type facture). Créée en BROUILLON
 *    (« Brouillon <objet> », sans numéro) par le clic droit sur Facturation/ (actions/case-menu.ts). Le corps porte les
 *    tableaux « ## Lignes » (désignation | quantité | unité | PU HT | total HT) et « ## Débours » (désignation | montant) ;
 *    tant que la facture est un brouillon, montant_ht / montant_tva / montant_debours / montant_ttc sont recalculés à
 *    chaque synchronisation (syncFacturation). Émission, numérotation et PDF : étape 2.
 *  - temps passé = UNE note Facturation/Temps passés.md (type temps), tableau « ## Temps passé »
 *    (date | avocat | durée (h) | diligence | facturable | facture), lignes ajoutées par « Saisir du temps passé » ;
 *    non_facture_h / non_facture_ht recalculés (heures facturables sans facture × taux_horaire du dossier).
 * Les anciennes notes `type: facturation` (REDACTES, « Nouvelle facture » d'avant) restent en l'état.
 */

// ---------------------------------------------------------------- fonctions pures (testées)

/** Montant ou quantité écrit à la française ou non : « 1 200,50 € », « 1200.5 », « 2 h » ; null si vide ou illisible. */
export function parseAmount(s: string | undefined): number | null {
  const t = (s ?? "").replace(/[\s\u00a0\u202f€]|h$/gi, "").replace(/(EUR|HT|TTC)$/i, "");
  if (!t) return null;
  const n = Number(/,\d{1,}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, ""));
  return isFinite(n) ? n : null;
}

/** Arrondi au centime. */
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Cellules des lignes du tableau Markdown placé sous le titre `## <heading>` (en-tête et séparateur exclus). */
export function tableRows(body: string, heading: string): string[][] {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => l.trim().toLowerCase() === `## ${heading}`.toLowerCase());
  if (start < 0) return [];
  const rows: string[][] = [];
  let seenHeader = false;
  for (const l of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(l)) break;
    if (!l.trim().startsWith("|")) continue;
    const cells = l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
    if (!seenHeader) {
      seenHeader = true; // première ligne du tableau : en-tête
      continue;
    }
    if (cells.every((c) => /^:?-+:?$/.test(c) || c === "")) continue; // séparateur ou ligne vide
    rows.push(cells);
  }
  return rows;
}

export interface InvoiceTotals {
  montant_ht: number;
  montant_tva: number;
  montant_debours: number;
  montant_ttc: number;
}

/**
 * Totaux d'une facture d'après son corps : une ligne vaut quantité × PU HT, à défaut sa colonne « total HT » ;
 * débours (non soumis à TVA) ajoutés au TTC. `tauxTva` en % (20 par défaut).
 */
export function invoiceTotals(body: string, tauxTva: number | null | undefined): InvoiceTotals {
  let ht = 0;
  for (const [, qte, , pu, total] of tableRows(body, "Lignes")) {
    const q = parseAmount(qte);
    const u = parseAmount(pu);
    ht += q !== null && u !== null ? q * u : (parseAmount(total) ?? 0);
  }
  const debours = tableRows(body, "Débours").reduce((t, [, m]) => t + (parseAmount(m) ?? 0), 0);
  const taux = typeof tauxTva === "number" && isFinite(tauxTva) ? tauxTva : 20;
  const montant_ht = round2(ht);
  const montant_tva = round2((montant_ht * taux) / 100);
  const montant_debours = round2(debours);
  return { montant_ht, montant_tva, montant_debours, montant_ttc: round2(montant_ht + montant_tva + montant_debours) };
}

/** Corps d'une facture neuve : lignes et débours (tableaux vides), notes internes. */
export const INVOICE_BODY = [
  "",
  "## Lignes",
  "",
  "| Désignation | Quantité | Unité | PU HT | Total HT |",
  "| --- | --- | --- | --- | --- |",
  "",
  "## Débours",
  "",
  "| Désignation | Montant |",
  "| --- | --- |",
  "",
  "## Notes",
  "",
  "",
].join("\n");

/** Nom du dossier d'un brouillon : « Brouillon <objet> » (sans numéro ; renommé à l'émission). */
export function draftFolderName(objet: string): string {
  const o = sanitizeFileName(objet).slice(0, 60).trim();
  return `Brouillon ${o || "facture"}`;
}

export interface TimeRow {
  date: string;
  avocat: string;
  duree: number;
  diligence: string;
  facturable: boolean;
  facture: string;
}

/** Lignes du tableau « ## Temps passé » de la note Temps passés.md. Facturable : « oui » (défaut), « non ». */
export function timeRows(body: string): TimeRow[] {
  return tableRows(body, "Temps passé").map(timeRowOf);
}

/** Ligne de temps passé d'après les cellules du tableau. */
export function timeRowOf([date = "", avocat = "", duree = "", diligence = "", facturable = "", facture = ""]: string[]): TimeRow {
  return { date, avocat, duree: parseAmount(duree) ?? 0, diligence, facturable: !/^(non|n|no|false|0)$/i.test(facturable), facture };
}

/** Heures facturables pas encore facturées (colonne « facture » vide). */
export function unbilledHours(body: string): number {
  return round2(timeRows(body).reduce((t, r) => t + (r.facturable && !r.facture.trim() ? r.duree : 0), 0));
}

const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

/** Ligne de tableau d'un temps passé (durée au dixième d'heure, virgule décimale). */
export function timeRowMarkdown(r: Omit<TimeRow, "facture">): string {
  const h = (Math.round(r.duree * 10) / 10).toString().replace(".", ",");
  return `| ${r.date} | ${cell(r.avocat)} | ${h} | ${cell(r.diligence)} | ${r.facturable ? "oui" : "non"} |  |`;
}

/** Corps de la note Temps passés.md. */
export const TEMPS_BODY = [
  "",
  "## Temps passé",
  "",
  "| Date | Avocat | Durée (h) | Diligence | Facturable | Facture |",
  "| --- | --- | --- | --- | --- | --- |",
  "",
].join("\n");

/** Ajoute une ligne à la fin du tableau « ## Temps passé » (le crée à la fin de la note s'il manque). */
export function appendTimeRow(content: string, row: string): string {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => l.trim().toLowerCase() === "## temps passé");
  if (start < 0) return `${content.replace(/\s*$/, "")}${eol}${TEMPS_BODY.replace(/\n$/, "")}${eol}${row}${eol}`.replace(/\n/g, eol);
  let end = start + 1;
  let last = -1;
  for (; end < lines.length && !/^#{1,6}\s/.test(lines[end]); end++) if (lines[end].trim().startsWith("|")) last = end;
  if (last < 0) {
    const tableHead = TEMPS_BODY.split("\n").slice(3, 5);
    lines.splice(start + 1, 0, "", ...tableHead, row);
  } else lines.splice(last + 1, 0, row);
  return lines.join(eol);
}

// ---------------------------------------------------------------- dossier

const facturationRoot = (plugin: EActesPlugin, caseFolder: string): string => normalizePath(`${plugin.settings.casesFolder}/${caseFolder}/${FACTURATION_DIR}`);

/** Propriétés du dossier (_Dossier.md) lues dans le cache. */
function caseFrontmatter(plugin: EActesPlugin, caseFolder: string): Record<string, unknown> {
  const f = plugin.app.vault.getAbstractFileByPath(normalizePath(`${plugin.settings.casesFolder}/${caseFolder}/_Dossier.md`));
  return (f instanceof TFile && plugin.app.metadataCache.getFileCache(f)?.frontmatter) || {};
}

/** Nom affichable d'un lien « [[x|y]] » / « [[x]] » : x. */
const linkTarget = (v: unknown): string => String(v ?? "").replace(/^\[\[|\]\]$/g, "").split("|")[0].trim();

/** Clients du dossier : client + clients_associes (noms des fiches). */
export function caseClients(fm: Record<string, unknown>): string[] {
  const all = [fm.client, ...(Array.isArray(fm.clients_associes) ? fm.clients_associes : [])].map(linkTarget).filter(Boolean);
  return [...new Set(all)];
}

/** Note Temps passés.md du dossier, créée si elle manque (dossier neuf : src/dossier.ts ; dossiers plus anciens : à la saisie). */
export async function ensureTimeNote(plugin: EActesPlugin, caseFolder: string): Promise<TFile> {
  const { app } = plugin;
  const root = facturationRoot(plugin, caseFolder);
  const path = normalizePath(`${root}/${TEMPS_NOTE}`);
  const f = app.vault.getAbstractFileByPath(path);
  if (f instanceof TFile) return f;
  await ensureFolder(app, root);
  const fm = renderFrontmatter("temps", { dossier: caseLink(caseFolder).replace(/^"|"$/g, "") });
  return app.vault.create(path, `${fm}\n${TEMPS_BODY}`);
}

// ---------------------------------------------------------------- synchronisation (propriétés calculées)

const sameNumber = (a: unknown, b: number): boolean => typeof a === "number" && Math.abs(a - b) < 0.005;

/**
 * Propriétés calculées de la facturation, réécrites seulement si elles changent : totaux des factures en brouillon
 * (une facture émise est figée), heures et montant non facturés de Temps passés.md.
 */
export async function syncFacturation(plugin: EActesPlugin): Promise<void> {
  const { app } = plugin;
  for (const c of listCases(app, plugin.settings)) {
    const root = facturationRoot(plugin, c.folder);
    const factures = app.vault.getAbstractFileByPath(`${root}/${FACTURES_DIR}`);
    if (factures instanceof TFolder) {
      for (const dir of factures.children) {
        const note = dir instanceof TFolder ? app.vault.getAbstractFileByPath(`${dir.path}/${FACTURE_NOTE}`) : null;
        if (!(note instanceof TFile)) continue;
        const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
        if (fm.type !== "facture" || (fm.statut ?? STATUT_FACTURE.BROUILLON) !== STATUT_FACTURE.BROUILLON) continue;
        const t = invoiceTotals(await app.vault.cachedRead(note), typeof fm.taux_tva === "number" ? fm.taux_tva : null);
        if ((Object.keys(t) as (keyof InvoiceTotals)[]).every((k) => sameNumber(fm[k], t[k]))) continue;
        await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => Object.assign(f, t));
      }
    }
    const temps = app.vault.getAbstractFileByPath(`${root}/${TEMPS_NOTE}`);
    if (temps instanceof TFile) {
      const fm = app.metadataCache.getFileCache(temps)?.frontmatter ?? {};
      if (fm.type !== "temps") continue;
      const h = unbilledHours(await app.vault.cachedRead(temps));
      const taux = caseFrontmatter(plugin, c.folder).taux_horaire;
      const ht = typeof taux === "number" ? round2(h * taux) : null;
      if (sameNumber(fm.non_facture_h, h) && (ht === null ? fm.non_facture_ht == null : sameNumber(fm.non_facture_ht, ht))) continue;
      await app.fileManager.processFrontMatter(temps, (f: Record<string, unknown>) => {
        f.non_facture_h = h;
        if (ht === null) delete f.non_facture_ht;
        else f.non_facture_ht = ht;
      });
    }
  }
}

// ---------------------------------------------------------------- fenêtres

/** « Nouvelle facture (brouillon) » : dossier Factures/Brouillon <objet>/ avec _Facture.md. */
export class NewInvoiceModal extends Modal {
  private nature = "facture";
  private objet = "";
  private taux = "20";
  private clients = new Set<string>();
  private errorsEl!: HTMLElement;

  constructor(private plugin: EActesPlugin, private caseFolder: string) {
    super(plugin.app);
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(`Nouvelle facture (brouillon) — ${this.caseFolder}`);
    new Setting(el).setName("Nature").addDropdown((d) => {
      for (const n of NATURES_FACTURE.filter((x) => x !== "avoir")) d.addOption(n, n); // avoir : depuis une facture émise (étape 4)
      d.setValue(this.nature).onChange((v) => (this.nature = v));
    });
    new Setting(el).setName("Objet *").addText((t) => {
      t.setPlaceholder("ex. Honoraires procédure de divorce").onChange((v) => (this.objet = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    const clients = caseClients(caseFrontmatter(this.plugin, this.caseFolder));
    clients.forEach((c) => this.clients.add(c));
    if (clients.length)
      for (const c of clients)
        new Setting(el).setName(c).setDesc("Destinataire").addToggle((t) => t.setValue(true).onChange((v) => (v ? this.clients.add(c) : this.clients.delete(c))));
    else el.createDiv({ cls: "setting-item-description", text: "Le dossier n'a pas de client : renseigne `clients` dans la note de la facture." });
    new Setting(el).setName("TVA (%)").setDesc("0 en cas de franchise ou d'exonération.").addText((t) => {
      t.inputEl.type = "number";
      t.setValue(this.taux).onChange((v) => (this.taux = v));
    });
    this.errorsEl = el.createDiv({ cls: "lcm-errors" });
    new Setting(el).addButton((b) => b.setButtonText("Créer le brouillon").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const { app } = this.plugin;
    this.errorsEl.empty();
    if (!this.objet.trim()) return void this.errorsEl.createDiv({ text: "⚠ Objet manquant." });
    const taux = parseAmount(this.taux);
    if (taux === null || taux < 0) return void this.errorsEl.createDiv({ text: "⚠ Taux de TVA invalide." });
    const root = normalizePath(`${facturationRoot(this.plugin, this.caseFolder)}/${FACTURES_DIR}`);
    await ensureFolder(app, root);
    const base = draftFolderName(this.objet);
    let dir = `${root}/${base}`;
    for (let i = 2; app.vault.getAbstractFileByPath(dir); i++) dir = `${root}/${base} (${i})`;
    await ensureFolder(app, dir);
    const fm = renderFrontmatter("facture", {
      dossier: caseLink(this.caseFolder).replace(/^"|"$/g, ""),
      statut: STATUT_FACTURE.BROUILLON,
      nature: this.nature,
      clients: [...this.clients].map(asLink),
      objet: this.objet.trim(),
      taux_tva: taux,
      ...invoiceTotals(INVOICE_BODY, taux),
    });
    const note = await app.vault.create(`${dir}/${FACTURE_NOTE}`, `${fm}\n${INVOICE_BODY}`);
    this.close();
    await app.workspace.getLeaf(false).openFile(note);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** « Saisir du temps passé » : une ligne ajoutée au tableau de Facturation/Temps passés.md. */
export class TimeEntryModal extends Modal {
  private date = todayISO();
  private avocat: string;
  private duree = "";
  private diligence = "";
  private facturable = true;
  private errorsEl!: HTMLElement;

  constructor(private plugin: EActesPlugin, private caseFolder: string) {
    super(plugin.app);
    this.avocat = linkTarget(caseFrontmatter(plugin, caseFolder).avocat_charge) || plugin.settings.avocatParDefaut.replace(/^\[\[|\]\]$/g, "");
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(`Temps passé — ${this.caseFolder}`);
    new Setting(el).setName("Date").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.date).onChange((v) => (this.date = v));
    });
    new Setting(el).setName("Avocat").addText((t) => t.setValue(this.avocat).onChange((v) => (this.avocat = v)));
    new Setting(el).setName("Durée (heures) *").setDesc("Au dixième d'heure : 0,5 = 30 min.").addText((t) => {
      t.setPlaceholder("ex. 1,5").onChange((v) => (this.duree = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(el).setName("Diligence *").addText((t) => t.setPlaceholder("ex. Rédaction des conclusions n°2").onChange((v) => (this.diligence = v)));
    new Setting(el).setName("Facturable").addToggle((t) => t.setValue(true).onChange((v) => (this.facturable = v)));
    this.errorsEl = el.createDiv({ cls: "lcm-errors" });
    new Setting(el).addButton((b) => b.setButtonText("Ajouter").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    this.errorsEl.empty();
    const duree = parseAmount(this.duree);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.date)) return void this.errorsEl.createDiv({ text: "⚠ Date invalide." });
    if (duree === null || duree <= 0) return void this.errorsEl.createDiv({ text: "⚠ Durée invalide." });
    if (!this.diligence.trim()) return void this.errorsEl.createDiv({ text: "⚠ Diligence manquante." });
    const note = await ensureTimeNote(this.plugin, this.caseFolder);
    const row = timeRowMarkdown({ date: this.date, avocat: this.avocat, duree, diligence: this.diligence, facturable: this.facturable });
    await this.plugin.app.vault.process(note, (c) => appendTimeRow(c, row));
    new Notice(`Temps passé ajouté : ${row.split("|")[3].trim()} h.`);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

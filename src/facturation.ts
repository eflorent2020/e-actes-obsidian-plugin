import { Modal, Setting, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseLink, createUniqueFile, sanitizeFileName } from "./agenda";
import { todayISO } from "./dates";
import { renderFrontmatter } from "./schema";

/**
 * Facture d'un dossier : note `type: facturation` dans Facturation/, nommée « AAAA-MM-JJ Facture [n°] - <objet> ».
 * Créée par le clic droit sur Facturation/ (actions/case-menu.ts). Propriétés : date, numero, objet, montant_ht.
 */

/** Nom de la note d'une facture. (fonction pure, testée) */
export function invoiceFileName(date: string, objet: string, numero = ""): string {
  return sanitizeFileName(`${date} Facture${numero.trim() ? ` ${numero.trim()}` : ""} - ${objet.trim()}`);
}

export class NewInvoiceModal extends Modal {
  private date = todayISO();
  private numero = "";
  private objet = "";
  private montant = "";
  private errorsEl!: HTMLElement;

  constructor(private plugin: FallkastenPlugin, private caseFolder: string) {
    super(plugin.app);
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(`Nouvelle facture — ${this.caseFolder}`);
    new Setting(el).setName("Date").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.date).onChange((v) => (this.date = v));
    });
    new Setting(el).setName("Objet *").addText((t) => {
      t.setPlaceholder("ex. Honoraires procédure de divorce").onChange((v) => (this.objet = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(el).setName("Numéro").setDesc("Facultatif.").addText((t) => t.setPlaceholder("ex. 2026-042").onChange((v) => (this.numero = v)));
    new Setting(el).setName("Montant HT").setDesc("Facultatif, en euros.").addText((t) => {
      t.inputEl.type = "number";
      t.onChange((v) => (this.montant = v));
    });
    this.errorsEl = el.createDiv({ cls: "lcm-errors" });
    new Setting(el).addButton((b) => b.setButtonText("Créer la facture").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const { app, settings: s } = this.plugin;
    this.errorsEl.empty();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.date)) return void this.errorsEl.createDiv({ text: "⚠ Date invalide." });
    if (!this.objet.trim()) return void this.errorsEl.createDiv({ text: "⚠ Objet manquant." });
    const montant = this.montant.trim() === "" ? undefined : Number(this.montant);
    if (montant !== undefined && !isFinite(montant)) return void this.errorsEl.createDiv({ text: "⚠ Montant invalide." });
    const fm = renderFrontmatter(
      "facturation",
      { dossier: caseLink(this.caseFolder).replace(/^"|"$/g, ""), date: this.date, numero: this.numero.trim(), objet: this.objet.trim(), montant_ht: montant },
      s.proprietesProposees
    );
    const name = invoiceFileName(this.date, this.objet, this.numero);
    const note = await createUniqueFile(app, normalizePath(`${s.casesFolder}/${this.caseFolder}/Facturation`), name, `${fm}\n\n# ${name.slice(11)}\n`);
    this.close();
    await app.workspace.getLeaf(false).openFile(note);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

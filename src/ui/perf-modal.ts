import { App, Modal, Notice, Setting } from "obsidian";
import { perfReport, resetPerf } from "../core/perf";

/** Fenêtre « Mesures de performance » : tableau des mesures (src/core/perf.ts), copie et remise à zéro. */
export class PerfModal extends Modal {
  constructor(app: App) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText("Mesures de performance");
    this.render();
  }

  private render(): void {
    const { contentEl } = this;
    contentEl.empty();
    const report = perfReport();
    console.log(`[e-actes perf]\n${report}`);
    contentEl.createEl("p", {
      text: "Utilise Obsidian normalement quelques minutes (saisie, ouverture de notes, explorateur), puis reviens ici. Les passes de synchronisation de plus de 100 ms sont détaillées dans la console (Ctrl+Maj+I).",
    });
    const pre = contentEl.createEl("pre", { text: report });
    pre.style.fontSize = "var(--font-ui-smaller)";
    pre.style.overflowX = "auto";
    pre.style.userSelect = "text";
    new Setting(contentEl)
      .addButton((b) =>
        b
          .setButtonText("Copier")
          .setCta()
          .onClick(async () => {
            await navigator.clipboard.writeText(report);
            new Notice("Mesures copiées dans le presse-papiers.");
          })
      )
      .addButton((b) => b.setButtonText("Actualiser").onClick(() => this.render()))
      .addButton((b) =>
        b.setButtonText("Remettre à zéro").onClick(() => {
          resetPerf();
          this.render();
        })
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

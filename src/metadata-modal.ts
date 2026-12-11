import { App, Modal, Notice, Setting, TFile } from "obsidian";
import { FileMetadata, readFileMetadata } from "./metadata";
import { formatDate } from "./dates";

/**
 * « Métadonnées du fichier… » (clic droit sur un fichier de « 00 A classer ») : affiche, sans rien écrire, les
 * métadonnées que la pièce recevrait si ce fichier en devenait une (mêmes noms de propriétés que _Piece.md).
 */

/** Lignes du dialogue : propriété de pièce → valeur lue (vide : « — »). (fonction pure, testée) */
export function metadataRows(m: FileMetadata): [string, string, string][] {
  const v = (x?: string) => x || "—";
  return [
    ["date_document", "Date du document (prise de vue, création)", v(m.date?.replace("T", " "))],
    ["localisation", "Coordonnées GPS", v(m.location)],
    ["outil_creation", "Appareil ou logiciel", v(m.tool)],
    ["date_modification", "Date de modification", v(m.modified)],
    ["piece_auteur", "Auteur", v(m.author)],
    ["empreinte", "Empreinte (intégrité)", v(m.hash)],
  ];
}

export class MetadataModal extends Modal {
  constructor(app: App, private file: TFile) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText(`Métadonnées : ${this.file.name}`);
    const el = this.contentEl;
    el.createDiv({ cls: "lcm-muted", text: "Lecture seule : rien n'est enregistré. Ces valeurs seront reprises dans la note de la pièce si ce fichier en devient une." });
    const body = el.createDiv({ text: "Lecture…" });
    void readFileMetadata(this.app, this.file).then((m) => {
      body.empty();
      new Setting(body).setName("Fichier").setDesc(`${(this.file.stat.size / 1024).toFixed(0)} Ko · modifié dans le coffre le ${formatDate(new Date(this.file.stat.mtime).toISOString().slice(0, 10))}`);
      for (const [key, label, value] of metadataRows(m)) {
        const s = new Setting(body).setName(label).setDesc(key);
        s.controlEl.createSpan({ cls: "lcm-meta-value", text: value });
        if (value !== "—")
          s.addExtraButton((b) =>
            b.setIcon("copy").setTooltip("Copier").onClick(() => {
              void navigator.clipboard.writeText(value);
              new Notice("Copié.");
            })
          );
      }
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

import { Modal, Setting, TFile, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseLink, createUniqueFile, sanitizeFileName } from "./agenda";
import { todayISO } from "./dates";
import { renderFrontmatter } from "./schema";

/** Compte rendu de rendez-vous (type note) dans Notes/ du dossier ; contenu défini ici (le code fait foi). */
export const MEETING_BODY = (title: string): string =>
  `\n# ${title}\n\n## Points abordés\n\n## Décisions\n\n## Actions à mener\n- [ ]\n`;

/** Variantes d'une note de dossier (type note, Notes/) : note simple (clic droit sur Notes/) ou compte rendu (commande). */
export const NOTE_KINDS = {
  note: { title: "Nouvelle note", objet: "", button: "Créer la note", body: (title: string) => `\n# ${title}\n` },
  "compte-rendu": { title: "Nouveau compte rendu", objet: "Rendez-vous client", button: "Créer le compte rendu", body: MEETING_BODY },
} as const;
export type NoteKind = keyof typeof NOTE_KINDS;

/** « Jean Dupont, Me Martin » → liens vers les fiches existantes, texte sinon. */
export function participantsList(text: string, exists: (name: string) => boolean): string[] {
  return text
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => (exists(x) ? `[[${x}]]` : x));
}

/** Création d'une note de dossier (Notes/AAAA-MM-JJ <Objet>.md, type note). */
export class NewCaseNoteModal extends Modal {
  private date = todayISO();
  private objet: string;
  private participants = "";
  private errorsEl!: HTMLElement;

  constructor(private plugin: FallkastenPlugin, private caseFolder: string, private kind: NoteKind = "note") {
    super(plugin.app);
    this.objet = NOTE_KINDS[kind].objet;
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(`${NOTE_KINDS[this.kind].title} — ${this.caseFolder}`);
    new Setting(el).setName("Date").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.date).onChange((v) => (this.date = v));
    });
    new Setting(el).setName("Objet").setDesc("Nom de la note : AAAA-MM-JJ <Objet>.").addText((t) => {
      t.setValue(this.objet).onChange((v) => (this.objet = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(el)
      .setName("Participants")
      .setDesc("Séparés par des virgules ; un nom qui correspond à une fiche devient un lien.")
      .addText((t) => t.setPlaceholder("Jean Dupont, Me Martin").onChange((v) => (this.participants = v)));
    this.errorsEl = el.createDiv({ cls: "lcm-calc" });
    new Setting(el).addButton((b) => b.setButtonText(NOTE_KINDS[this.kind].button).setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const { app, settings: s } = this.plugin;
    this.errorsEl.empty();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.date)) return void this.errorsEl.createDiv({ text: "⚠ Date invalide." });
    if (!this.objet.trim()) return void this.errorsEl.createDiv({ text: "⚠ Objet manquant." });
    const exists = (n: string) => app.metadataCache.getFirstLinkpathDest(n, "") instanceof TFile;
    const fm = renderFrontmatter(
      "note",
      { dossier: caseLink(this.caseFolder).replace(/^"|"$/g, ""), date: this.date, participants: participantsList(this.participants, exists) },
      s.proprietesProposees
    );
    const title = sanitizeFileName(`${this.date} ${this.objet.trim()}`);
    const note = await createUniqueFile(app, normalizePath(`${s.casesFolder}/${this.caseFolder}/Notes`), title, `${fm}\n${NOTE_KINDS[this.kind].body(title)}`);
    this.close();
    await app.workspace.getLeaf(false).openFile(note);
    this.plugin.scheduleSync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Compte rendu de rendez-vous (commande « Nouveau compte rendu de rendez-vous »). */
export class NewMeetingNoteModal extends NewCaseNoteModal {
  constructor(plugin: FallkastenPlugin, caseFolder: string) {
    super(plugin, caseFolder, "compte-rendu");
  }
}

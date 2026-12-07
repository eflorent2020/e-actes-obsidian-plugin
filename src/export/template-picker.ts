import { App, SuggestModal, TFile, TFolder, normalizePath } from "obsidian";

/**
 * Choix du modèle Word à chaque export : fichiers .docx / .dotx du dossier `presentationsFolder`
 * (`60 Documentation/Modèles/Présentations`), le dernier utilisé en tête (Entrée = le reprendre),
 * puis « Sans modèle (mise en page simple) » (modèle intégré, default-template.ts).
 */

export type TemplateChoice = { kind: "file"; file: TFile } | { kind: "builtin" };

export const BUILTIN_LABEL = "Sans modèle (mise en page simple)";

/** Modèles Word d'un dossier (sous-dossiers compris), sans les fichiers de verrouillage « ~$… » de Word. */
export function listTemplates(app: App, folder: string): TFile[] {
  const root = app.vault.getAbstractFileByPath(normalizePath(folder));
  const out: TFile[] = [];
  const walk = (f: TFolder) => {
    for (const c of f.children) {
      if (c instanceof TFolder) walk(c);
      else if (c instanceof TFile && /^(docx|dotx)$/i.test(c.extension) && !c.name.startsWith("~$")) out.push(c);
    }
  };
  if (root instanceof TFolder) walk(root);
  return out;
}

/** Ordre proposé : le dernier utilisé, les autres par nom, « Sans modèle » à la fin. (fonction pure, testée) */
export function orderTemplates<T extends { path: string; basename: string }>(files: T[], lastUsed: string): (T | null)[] {
  const sorted = files.slice().sort((a, b) => a.basename.localeCompare(b.basename));
  const i = sorted.findIndex((f) => f.path === lastUsed);
  if (i > 0) sorted.unshift(...sorted.splice(i, 1));
  return [...sorted, null];
}

export class TemplatePickerModal extends SuggestModal<TemplateChoice> {
  private choices: TemplateChoice[];

  constructor(app: App, files: TFile[], lastUsed: string, private folder: string, private onPick: (c: TemplateChoice) => void) {
    super(app);
    this.choices = orderTemplates(files, lastUsed).map((f) => (f ? { kind: "file", file: f } : { kind: "builtin" }));
    this.setPlaceholder("Modèle Word (papier à en-tête, pied de page)…");
    this.setInstructions([
      { command: "↑↓", purpose: "choisir" },
      { command: "↵", purpose: "exporter" },
      { command: "échap", purpose: "annuler" },
    ]);
  }

  getSuggestions(query: string): TemplateChoice[] {
    const q = query.toLowerCase().trim();
    return this.choices.filter((c) => !q || (c.kind === "file" ? c.file.basename : BUILTIN_LABEL).toLowerCase().includes(q));
  }

  renderSuggestion(c: TemplateChoice, el: HTMLElement): void {
    if (c.kind === "builtin") {
      el.createDiv({ text: BUILTIN_LABEL });
      el.createEl("small", { text: "A4, Times 12, sans en-tête du cabinet", cls: "lcm-muted" });
      return;
    }
    el.createDiv({ text: c.file.basename });
    const rel = c.file.path.slice(normalizePath(this.folder).length + 1);
    if (rel.includes("/")) el.createEl("small", { text: rel.slice(0, rel.lastIndexOf("/")), cls: "lcm-muted" });
  }

  onChooseSuggestion(c: TemplateChoice): void {
    this.onPick(c);
  }
}

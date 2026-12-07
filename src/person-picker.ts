import { App, Modal, Notice, Setting, TFile, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseOfPath } from "./agenda";
import { NewPersonModal } from "./annuaire";
import { notesIn, sourceFolder } from "./dossier";
import { appLocale } from "./locale";
import type { FieldDef } from "./schema";

/**
 * Choix de personnes pour les propriétés de `_Dossier.md` qui renvoient à l'annuaire : clients associés, autres
 * parties adverses, tiers, avocat en charge. La liste proposée vient de la rubrique de `40 Personnes` correspondante.
 * Points d'entrée : bouton sur la ligne de la propriété dans le panneau Propriétés (ui/person-picker-buttons.ts) et
 * commandes « Dossier : choisir … » (actions/commands.ts).
 * Valeurs écrites : liens « [[Nom de la fiche]] » (liste, ou un seul lien pour l'avocat en charge).
 */

export interface PersonPicker {
  key: string;
  /** Libellé (titre de la fenêtre, bulle du bouton, commande). */
  label: string;
  /** Rubrique de 40 Personnes. */
  from: NonNullable<FieldDef["from"]>;
  /** Plusieurs personnes (liste) ou une seule (lien). */
  multiple: boolean;
  /** Propriété du dossier dont la personne est exclue de la liste (déjà rattachée autrement : client, partie adverse). */
  exclude?: string;
}

export const DOSSIER_PERSON_PICKERS: PersonPicker[] = [
  { key: "clients_associes", label: "Clients associés", from: "clients", multiple: true, exclude: "client" },
  { key: "autres_adverses", label: "Autres parties adverses", from: "adverses", multiple: true, exclude: "partie_adverse" },
  { key: "tiers", label: "Tiers", from: "intervenants", multiple: true },
  { key: "avocat_charge", label: "Avocat en charge", from: "avocats", multiple: false },
];

export const pickerFor = (key: string): PersonPicker | undefined => DOSSIER_PERSON_PICKERS.find((p) => p.key === key);

// ---------------------------------------------------------------- logique pure (testée)

/** Nom de la fiche désignée par une valeur `[[chemin/Nom|alias]]` (ou le texte tel quel s'il ne s'agit pas d'un lien). */
export function linkTargetName(v: string): string {
  const m = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/.exec(v.trim());
  const target = m ? m[1].trim() : v.trim();
  return target.slice(target.lastIndexOf("/") + 1).replace(/\.md$/, "");
}

/** Personnes déjà choisies : valeur de la propriété (liste ou texte) → noms de fiche, sans doublon. (fonction pure, testée) */
export function chosenNames(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value === null || value === undefined || value === "" ? [] : [value];
  return [...new Set(list.map((x) => linkTargetName(String(x))).filter(Boolean))];
}

/** Valeur à écrire : liste de liens, ou un seul lien (vide si aucun). (fonction pure, testée) */
export function pickedValue(names: string[], multiple: boolean): string[] | string {
  const links = names.map((n) => `[[${n}]]`);
  return multiple ? links : links[0] ?? "";
}

/** Noms proposés : fiches de la rubrique, sans celle déjà rattachée par `exclude`, ni doublon ; triés. (fonction pure, testée) */
export function candidateNames(folderNotes: string[], excludeValue: unknown): string[] {
  const excluded = new Set(chosenNames(excludeValue));
  return [...new Set(folderNotes)].filter((n) => !excluded.has(n)).sort((a, b) => a.localeCompare(b, appLocale()));
}

// ---------------------------------------------------------------- fenêtre

/** Fenêtre de choix : recherche, cases à cocher (plusieurs) ou choix unique, « Enregistrer ». */
class PersonPickerModal extends Modal {
  private selected: string[];
  private query = "";
  private listEl!: HTMLElement;

  constructor(private plugin: FallkastenPlugin, private note: TFile, private picker: PersonPicker, private names: string[], current: string[]) {
    super(plugin.app);
    this.selected = current.slice();
  }

  onOpen(): void {
    const { contentEl } = this;
    this.titleEl.setText(this.picker.label);
    const search = contentEl.createEl("input", { type: "search", placeholder: "Rechercher…", cls: "fk-picker-search" });
    search.addEventListener("input", () => {
      this.query = search.value.toLowerCase().trim();
      this.renderList();
    });
    this.listEl = contentEl.createDiv({ cls: "fk-picker-list" });
    this.renderList();
    const sub = sourceFolder(this.plugin.settings, this.picker.from);
    new Setting(contentEl)
      .addButton((b) =>
        b.setButtonText("Nouvelle personne …").onClick(() => {
          this.close();
          new NewPersonModal(this.plugin, sub.slice(sub.lastIndexOf("/") + 1)).open();
        })
      )
      .addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()))
      .addButton((b) => b.setButtonText("Enregistrer").setCta().onClick(() => void this.save()));
    window.setTimeout(() => search.focus(), 0);
  }

  private toggle(name: string, on: boolean): void {
    if (!this.picker.multiple) this.selected = on ? [name] : [];
    else if (on && !this.selected.includes(name)) this.selected.push(name);
    else if (!on) this.selected = this.selected.filter((n) => n !== name);
    this.renderList();
  }

  private renderList(): void {
    this.listEl.empty();
    // les personnes choisies d'abord, puis les autres ; les choisies hors rubrique (fiche déplacée…) restent affichées
    const all = [...this.selected.filter((n) => !this.names.includes(n)), ...this.names];
    const shown = all.filter((n) => !this.query || n.toLowerCase().includes(this.query));
    if (!shown.length) this.listEl.createDiv({ cls: "lcm-muted", text: this.names.length ? "Aucune fiche ne correspond." : "Aucune fiche dans cette rubrique." });
    for (const name of shown) {
      const row = this.listEl.createEl("label", { cls: "fk-picker-row" });
      const box = row.createEl("input", { type: this.picker.multiple ? "checkbox" : "radio" });
      box.name = "fk-picker";
      box.checked = this.selected.includes(name);
      box.addEventListener("change", () => this.toggle(name, box.checked));
      row.createSpan({ text: name });
    }
  }

  private async save(): Promise<void> {
    const value = pickedValue(this.selected, this.picker.multiple);
    try {
      await this.plugin.app.fileManager.processFrontMatter(this.note, (fm: Record<string, unknown>) => {
        fm[this.picker.key] = value;
      });
      this.close();
    } catch (e) {
      new Notice(`${this.picker.label} : enregistrement impossible (${(e as Error).message})`);
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** `_Dossier.md` de l'affaire où se trouve `path`, ou null. */
export function caseNoteOf(app: App, plugin: FallkastenPlugin, path: string): TFile | null {
  const c = caseOfPath(path, plugin.settings);
  const f = c ? app.vault.getAbstractFileByPath(normalizePath(`${plugin.settings.casesFolder}/${c}/_Dossier.md`)) : null;
  return f instanceof TFile ? f : null;
}

/** Ouvre la fenêtre de choix pour une propriété de `_Dossier.md`. */
export function openPersonPicker(plugin: FallkastenPlugin, note: TFile, key: string): void {
  const picker = pickerFor(key);
  if (!picker) return;
  const fm = plugin.app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  const names = candidateNames(notesIn(plugin.app, sourceFolder(plugin.settings, picker.from)), picker.exclude ? fm[picker.exclude] : undefined);
  new PersonPickerModal(plugin, note, picker, names, chosenNames(fm[key])).open();
}

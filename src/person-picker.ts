import { App, Modal, Notice, Setting, SuggestModal, TFile, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { caseOfPath } from "./agenda";
import { NewPersonModal, createPerson } from "./annuaire";
import { formatPersonName, personIdentity } from "./person-name";
import { notesIn, sourceFolder } from "./dossier";
import { appLocale } from "./locale";
import { SCHEMA, type FieldDef } from "./schema";
import { proposedValues } from "./catalogues";

/**
 * Choix de personnes pour les propriétés de `_Dossier.md` qui renvoient à l'annuaire : client, partie adverse,
 * avocat adverse, clients associés, autres parties adverses, tiers, avocat en charge. La liste proposée vient de la rubrique de `40 Personnes` correspondante.
 * Points d'entrée : bouton sur la ligne de la propriété dans le panneau Propriétés (ui/person-picker-buttons.ts) et
 * commandes « Dossier : choisir … » (actions/commands.ts).
 * Valeurs écrites : liens « [[Nom de la fiche]] » (liste, ou un seul lien) ; pour la partie adverse, un nom sans fiche
 * (texte simple, accepté par le schéma) reste du texte.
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
  /** Un nom sans fiche (texte simple) est accepté et gardé tel quel (partie adverse). */
  allowText?: boolean;
}

export const DOSSIER_PERSON_PICKERS: PersonPicker[] = [
  { key: "client", label: "Client", from: "clients", multiple: false },
  { key: "partie_adverse", label: "Partie adverse", from: "adverses", multiple: false, allowText: true },
  { key: "avocat_adverse", label: "Avocat adverse", from: "avocats", multiple: false },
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

/**
 * Valeur à écrire : liste de liens, ou un seul lien (vide si aucun). `isCard` : le nom a une fiche ; sinon, si
 * `allowText`, il est écrit en texte simple (partie adverse sans fiche). (fonction pure, testée)
 */
export function pickedValue(names: string[], multiple: boolean, allowText = false, isCard: (name: string) => boolean = () => true): string[] | string {
  const values = names.map((n) => (allowText && !isCard(n) ? n : `[[${n}]]`));
  return multiple ? values : values[0] ?? "";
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

  constructor(private plugin: AlexPlugin, private note: TFile, private picker: PersonPicker, private names: string[], current: string[]) {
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
    const value = pickedValue(this.selected, this.picker.multiple, !!this.picker.allowText, (n) => this.names.includes(n));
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
export function caseNoteOf(app: App, plugin: AlexPlugin, path: string): TFile | null {
  const c = caseOfPath(path, plugin.settings);
  const f = c ? app.vault.getAbstractFileByPath(normalizePath(`${plugin.settings.casesFolder}/${c}/_Dossier.md`)) : null;
  return f instanceof TFile ? f : null;
}

/** Ouvre la fenêtre de choix pour une propriété de `_Dossier.md`. */
export function openPersonPicker(plugin: AlexPlugin, note: TFile, key: string): void {
  const picker = pickerFor(key);
  if (!picker) return;
  const fm = plugin.app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  const names = candidateNames(notesIn(plugin.app, sourceFolder(plugin.settings, picker.from)), picker.exclude ? fm[picker.exclude] : undefined);
  new PersonPickerModal(plugin, note, picker, names, chosenNames(fm[key])).open();
}

// ---------------------------------------------------------------- valeurs d'une liste des réglages (mode_honoraires…)

/** Propriété de `_Dossier.md` choisie dans une liste des réglages (champ `valuesSetting` du schéma). */
export interface ValuePicker {
  key: string;
  label: string;
  /** Fin du nom de la commande « Dossier : choisir … ». */
  command: string;
}

/** Propriétés choisies dans une liste : du catalogue (matière) ou d'un réglage (mode d'honoraires). */
export const DOSSIER_VALUE_PICKERS: ValuePicker[] = [
  { key: "matiere", label: "Matière", command: "la matière…" },
  { key: "mode_honoraires", label: "Mode d'honoraires", command: "le mode d'honoraires…" },
];

const NONE = "(aucun)";

/** Choix d'une valeur dans la liste, ou « (aucun) » pour vider la propriété. */
class ValuePickerModal extends SuggestModal<string> {
  constructor(app: App, private values: string[], private onPick: (v: string) => void) {
    super(app);
    this.setPlaceholder("Choisir…");
  }
  getSuggestions(query: string): string[] {
    const q = query.toLowerCase().trim();
    return [...this.values, NONE].filter((v) => !q || v.toLowerCase().includes(q));
  }
  renderSuggestion(v: string, el: HTMLElement): void {
    el.setText(v);
    if (v === NONE) el.addClass("lcm-muted");
  }
  onChooseSuggestion(v: string): void {
    this.onPick(v === NONE ? "" : v);
  }
}

/** Rôle d'une fiche personne (40 Personnes) : liste du schéma (`personne.role`), choisie depuis le panneau Propriétés. */
export function openRolePicker(plugin: AlexPlugin, note: TFile): void {
  new ValuePickerModal(plugin.app, SCHEMA.personne.role.values ?? [], (v) => {
    void plugin.app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
      fm.role = v;
    });
  }).open();
}

/** Ouvre le choix d'une valeur (catalogue ou liste d'un réglage) pour une propriété de `_Dossier.md`. */
export function openValuePicker(plugin: AlexPlugin, note: TFile, key: string): void {
  const field = SCHEMA.dossier[key];
  const values = field ? proposedValues(plugin.app, plugin.settings, field) : null;
  if (!values) return;
  if (!values.length) return void new Notice(field.valuesCatalogue ? "Catalogue vide : ajoute des notes dans le dossier du catalogue." : "Liste vide : complète-la dans les réglages du plugin (Dossiers).");
  new ValuePickerModal(plugin.app, values, (v) => {
    void plugin.app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
      fm[key] = v;
    });
  }).open();
}

// ---------------------------------------------------------------- commissaire de justice d'un acte (autocomplétion)

/** Rôle des fiches proposées pour la propriété `commissaire_justice` d'un acte. */
export const COMMISSAIRE_ROLE = "commissaire de justice";

/** Texte comparé sans casse ni accents (« Étude Dupré » ≈ « etude dupre »). */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * Fiches proposées : celles de rôle « commissaire de justice », triées ; aucune → tous les intervenants (fiches sans
 * rôle ou d'avant). (fonction pure, testée)
 */
export function commissaireCandidates(cards: { name: string; role: unknown }[]): string[] {
  const sort = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b, appLocale()));
  const own = cards.filter((c) => fold(String(c.role ?? "")) === fold(COMMISSAIRE_ROLE)).map((c) => c.name);
  return sort(own.length ? own : cards.map((c) => c.name));
}

/**
 * Autocomplétion : noms qui contiennent la saisie (sans casse ni accents), ceux dont un mot COMMENCE par la saisie
 * d'abord ; saisie vide → tous. (fonction pure, testée)
 */
export function suggestNames(names: string[], query: string): string[] {
  const q = fold(query);
  if (!q) return names;
  const starts = (n: string) => fold(n).split(/[\s'’-]+/).some((w) => w.startsWith(q)) || fold(n).startsWith(q);
  return [...names.filter((n) => starts(n)), ...names.filter((n) => !starts(n) && fold(n).includes(q))];
}

type CommissaireChoice = { kind: "fiche"; name: string } | { kind: "nouveau"; name: string } | { kind: "aucun" };

/** Saisie au clavier avec suggestions au fil de la frappe ; Entrée sur un nom inconnu crée la fiche. */
class CommissaireSuggestModal extends SuggestModal<CommissaireChoice> {
  constructor(private plugin: AlexPlugin, private note: TFile, private names: string[]) {
    super(plugin.app);
    this.setPlaceholder("Commissaire de justice : tapez un nom…");
    this.setInstructions([
      { command: "↑↓", purpose: "choisir" },
      { command: "↵", purpose: "enregistrer" },
      { command: "échap", purpose: "annuler" },
    ]);
  }

  getSuggestions(query: string): CommissaireChoice[] {
    const out: CommissaireChoice[] = suggestNames(this.names, query).map((name) => ({ kind: "fiche", name }));
    const typed = formatPersonName(query);
    if (typed && !this.names.some((n) => fold(n) === fold(typed))) out.push({ kind: "nouveau", name: typed });
    out.push({ kind: "aucun" });
    return out;
  }

  renderSuggestion(c: CommissaireChoice, el: HTMLElement): void {
    if (c.kind === "fiche") el.setText(c.name);
    else if (c.kind === "nouveau") el.setText(`+ Nouvelle fiche « ${c.name} » (commissaire de justice)`);
    else {
      el.setText("(aucun)");
      el.addClass("lcm-muted");
    }
  }

  onChooseSuggestion(c: CommissaireChoice): void {
    void this.save(c);
  }

  private async save(c: CommissaireChoice): Promise<void> {
    const p = this.plugin;
    try {
      let value = "";
      if (c.kind === "fiche") value = `[[${c.name}]]`;
      if (c.kind === "nouveau") {
        const id = personIdentity(c.name, COMMISSAIRE_ROLE);
        const values: Record<string, string> = {};
        for (const k of ["civilite", "prenom", "nom"] as const) if (id[k]) values[k] = id[k];
        const f = await createPerson(p, { name: c.name, role: COMMISSAIRE_ROLE, folder: "Experts et intervenants", values });
        value = `[[${f.basename}]]`;
        new Notice(`Fiche créée : ${f.basename} (complétez l'adresse et les coordonnées de l'étude).`);
      }
      await p.app.fileManager.processFrontMatter(this.note, (fm: Record<string, unknown>) => {
        fm.commissaire_justice = value;
      });
    } catch (e) {
      new Notice(`Commissaire de justice : ${(e as Error).message}`);
    }
  }
}

/** Fiches de 40 Personnes/Experts et intervenants, avec leur rôle. */
function intervenantCards(plugin: AlexPlugin): { name: string; role: unknown }[] {
  const folder = sourceFolder(plugin.settings, "intervenants");
  return plugin.app.vault
    .getMarkdownFiles()
    .filter((f) => f.path.startsWith(`${folder}/`))
    .map((f) => ({ name: f.basename, role: plugin.app.metadataCache.getFileCache(f)?.frontmatter?.role }));
}

/** Choix du commissaire de justice d'un acte (_Acte.md), par autocomplétion. */
export function openCommissairePicker(plugin: AlexPlugin, note: TFile): void {
  new CommissaireSuggestModal(plugin, note, commissaireCandidates(intervenantCards(plugin))).open();
}

/** Note d'acte (`_Acte.md`, type acte) ? */
export function isActeNote(app: App, f: TFile | null): boolean {
  return !!f && f.name === "_Acte.md" && app.metadataCache.getFileCache(f)?.frontmatter?.type === "acte";
}

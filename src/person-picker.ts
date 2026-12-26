import { App, Notice, SuggestModal, TFile, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { caseOfPath } from "./agenda";
import { createCourt, createPerson } from "./annuaire";
import { formatPersonName, personIdentity } from "./person-name";
import { notesIn, sourceFolder } from "./dossier";
import { appLocale } from "./locale";
import { SCHEMA, type FieldDef, type NoteType } from "./schema";
import { proposedValues } from "./catalogues";

/**
 * Autocomplétion des propriétés, générique et DÉDUITE DU SCHÉMA : toute propriété qui renvoie à des fiches (`from` :
 * personnes, juridictions, catalogues), à un catalogue ou à une liste des réglages, ou à une liste d'au moins
 * MIN_ENUM valeurs, se choisit dans une seule fenêtre de suggestions au fil de la frappe (sans casse ni accents, début
 * de mot d'abord). Ajouter une telle propriété au schéma suffit : bouton dans le panneau Propriétés
 * (ui/person-picker-buttons.ts) et commande « Choisir une valeur… » (actions/commands.ts).
 *
 * Exceptions dans OPTIONS : libellé, rôle filtré (commissaire de justice), personne déjà rattachée exclue (clients
 * associés), création d'une fiche pour un nom inconnu. Valeurs écrites : liens « [[Nom de la fiche]] » (une liste
 * pour une propriété liste) ; un texte libre si le schéma l'accepte (`allowText`, liste ouverte).
 */

// ---------------------------------------------------------------- champs (logique pure, testée)

/** Liste de valeurs proposée seulement si elle a au moins ce nombre de valeurs (sinon la saisie suffit). */
export const MIN_ENUM = 5;

/** Rubrique de 40 Personnes → rôle d'une fiche créée depuis l'autocomplétion. */
const ROLE_OF_FROM: Partial<Record<NonNullable<FieldDef["from"]>, string>> = { clients: "client", adverses: "adverse", avocats: "avocat" };

export interface SuggestField {
  type: NoteType;
  key: string;
  label: string;
  /** Propriété liste : plusieurs valeurs. */
  multiple: boolean;
  /** Fiches d'une rubrique (`from`), ou valeurs (liste du schéma, catalogue, réglage). */
  source: "notes" | "values";
  from?: NonNullable<FieldDef["from"]>;
  /** Texte libre accepté (nom sans fiche, valeur hors liste). */
  allowText: boolean;
  /** Fiches de ce rôle seulement (et rôle de la fiche créée). */
  role?: string;
  /** Propriété de la même note dont les valeurs sont exclues (déjà rattachées autrement). */
  exclude?: string;
  /** Fiche créée pour un nom inconnu : personne (avec son rôle) ou juridiction. */
  create?: "person" | "court";
}

/** Exceptions, par « type.clé ». */
const OPTIONS: Record<string, Partial<SuggestField>> = {
  "dossier.clients_associes": { exclude: "client" },
  "dossier.autres_adverses": { exclude: "partie_adverse" },
  "acte.commissaire_justice": { role: "commissaire de justice", create: "person" },
};

/** Libellés qui ne se déduisent pas du nom de la clé (accents, apostrophes). */
const LABELS: Record<string, string> = {
  matiere: "Matière",
  role: "Rôle",
  role_client: "Rôle du client",
  mode_honoraires: "Mode d'honoraires",
  mode_communication: "Mode de communication",
  type_juridiction: "Type de juridiction",
  juridiction_parente: "Juridiction parente",
  cour_appel: "Cour d'appel",
  acte_type: "Acte type",
  modele: "Modèle",
  mode: "Mode de règlement",
  criticite: "Criticité",
  commissaire_justice: "Commissaire de justice",
};

/** Libellé d'une clé : « avocat_adverse » → « Avocat adverse ». (fonction pure, testée) */
export const labelOf = (key: string): string => LABELS[key] ?? (key.charAt(0).toUpperCase() + key.slice(1)).replace(/_/g, " ");

/** Propriétés d'un type de note proposées à l'autocomplétion, dans l'ordre du schéma. (fonction pure, testée) */
export function suggestFields(type: NoteType): SuggestField[] {
  const out: SuggestField[] = [];
  for (const [key, f] of Object.entries(SCHEMA[type] ?? {})) {
    if (f.owner === "P") continue; // propriété tenue par le plugin
    const opt = OPTIONS[`${type}.${key}`] ?? {};
    const base = { type, key, label: labelOf(key), multiple: f.kind === "list" };
    if ((f.kind === "link" || f.kind === "list") && f.from) {
      const create = f.from === "courts" ? "court" : ROLE_OF_FROM[f.from] ? "person" : undefined;
      out.push({ ...base, source: "notes", from: f.from, allowText: !!f.allowText, create, ...opt });
    } else if (f.kind === "enum" && (f.valuesCatalogue || f.valuesSetting || (f.values?.length ?? 0) >= MIN_ENUM)) {
      out.push({ ...base, source: "values", allowText: !!f.open, ...opt });
    }
  }
  return out;
}

/** Texte comparé sans casse ni accents (« Étude Dupré » ≈ « etude dupre »). */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * Autocomplétion : valeurs qui contiennent la saisie (sans casse ni accents), celles dont un mot COMMENCE par la
 * saisie d'abord ; saisie vide → toutes. (fonction pure, testée)
 */
export function suggestNames(names: string[], query: string): string[] {
  const q = fold(query);
  if (!q) return names;
  const starts = (n: string) => fold(n).startsWith(q) || fold(n).split(/[\s'’-]+/).some((w) => w.startsWith(q));
  return [...names.filter(starts), ...names.filter((n) => !starts(n) && fold(n).includes(q))];
}

/** Fiches d'un rôle donné (sans casse ni accents) ; aucune → toutes (fiches sans rôle, d'avant). Triées. (fonction pure, testée) */
export function roleCandidates(cards: { name: string; role: unknown }[], role: string): string[] {
  const sort = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b, appLocale()));
  const own = cards.filter((c) => fold(String(c.role ?? "")) === fold(role)).map((c) => c.name);
  return sort(own.length ? own : cards.map((c) => c.name));
}

/** Nom de la fiche désignée par une valeur `[[chemin/Nom|alias]]` (ou le texte tel quel s'il ne s'agit pas d'un lien). */
export function linkTargetName(v: string): string {
  const m = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/.exec(v.trim());
  const target = m ? m[1].trim() : v.trim();
  return target.slice(target.lastIndexOf("/") + 1).replace(/\.md$/, "");
}

/** Valeurs déjà choisies : valeur de la propriété (liste ou texte) → noms de fiche, sans doublon. (fonction pure, testée) */
export function chosenNames(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value === null || value === undefined || value === "" ? [] : [value];
  return [...new Set(list.map((x) => linkTargetName(String(x))).filter(Boolean))];
}

/**
 * Valeur à écrire : liste ou valeur seule (vide si aucune). Fiches : liens `[[Nom]]` ; un nom sans fiche (`isCard`
 * faux) reste en texte si `allowText`. Valeurs d'une liste : texte. (fonction pure, testée)
 */
export function pickedValue(names: string[], multiple: boolean, allowText = false, isCard: (name: string) => boolean = () => true, asLinks = true): string[] | string {
  const values = names.map((n) => (!asLinks || (allowText && !isCard(n)) ? n : `[[${n}]]`));
  return multiple ? values : values[0] ?? "";
}

/** Noms proposés : sans ceux déjà rattachés par `exclude`, ni doublon ; triés. (fonction pure, testée) */
export function candidateNames(folderNotes: string[], excludeValue: unknown): string[] {
  const excluded = new Set(chosenNames(excludeValue));
  return [...new Set(folderNotes)].filter((n) => !excluded.has(n)).sort((a, b) => a.localeCompare(b, appLocale()));
}

// ---------------------------------------------------------------- candidats (coffre)

/** Valeurs proposées pour un champ d'une note (fiches de la rubrique, ou liste du schéma / catalogue / réglage). */
function candidatesFor(plugin: AlexPlugin, field: SuggestField, fm: Record<string, unknown>): string[] {
  const { app, settings: s } = plugin;
  const def = SCHEMA[field.type][field.key];
  if (field.source === "values") return proposedValues(app, s, def) ?? def.values ?? [];
  const folder = sourceFolder(s, field.from!);
  if (field.role) {
    const cards = app.vault
      .getMarkdownFiles()
      .filter((f) => f.path.startsWith(`${folder}/`))
      .map((f) => ({ name: f.basename, role: app.metadataCache.getFileCache(f)?.frontmatter?.role }));
    return roleCandidates(cards, field.role);
  }
  return candidateNames(notesIn(app, folder), field.exclude ? fm[field.exclude] : undefined);
}

// ---------------------------------------------------------------- fenêtre (une seule pour tous les champs)

type Item = { kind: "value"; value: string } | { kind: "new"; value: string } | { kind: "text"; value: string } | { kind: "none" };

/**
 * Suggestions au fil de la frappe. Choix unique : Entrée enregistre. Liste : Entrée ajoute ou retire la valeur
 * (✓ devant les valeurs choisies), la fenêtre se rouvre ; Échap termine.
 */
class PropertySuggestModal extends SuggestModal<Item> {
  constructor(private plugin: AlexPlugin, private note: TFile, private field: SuggestField, private names: string[], private selected: string[]) {
    super(plugin.app);
    this.setPlaceholder(`${field.label} : tapez pour chercher…`);
    this.setInstructions([
      { command: "↑↓", purpose: "choisir" },
      { command: "↵", purpose: field.multiple ? "ajouter / retirer" : "enregistrer" },
      { command: "échap", purpose: field.multiple ? "terminer" : "annuler" },
    ]);
  }

  getSuggestions(query: string): Item[] {
    const all = [...this.selected.filter((n) => !this.names.includes(n)), ...this.names];
    const out: Item[] = suggestNames(all, query).map((value) => ({ kind: "value", value }));
    const typed = this.field.source === "notes" ? formatPersonName(query) : query.trim();
    if (typed && !all.some((n) => fold(n) === fold(typed))) {
      if (this.field.create) out.push({ kind: "new", value: typed });
      else if (this.field.allowText) out.push({ kind: "text", value: typed });
    }
    if (!this.field.multiple) out.push({ kind: "none" });
    return out;
  }

  renderSuggestion(item: Item, el: HTMLElement): void {
    if (item.kind === "value") el.setText(`${this.selected.includes(item.value) ? "✓ " : ""}${item.value}`);
    else if (item.kind === "new") el.setText(`+ Nouvelle fiche « ${item.value} »${this.field.role ? ` (${this.field.role})` : ""}`);
    else if (item.kind === "text") el.setText(`Utiliser « ${item.value} »`);
    else {
      el.setText("(aucun)");
      el.addClass("lcm-muted");
    }
  }

  onChooseSuggestion(item: Item): void {
    void this.choose(item);
  }

  private async choose(item: Item): Promise<void> {
    try {
      let name = item.kind === "none" ? "" : item.value;
      if (item.kind === "new") name = await this.createCard(item.value);
      const isCard = (n: string) => item.kind !== "text" || n !== name;
      if (!this.field.multiple) this.selected = name ? [name] : [];
      else if (name) this.selected = this.selected.includes(name) ? this.selected.filter((n) => n !== name) : [...this.selected, name];
      const asLinks = this.field.source === "notes";
      const value = pickedValue(this.selected, this.field.multiple, this.field.allowText, isCard, asLinks);
      await this.plugin.app.fileManager.processFrontMatter(this.note, (fm: Record<string, unknown>) => {
        fm[this.field.key] = value;
      });
      if (this.field.multiple) new PropertySuggestModal(this.plugin, this.note, this.field, item.kind === "new" ? [...this.names, name] : this.names, this.selected).open();
    } catch (e) {
      new Notice(`${this.field.label} : ${(e as Error).message}`);
    }
  }

  /** Fiche créée pour un nom inconnu : personne (rôle, civilité, prénom, nom) ou juridiction. Renvoie son nom. */
  private async createCard(typed: string): Promise<string> {
    const p = this.plugin;
    if (this.field.create === "court") return (await createCourt(p, { name: typed })).basename;
    const role = this.field.role ?? ROLE_OF_FROM[this.field.from!] ?? "autre";
    const id = personIdentity(typed, role);
    const values: Record<string, string> = {};
    for (const k of ["civilite", "prenom", "nom"] as const) if (id[k]) values[k] = id[k];
    const folder = sourceFolder(p.settings, this.field.from!);
    const f = await createPerson(p, { name: typed, role, folder: folder.slice(folder.lastIndexOf("/") + 1), values });
    new Notice(`Fiche créée : ${f.basename} (à compléter).`);
    return f.basename;
  }
}

/** Ouvre l'autocomplétion d'une propriété d'une note (champ de suggestFields du type de la note). */
export function openPropertySuggest(plugin: AlexPlugin, note: TFile, field: SuggestField): void {
  const fm = plugin.app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  const names = candidatesFor(plugin, field, fm);
  if (!names.length && !field.create && !field.allowText) {
    return void new Notice(field.source === "values" ? `${field.label} : liste vide (catalogue ou réglages du plugin).` : `${field.label} : aucune fiche dans ${sourceFolder(plugin.settings, field.from!)}.`);
  }
  new PropertySuggestModal(plugin, note, field, names, chosenNames(fm[field.key])).open();
}

/** Type d'une note du coffre (propriété `type` connue du schéma), ou null. */
export function noteTypeOf(app: App, file: TFile | null): NoteType | null {
  const t = file ? app.metadataCache.getFileCache(file)?.frontmatter?.type : null;
  return typeof t === "string" && t in SCHEMA ? (t as NoteType) : null;
}

/** Choix de la propriété à remplir (commande « Choisir une valeur… »), puis son autocomplétion. */
export function openFieldChooser(plugin: AlexPlugin, note: TFile, fields: SuggestField[]): void {
  new (class extends SuggestModal<SuggestField> {
    getSuggestions(q: string): SuggestField[] {
      const labels = suggestNames(fields.map((f) => f.label), q);
      return labels.map((l) => fields.find((f) => f.label === l)!);
    }
    renderSuggestion(f: SuggestField, el: HTMLElement): void {
      el.setText(f.label);
    }
    onChooseSuggestion(f: SuggestField): void {
      openPropertySuggest(plugin, note, f);
    }
  })(plugin.app).open();
}

/** `_Dossier.md` de l'affaire où se trouve `path`, ou null. */
export function caseNoteOf(app: App, plugin: AlexPlugin, path: string): TFile | null {
  const c = caseOfPath(path, plugin.settings);
  const f = c ? app.vault.getAbstractFileByPath(normalizePath(`${plugin.settings.casesFolder}/${c}/_Dossier.md`)) : null;
  return f instanceof TFile ? f : null;
}

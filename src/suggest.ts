import { AbstractInputSuggest, App, Setting } from "obsidian";

/**
 * Autocomplétion commune à tout le plugin : une seule recherche (`suggestNames` : sans casse ni accents, les valeurs
 * dont un mot COMMENCE par la saisie d'abord) et une seule classe pour un champ texte (`ListSuggest`). Utilisées par
 * les propriétés (src/person-picker.ts), les fenêtres de création (dossier, procédure, acte, courriel, classement,
 * modèles d'actes), le contrôle des propriétés et les réglages. Plutôt qu'une liste déroulante dès que la liste est
 * longue (dossiers du cabinet, natures d'acte, catalogues).
 */

/** Autocomplétion plutôt que liste déroulante à partir de ce nombre de valeurs (propriétés, fenêtres de création). */
export const MIN_ENUM = 5;

/** Texte comparé sans casse ni accents (« Étude Dupré » ≈ « etude dupre »). (fonction pure, testée) */
export const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * Valeurs qui contiennent la saisie (sans casse ni accents), celles dont un mot COMMENCE par la saisie d'abord ;
 * saisie vide → toutes. (fonction pure, testée)
 */
export function suggestNames(names: string[], query: string): string[] {
  const q = fold(query);
  if (!q) return names;
  const starts = (n: string) => fold(n).startsWith(q) || fold(n).split(/[\s'’-]+/).some((w) => w.startsWith(q));
  return [...names.filter(starts), ...names.filter((n) => !starts(n) && fold(n).includes(q))];
}

/** Valeur de la liste qui correspond à une saisie (sans casse ni accents), ou null. (fonction pure, testée) */
export const matchValue = (values: string[], typed: string): string | null => values.find((v) => fold(v) === fold(typed)) ?? null;

/** Autocomplétion d'un champ texte sur une liste de valeurs (calculée à chaque frappe). */
export class ListSuggest extends AbstractInputSuggest<string> {
  constructor(
    app: App,
    private input: HTMLInputElement,
    private values: () => string[],
    private onPick: (v: string) => void,
    private max = 50,
    /** Valeur retenue : tant que la saisie n'a pas changé, toute la liste est proposée (comme une liste déroulante). */
    private current: () => string = () => ""
  ) {
    super(app, input);
  }
  protected getSuggestions(query: string): string[] {
    const all = this.values();
    const cur = this.current();
    if (cur && fold(query) === fold(cur)) return [cur, ...all.filter((v) => v !== cur)].slice(0, this.max);
    return suggestNames(all, query).slice(0, this.max);
  }
  renderSuggestion(value: string, el: HTMLElement): void {
    el.setText(value);
  }
  selectSuggestion(value: string): void {
    this.input.value = value;
    this.onPick(value);
    this.close();
  }
}

/** Liste de suggestions ouverte au clic et à l'arrivée dans le champ, comme une liste déroulante (classe `lcm-combo`). */
export function openOnClick(input: HTMLInputElement): HTMLInputElement {
  input.addClass("lcm-combo");
  const show = () => input.dispatchEvent(new Event("input"));
  input.addEventListener("focus", show);
  input.addEventListener("click", show);
  return input;
}

/**
 * Champ de choix avec autocomplétion, à la place d'une liste déroulante : `values` proposées au fil de la frappe ;
 * `onChange` reçoit la valeur de la liste choisie (ou saisie à l'identique, sans casse ni accents), ou "" si le champ
 * est vidé ; une saisie hors liste est refusée (champ remis à la dernière valeur), sauf si `free` (texte libre accepté).
 */
export function addSuggestField(
  app: App,
  setting: Setting,
  opts: { values: () => string[]; value?: string; placeholder?: string; free?: boolean; onChange: (v: string) => void }
): HTMLInputElement {
  let input!: HTMLInputElement;
  let current = opts.value ?? "";
  setting.addText((t) => {
    input = t.inputEl;
    t.setValue(current).setPlaceholder(opts.placeholder ?? "Tapez pour chercher…");
    const commit = (raw: string) => {
      const typed = raw.trim();
      const v = !typed ? "" : (matchValue(opts.values(), typed) ?? (opts.free ? typed : null));
      if (v === null) {
        t.setValue(current); // hors liste : dernière valeur gardée
        return;
      }
      current = v;
      if (v !== raw) t.setValue(v);
      opts.onChange(v);
    };
    new ListSuggest(app, input, opts.values, commit, 50, () => current);
    input.addEventListener("blur", () => commit(input.value));
  });
  return input;
}

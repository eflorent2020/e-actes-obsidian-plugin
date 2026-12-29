import { AbstractInputSuggest, App, Notice, SuggestModal, TFile, normalizePath } from "obsidian";
import { type ActionType, sanitizeFileName } from "./agenda";
import { appLocale } from "./locale";
import type AlexPlugin from "./main";

/**
 * Propriété `action` des échéances : LIEN vers une note du catalogue des actions (`actionsFolder`, src/arborescence.ts,
 * `60 Documentation/Actions/`, une note par action, reprise de REDACTES ; vue `Actions.base`). Deux points d'entrée :
 * - champ « Action » de « Nouvelle échéance » (autocomplétion `ActionSuggest`, insère le lien) ;
 * - commande / clic droit « Choisir l'action… » sur une échéance (`ActionPickerModal`).
 * Le catalogue reste ouvert : un code libre (hors catalogue, anciennes échéances) est accepté tel quel (pas d'anomalie).
 */

/** Lien vers la note d'action `[[chemin|code]]`, ou le code lui-même s'il n'y a pas de note (code libre). (fonction pure) */
export function actionLink(a: ActionType): string {
  return a.path ? `[[${a.path}|${a.code}]]` : a.code;
}

/** Recherche sur le code et le libellé, actions d'agenda d'abord. (fonction pure) */
export function filterActions(actions: ActionType[], query: string, limit = 100): ActionType[] {
  const q = query.toLowerCase().trim();
  const hit = (a: ActionType) => !q || a.code.toLowerCase().includes(q) || a.libelle.toLowerCase().includes(q);
  const starts = (a: ActionType) => (q && a.code.toLowerCase().startsWith(q) ? 0 : 1);
  return actions
    .filter(hit)
    .sort((a, b) => starts(a) - starts(b) || Number(b.agenda) - Number(a.agenda) || a.code.localeCompare(b.code, appLocale()))
    .slice(0, limit);
}

function renderAction(a: ActionType, el: HTMLElement): void {
  el.createDiv({ text: a.code });
  if (a.libelle && a.libelle.toLowerCase() !== a.code.toLowerCase()) el.createEl("small", { text: a.libelle, cls: "lcm-muted" });
}

/** Autocomplétion d'un champ texte sur le catalogue des actions ; le champ reçoit le lien vers la note. */
export class ActionSuggest extends AbstractInputSuggest<ActionType> {
  constructor(app: App, private input: HTMLInputElement, private actions: () => ActionType[], private onPick: (a: ActionType) => void) {
    super(app, input);
  }
  protected getSuggestions(query: string): ActionType[] {
    return filterActions(this.actions(), query);
  }
  renderSuggestion(a: ActionType, el: HTMLElement): void {
    renderAction(a, el);
  }
  selectSuggestion(a: ActionType): void {
    this.input.value = actionLink(a);
    this.input.dispatchEvent(new Event("input")); // met à jour la valeur du composant Setting
    this.onPick(a);
    this.close();
  }
}

/** Fenêtre de choix d'une action (code + libellé). Entrée sans choix : le texte saisi est accepté comme code libre. */
export class ActionPickerModal extends SuggestModal<ActionType> {
  constructor(app: App, private actions: ActionType[], private onPick: (value: string, action: ActionType) => void) {
    super(app);
    this.setPlaceholder("Action (code ou libellé)…");
    this.setInstructions([
      { command: "↑↓", purpose: "naviguer" },
      { command: "↵", purpose: "choisir" },
      { command: "échap", purpose: "annuler" },
    ]);
  }
  getSuggestions(query: string): ActionType[] {
    const list = filterActions(this.actions, query);
    const q = query.trim();
    if (q && !this.actions.some((a) => a.code.toLowerCase() === q.toLowerCase())) list.push({ code: q, libelle: "(code libre, hors catalogue)", agenda: false });
    return list;
  }
  renderSuggestion(a: ActionType, el: HTMLElement): void {
    renderAction(a, el);
  }
  onChooseSuggestion(a: ActionType): void {
    this.onPick(actionLink(a), a);
  }
}

/** Nom d'une action dans le nom des échéances : son libellé, le code à défaut. */
export const actionName = (a: ActionType): string => a.libelle.trim() || a.code.trim();

/**
 * Nom d'une échéance : « <action> - <libellé> » (ex. « Quid - retour commissaire ») ; l'action seule si le libellé est
 * vide ou identique, le libellé seul sans action. Caractères interdits retirés. (fonction pure, testée)
 */
export function echeanceName(action: ActionType | null, libelle: string): string {
  const a = action ? actionName(action) : "";
  const l = libelle.trim();
  return sanitizeFileName(!a ? l : !l || l.toLowerCase() === a.toLowerCase() ? a : `${a} - ${l}`);
}

/**
 * Libellé d'une échéance retrouvé dans le nom de sa note : sans suffixe « (2) », sans préfixe « Échéance - » (anciennes
 * notes), sans le nom de l'action actuelle (« <action> - »). Vide si la note ne porte que le nom de l'action.
 * (fonction pure, testée)
 */
export function libelleOfName(basename: string, action: ActionType | null): string {
  let n = basename.replace(/ \(\d+\)$/, "").replace(/^(\d{4}-\d{2}-\d{2} )?Échéance - /, "").trim();
  const a = action ? sanitizeFileName(actionName(action)) : "";
  if (a && n.toLowerCase() === a.toLowerCase()) return "";
  if (a && n.toLowerCase().startsWith(`${a.toLowerCase()} - `)) n = n.slice(a.length + 3);
  return n.trim();
}

/** Action du catalogue désignée par la valeur de la propriété `action` (lien `[[chemin|code]]` ou code). (fonction pure, testée) */
export function actionOfValue(actions: ActionType[], value: string): ActionType | null {
  const v = value.trim();
  if (!v) return null;
  const link = /^\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/.exec(v);
  if (link) {
    const p = link[1].trim();
    return actions.find((a) => a.path && (a.path === p || a.path === `${p}.md` || a.path.replace(/\.md$/, "") === p)) ?? null;
  }
  return actions.find((a) => a.code === v) ?? null;
}

/**
 * Choisit l'action d'une échéance, l'écrit dans son frontmatter et renomme la note « <action> - <libellé> » (libellé
 * gardé)
 * (suffixe « (2) »… si le nom est pris ; liens mis à jour par Obsidian). Déclenché par l'utilisateur.
 */
export async function pickAction(plugin: AlexPlugin, file: TFile): Promise<void> {
  const actions = await plugin.loadActions();
  if (!actions.length) new Notice(`Catalogue des actions vide ou introuvable (${plugin.settings.actionsFolder}) : saisie libre.`);
  new ActionPickerModal(plugin.app, actions, (value, action) => void applyAction(plugin, file, value, action, actions)).open();
}

async function applyAction(plugin: AlexPlugin, file: TFile, value: string, action: ActionType, actions: ActionType[]): Promise<void> {
  const { app } = plugin;
  // le libellé, d'après le nom actuel et l'action d'avant : « <ancienne action> - <libellé> » → « <action> - <libellé> »
  const before = actionOfValue(actions, String(app.metadataCache.getFileCache(file)?.frontmatter?.action ?? ""));
  const libelle = libelleOfName(file.basename, before);
  await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
    fm.action = value;
  });
  const base = echeanceName(action, libelle);
  if (file.basename === base || !file.parent) return;
  // déjà nommée d'après cette action (suffixe compris) : rien à faire
  let path = normalizePath(`${file.parent.path}/${base}.md`);
  for (let i = 2; path !== file.path && app.vault.getAbstractFileByPath(path); i++) path = normalizePath(`${file.parent.path}/${base} (${i}).md`);
  if (path === file.path) return;
  try {
    await app.fileManager.renameFile(file, path);
  } catch (e) {
    new Notice(`Action enregistrée, note non renommée : ${(e as Error).message}`);
  }
}

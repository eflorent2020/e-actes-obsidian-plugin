import { Editor, EditorPosition, EditorSuggest, EditorSuggestContext, EditorSuggestTriggerInfo, TFile } from "obsidian";
import { PIECE_NOTE } from "../schema";
import { pieceFileChoices } from "../pieces";
import type { UiContext, UiFeature } from "./feature";
import { editorDom } from "../core/obsidian-internals";

/**
 * Suggestion du `fichier_principal` dans les propriétés d'une pièce (`_Piece.md`) : autocomplétion des fichiers du
 * dossier de la pièce (hors `_Piece.md`) quand on édite la propriété, dans le panneau Propriétés comme en mode source.
 *
 * Détection de la propriété : en mode source, le préfixe `fichier_principal:` de la ligne ; dans le panneau Propriétés,
 * l'attribut interne `data-property-key` de la ligne `.metadata-property` contenant le curseur (API interne d'Obsidian :
 * vérifiée par ui/diagnostic.ts et scripts/obsidian-internals.json ; absente → aucune suggestion, rien ne plante).
 * Complément du clic droit « Choisir le fichier principal… » (pieces.ts MainFileModal).
 */

/**
 * La suggestion s'applique-t-elle, et où remplacer ? `propertyKey` : clé de la propriété éditée dans le panneau
 * (null en mode source). Renvoie le début de la valeur et la requête, ou null. (fonction pure, testée)
 */
export function mainFileTrigger(line: string, cursorCh: number, propertyKey: string | null): { startCh: number; query: string } | null {
  const before = line.slice(0, cursorCh);
  const m = /^fichier_principal\s*:\s*(.*)$/.exec(before);
  if (m) return { startCh: cursorCh - m[1].length, query: m[1] };
  if (propertyKey === "fichier_principal") return { startCh: 0, query: before };
  return null;
}

/** Texte à insérer : lien guillemeté en mode source (YAML), lien brut dans le panneau Propriétés. (fonction pure, testée) */
export function mainFileLink(line: string, path: string, name: string): string {
  const link = `[[${path}|${name}]]`;
  return /^fichier_principal\s*:/.test(line) ? `"${link}"` : link;
}

/** Requête nettoyée (sans [[ ]] ni alias) pour filtrer les fichiers. (fonction pure, testée) */
export function mainFileQuery(query: string): string {
  return query.replace(/^\[\[/, "").replace(/\]\]$/, "").split("|")[0].toLowerCase().trim();
}

/**
 * Clé de la propriété en cours d'édition dans le panneau Propriétés : ligne `.metadata-property` (attribut interne
 * `data-property-key`) qui contient l'éditeur. Trois repères, du plus fiable au moins : la ligne qui a le focus
 * (`:focus-within`), le DOM de l'éditeur (CodeMirror `cm.dom`), l'élément actif. null hors panneau / introuvable.
 */
function editedPropertyKey(editor: Editor): string | null {
  const row =
    (document.querySelector(".metadata-property:focus-within") as HTMLElement | null) ??
    (editorDom(editor)?.closest(".metadata-property") as HTMLElement | null) ??
    ((document.activeElement as HTMLElement | null)?.closest?.(".metadata-property") as HTMLElement | null);
  return row?.getAttribute("data-property-key") ?? null;
}

class MainFileEditorSuggest extends EditorSuggest<TFile> {
  constructor(private ctx: UiContext) {
    super(ctx.plugin.app);
  }

  onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null {
    if (!this.ctx.active || !file || file.name !== PIECE_NOTE) return null;
    const line = editor.getLine(cursor.line);
    const t = mainFileTrigger(line, cursor.ch, editedPropertyKey(editor));
    if (!t) return null;
    return { start: { line: cursor.line, ch: t.startCh }, end: cursor, query: t.query };
  }

  getSuggestions(context: EditorSuggestContext): TFile[] {
    const q = mainFileQuery(context.query);
    // uniquement les fichiers de CETTE pièce (dossier courant), jamais tout le coffre ; correspondance « contient »
    return pieceFileChoices(this.ctx.plugin.app, context.file).filter((f) => !q || f.name.toLowerCase().includes(q));
  }

  renderSuggestion(f: TFile, el: HTMLElement): void {
    el.setText(f.name);
  }

  selectSuggestion(f: TFile): void {
    const ctx = this.context;
    if (!ctx) return;
    const line = ctx.editor.getLine(ctx.start.line);
    ctx.editor.replaceRange(mainFileLink(line, f.path, f.name), ctx.start, { line: ctx.start.line, ch: line.length });
  }
}

export class MainFileSuggest implements UiFeature {
  constructor(private ctx: UiContext) {}

  register(): void {
    this.ctx.plugin.registerEditorSuggest(new MainFileEditorSuggest(this.ctx));
  }
}

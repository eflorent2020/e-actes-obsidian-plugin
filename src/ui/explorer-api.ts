import { App } from "obsidian";

/**
 * SEUL point d'accès à l'API interne (non documentée) de l'explorateur de fichiers d'Obsidian.
 *
 * Tout ce qui touche à l'explorateur passe par ici : si Obsidian change, c'est ce fichier qu'on adapte.
 * Chaque fonction est tolérante : élément absent → elle ne fait rien (jamais d'exception).
 * Vérifications : ui/diagnostic.ts (au démarrage) et scripts/obsidian-internals.json (`npm run check-obsidian`).
 */

/** Élément de la liste triée d'un dossier (dossier si `file.children` est un tableau). */
export type ExplorerItem = { file?: { name?: string; path?: string; children?: unknown } };
type ExplorerFolderItem = { collapsed?: boolean; setCollapsed?: (collapsed: boolean, animate?: boolean) => unknown };
export type ExplorerView = {
  containerEl?: HTMLElement;
  fileItems?: Record<string, ExplorerFolderItem>;
  getSortedFolderItems?: (folder: { path: string }) => ExplorerItem[];
  requestSort?: () => void;
  sort?: () => void;
};
type SortFn = NonNullable<ExplorerView["getSortedFolderItems"]>;

/** Libellé du bouton « Révéler automatiquement le fichier actuel » (FR / EN). */
export const REVEAL_LABEL = /r[ée]v[ée]ler|reveal/i;
/** Libellé du bouton « Tout développer / Tout réduire » (FR / EN). */
export const EXPAND_ALL_LABEL = /replier|d[ée]plier|d[ée]velopper|r[ée]duire|collapse|expand/i;

export function explorerView(app: App): ExplorerView | undefined {
  return app.workspace.getLeavesOfType("file-explorer")[0]?.view as unknown as ExplorerView | undefined;
}

/** Barre de boutons au-dessus de l'explorateur, ou null. */
export function explorerToolbar(app: App): HTMLElement | null {
  return explorerView(app)?.containerEl?.querySelector<HTMLElement>(".nav-header .nav-buttons-container") ?? null;
}

/** Zone des dossiers et fichiers de l'explorateur, ou null. */
export function explorerFiles(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".nav-files-container");
}

/** Bouton natif de la barre dont le libellé correspond, ou undefined. */
export function toolbarButton(bar: HTMLElement, label: RegExp): HTMLElement | undefined {
  return Array.from(bar.querySelectorAll<HTMLElement>(".nav-action-button")).find((b) => label.test(b.getAttribute("aria-label") ?? ""));
}

export const canWrapSort = (v: ExplorerView | undefined): v is ExplorerView => typeof v?.getSortedFolderItems === "function";
export const canCollapse = (v: ExplorerView | undefined): boolean =>
  !!v?.fileItems && Object.values(v.fileItems).some((it) => typeof it?.setCollapsed === "function");

/** Relance le tri de l'explorateur. */
export function requestSort(view: ExplorerView): void {
  try {
    if (typeof view.requestSort === "function") view.requestSort();
    else view.sort?.();
  } catch {
    /* l'ordre se mettra à jour au prochain tri d'Obsidian */
  }
}

/**
 * Enveloppe le tri des dossiers : `transform(folderPath, items)` reçoit la liste triée par Obsidian et renvoie celle
 * à afficher. Renvoie la fonction qui remet le tri d'origine, ou null si l'API n'existe pas.
 */
export function wrapFolderSort(view: ExplorerView, transform: (folderPath: string, items: ExplorerItem[]) => ExplorerItem[]): (() => void) | null {
  if (!canWrapSort(view)) return null;
  const orig: SortFn = view.getSortedFolderItems!;
  view.getSortedFolderItems = function (this: ExplorerView, folder) {
    const items = orig.call(this, folder);
    try {
      return transform(folder?.path ?? "", items);
    } catch {
      return items;
    }
  };
  return () => {
    view.getSortedFolderItems = orig;
  };
}

/** Replie les dossiers de l'explorateur dont le chemin vérifie `match`. */
export function collapseFolders(view: ExplorerView, match: (path: string) => boolean): void {
  for (const [path, item] of Object.entries(view.fileItems ?? {})) {
    if (!match(path) || typeof item?.setCollapsed !== "function" || item.collapsed) continue;
    try {
      item.setCollapsed(true, false);
    } catch {
      /* on laisse l'explorateur tel quel */
    }
  }
}

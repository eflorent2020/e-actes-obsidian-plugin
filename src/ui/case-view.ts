import { normalizePath } from "obsidian";
import { caseOfPath } from "../agenda";
import { appLocale } from "../locale";
import type { UiContext, UiFeature } from "./feature";
import { ExplorerItem, ExplorerView, collapseFolders, expandFolder, explorerView, requestSort, wrapFolderSort } from "./explorer-api";
import { leafFile } from "../core/obsidian-internals";
import { CORRESPONDANCE_DIR, PIECES_DIR } from "../schema";

/**
 * Affichage de « 10 Dossiers » dans l'explorateur :
 *  - tri Z→A (réglage « Dossiers en ordre alphabétique inversé ») ;
 *  - dans chaque dossier, Pièces/, Notes/, Correspondance/ et Agenda/ toujours en ordre alphabétique inversé (les noms
 *    commencent par la date : le plus récent en haut) ;
 *  - dossier ouvert : celui du fichier actif ; si le fichier actif est hors des dossiers (tableau de bord…), le
 *    précédent reste ouvert tant qu'un onglet affiche encore un de ses fichiers. Un seul à la fois ;
 *  - « œil » (`showAllCases`) : ouvert = tous les dossiers, fermé = seulement le dossier ouvert. Il bascule seul :
 *    fermé dès qu'un dossier est ouvert, ouvert quand plus aucun ne l'est (un clic reste possible entre-temps) ;
 *  - aucun dossier ouvert → « 10 Dossiers » et ses sous-dossiers sont repliés ;
 *  - une note d'un dossier est ouverte → ce dossier (et « 10 Dossiers ») est déplié dans l'explorateur.
 * Le bouton œil lui-même est dans explorer-toolbar.ts ; il est prévenu par `onEyeChange`.
 */

const isFolder = (it: ExplorerItem) => Array.isArray(it.file?.children);

/** Tri alphabétique inversé (dossiers d'abord, puis fichiers ; nombres comparés numériquement). (fonction pure, testée) */
export function reverseAlpha<T extends ExplorerItem>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const fa = isFolder(a), fb = isFolder(b);
    if (fa !== fb) return fa ? -1 : 1;
    return (b.file?.name ?? "").localeCompare(a.file?.name ?? "", appLocale(), { numeric: true, sensitivity: "base" });
  });
}

/**
 * Contenu de « 10 Dossiers » tel qu'affiché : ordre inversé si demandé, puis, si `onlyCase` n'est pas undefined,
 * seulement ce dossier (null = aucun dossier ; les fichiers éventuels restent). (fonction pure, testée)
 */
export function casesFolderItems<T extends ExplorerItem>(items: T[], reverse: boolean, onlyCase: string | null | undefined): T[] {
  let out = reverse ? reverseAlpha(items) : items;
  if (onlyCase !== undefined) out = out.filter((it) => !isFolder(it) || it.file?.name === onlyCase);
  return out;
}

/** Sous-dossiers d'un dossier d'affaire affichés en ordre inversé (le plus récent en haut). */
export const DESCENDING_SUBFOLDERS = [PIECES_DIR, "Notes", CORRESPONDANCE_DIR, "Agenda"];

/** `path` est « <dossiers>/<affaire>/<Pièces|Notes|Correspondance|Agenda> ». (fonction pure, testée) */
export function isDescendingSubfolder(path: string, casesRoot: string): boolean {
  if (!path.startsWith(casesRoot + "/")) return false;
  const parts = path.slice(casesRoot.length + 1).split("/");
  return parts.length === 2 && DESCENDING_SUBFOLDERS.includes(parts[1]);
}

export class CaseView implements UiFeature {
  /** Dossier ouvert (nom du dossier dans « 10 Dossiers »), ou null. */
  currentCase: string | null = null;
  /** Appelé quand l'œil change d'état (mise à jour du bouton). */
  onEyeChange: () => void = () => {};
  private evaluated = false;
  /** Explorateur dont le tri est enveloppé, et la fonction qui remet le tri d'origine. */
  private wrapped: { view: ExplorerView; unwrap: () => void } | null = null;

  constructor(private ctx: UiContext) {}

  private get settings() {
    return this.ctx.plugin.settings;
  }

  register(): void {
    const ws = this.ctx.plugin.app.workspace;
    ws.onLayoutReady(() => this.updateCurrentCase());
    this.ctx.plugin.registerEvent(
      ws.on("file-open", (file) => {
        this.updateCurrentCase();
        if (file) this.expandCaseOf(file.path);
      })
    );
    this.ctx.plugin.registerEvent(
      ws.on("layout-change", () => {
        this.updateCurrentCase();
        this.apply(); // l'explorateur a pu être recréé (fermé / rouvert)
      })
    );
  }

  /** Enveloppe le tri de l'explorateur (une fois par explorateur) et relance le tri. Réglages et pause lus à chaque tri. */
  apply(): void {
    const view = explorerView(this.ctx.plugin.app);
    if (!view) return;
    if (this.wrapped && this.wrapped.view !== view) this.dispose(); // explorateur recréé
    if (!this.wrapped) {
      const unwrap = wrapFolderSort(view, (path, items) => {
        const s = this.settings;
        if (!this.ctx.active) return items;
        const root = normalizePath(s.casesFolder);
        if (isDescendingSubfolder(path, root)) return reverseAlpha(items);
        if (path !== root) return items;
        return casesFolderItems(items, s.casesReverseSort, s.showAllCases ? undefined : this.currentCase);
      });
      if (!unwrap) return; // API absente : ordre normal
      this.wrapped = { view, unwrap };
    }
    requestSort(view);
  }

  dispose(): void {
    const w = this.wrapped;
    if (!w) return;
    w.unwrap();
    this.wrapped = null;
    requestSort(w.view);
  }

  async toggleShowAll(): Promise<void> {
    this.settings.showAllCases = !this.settings.showAllCases;
    await this.ctx.plugin.saveSettings();
    this.onEyeChange();
    this.apply();
  }

  /** Recalcule le dossier ouvert ; à chaque changement : œil, repli, retri. */
  private updateCurrentCase(): void {
    const { workspace } = this.ctx.plugin.app;
    const s = this.settings;
    const active = workspace.getActiveFile();
    let next = active ? caseOfPath(active.path, s) : null;
    if (!next && this.currentCase) {
      const prefix = `${normalizePath(s.casesFolder)}/${this.currentCase}/`;
      let stillOpen = false;
      workspace.iterateRootLeaves((l) => {
        if (leafFile(l)?.path.startsWith(prefix)) stillOpen = true;
      });
      if (stillOpen) next = this.currentCase;
    }
    const first = !this.evaluated;
    this.evaluated = true;
    if (next === this.currentCase && !first) return;
    this.currentCase = next;
    if (next === null) this.collapseCases();
    const showAll = next === null;
    if (s.showAllCases !== showAll) {
      s.showAllCases = showAll;
      void this.ctx.plugin.saveSettings();
      this.onEyeChange();
    }
    if (this.wrapped) requestSort(this.wrapped.view);
  }

  /**
   * Déplie dans l'explorateur le dossier d'affaire de `path` (et « 10 Dossiers ») ; rien si `path` est hors des
   * dossiers. Après le retri (le dossier peut venir d'être affiché par le filtre de l'œil).
   */
  private expandCaseOf(path: string): void {
    const caseFolder = caseOfPath(path, this.settings);
    if (!this.ctx.active || !caseFolder) return;
    window.setTimeout(() => {
      const view = explorerView(this.ctx.plugin.app);
      if (view) expandFolder(view, `${normalizePath(this.settings.casesFolder)}/${caseFolder}`);
    }, 0);
  }

  /** Replie « 10 Dossiers », les dossiers d'affaires et leurs sous-dossiers. */
  private collapseCases(): void {
    const view = explorerView(this.ctx.plugin.app);
    if (!this.ctx.active || !view) return;
    const root = normalizePath(this.settings.casesFolder);
    collapseFolders(view, (p) => p === root || p.startsWith(root + "/"));
  }
}

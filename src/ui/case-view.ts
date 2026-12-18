import { normalizePath } from "obsidian";
import { count } from "../core/perf";
import { caseOfPath } from "../agenda";
import { appLocale } from "../locale";
import type { UiContext, UiFeature } from "./feature";
import { ExplorerItem, ExplorerView, collapseFolders, expandFolder, explorerView, requestSort, wrapFolderSort } from "./explorer-api";
import { leafFile } from "../core/obsidian-internals";
import { CORRESPONDANCE_DIR, CORRESPONDANCE_FOLDER_NOTE, PIECES_DIR } from "../schema";

/**
 * Affichage de « 10 Dossiers » dans l'explorateur :
 *  - tri Z→A (réglage « Dossiers en ordre alphabétique inversé ») ;
 *  - dans chaque dossier, Pièces/, Notes/ et Agenda/ toujours en ordre alphabétique inversé (les noms commencent par
 *    la date : le plus récent en haut) ; Correspondance/ par date d'envoi ou de réception, la plus récente en haut ;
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

/** Date et heure (`AAAA-MM-JJ` ou `AAAA-MM-JJTHH:mm`) en tête d'une valeur, sinon "". (fonction pure, testée) */
export function sortableDate(v: unknown): string {
  return /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})?/.exec(String(v ?? "").trim())?.[0].replace(" ", "T") ?? "";
}

/**
 * Date d'une correspondance d'après ses propriétés : `date_envoi` si sortante, `date_reception` si entrante (l'autre à
 * défaut), sinon "". (fonction pure, testée)
 */
export function correspondanceDate(fm: Record<string, unknown> | undefined): string {
  if (!fm) return "";
  const [first, second] = fm.sens === "sortant" ? [fm.date_envoi, fm.date_reception] : [fm.date_reception, fm.date_envoi];
  return sortableDate(first) || sortableDate(second);
}

/**
 * Correspondance/ : dossiers du plus récent au plus ancien, d'après `dateOf` (date d'envoi ou de réception de la
 * correspondance), à défaut la date en tête du nom du dossier ; à date égale, ordre alphabétique inversé. Fichiers
 * isolés : après les dossiers. (fonction pure, testée)
 */
export function byCorrespondanceDate<T extends ExplorerItem>(items: T[], dateOf: (item: T) => string): T[] {
  const key = new Map(items.map((it) => [it, sortableDate(dateOf(it)) || sortableDate(it.file?.name)]));
  const alpha = reverseAlpha(items);
  const rank = new Map(alpha.map((it, i) => [it, i]));
  return alpha.sort((a, b) => {
    const fa = isFolder(a), fb = isFolder(b);
    if (fa !== fb) return fa ? -1 : 1;
    const ka = key.get(a)!, kb = key.get(b)!;
    // même jour : une date sans heure compte comme le début de la journée (comparaison de chaînes ISO)
    return ka !== kb ? (kb > ka ? 1 : -1) : rank.get(a)! - rank.get(b)!;
  });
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
  /** Date de chaque _Correspondance.md lue au dernier tri (évite un retri complet quand elle n'a pas changé). */
  private readonly sortedDates = new Map<string, string>();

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
    // date d'envoi / de réception modifiée : retri de Correspondance/
    this.ctx.plugin.registerEvent(
      this.ctx.plugin.app.metadataCache.on("changed", (file) => {
        if (file.name !== CORRESPONDANCE_FOLDER_NOTE || !this.wrapped || !this.ctx.active) return;
        // retri seulement si la date a changé (pas à chaque enregistrement pendant la saisie)
        const date = correspondanceDate(this.ctx.plugin.app.metadataCache.getFileCache(file)?.frontmatter);
        if (this.sortedDates.get(file.path) === date) return;
        this.sortedDates.set(file.path, date);
        requestSort(this.wrapped.view);
      })
    );
    this.ctx.plugin.registerEvent(
      ws.on("layout-change", () => {
        count("explorateur · layout-change");
        this.updateCurrentCase();
        // l'explorateur a pu être recréé (fermé / rouvert) : retri seulement dans ce cas ; un retri complet coûte
        // ~0,35 s (≈ 8 000 dossiers) et layout-change suit chaque ouverture de note ou changement d'onglet
        const view = this.wrap();
        if (view) requestSort(view);
      })
    );
  }

  /** Enveloppe le tri de l'explorateur (une fois par explorateur) et relance le tri. Réglages et pause lus à chaque tri. */
  apply(): void {
    this.wrap();
    if (this.wrapped) requestSort(this.wrapped.view);
  }

  /** Pose l'enveloppe du tri si elle manque ; renvoie l'explorateur s'il vient d'être enveloppé (à retrier), sinon null. */
  private wrap(): ExplorerView | null {
    const view = explorerView(this.ctx.plugin.app);
    if (!view) return null;
    if (this.wrapped && this.wrapped.view !== view) this.dispose(); // explorateur recréé
    if (this.wrapped) return null;
    const unwrap = wrapFolderSort(view, (path, items) => {
      const s = this.settings;
      if (!this.ctx.active) return items;
      const root = normalizePath(s.casesFolder);
      if (isDescendingSubfolder(path, root)) return this.sortSubfolder(path, items);
      if (path !== root) return items;
      return casesFolderItems(items, s.casesReverseSort, s.showAllCases ? undefined : this.currentCase);
    });
    if (!unwrap) return null; // API absente : ordre normal
    this.wrapped = { view, unwrap };
    return view;
  }

  /** Pièces/, Notes/, Agenda/ : ordre alphabétique inversé ; Correspondance/ : par date d'envoi ou de réception. */
  private sortSubfolder<T extends ExplorerItem>(path: string, items: T[]): T[] {
    if (!path.endsWith(`/${CORRESPONDANCE_DIR}`)) return reverseAlpha(items);
    const { app } = this.ctx.plugin;
    return byCorrespondanceDate(items, (it) => {
      const note = it.file?.path ? app.vault.getFileByPath(`${it.file.path}/${CORRESPONDANCE_FOLDER_NOTE}`) : null;
      const date = correspondanceDate(note ? app.metadataCache.getFileCache(note)?.frontmatter : undefined);
      if (note) this.sortedDates.set(note.path, date);
      return date;
    });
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

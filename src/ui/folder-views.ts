import { TFile, normalizePath, setIcon } from "obsidian";
import type { LcmSettings } from "../settings";
import { CATALOGUES, CatalogueDef, catalogueBasePath, openCreate } from "../catalogues";
import type { UiContext, UiFeature } from "./feature";
import { leafFile } from "../core/obsidian-internals";

/**
 * Dossiers « vue » des catalogues qui ont une vue .base (src/catalogues.ts : actions, délais, matières, sous-dossiers de
 * 40 Personnes… ; pas les juridictions, dossier ordinaire) : les notes du dossier ne sont pas listées dans
 * l'explorateur ; un clic sur le dossier ouvre à la place sa vue Bases (`<dossier>.base`, à côté, masquée elle aussi).
 *
 * - Masquage par CSS (attribut data-path des éléments de l'explorateur, comme explorer-css.ts) : enfants du dossier,
 *   flèche de repli et fichier .base.
 * - Clic : écouteur sur le document en phase de capture, limité au titre du dossier dans l'explorateur
 *   (`.nav-files-container .nav-folder-title[data-path=…]`) ; Obsidian ne reçoit pas le clic (pas de dépliage).
 *   Ctrl+clic : nouvel onglet. Si la vue .base manque, rien n'est intercepté ni masqué : dossier ordinaire.
 * - Onglet de la vue .base : boutons natifs « Groupe », « Filtre », « Propriétés » et « + Nouveau » masqués (classe
 *   `fk-catalog-view` sur l'onglet, règles dans styles.css), remplacés par « Nouvelle action » / « Nouveau délai »…
 *   (crée la note dans le dossier, avec son `type`). La barre `.bases-toolbar` se rend parfois après l'ouverture de
 *   l'onglet : le bouton est posé à l'ouverture, puis revérifié un peu après.
 * Inactif (pause) : tout est retiré, les dossiers redeviennent ordinaires.
 */

/** Classe posée sur les onglets qui affichent la vue .base d'un catalogue (voir styles.css). */
export const CATALOG_VIEW_CLS = "fk-catalog-view";
const NEW_BUTTON_CLS = "fk-catalog-new";

/** Dossiers vue (catalogues avec une vue .base) : [dossier, fichier .base, catalogue]. (fonction pure) */
export function folderViews(s: LcmSettings): [string, string, CatalogueDef][] {
  const out: [string, string, CatalogueDef][] = [];
  for (const c of CATALOGUES) {
    if (!c.baseTemplate) continue;
    const dir = normalizePath(c.folder(s) || "");
    if (dir && dir !== "/") out.push([dir, catalogueBasePath(dir), c]);
  }
  return out;
}

/** CSS masquant le contenu des dossiers vue, leur flèche de repli et leur .base. (fonction pure, testée) */
export function folderViewsCss(views: [string, string, ...unknown[]][]): string {
  const q = (p: string) => `"${p.replace(/["\\]/g, "\\$&")}"`;
  return views
    .map(([dir, base]) =>
      [
        `.nav-files-container .nav-folder:has(> .nav-folder-title[data-path=${q(dir)}]) > .nav-folder-children { display: none; }`,
        `.nav-files-container .nav-folder-title[data-path=${q(dir)}] .collapse-icon { visibility: hidden; }`,
        `.nav-files-container .nav-file:has(> .nav-file-title[data-path=${q(base)}]) { display: none; }`,
      ].join("\n")
    )
    .join("\n");
}

export class FolderViews implements UiFeature {
  private style: HTMLStyleElement | null = null;

  constructor(private ctx: UiContext) {}

  private get plugin() {
    return this.ctx.plugin;
  }

  /** Dossiers vue dont le .base existe. */
  private live(): [string, string, CatalogueDef][] {
    return folderViews(this.plugin.settings).filter(([, base]) => this.plugin.app.vault.getAbstractFileByPath(base) instanceof TFile);
  }

  register(): void {
    const p = this.plugin;
    p.registerDomEvent(document, "click", (e) => this.onClick(e), { capture: true });
    // .base créé ou supprimé (initialisation du coffre, l'utilisateur) : masquage recalculé
    const refresh = (f: { path: string }) => folderViews(p.settings).some(([, b]) => b === f.path) && this.apply();
    p.registerEvent(p.app.vault.on("create", refresh));
    p.registerEvent(p.app.vault.on("delete", refresh));
    p.registerEvent(p.app.vault.on("rename", refresh));
    const tabs = () => this.markTabs();
    p.registerEvent(p.app.workspace.on("layout-change", tabs));
    p.registerEvent(p.app.workspace.on("active-leaf-change", tabs));
  }

  /** Classe CATALOG_VIEW_CLS et bouton « Nouveau … » sur les onglets qui affichent la vue d'un catalogue. */
  private markTabs(): void {
    const byBase = new Map(this.ctx.active ? folderViews(this.plugin.settings).map(([, b, c]) => [b, c] as const) : []);
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      const path = leafFile(leaf)?.path;
      const def = path ? byBase.get(path) : undefined;
      const el = leaf.view.containerEl;
      el.toggleClass(CATALOG_VIEW_CLS, !!def);
      el.querySelectorAll<HTMLElement>(`.${NEW_BUTTON_CLS}`).forEach((b) => b.dataset.catalogue !== def?.id && b.remove());
      if (def) this.addNewButton(el, def);
    });
  }

  /** Bouton « Nouveau … » en tête de la barre Bases (construit comme ses boutons natifs). */
  private addNewButton(container: HTMLElement, def: CatalogueDef, retry = true): void {
    const bar = container.querySelector<HTMLElement>(".bases-toolbar");
    if (!bar) {
      if (retry) window.setTimeout(() => this.addNewButton(container, def, false), 300);
      return;
    }
    if (bar.querySelector(`.${NEW_BUTTON_CLS}`)) return;
    const item = createDiv({ cls: `bases-toolbar-item ${NEW_BUTTON_CLS}`, attr: { "aria-label": `${def.newLabel} (${def.title.toLowerCase()})` } });
    item.dataset.catalogue = def.id;
    const btn = item.createDiv({ cls: "text-icon-button tappable", attr: { tabIndex: 0, role: "button" } });
    setIcon(btn.createSpan("text-button-icon"), "plus");
    btn.createSpan({ cls: "text-button-label", text: def.newLabel });
    btn.onclick = () => openCreate(this.plugin, def);
    // boutons propres au catalogue (ex. « Importer un département » des juridictions), juste après « Nouveau … »
    for (const extra of [...(def.actions ?? [])].reverse()) {
      const x = createDiv({ cls: `bases-toolbar-item ${NEW_BUTTON_CLS}`, attr: { "aria-label": extra.label } });
      x.dataset.catalogue = def.id;
      const b = x.createDiv({ cls: "text-icon-button tappable", attr: { tabIndex: 0, role: "button" } });
      setIcon(b.createSpan("text-button-icon"), extra.icon);
      b.createSpan({ cls: "text-button-label", text: extra.label });
      b.onclick = () => extra.run(this.plugin);
      bar.prepend(x);
    }
    bar.prepend(item);
  }

  private onClick(e: MouseEvent): void {
    if (!this.ctx.active || e.button !== 0) return;
    const title = (e.target as HTMLElement | null)?.closest?.(".nav-files-container .nav-folder-title[data-path]");
    if (!(title instanceof HTMLElement)) return;
    const hit = this.live().find(([dir]) => dir === title.dataset.path);
    if (!hit) return;
    const file = this.plugin.app.vault.getAbstractFileByPath(hit[1]);
    if (!(file instanceof TFile)) return;
    e.preventDefault();
    e.stopPropagation();
    void this.plugin.app.workspace.getLeaf(e.ctrlKey || e.metaKey ? "tab" : false).openFile(file);
  }

  apply(): void {
    this.markTabs();
    const css = this.ctx.active ? folderViewsCss(this.live()) : "";
    if (!css) return this.dispose();
    this.style ??= document.head.createEl("style", { attr: { id: "lcm-folder-views" } });
    this.style.textContent = css;
  }

  dispose(): void {
    this.style?.remove();
    this.style = null;
    document.querySelectorAll(`.${CATALOG_VIEW_CLS}`).forEach((el) => el.removeClass(CATALOG_VIEW_CLS));
    document.querySelectorAll(`.${NEW_BUTTON_CLS}`).forEach((el) => el.remove());
  }
}

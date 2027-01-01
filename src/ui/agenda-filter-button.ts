import { Menu, Notice, TFile, WorkspaceLeaf, normalizePath, parseYaml, setIcon, stringifyYaml } from "obsidian";
import type { UiContext, UiFeature } from "./feature";
import { FILTRE_AGENDA, FILTRE_AGENDA_LABELS, FiltreAgenda, currentFilter, withFilter } from "../agenda-filter";
import { leafFile } from "../core/obsidian-internals";
import { newAudience, newEcheance } from "../actions/agenda-actions";

/**
 * Bouton « Filtre : Tous ▾ » dans la barre d'outils du tableau de bord d'agenda (`sidebarDashboard`, src/arborescence.ts),
 * et commandes Ctrl+P équivalentes. Le choix réécrit les filtres généraux du .base (agenda-filter.ts).
 * À droite de la barre, deux boutons d'appel à l'action : « Nouvelle action » et « Nouvelle audience » (mêmes fenêtres
 * que les commandes, actions/agenda-actions.ts).
 *
 * Dans ce tableau de bord seulement, les boutons natifs « Groupe », « Filtre », « Propriétés » et « + Nouveau » sont masqués
 * (classe `fk-agenda-dashboard` sur l'onglet, règles dans styles.css) ; ils réapparaissent en pause.
 *
 * Éléments internes : la barre `.bases-toolbar` de la vue Bases et les classes de ses boutons (vérifiées par
 * diagnostic.ts). Si elles changent, le bouton n'apparaît plus (ou les boutons natifs réapparaissent) mais les
 * commandes continuent de fonctionner.
 */

export const BASES_TOOLBAR = ".bases-toolbar";
const BUTTON_CLS = "fk-agenda-filter";
const DASHBOARD_CLS = "fk-agenda-dashboard";
const CTA_CLS = "fk-agenda-cta";
/** Boutons natifs masqués dans le tableau de bord d'agenda (voir styles.css). */
export const HIDDEN_TOOLBAR_ITEMS = [".bases-toolbar-group-menu", ".bases-toolbar-filter-menu", ".bases-toolbar-properties-menu", ".bases-toolbar-new-item-menu"];

export class AgendaFilterButton implements UiFeature {
  constructor(private ctx: UiContext) {}

  register(): void {
    const p = this.ctx.plugin;
    for (const key of Object.values(FILTRE_AGENDA)) {
      p.addCommand({ id: `agenda-filtre-${key}`, name: `Agenda : afficher ${FILTRE_AGENDA_LABELS[key].toLowerCase()}`, callback: () => void this.choose(key) });
    }
    const refresh = () => void this.apply();
    p.registerEvent(p.app.workspace.on("layout-change", refresh));
    p.registerEvent(p.app.workspace.on("active-leaf-change", refresh));
    p.registerEvent(p.app.vault.on("modify", (f) => f.path === this.path() && refresh()));
  }

  /** Ajoute (ou retire, si l'interface est inactive) le bouton dans chaque onglet du tableau de bord. */
  async apply(): Promise<void> {
    const leaves = this.leaves();
    if (!this.ctx.active || !leaves.length) {
      if (!this.ctx.active) this.dispose();
      return;
    }
    const current = await this.current();
    for (const leaf of leaves) {
      leaf.view.containerEl.addClass(DASHBOARD_CLS);
      const bar = leaf.view.containerEl.querySelector<HTMLElement>(BASES_TOOLBAR);
      if (!bar) continue;
      let item = bar.querySelector<HTMLElement>(`.${BUTTON_CLS}`);
      if (!item) item = this.create(bar);
      this.render(item, current);
      if (!bar.querySelector(`.${CTA_CLS}`)) this.addCtas(bar);
    }
  }

  dispose(): void {
    document.querySelectorAll(`.${BUTTON_CLS}, .${CTA_CLS}`).forEach((el) => el.remove());
    document.querySelectorAll(`.${DASHBOARD_CLS}`).forEach((el) => el.removeClass(DASHBOARD_CLS));
  }

  private path(): string {
    return normalizePath(this.ctx.plugin.settings.sidebarDashboard);
  }

  private file(): TFile | null {
    const f = this.ctx.plugin.app.vault.getAbstractFileByPath(this.path());
    return f instanceof TFile ? f : null;
  }

  private leaves(): WorkspaceLeaf[] {
    const out: WorkspaceLeaf[] = [];
    this.ctx.plugin.app.workspace.iterateAllLeaves((l) => {
      if (leafFile(l)?.path === this.path()) out.push(l);
    });
    return out;
  }

  private async current(): Promise<FiltreAgenda> {
    const f = this.file();
    if (!f) return FILTRE_AGENDA.TOUS;
    const doc = parseYaml(await this.ctx.plugin.app.vault.cachedRead(f)) ?? {};
    return currentFilter(doc, this.ctx.plugin.settings.officeFolder);
  }

  /** Bouton construit comme ceux de la barre Bases (`bases-toolbar-item` > `text-icon-button`), en premier. */
  private create(bar: HTMLElement): HTMLElement {
    const item = createDiv({ cls: `bases-toolbar-item ${BUTTON_CLS}` });
    const btn = item.createDiv({ cls: "text-icon-button tappable", attr: { tabIndex: 0, role: "button" } });
    setIcon(btn.createSpan("text-button-icon"), "filter");
    btn.createSpan("text-button-label");
    btn.onclick = (evt) => void this.openMenu(evt);
    bar.prepend(item);
    return item;
  }

  /** « Nouvelle action » et « Nouvelle audience », en fin de barre, mis en avant (styles.css). */
  private addCtas(bar: HTMLElement): void {
    const p = this.ctx.plugin;
    const cta = (label: string, icon: string, run: () => void) => {
      const item = bar.createDiv({ cls: `bases-toolbar-item ${CTA_CLS}` });
      const btn = item.createDiv({ cls: "text-icon-button tappable", attr: { tabIndex: 0, role: "button", "aria-label": label } });
      setIcon(btn.createSpan("text-button-icon"), icon);
      btn.createSpan({ cls: "text-button-label", text: label });
      btn.onclick = run;
      btn.onkeydown = (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), run());
    };
    cta("Nouvelle action", "alarm-clock", () => newEcheance(p));
    cta("Nouvelle audience", "landmark", () => newAudience(p));
  }

  private render(item: HTMLElement, current: FiltreAgenda): void {
    const label = item.querySelector(".text-button-label");
    if (label) label.textContent = current === FILTRE_AGENDA.TOUS ? "Filtre : Tous" : `Filtre : ${FILTRE_AGENDA_LABELS[current]}`;
    item.toggleClass("is-filtered", current !== FILTRE_AGENDA.TOUS);
    item.setAttr("aria-label", "Filtrer toutes les vues de l'agenda");
  }

  private async openMenu(evt: MouseEvent): Promise<void> {
    const current = await this.current();
    const menu = new Menu();
    for (const key of Object.values(FILTRE_AGENDA)) {
      menu.addItem((i) => i.setTitle(FILTRE_AGENDA_LABELS[key]).setChecked(key === current).onClick(() => void this.choose(key)));
    }
    menu.showAtMouseEvent(evt);
  }

  /** Réécrit les filtres généraux du .base avec le filtre choisi. */
  async choose(key: FiltreAgenda): Promise<void> {
    const f = this.file();
    if (!f) return void new Notice(`Tableau de bord introuvable : ${this.path()} (emplacement fixe, src/arborescence.ts).`);
    const office = this.ctx.plugin.settings.officeFolder;
    await this.ctx.plugin.app.vault.process(f, (text) => stringifyYaml(withFilter(parseYaml(text) ?? {}, key, office)));
    new Notice(`Agenda : ${FILTRE_AGENDA_LABELS[key]}`);
    await this.apply();
  }
}

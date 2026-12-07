import { AbstractInputSuggest, TFile, prepareFuzzySearch, setIcon } from "obsidian";
import type FallkastenPlugin from "../main";
import { CaseInfo, linkText, listCases } from "../agenda";
import { NewCaseModal } from "../dossier";
import type { UiContext, UiFeature } from "./feature";
import type { CaseView } from "./case-view";
import { EXPAND_ALL_LABEL, REVEAL_LABEL, expandFolder, explorerToolbar, explorerView, toolbarButton } from "./explorer-api";

/**
 * Barre au-dessus de l'explorateur, avant « Révéler automatiquement le fichier actuel » :
 * [+ Nouveau dossier] [Rechercher un dossier…] [œil].
 * Repère : « Révéler automatiquement », sinon « Tout développer / réduire », sinon en fin de barre.
 * Idempotent : remis en place si l'explorateur est recréé (layout-change).
 */
export class ExplorerToolbar implements UiFeature {
  private wrap: HTMLElement | null = null;
  private eye: HTMLElement | null = null;

  constructor(private ctx: UiContext, private cases: CaseView) {
    cases.onEyeChange = () => this.updateEye();
  }

  register(): void {
    const ws = this.ctx.plugin.app.workspace;
    ws.onLayoutReady(() => this.apply());
    this.ctx.plugin.registerEvent(ws.on("layout-change", () => this.apply()));
  }

  apply(): void {
    const bar = explorerToolbar(this.ctx.plugin.app);
    if (!bar || (this.wrap && bar.contains(this.wrap))) return;
    this.dispose();
    const p = this.ctx.plugin;

    const wrap = createDiv({ cls: "lcm-case-search" });
    // pas de classe nav-action-button : la règle « Masquer les boutons de l'explorateur » viserait ce libellé
    const add = wrap.createDiv({ cls: "clickable-icon lcm-new-case-button", attr: { "aria-label": "Nouveau dossier" } });
    setIcon(add, "plus");
    add.onclick = () => new NewCaseModal(p).open();
    const input = wrap.createEl("input", { type: "search", placeholder: "Rechercher un dossier…", attr: { "aria-label": "Rechercher un dossier (ouvre _Dossier)" } });
    new CaseSuggest(p, input);

    const anchor = toolbarButton(bar, REVEAL_LABEL) ?? toolbarButton(bar, EXPAND_ALL_LABEL);
    if (anchor) anchor.insertAdjacentElement("beforebegin", wrap);
    else bar.appendChild(wrap);

    const eye = createDiv({ cls: "clickable-icon nav-action-button lcm-eye-button" });
    eye.onclick = () => void this.cases.toggleShowAll();
    wrap.insertAdjacentElement("afterend", eye);

    this.wrap = wrap;
    this.eye = eye;
    this.updateEye();
  }

  dispose(): void {
    this.wrap?.remove();
    this.eye?.remove();
    this.wrap = this.eye = null;
  }

  private updateEye(): void {
    const btn = this.eye;
    if (!btn) return;
    const all = this.ctx.plugin.settings.showAllCases;
    btn.empty();
    setIcon(btn, all ? "eye" : "eye-off");
    btn.setAttr("aria-label", all ? "Tous les dossiers sont affichés : cliquer pour n'afficher que le dossier ouvert" : "Seul le dossier ouvert est affiché : cliquer pour afficher tous les dossiers");
    btn.toggleClass("is-active", !all);
  }
}

/** Dossier proposé par la recherche : nom du dossier + client et partie adverse (frontmatter de _Dossier.md). */
type CaseHit = { c: CaseInfo; client: string; adverse: string };

/** Autocomplétion des dossiers de « 10 Dossiers » (recherche approchée sur nom, client, partie adverse). */
class CaseSuggest extends AbstractInputSuggest<CaseHit> {
  constructor(private plugin: FallkastenPlugin, private input: HTMLInputElement) {
    super(plugin.app, input);
    this.limit = 50;
  }

  protected getSuggestions(query: string): CaseHit[] {
    const app = this.plugin.app;
    const hits: CaseHit[] = listCases(app, this.plugin.settings)
      .filter((c) => c.caseNote)
      .map((c) => {
        const fm = app.metadataCache.getFileCache(c.caseNote!)?.frontmatter ?? {};
        return { c, client: linkText(fm.client), adverse: linkText(fm.partie_adverse) };
      });
    const q = query.trim();
    if (!q) return hits;
    const fuzzy = prepareFuzzySearch(q);
    return hits
      .map((h) => ({ h, m: fuzzy(`${h.c.folder} ${h.client} ${h.adverse}`) }))
      .filter((x) => x.m)
      .sort((a, b) => b.m!.score - a.m!.score)
      .map((x) => x.h);
  }

  renderSuggestion(h: CaseHit, el: HTMLElement): void {
    el.createDiv({ text: h.c.folder });
    const sub = [h.client, h.adverse].filter(Boolean).join(" c. ");
    if (sub) el.createDiv({ cls: "lcm-case-search-sub", text: sub });
  }

  selectSuggestion(h: CaseHit): void {
    this.input.value = "";
    this.close();
    this.input.blur();
    if (h.c.caseNote) void this.openCase(h.c.caseNote);
  }

  /**
   * Ouvre _Dossier.md, puis montre l'affaire dans l'explorateur : volet de gauche ouvert, explorateur au premier
   * plan, « 10 Dossiers » et le dossier de l'affaire dépliés. Le dépliage attend la fin du retri de l'explorateur
   * (dossier ouvert seul affiché, ui/case-view.ts).
   */
  private async openCase(note: TFile): Promise<void> {
    const ws = this.plugin.app.workspace;
    await ws.getLeaf(false).openFile(note);
    const explorer = ws.getLeavesOfType("file-explorer")[0];
    if (!explorer) return;
    ws.leftSplit.expand();
    await ws.revealLeaf(explorer);
    const folder = note.parent?.path;
    if (!folder) return;
    window.setTimeout(() => {
      const view = explorerView(this.plugin.app);
      if (view) expandFolder(view, folder);
    }, 50);
  }
}

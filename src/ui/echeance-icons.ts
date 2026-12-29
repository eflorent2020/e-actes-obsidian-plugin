import { TFile, debounce, displayTooltip } from "obsidian";
import type { UiContext, UiFeature } from "./feature";
import { collectItems } from "../agenda";
import { STATUT_ECHEANCE } from "../vocabulaire";
import { formatDate, normalizeDate } from "../dates";

/**
 * Icône devant le nom des échéances dans l'explorateur : horloge (styles.css, classe lcm-echeance-icon posée par
 * explorer-css.ts), remplacée par une coche quand l'échéance est faite (`statut: fait`). Feuille de style générée
 * (attribut data-path), comme ui/piece-labels.ts ; recalculée quand une note change, est renommée ou supprimée.
 * Au survol d'une échéance, l'infobulle de l'explorateur montre sa date (propriété `date`) au lieu des dates de
 * création et de modification du fichier.
 */

const CHECK =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='20 6 9 17 4 12'/%3E%3C/svg%3E\")";

/**
 * Infobulle d'une échéance : sa date, et la date où elle a été faite. Null si ce n'est pas une échéance datée.
 * (fonction pure, testée)
 */
export function echeanceTooltip(fm: Record<string, unknown> | undefined, locale?: string): string | null {
  if (fm?.type !== "echeance") return null;
  const date = normalizeDate(fm.date);
  if (!date) return null;
  const done = fm.statut === STATUT_ECHEANCE.FAIT;
  const faitLe = normalizeDate(fm.fait_le);
  return `Échéance du ${formatDate(date, locale)}${done ? (faitLe ? ` — faite le ${formatDate(faitLe, locale)}` : " — faite") : ""}`;
}

/**
 * Règles CSS : coche verte devant chaque échéance faite, à la place de l'horloge (!important : l'emporte sur les règles
 * de l'horloge, plus précises, d'explorer-css.ts). (fonction pure, testée)
 */
export function doneEcheancesCss(paths: string[]): string {
  if (!paths.length) return "";
  const q = (x: string) => `"${x.replace(/["\\]/g, "\\$&").replace(/\n/g, " ")}"`;
  const sel = paths.map((p) => `body.lcm-echeance-icon .nav-file-title.nav-file-title[data-path=${q(p)}] .nav-file-title-content::before`).join(",\n");
  return `${sel} {\n  -webkit-mask-image: ${CHECK} !important;\n  mask-image: ${CHECK} !important;\n  background-color: var(--color-green) !important;\n}`;
}

export class EcheanceIcons implements UiFeature {
  private style: HTMLStyleElement | null = null;
  private readonly refresh = debounce(() => this.apply(), 300, true);

  constructor(private ctx: UiContext) {}

  register(): void {
    const { app } = this.ctx.plugin;
    const p = this.ctx.plugin;
    p.registerEvent(app.metadataCache.on("changed", (_f, _d, cache) => cache.frontmatter?.type === "echeance" && this.refresh()));
    p.registerEvent(app.metadataCache.on("resolved", () => this.refresh()));
    p.registerEvent(app.vault.on("rename", () => this.refresh()));
    p.registerEvent(app.vault.on("delete", () => this.refresh()));
    // après l'explorateur (écouteur délégué sur son conteneur) : notre infobulle remplace la sienne, même délai
    p.registerDomEvent(document, "pointerover", (e: PointerEvent) => this.tooltip(e));
  }

  private tooltip(e: PointerEvent): void {
    if (!this.ctx.active) return;
    const el = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(".nav-files-container .nav-file-title[data-path]");
    if (!el || (e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) return; // déjà sur l'élément
    const file = this.ctx.plugin.app.vault.getAbstractFileByPath(el.dataset.path ?? "");
    if (!(file instanceof TFile)) return;
    const text = echeanceTooltip(this.ctx.plugin.app.metadataCache.getFileCache(file)?.frontmatter);
    if (!text) return;
    const side = el.closest(".mod-right-split") ? "left" : "right";
    displayTooltip(el, text, { placement: side, delay: 1000 });
  }

  apply(): void {
    const { app, settings } = this.ctx.plugin;
    const paths = this.ctx.active
      ? collectItems(app, settings).filter((i) => i.kind === "echeance" && i.statut === STATUT_ECHEANCE.FAIT).map((i) => i.file.path)
      : [];
    const css = doneEcheancesCss(paths);
    if (!css) return this.dispose();
    this.style ??= document.head.createEl("style", { attr: { id: "lcm-echeance-icons" } });
    if (this.style.textContent !== css) this.style.textContent = css;
  }

  dispose(): void {
    this.style?.remove();
    this.style = null;
  }
}

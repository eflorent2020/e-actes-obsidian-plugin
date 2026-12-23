import { debounce } from "obsidian";
import type { UiContext, UiFeature } from "./feature";
import { collectItems } from "../agenda";
import { STATUT_ECHEANCE } from "../vocabulaire";

/**
 * Icône devant le nom des échéances dans l'explorateur : horloge (styles.css, classe lcm-echeance-icon posée par
 * explorer-css.ts), remplacée par une coche quand l'échéance est faite (`statut: fait`). Feuille de style générée
 * (attribut data-path), comme ui/piece-labels.ts ; recalculée quand une note change, est renommée ou supprimée.
 */

const CHECK =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='20 6 9 17 4 12'/%3E%3C/svg%3E\")";

/** Règles CSS : coche (couleur du texte, comme l'horloge) devant chaque échéance faite ; classe doublée : l'emporte sur styles.css. (fonction pure, testée) */
export function doneEcheancesCss(paths: string[]): string {
  if (!paths.length) return "";
  const q = (x: string) => `"${x.replace(/["\\]/g, "\\$&").replace(/\n/g, " ")}"`;
  const sel = paths.map((p) => `body.lcm-echeance-icon .nav-file-title.nav-file-title[data-path=${q(p)}] .nav-file-title-content::before`).join(",\n");
  return `${sel} {\n  -webkit-mask-image: ${CHECK};\n  mask-image: ${CHECK};\n}`;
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

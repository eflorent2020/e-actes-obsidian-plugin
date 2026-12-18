import { TFile, debounce } from "obsidian";
import { timed } from "../core/perf";
import type { UiContext, UiFeature } from "./feature";
import { isOutgoingEmail, isSent } from "../mail";
import { inFolder } from "../agenda";
import { CORRESPONDANCE_FOLDER_NOTE } from "../schema";

/**
 * Courriels sortants pas encore envoyés en orange dans l'explorateur (alerte) : le dossier de la correspondance et sa
 * note. Feuille de style générée (attribut data-path), recalculée quand une note change, est renommée ou supprimée.
 * Archives ignorées. Inactif (pause) : retirée.
 */

/** Règles CSS colorant ces chemins (note) et, pour une note de dossier-correspondance, son dossier. (fonction pure, testée) */
export function unsentMailCss(notePaths: string[], folderNoteName: string): string {
  const q = (p: string) => `"${p.replace(/["\\]/g, "\\$&")}"`;
  const sel: string[] = [];
  for (const p of notePaths) {
    sel.push(`.nav-files-container .nav-file-title[data-path=${q(p)}]`);
    if (p.endsWith(`/${folderNoteName}`)) sel.push(`.nav-files-container .nav-folder-title[data-path=${q(p.slice(0, -folderNoteName.length - 1))}]`);
  }
  return sel.length ? `${sel.join(",\n")} { color: var(--color-orange); font-weight: 600; }` : "";
}

export class UnsentMailHighlight implements UiFeature {
  private style: HTMLStyleElement | null = null;
  private readonly refresh = debounce(() => this.apply(), 500, true);

  constructor(private ctx: UiContext) {}

  register(): void {
    const { app } = this.ctx.plugin;
    this.ctx.plugin.registerEvent(app.metadataCache.on("changed", () => this.refresh()));
    this.ctx.plugin.registerEvent(app.metadataCache.on("resolved", () => this.refresh()));
    this.ctx.plugin.registerEvent(app.vault.on("rename", () => this.refresh()));
    this.ctx.plugin.registerEvent(app.vault.on("delete", () => this.refresh()));
  }

  apply(): void {
    timed("déco · courriels non envoyés", () => this.applyNow());
  }

  private applyNow(): void {
    const { app, settings } = this.ctx.plugin;
    const paths = this.ctx.active
      ? app.vault
          .getMarkdownFiles()
          .filter((f: TFile) => !inFolder(f.path, settings.archivesFolder) && !inFolder(f.path, settings.sandboxFolder) && isOutgoingEmail(app, f) && !isSent(app, f))
          .map((f) => f.path)
      : [];
    const css = unsentMailCss(paths, CORRESPONDANCE_FOLDER_NOTE);
    if (!css) return this.dispose();
    this.style ??= document.head.createEl("style", { attr: { id: "lcm-unsent-mail" } });
    if (this.style.textContent !== css) this.style.textContent = css;
  }

  dispose(): void {
    this.style?.remove();
    this.style = null;
  }
}

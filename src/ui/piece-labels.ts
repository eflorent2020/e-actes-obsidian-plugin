import { TFile, TFolder, debounce } from "obsidian";
import { gauge, timed } from "../core/perf";
import type { UiContext, UiFeature } from "./feature";
import { listCases } from "../agenda";
import { caseNumbers } from "../bordereau";
import { piecesRoot } from "../pieces";
import { BORDEREAU_NOTE, PIECE_NOTE } from "../schema";

/**
 * Dans l'explorateur, à droite du nom du dossier de chaque pièce (Pièces/<pièce>/), en grisé : son `nom` (s'il dit
 * autre chose que le nom du dossier) et son ou ses numéros de bordereau, ex. « 2018-01-25 Acte  Livret de famille · n° 3 ».
 * Rien n'est renommé ni modifié : feuille de style générée (attribut data-path + ::after), comme ui/unsent-mail.ts ;
 * recalculée quand une note de pièce ou un bordereau change, ou quand un fichier est renommé ou supprimé. Pause : retirée.
 */

/** Texte affiché à côté du dossier d'une pièce ; "" si rien à ajouter. (fonction pure, testée) */
export function pieceLabel(folder: string, nom: string, nums: number[]): string {
  const bare = (x: string) => x.replace(/^\d{4}-\d{2}-\d{2}\s+/, "").replace(/\s*\(adverse\)\s*$/i, "").trim().toLowerCase();
  const parts: string[] = [];
  if (nom.trim() && bare(nom) !== bare(folder)) parts.push(nom.trim());
  if (nums.length) parts.push(`n° ${nums.join(", ")}`);
  return parts.join(" · ");
}

/** Règles CSS : libellé après le titre de chaque dossier (chemin → texte). (fonction pure, testée) */
export function pieceLabelsCss(labels: { path: string; label: string }[]): string {
  const q = (x: string) => `"${x.replace(/["\\]/g, "\\$&").replace(/\n/g, " ")}"`;
  const rules = labels
    .filter((l) => l.label)
    .map((l) => `.nav-files-container .nav-folder-title[data-path=${q(l.path)}] .nav-folder-title-content::after { content: ${q(l.label)}; }`);
  if (!rules.length) return "";
  return [
    `.nav-files-container .nav-folder-title .nav-folder-title-content::after { color: var(--text-faint); font-size: var(--font-ui-smaller); margin-left: 0.6em; }`,
    ...rules,
  ].join("\n");
}

export class PieceLabels implements UiFeature {
  private style: HTMLStyleElement | null = null;
  private run = 0;
  private readonly refresh = debounce(() => this.apply(), 500, true);

  constructor(private ctx: UiContext) {}

  register(): void {
    const { app } = this.ctx.plugin;
    const p = this.ctx.plugin;
    p.registerEvent(app.metadataCache.on("changed", (f) => (f.name === PIECE_NOTE || f.name === BORDEREAU_NOTE) && this.refresh()));
    p.registerEvent(app.metadataCache.on("resolved", () => this.refresh()));
    p.registerEvent(app.vault.on("rename", () => this.refresh()));
    p.registerEvent(app.vault.on("delete", () => this.refresh()));
  }

  apply(): void {
    void timed("déco · libellés des pièces", () => this.compute());
  }

  private async compute(): Promise<void> {
    const run = ++this.run;
    const { app, settings } = this.ctx.plugin;
    const labels: { path: string; label: string }[] = [];
    if (this.ctx.active)
      for (const c of listCases(app, settings)) {
        const root = app.vault.getAbstractFileByPath(piecesRoot(settings, c.folder));
        if (!(root instanceof TFolder)) continue;
        const nums = await caseNumbers(app, settings, c.folder);
        for (const dir of root.children) {
          if (!(dir instanceof TFolder)) continue;
          const note = app.vault.getAbstractFileByPath(`${dir.path}/${PIECE_NOTE}`);
          if (!(note instanceof TFile)) continue;
          const nom = String(app.metadataCache.getFileCache(note)?.frontmatter?.nom ?? "");
          labels.push({ path: dir.path, label: pieceLabel(dir.name, nom, nums.get(note.path) ?? []) });
        }
      }
    if (run !== this.run) return; // un calcul plus récent est en cours
    const css = pieceLabelsCss(labels);
    if (!css) return this.dispose();
    this.style ??= document.head.createEl("style", { attr: { id: "lcm-piece-labels" } });
    if (this.style.textContent !== css) {
      const style = this.style;
      timed("déco · libellés des pièces : feuille de style réécrite", () => (style.textContent = css));
      gauge("déco · libellés des pièces : règles CSS", labels.filter((l) => l.label).length + 1);
    }
  }

  dispose(): void {
    this.run++; // un calcul en cours n'affichera rien
    this.style?.remove();
    this.style = null;
  }
}

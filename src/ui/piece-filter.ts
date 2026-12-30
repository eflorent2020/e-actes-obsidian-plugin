import { TFile, TFolder } from "obsidian";
import type { UiContext, UiFeature } from "./feature";
import { inFolder } from "../agenda";
import { PIECE_NOTE, PIECES_DIR } from "../schema";

/**
 * Filtre des pièces dans l'explorateur : clic droit sur le sous-dossier « Pièces » d'un dossier (ou d'une copie du bac
 * à sable) → nos pièces, pièces adverses, autres pièces (partie libre : tiers, intervenant…), ou toutes. Les autres
 * dossiers de pièces sont masqués par une feuille de style générée (rien n'est déplacé) ; tant qu'un filtre est
 * appliqué, une icône filtre et son nom suivent « Pièces ». Pour la session (non mémorisé) ; pause : retiré.
 */

export type PieceSide = "nous" | "adverse" | "autre";

export const SIDE_LABELS: Record<PieceSide, string> = { nous: "nos pièces", adverse: "pièces adverses", autre: "autres pièces" };

/** Côté d'une pièce d'après sa propriété `partie` (vide : « nous », valeur par défaut). (fonction pure, testée) */
export function sideOf(partie: unknown): PieceSide {
  const p = String(partie ?? "").trim().toLowerCase();
  return !p || p === "nous" ? "nous" : p === "adverse" ? "adverse" : "autre";
}

/** Feuille de style : pièces masquées ; icône filtre avant « Pièces », nom du filtre après. (fonction pure, testée) */
export function pieceFilterCss(filters: { path: string; side: PieceSide; hidden: string[] }[]): string {
  if (!filters.length) return "";
  const q = (p: string) => `"${p.replace(/["\\]/g, "\\$&")}"`;
  const title = (p: string) => `.nav-files-container .nav-folder-title[data-path=${q(p)}] .nav-folder-title-content`;
  const out: string[] = [];
  for (const f of filters) {
    for (const h of f.hidden) out.push(`.nav-files-container .nav-folder:has(> .nav-folder-title[data-path=${q(h)}]) { display: none; }`);
    out.push(`${title(f.path)}::after { content: ${q(SIDE_LABELS[f.side])}; color: var(--text-accent); font-size: var(--font-ui-smaller); margin-left: 0.5em; }`);
  }
  out.push(`${filters.map((f) => `${title(f.path)}::before`).join(",\n")} {
  content: "";
  display: inline-block;
  width: 0.9em;
  height: 0.9em;
  margin-right: 0.35em;
  vertical-align: -0.1em;
  background-color: var(--text-accent);
  -webkit-mask: var(--lcm-filter-mask) center / contain no-repeat;
  mask: var(--lcm-filter-mask) center / contain no-repeat;
}`);
  return out.join("\n");
}

export class PieceFilter implements UiFeature {
  /** Dossier « Pièces » → côté affiché (absent : toutes). */
  private readonly filters = new Map<string, PieceSide>();
  private style: HTMLStyleElement | null = null;

  constructor(private ctx: UiContext) {}

  register(): void {
    const p = this.ctx.plugin;
    // une partie changée, une pièce ajoutée, renommée ou supprimée : le filtre se recalcule
    p.changes.on((b) => this.filters.size > 0 && (b.structural || b.files.some((f) => f.name === PIECE_NOTE)) && this.apply());
  }

  /** Sous-dossier « Pièces » d'un dossier ou d'une copie du bac à sable ? */
  isPiecesFolder(f: unknown): f is TFolder {
    const s = this.ctx.plugin.settings;
    return f instanceof TFolder && f.name === PIECES_DIR && (inFolder(f.path, s.casesFolder) || inFolder(f.path, s.sandboxFolder));
  }

  current(folder: TFolder): PieceSide | null {
    return this.filters.get(folder.path) ?? null;
  }

  set(folder: TFolder, side: PieceSide | null): void {
    if (side) this.filters.set(folder.path, side);
    else this.filters.delete(folder.path);
    this.apply();
  }

  apply(): void {
    const { app } = this.ctx.plugin;
    const rules: { path: string; side: PieceSide; hidden: string[] }[] = [];
    if (this.ctx.active)
      for (const [path, side] of this.filters) {
        const root = app.vault.getAbstractFileByPath(path);
        if (!(root instanceof TFolder)) continue;
        const hidden = root.children
          .filter((c): c is TFolder => c instanceof TFolder)
          .filter((dir) => {
            const note = app.vault.getAbstractFileByPath(`${dir.path}/${PIECE_NOTE}`);
            return note instanceof TFile && sideOf(app.metadataCache.getFileCache(note)?.frontmatter?.partie) !== side;
          })
          .map((dir) => dir.path);
        rules.push({ path, side, hidden });
      }
    const css = pieceFilterCss(rules);
    if (!css) return this.dispose();
    this.style ??= document.head.createEl("style", { attr: { id: "lcm-piece-filter" } });
    if (this.style.textContent !== css) this.style.textContent = css;
  }

  dispose(): void {
    this.style?.remove();
    this.style = null;
  }
}

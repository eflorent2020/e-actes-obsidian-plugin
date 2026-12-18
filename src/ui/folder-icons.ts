import { setIcon } from "obsidian";
import { timed } from "../core/perf";
import type { UiContext, UiFeature } from "./feature";
import { explorerFiles } from "./explorer-api";

/**
 * Dossiers racine numérotés : icône à la place du numéro (« 00 A classer » → 📥 A classer), à l'écran seulement
 * (le nom réel, donc le tri, ne change pas). Réglage « Icônes à la place des numéros ».
 */

/** Dossier racine numéroté : « 00 A classer » → numéro + libellé. */
const NUMBERED = /^(\d{1,3})\s+(.+)$/;

/**
 * Icône Lucide d'un dossier racine numéroté (les réglages désignent les dossiers : un renommage est suivi), sinon `folder`.
 * Renvoie null si le dossier n'est pas un dossier racine numéroté. (fonction pure, testée)
 */
export function folderIconFor(path: string, s: Record<string, unknown>): { icon: string; label: string } | null {
  if (path.includes("/")) return null;
  const m = NUMBERED.exec(path);
  if (!m) return null;
  const dirOf = (v: unknown) => String(v ?? "").split("/")[0];
  const byKey: [unknown, string][] = [
    [s.inboxFolder, "inbox"],
    [s.casesFolder, "briefcase"],
    [s.sandboxFolder, "venetian-mask"],
    [dirOf(s.sidebarDashboard), "layout-dashboard"],
    [s.officeFolder, "calendar-days"],
    [s.peopleFolder, "users"],
    [s.courtsFolder, "landmark"],
    [dirOf(s.delaisFolder), "book-open"],
    [s.archivesFolder, "archive"],
  ];
  const icon = byKey.find(([v]) => v === path)?.[1] ?? "folder";
  return { icon, label: m[2] };
}

export class FolderIcons implements UiFeature {
  /** Surveille l'explorateur : il redessine ses titres (dépliage, renommage), on remet alors les icônes. */
  private observer: MutationObserver | null = null;
  private applying = false;

  constructor(private ctx: UiContext) {}

  register(): void {
    this.ctx.plugin.registerEvent(this.ctx.plugin.app.workspace.on("layout-change", () => this.apply()));
  }

  /** Pose les icônes (idempotent) ; un observateur les remet quand l'explorateur redessine ses titres. */
  apply(): void {
    timed("déco · icônes de dossiers", () => this.applyNow());
  }

  private applyNow(): void {
    const container = explorerFiles();
    if (!this.ctx.active || !this.ctx.plugin.settings.folderIcons || !container) return this.dispose();
    this.applying = true;
    try {
      for (const title of Array.from(container.querySelectorAll<HTMLElement>(".nav-folder-title[data-path]"))) {
        const spec = folderIconFor(title.dataset.path ?? "", this.ctx.plugin.settings as unknown as Record<string, unknown>);
        const content = title.querySelector<HTMLElement>(".nav-folder-title-content");
        if (!spec || !content) continue;
        if (content.dataset.lcmIcon === spec.icon && content.querySelector(".lcm-folder-icon")) continue; // déjà fait
        content.dataset.lcmOrig = content.dataset.lcmOrig ?? content.textContent ?? "";
        content.dataset.lcmIcon = spec.icon;
        content.empty();
        setIcon(content.createSpan({ cls: "lcm-folder-icon" }), spec.icon);
        content.appendText(spec.label);
        title.setAttr("aria-label", content.dataset.lcmOrig);
      }
    } finally {
      this.applying = false;
    }
    if (!this.observer) {
      let pending = false;
      this.observer = new MutationObserver(() => {
        if (this.applying || pending) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          this.apply();
        });
      });
      this.observer.observe(container, { childList: true, subtree: true, characterData: true });
    }
  }

  /** Remet les noms d'origine (pause, réglage coupé, déchargement). */
  dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
    for (const content of Array.from(document.querySelectorAll<HTMLElement>(".nav-folder-title-content[data-lcm-orig]"))) {
      content.setText(content.dataset.lcmOrig ?? "");
      delete content.dataset.lcmOrig;
      delete content.dataset.lcmIcon;
    }
  }
}

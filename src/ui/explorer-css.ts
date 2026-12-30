import type { UiContext, UiFeature } from "./feature";

/**
 * Retouches de l'explorateur faites par CSS (styles.css + feuille générée) :
 *  - classes sur <body> : boutons natifs masqués (réglage), « Tout développer / Tout réduire » toujours masqué,
 *    icône horloge devant les échéances ;
 *  - fichiers masqués : CLAUDE.md, AGENTS.md, le dossier copilot/ et le réglage « Fichiers masqués dans l'explorateur ».
 * Inactif (pause) : tout est retiré.
 */

/** Masque Nouvelle note / Nouveau dossier / Modifier l'ordre de tri (réglage « Masquer les boutons de l'explorateur »). */
export const HIDE_NAV_BUTTONS_CLASS = "lcm-hide-nav-buttons";
/** Masque le bouton « Tout développer / Tout réduire » (toujours, hors pause). */
export const HIDE_EXPAND_ALL_CLASS = "lcm-hide-expand-all";

/** Icône horloge devant le nom des échéances dans l'explorateur (hors pause ; echeanceIconCss, styles.css). */
export const ECHEANCE_ICON_CLASS = "lcm-echeance-icon";

/**
 * Toujours masqués dans l'explorateur, en plus du réglage : instructions des assistants (CLAUDE.md = renvoi vers
 * AGENTS.md) et `copilot/`, dossier de travail du plugin Copilot (ses skills, conversations), sans utilité pour le
 * cabinet.
 */
export const ALWAYS_HIDDEN = ["CLAUDE.md", "AGENTS.md", "copilot"];

/** Chemins à masquer (une ligne par chemin, depuis la racine du coffre ; « # » = commentaire). (fonction pure, testée) */
export function parseHiddenPaths(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^\/+|\/+$/g, ""))
    .filter((l) => l && !l.startsWith("#"));
}

/** Règles CSS masquant ces fichiers ou dossiers (attribut data-path des éléments de l'explorateur). (fonction pure, testée) */
export function hiddenPathsCss(paths: string[]): string {
  const q = (p: string) => `"${p.replace(/["\\]/g, "\\$&")}"`;
  return paths
    .map((p) => `.nav-files-container .nav-file:has(> .nav-file-title[data-path=${q(p)}]),\n.nav-files-container .nav-folder:has(> .nav-folder-title[data-path=${q(p)}]) { display: none; }`)
    .join("\n");
}

/**
 * Règle de l'icône horloge des échéances : notes de l'agenda d'un dossier (`<dossiers>/…/<Agenda>/`) et de l'agenda
 * du cabinet, sauf les audiences (« Audience - … ») ; anciennes notes « Échéance - … » partout. Les échéances portent
 * « <action> - <libellé> » (plus de préfixe « Échéance - »). (fonction pure, testée)
 */
export function echeanceIconCss(s: { casesFolder: string; agendaSubfolder: string; officeFolder: string }): string {
  const q = (p: string) => `"${p.replace(/["\\]/g, "\\$&")}"`;
  const note = `[data-path$=".md"]:not([data-path*="Audience - "])`;
  const sel = [
    `.nav-file-title[data-path^=${q(s.casesFolder.replace(/\/+$/, "") + "/")}][data-path*=${q("/" + s.agendaSubfolder + "/")}]${note}`,
    `.nav-file-title[data-path^=${q(s.officeFolder.replace(/\/+$/, "") + "/")}]${note}`,
    `.nav-file-title[data-path*="Échéance - "]`,
  ].map((x) => `body.${ECHEANCE_ICON_CLASS} ${x} .nav-file-title-content::before`);
  return `${sel.join(",\n")} {
  content: "";
  display: inline-block;
  width: 0.95em;
  height: 0.95em;
  margin-right: 0.35em;
  vertical-align: -0.12em;
  background-color: currentColor;
  -webkit-mask: var(--lcm-clock-mask) center / contain no-repeat;
  mask: var(--lcm-clock-mask) center / contain no-repeat;
}`;
}

export class ExplorerCss implements UiFeature {
  private hiddenStyle: HTMLStyleElement | null = null;

  constructor(private ctx: UiContext) {}

  apply(): void {
    const on = this.ctx.active;
    document.body.toggleClass(HIDE_NAV_BUTTONS_CLASS, on && this.ctx.plugin.settings.hideNavButtons);
    document.body.toggleClass(HIDE_EXPAND_ALL_CLASS, on);
    document.body.toggleClass(ECHEANCE_ICON_CLASS, on);
    const paths = [...new Set([...ALWAYS_HIDDEN, ...parseHiddenPaths(this.ctx.plugin.settings.hiddenFiles)])];
    const css = on ? `${hiddenPathsCss(paths)}\n${echeanceIconCss(this.ctx.plugin.settings)}` : "";
    if (!css) {
      this.hiddenStyle?.remove();
      this.hiddenStyle = null;
      return;
    }
    this.hiddenStyle ??= document.head.createEl("style", { attr: { id: "lcm-hidden-files" } });
    this.hiddenStyle.textContent = css;
  }

  dispose(): void {
    document.body.removeClass(HIDE_NAV_BUTTONS_CLASS);
    document.body.removeClass(HIDE_EXPAND_ALL_CLASS);
    document.body.removeClass(ECHEANCE_ICON_CLASS);
    this.hiddenStyle?.remove();
    this.hiddenStyle = null;
  }
}

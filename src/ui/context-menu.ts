import { Menu, TFile } from "obsidian";
import { inFolder } from "../agenda";
import { normalizePath } from "obsidian";
import { ANON_NOTE } from "../anonymisation/core";
import { DOSSIER_SUBFOLDERS, PROCEDURES_DIR, PROCEDURE_SUBFOLDERS } from "../schema";
import type { UiContext, UiFeature } from "./feature";
import { InternalMenuItem, menuItemDom, menuItemTitle, menuItems, menuSections } from "../core/obsidian-internals";

/**
 * Présentation du clic droit des fichiers et dossiers (un seul module) :
 *  - section « alex-app.fr » : titre + entrées, placée en haut du menu (menuSection ; les entrées elles-mêmes sont
 *    décidées par actions/file-menu.ts selon l'endroit cliqué) ;
 *  - masquage des entrées natives d'Obsidian (règle fixe) : restent la section du plugin, les entrées usuelles de
 *    KEPT_NATIVE (nouvelle note, nouveau dossier, rechercher dans un dossier, copier le chemin, afficher dans
 *    l'explorateur / dans le dossier), tout le sous-menu « Copier le chemin » (COPY_PATH_SECTION) et, DANS « 10 Dossiers » et « 00 A classer » (pas sur ces dossiers eux-mêmes),
 *    l'entrée native « Supprimer » (keepsNativeDelete), ainsi que dans les copies du bac à sable (sous-dossiers ; pas
 *    le dossier d'une copie, qui a « Supprimer la copie … ») ; sur toute note ou fichier, partout, sauf le
 *    dictionnaire d'une copie anonymisée ; les séparateurs ne
 *    sont jamais retirés ;
 *  - séparateurs : une fois le menu dessiné, exactement un séparateur (élément `.menu-separator` d'Obsidian) entre la
 *    section du plugin et les entrées natives, de chaque côté (separatorFix).
 * Le menu de l'éditeur n'est pas touché. Alt + clic droit : menu complet (la section reste séparée).
 * API interne de Menu (src/core/obsidian-internals.ts) : si elle change, rien n'est masqué ni réorganisé.
 */

/** Section de notre propre menu : jamais masquée. */
export const OWN_MENU_SECTION = "gestion-dossiers";

/**
 * Section native du sous-menu « Copier le chemin » (Obsidian 1.x : `setSectionSubmenu("info.copy", …)`) : ses entrées
 * (« Copier l'URL Obsidian », chemin dans le coffre, chemin système…) sont gardées en entier, sinon le sous-menu,
 * vide, disparaît.
 */
export const COPY_PATH_SECTION = "info.copy";

const TITLE_CLS = "lcm-menu-title";
const ITEM_CLS = "lcm-menu-item";

// ---------------------------------------------------------------- section « alex-app.fr »

export type AddItem = (title: string, icon: string, run: () => void) => void;

/**
 * Place notre section juste après le groupe « open » d'Obsidian (ou en haut). API interne `sections` de Menu :
 * si elle manque, la section reste en bas, là où Obsidian met les sections inconnues.
 */
function placeSectionNearTop(menu: Menu): void {
  try {
    const list = menuSections(menu);
    if (!list || list.includes(OWN_MENU_SECTION)) return;
    const open = list.indexOf("open");
    const title = list.indexOf("title");
    list.splice(open >= 0 ? open + 1 : title >= 0 ? title + 1 : 0, 0, OWN_MENU_SECTION);
  } catch {
    /* placement par défaut d'Obsidian */
  }
}

/** Ajouteur d'entrées dans notre section titrée (titre créé à la première entrée). */
export function menuSection(menu: Menu): AddItem {
  let first = true;
  return (title, icon, run) => {
    if (first) {
      placeSectionNearTop(menu);
      menu.addItem((i) => {
        i.setTitle("alex-app.fr").setIcon("scale").setIsLabel(true).setSection(OWN_MENU_SECTION);
        menuItemDom(i)?.addClass(TITLE_CLS);
      });
      first = false;
    }
    menu.addItem((i) => {
      i.setTitle(title).setIcon(icon).setSection(OWN_MENU_SECTION).onClick(run);
      menuItemDom(i)?.addClass(ITEM_CLS);
    });
  };
}

// ---------------------------------------------------------------- masquage (fonctions pures, testées)

/**
 * Entrées natives gardées (libellés d'Obsidian en français et en anglais, en minuscules ;
 * relevés dans la traduction d'Obsidian 1.x : plugins.file-explorer.menu-opt-new-note, …-new-folder,
 * plugins.search.menu-opt-search-in-folder, interface.menu.copy-path, plugins.file-explorer.action-reveal-file,
 * plugins.open-with-default-app.action-show-in-folder[-mac]).
 */
export const KEPT_NATIVE = new Set([
  "nouvelle note", "new note",
  "nouveau dossier", "new folder",
  "rechercher dans un dossier", "search in folder",
  "copier le chemin", "copy path",
  "afficher le fichier dans l'explorateur de fichiers", "afficher dans l'explorateur de fichiers", "reveal file in navigation",
  "afficher dans le dossier", "show in system explorer", "révéler dans le finder", "reveal in finder",
]);

/** Libellé normalisé : minuscules, espaces réduites, apostrophe typographique → droite. */
const norm = (title: string) => title.trim().replace(/\s+/g, " ").replace(/[’ʼ]/g, "'").toLowerCase();

/**
 * Entrée « Supprimer » native d'Obsidian (FR / EN), hors section du plugin : « Supprimer » / « Delete » sur un dossier,
 * « Supprimer le fichier » / « Delete file » sur un fichier (Obsidian 1.16). (fonction pure, testée)
 */
export function isNativeDelete(title: string): boolean {
  return /^(supprimer( le fichier)?|delete( file)?)$/i.test(title.trim().replace(/\s+/g, " "));
}

/**
 * L'entrée native « Supprimer » est-elle gardée pour ce chemin ? Oui à l'intérieur de « 10 Dossiers », de
 * « 00 A classer » (courriels importés, téléchargements à trier) et de l'agenda du cabinet (échéances et audiences hors
 * dossier) ; non sur ces dossiers système eux-mêmes, ni sur les sous-dossiers de structure d'un dossier d'affaire
 * (Agenda/, Actes/, Pièces/…, Procédures/<procédure>/Actes/), ni ailleurs. Oui aussi à l'intérieur d'une copie du
 * bac à sable (sandboxKeepsDelete). Leur contenu (échéances, actes, pièces…) garde « Supprimer ». (fonction pure, testée)
 */
export function keepsNativeDelete(
  path: string,
  folders: { casesFolder: string; inboxFolder: string; officeFolder: string; agendaSubfolder: string; sandboxFolder: string },
  isFile = false
): boolean {
  // une note ou un fichier : « Supprimer » partout (corbeille d'Obsidian), sauf le dictionnaire d'une copie anonymisée
  if (isFile) return !(path.startsWith(normalizePath(folders.sandboxFolder) + "/") && path.endsWith(`/${ANON_NOTE}`));
  if (isCaseStructureFolder(path, folders.casesFolder, folders.agendaSubfolder)) return false;
  if (sandboxKeepsDelete(path, folders.sandboxFolder)) return true;
  return [folders.casesFolder, folders.inboxFolder, folders.officeFolder].some((f) => path !== normalizePath(f) && inFolder(path, f));
}

/**
 * Bac à sable : « Supprimer » natif gardé à l'intérieur d'une copie (sous-dossiers et notes, corbeille d'Obsidian) ;
 * pas sur le bac lui-même, pas sur le dossier d'une copie (« Supprimer la copie … » y est proposé, avec l'avertissement
 * des notes non restituées), ni sur son dictionnaire `_Anonymisation.md`. (fonction pure, testée)
 */
export function sandboxKeepsDelete(path: string, sandboxFolder: string): boolean {
  const root = normalizePath(sandboxFolder);
  if (!path.startsWith(root + "/")) return false;
  const rel = path.slice(root.length + 1);
  return rel.includes("/") && !rel.endsWith(`/${ANON_NOTE}`);
}

/** Sous-dossier de structure d'un dossier d'affaire : « <affaire>/Agenda », « <affaire>/Procédures/<p>/Actes »… (fonction pure, testée) */
export function isCaseStructureFolder(path: string, casesFolder: string, agendaSubfolder: string): boolean {
  const root = normalizePath(casesFolder);
  if (!path.startsWith(root + "/")) return false;
  const [, ...rest] = path.slice(root.length + 1).split("/");
  const rel = rest.join("/");
  if (!rel) return false;
  const structure = DOSSIER_SUBFOLDERS.map((d) => d.replace("{agenda}", agendaSubfolder));
  if (structure.includes(rel)) return true;
  return rest.length === 3 && rest[0] === PROCEDURES_DIR && PROCEDURE_SUBFOLDERS.includes(rest[2]);
}

/**
 * Faut-il masquer cette entrée d'un menu de fichier ou de dossier ? `inCase` : cible où l'entrée native « Supprimer »
 * est gardée (keepsNativeDelete). (fonction pure, testée)
 */
export function shouldHide(title: string, section: string | undefined, inCase = false): boolean {
  if (section === OWN_MENU_SECTION) return false;
  if (section === COPY_PATH_SECTION || section?.startsWith(COPY_PATH_SECTION + ".")) return false;
  if (inCase && isNativeDelete(title)) return false;
  return !KEPT_NATIVE.has(norm(title));
}

/** Séparateur inséré par Obsidian parmi les entrées (pas de libellé) : jamais masqué. */
const isSeparatorItem = (it: InternalMenuItem): boolean => !it.titleEl || !!it.dom?.hasClass?.("menu-separator");

// ---------------------------------------------------------------- séparateurs (fonction pure, testée)

/** Nature d'un élément du menu dessiné. */
export type MenuKind = "own" | "native" | "separator";

/**
 * Séparateurs autour du bloc alex-app.fr (éléments `own`, contigus) : de chaque côté où il y a une entrée native, un
 * seul séparateur ; aucun du côté où il n'y a rien. Renvoie les éléments à retirer et les positions (index dans la
 * liste donnée) devant lesquelles insérer un séparateur ; `kinds.length` = à la fin. (fonction pure, testée)
 */
export function separatorFix(kinds: MenuKind[]): { remove: number[]; insertBefore: number[] } {
  const first = kinds.indexOf("own");
  if (first < 0) return { remove: [], insertBefore: [] };
  const last = kinds.lastIndexOf("own");
  const remove: number[] = [];
  const insertBefore: number[] = [];
  // avant le bloc
  let i = first - 1;
  while (i >= 0 && kinds[i] === "separator") remove.push(i--);
  if (i >= 0) insertBefore.push(first);
  // après le bloc
  let j = last + 1;
  while (j < kinds.length && kinds[j] === "separator") remove.push(j++);
  if (j < kinds.length) insertBefore.push(j);
  return { remove, insertBefore };
}

/** Applique separatorFix au menu dessiné (éléments frères du titre de notre section). */
function separateOwnSection(menu: Menu): void {
  const items = menuItems(menu);
  const titleDom = items?.find((it) => it.section === OWN_MENU_SECTION)?.dom;
  const parent = titleDom?.parentElement;
  if (!parent) return;
  const els = Array.from(parent.children) as HTMLElement[];
  const kinds = els.map((el): MenuKind => (el.hasClass(TITLE_CLS) || el.hasClass(ITEM_CLS) ? "own" : el.hasClass("menu-separator") ? "separator" : "native"));
  const fix = separatorFix(kinds);
  const anchors = fix.insertBefore.map((k) => els[k] ?? null);
  for (const k of fix.remove) els[k].remove();
  for (const a of anchors) parent.insertBefore(createDiv({ cls: "menu-separator" }), a);
}

// ---------------------------------------------------------------- fonction d'interface

export class ContextMenu implements UiFeature {
  /** Alt tenu lors du dernier clic droit : on affiche alors le menu complet d'Obsidian (échappatoire). */
  private altHeld = false;

  constructor(private ctx: UiContext) {}

  register(): void {
    const p = this.ctx.plugin;
    // phase de capture : connu avant qu'Obsidian construise le menu
    p.registerDomEvent(document, "contextmenu", (e: MouseEvent) => (this.altHeld = e.altKey), { capture: true });
    p.registerEvent(p.app.workspace.on("file-menu", (menu: Menu, file) => this.present(menu, !!file && keepsNativeDelete(file.path, p.settings, file instanceof TFile))));
    p.registerEvent(p.app.workspace.on("files-menu", (menu: Menu, files) => this.present(menu, files.length > 0 && files.every((f) => keepsNativeDelete(f.path, p.settings, f instanceof TFile)))));
  }

  /**
   * Masque les entrées natives : pendant l'ouverture du menu (entrées d'Obsidian déjà présentes), puis une seconde fois
   * juste après, pour celles ajoutées ensuite (autres plugins) ; enfin, menu dessiné, pose les séparateurs.
   * `inCase` : cible où l'entrée native « Supprimer » est gardée (keepsNativeDelete).
   */
  private present(menu: Menu, inCase: boolean): void {
    if (!this.ctx.active) return;
    const hide = !this.altHeld;
    const run = (last: boolean) => {
      const items = menuItems(menu);
      if (!items) return;
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (isSeparatorItem(it) || !shouldHide(menuItemTitle(it), it.section, inCase)) continue;
        items.splice(i, 1);
        it.dom?.remove();
      }
      if (last && !items.some((it) => !isSeparatorItem(it))) menu.hide(); // plus rien à proposer : pas de menu vide
    };
    try {
      if (hide) run(false);
      queueMicrotask(() => {
        try {
          if (hide) run(true);
          separateOwnSection(menu);
        } catch {
          /* API interne absente : menu laissé tel quel */
        }
      });
    } catch {
      /* API interne absente : on ne masque rien */
    }
  }
}

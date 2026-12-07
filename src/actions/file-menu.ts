import { Menu, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import { caseOfPath, collectItems, inFolder, isActive } from "../agenda";
import { EcheanceModal } from "../modals";
import { importFromOutlook } from "../import";
import { resolveBundle, resolveBundles, startClassement } from "../classer";
import { isOutgoingEmail, isSent, outlookAvailable, prepareInOutlook } from "../mail";
import { FixLinksModal } from "../checks";
import { isRotatable, rotateWithNotice } from "../image-rotate";
import { MainFileModal, pieceNoteOf } from "../pieces";
import { DeleteCardModal, NewCourtModal, NewPersonModal, annuaireCardKind, peopleSubfolderOf } from "../annuaire";
import { NewBordereauModal, acteOfPath } from "../bordereau";
import { NewModeleModal } from "../modeles";
import { NewCaseModal } from "../dossier";
import { OWN_MENU_SECTION } from "../ui";
import type FallkastenPlugin from "../main";
import { addEcheanceElement, confirmDate, markDone, renvoi } from "./agenda-actions";
import { caseMenuEntries } from "./case-menu";
import { pickAction } from "../action-picker";
import { catalogueOf, catalogueOfFolder, openCreate, openRemove } from "../catalogues";
import { menuItemDom, menuSections } from "../core/obsidian-internals";

/**
 * Section « Fallkasten » du clic droit (fichiers, dossiers, sélection multiple).
 * Les entrées dépendent de l'endroit cliqué. En pause : pas de section.
 */

type AddItem = (title: string, icon: string, run: () => void) => void;

export function registerFileMenus(plugin: FallkastenPlugin): void {
  plugin.registerEvent(plugin.app.workspace.on("file-menu", (menu, file) => !plugin.ui.paused && buildFileMenu(plugin, menu, file)));
  plugin.registerEvent(
    plugin.app.workspace.on("files-menu", (menu, files) => {
      if (plugin.ui.paused) return;
      const bundles = resolveBundles(plugin, files);
      if (!bundles.length) return;
      menuSection(menu)(`Classer ${bundles.length} courriel(s) dans un dossier…`, "folder-input", () => void startClassement(plugin, bundles));
    })
  );
}

/** Ajouteur d'entrées dans notre section titrée (titre créé à la première entrée). */
function menuSection(menu: Menu): AddItem {
  // API interne (élément DOM d'une entrée) : pour le style seulement
  const domOf = menuItemDom;
  let first = true;
  return (title, icon, run) => {
    if (first) {
      placeSectionNearTop(menu, OWN_MENU_SECTION);
      menu.addItem((i) => {
        i.setTitle("Fallkasten").setIcon("scale").setIsLabel(true).setSection(OWN_MENU_SECTION);
        domOf(i)?.addClass("lcm-menu-title");
      });
      first = false;
    }
    menu.addItem((i) => {
      i.setTitle(title).setIcon(icon).setSection(OWN_MENU_SECTION).onClick(run);
      domOf(i)?.addClass("lcm-menu-item");
    });
  };
}

/**
 * Place notre section juste après le groupe « open » d'Obsidian (ou en haut). API interne `sections` de Menu :
 * si elle manque, la section reste en bas, là où Obsidian met les sections inconnues.
 */
function placeSectionNearTop(menu: Menu, section: string): void {
  try {
    const list = menuSections(menu);
    if (!list || list.includes(section)) return;
    const open = list.indexOf("open");
    const title = list.indexOf("title");
    list.splice(open >= 0 ? open + 1 : title >= 0 ? title + 1 : 0, 0, section);
  } catch {
    /* placement par défaut d'Obsidian */
  }
}

/** Entrée de notre section du clic droit. */
interface MenuEntry {
  title: string;
  icon: string;
  run: () => void;
}

/** Contexte d'un clic droit sur un fichier ou un dossier. */
interface MenuCtx {
  plugin: FallkastenPlugin;
  file: TAbstractFile;
  s: FallkastenPlugin["settings"];
}

const entry = (title: string, icon: string, run: () => void): MenuEntry => ({ title, icon, run });

/** Boîte de réception : classer un courriel importé / importer depuis Outlook. */
function inboxEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  const out: MenuEntry[] = [];
  const bundle = resolveBundle(plugin, file);
  if (bundle) out.push(entry("Classer dans un dossier…", "folder-input", () => void startClassement(plugin, [bundle])));
  if (file instanceof TFolder && file.path === normalizePath(s.inboxFolder) && outlookAvailable())
    out.push(entry(`Importer le dossier Outlook « ${s.importFolder} »`, "download", () => void importFromOutlook(plugin)));
  return out;
}

/** Courriel sortant prêt à préparer. */
function outgoingMailEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  const app = plugin.app;
  if (!(file instanceof TFile) || !outlookAvailable() || !isOutgoingEmail(app, file) || isSent(app, file)) return [];
  return [entry("Préparer l'envoi dans Outlook", "send", () => void prepareInOutlook(plugin, file))];
}

/** Note d'agenda : fait / tenue, renvoi, action, éléments liés, confirmation de la date. */
function agendaEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  const it = file instanceof TFile ? collectItems(plugin.app, s).find((i) => i.file.path === file.path) ?? null : null;
  if (!it) return [];
  const out: MenuEntry[] = [];
  if (isActive(it)) {
    out.push(entry(it.kind === "echeance" ? "Marquer l'échéance comme faite" : "Marquer l'audience comme tenue", "check-circle", () => void markDone(plugin, it)));
    if (it.kind === "audience") out.push(entry("Renvoyer l'audience…", "calendar-plus", () => renvoi(plugin, it)));
  }
  if (it.kind === "echeance") out.push(entry("Choisir l'action…", "list-checks", () => void pickAction(plugin, it.file)));
  if (it.kind === "echeance" && it.caseFolder) {
    out.push(entry("Ajouter une correspondance…", "mail-plus", () => addEcheanceElement(plugin, it, "correspondance")));
    out.push(entry("Ajouter une pièce…", "file-plus", () => addEcheanceElement(plugin, it, "piece")));
  }
  if (it.aVerifier) out.push(entry("Confirmer la date calculée", "badge-check", () => void confirmDate(plugin, it)));
  return out;
}

/** Agenda du cabinet : échéances hors dossier (pas d'audience : une audience relève toujours d'une procédure). */
function officeEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  return inFolder(file.path, s.officeFolder) ? [entry("Nouvel événement …", "calendar-days", () => new EcheanceModal(plugin, null).open())] : [];
}

/**
 * Catalogues (actions, délais, fiches de personnes) : « Nouveau … » sur le dossier, « Supprimer … » sur une note
 * (aussi menu ⋮ de la note) ; ils remplacent les entrées génériques de l'annuaire (personnes, juridictions).
 */
function catalogueEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  const app = plugin.app;
  const out: MenuEntry[] = [];
  const catDir = file instanceof TFolder ? catalogueOfFolder(s, file.path) : null;
  if (catDir) out.push(entry(`${catDir.newLabel} …`, "plus", () => openCreate(plugin, catDir)));
  const catNote = file instanceof TFile ? catalogueOf(app, s, file) : null;
  if (catNote && file instanceof TFile) out.push(entry(`${catNote.deleteLabel} …`, "trash-2", () => openRemove(plugin, catNote, file)));
  // annuaire : personnes (rôle par défaut = sous-dossier cliqué) et juridictions
  if (inFolder(file.path, s.peopleFolder) && !catDir) out.push(entry("Nouvelle personne …", "user-plus", () => new NewPersonModal(plugin, peopleSubfolderOf(file.path, s)).open()));
  if (inFolder(file.path, s.courtsFolder) && !catDir) out.push(entry("Nouvelle juridiction …", "landmark", () => new NewCourtModal(plugin).open()));
  const card = file instanceof TFile ? annuaireCardKind(app, s, file) : null;
  if (card && file instanceof TFile && !catNote) out.push(entry("Supprimer la fiche …", "trash-2", () => new DeleteCardModal(plugin, file, card).open()));
  return out;
}

/** Pièce : choisir le fichier principal (menu déroulant des fichiers de la pièce, hors _Piece.md). */
function pieceEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  const pieceNote = pieceNoteOf(plugin.app, file);
  return pieceNote ? [entry("Choisir le fichier principal…", "file-check", () => new MainFileModal(plugin, pieceNote).open())] : [];
}

/** Image d'un dossier : rotation de 90°, enregistrée. */
function imageEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  if (!(file instanceof TFile) || !isRotatable(file, s)) return [];
  return [
    entry("Pivoter de 90° ↻ (horaire)", "rotate-cw", () => void rotateWithNotice(plugin, file, true)),
    entry("Pivoter de 90° ↺ (antihoraire)", "rotate-ccw", () => void rotateWithNotice(plugin, file, false)),
  ];
}

/** Dossiers de création : « 10 Dossiers » (nouveau dossier, comme le bouton + de l'explorateur) et modèles d'actes. */
function creationEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  if (!(file instanceof TFolder)) return [];
  const out: MenuEntry[] = [];
  if (file.path === normalizePath(s.casesFolder)) out.push(entry("Créer un nouveau dossier …", "folder-plus", () => new NewCaseModal(plugin).open()));
  if (file.path === normalizePath(s.modelesFolder)) out.push(entry("Nouveau modèle d'acte …", "file-plus", () => new NewModeleModal(plugin).open()));
  return out;
}

/** Dossier courant : « Corriger les propriétés… » ne compte et ne corrige que les anomalies de ce dossier. */
function fixEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  const caseFolder = caseOfPath(file.path, s);
  if (!caseFolder) return [];
  const count = plugin.anomalies.filter((a) => caseOfPath(a.file.path, s) === caseFolder).length;
  return count ? [entry(`Corriger les propriétés (${count}) …`, "list-checks", () => new FixLinksModal(plugin, caseFolder).open())] : [];
}

/** Acte : son bordereau (numérotation des pièces, règle 3). */
function acteEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  const acte = acteOfPath(plugin.app, s, file.path);
  return acte ? [entry("Communiquer des pièces …", "list-ordered", () => new NewBordereauModal(plugin, acte).open())] : [];
}

/** Dans un dossier d'affaire : menu de la zone cliquée (racine, Agenda, Correspondance…), voir case-menu.ts. */
function caseZoneEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  return caseMenuEntries(plugin, file.path, file instanceof TFolder);
}

/** Groupes d'entrées, dans l'ordre d'affichage. */
const MENU_GROUPS: ((c: MenuCtx) => MenuEntry[])[] = [
  inboxEntries,
  outgoingMailEntries,
  agendaEntries,
  officeEntries,
  catalogueEntries,
  pieceEntries,
  imageEntries,
  creationEntries,
  fixEntries,
  acteEntries,
  caseZoneEntries,
];

function buildFileMenu(plugin: FallkastenPlugin, menu: Menu, file: TAbstractFile): void {
  const add = menuSection(menu);
  const c: MenuCtx = { plugin, file, s: plugin.settings };
  for (const group of MENU_GROUPS) for (const e of group(c)) add(e.title, e.icon, e.run);
}

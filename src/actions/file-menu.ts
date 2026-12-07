import { Menu, MenuItem, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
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
  // API interne (non documentée) : élément DOM d'une entrée, pour le style seulement
  const domOf = (i: MenuItem): HTMLElement | undefined => (i as unknown as { dom?: HTMLElement }).dom;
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
    const sections = (menu as unknown as { sections?: unknown }).sections;
    if (!Array.isArray(sections) || sections.includes(section)) return;
    const list = sections as string[];
    const open = list.indexOf("open");
    const title = list.indexOf("title");
    list.splice(open >= 0 ? open + 1 : title >= 0 ? title + 1 : 0, 0, section);
  } catch {
    /* placement par défaut d'Obsidian */
  }
}

function buildFileMenu(plugin: FallkastenPlugin, menu: Menu, file: TAbstractFile): void {
  const add = menuSection(menu);
  const s = plugin.settings;
  const app = plugin.app;

  // boîte de réception : classer un courriel importé / importer depuis Outlook
  const bundle = resolveBundle(plugin, file);
  if (bundle) add("Classer dans un dossier…", "folder-input", () => void startClassement(plugin, [bundle]));
  if (file instanceof TFolder && file.path === normalizePath(s.inboxFolder) && outlookAvailable())
    add(`Importer le dossier Outlook « ${s.importFolder} »`, "download", () => void importFromOutlook(plugin));

  // courriel sortant prêt à préparer
  if (file instanceof TFile && outlookAvailable() && isOutgoingEmail(app, file) && !isSent(app, file))
    add("Préparer l'envoi dans Outlook", "send", () => void prepareInOutlook(plugin, file));

  // note d'agenda
  const it = file instanceof TFile ? collectItems(app, s).find((i) => i.file.path === file.path) ?? null : null;
  if (it && isActive(it)) {
    add(it.kind === "echeance" ? "Marquer l'échéance comme faite" : "Marquer l'audience comme tenue", "check-circle", () => void markDone(plugin, it));
    if (it.kind === "audience") add("Renvoyer l'audience…", "calendar-plus", () => renvoi(plugin, it));
  }
  if (it && it.kind === "echeance") add("Choisir l'action…", "list-checks", () => void pickAction(plugin, it.file));
  if (it && it.kind === "echeance" && it.caseFolder) {
    add("Ajouter une correspondance…", "mail-plus", () => addEcheanceElement(plugin, it, "correspondance"));
    add("Ajouter une pièce…", "file-plus", () => addEcheanceElement(plugin, it, "piece"));
  }
  if (it && it.aVerifier) add("Confirmer la date calculée", "badge-check", () => void confirmDate(plugin, it));

  // agenda du cabinet : échéances hors dossier (pas d'audience : une audience relève toujours d'une procédure)
  if (inFolder(file.path, s.officeFolder)) add("Nouvel événement …", "calendar-days", () => new EcheanceModal(plugin, null).open());

  // catalogues (actions, délais, fiches de personnes) : « Nouveau … » sur le dossier, « Supprimer … » sur une note
  // (aussi menu ⋮ de la note) ; ils remplacent les entrées génériques de l'annuaire ci-dessous
  const catDir = file instanceof TFolder ? catalogueOfFolder(s, file.path) : null;
  if (catDir) add(`${catDir.newLabel} …`, "plus", () => openCreate(plugin, catDir));
  const catNote = file instanceof TFile ? catalogueOf(app, s, file) : null;
  if (catNote && file instanceof TFile) add(`${catNote.deleteLabel} …`, "trash-2", () => openRemove(plugin, catNote, file));

  // annuaire : personnes (rôle par défaut = sous-dossier cliqué) et juridictions
  if (inFolder(file.path, s.peopleFolder) && !catDir) add("Nouvelle personne …", "user-plus", () => new NewPersonModal(plugin, peopleSubfolderOf(file.path, s)).open());
  if (inFolder(file.path, s.courtsFolder) && !catDir) add("Nouvelle juridiction …", "landmark", () => new NewCourtModal(plugin).open());
  const card = file instanceof TFile ? annuaireCardKind(app, s, file) : null;
  if (card && file instanceof TFile && !catNote) add("Supprimer la fiche …", "trash-2", () => new DeleteCardModal(plugin, file, card).open());


  // pièce : choisir le fichier principal (menu déroulant des fichiers de la pièce, hors _Piece.md)
  const pieceNote = pieceNoteOf(app, file);
  if (pieceNote) add("Choisir le fichier principal…", "file-check", () => new MainFileModal(plugin, pieceNote).open());

  // image d'un dossier : rotation de 90°, enregistrée
  if (file instanceof TFile && isRotatable(file, s)) {
    add("Pivoter de 90° ↻ (horaire)", "rotate-cw", () => void rotateWithNotice(plugin, file, true));
    add("Pivoter de 90° ↺ (antihoraire)", "rotate-ccw", () => void rotateWithNotice(plugin, file, false));
  }

  // « 10 Dossiers » lui-même : créer un dossier (même action que le bouton + de la barre de l'explorateur, ui/explorer-toolbar.ts)
  if (file instanceof TFolder && file.path === normalizePath(s.casesFolder))
    add("Créer un nouveau dossier …", "folder-plus", () => new NewCaseModal(plugin).open());
  // dossier des modèles d'actes (réglage modelesFolder) : créer un modèle (nom + nature, note vide ouverte)
  if (file instanceof TFolder && file.path === normalizePath(s.modelesFolder))
    add("Nouveau modèle d'acte …", "file-plus", () => new NewModeleModal(plugin).open());
  // dossier courant : « Corriger les propriétés… » ne compte et ne corrige que les anomalies de ce dossier
  const caseFolder = caseOfPath(file.path, s);
  if (caseFolder) {
    const count = plugin.anomalies.filter((a) => caseOfPath(a.file.path, s) === caseFolder).length;
    if (count) add(`Corriger les propriétés (${count}) …`, "list-checks", () => new FixLinksModal(plugin, caseFolder).open());
  }

  // acte : son bordereau (numérotation des pièces, règle 3) — entrée propre à l'élément
  const acte = acteOfPath(app, s, file.path);
  if (acte) add("Communiquer des pièces …", "list-ordered", () => new NewBordereauModal(plugin, acte).open());

  // dans un dossier d'affaire : menu de la zone cliquée (racine, Agenda, Correspondance, Facturation, Notes, Pièces,
  // Procédures), voir case-menu.ts
  for (const e of caseMenuEntries(plugin, file.path, file instanceof TFolder)) add(e.title, e.icon, e.run);
}

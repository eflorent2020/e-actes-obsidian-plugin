import { Menu, MenuItem, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import { caseOfPath, collectItems, inFolder, isActive } from "../agenda";
import { AudienceModal, EcheanceModal } from "../modals";
import { importFromOutlook } from "../import";
import { resolveBundle, resolveBundles, startClassement } from "../classer";
import { NewMailModal, isOutgoingEmail, isSent, outlookAvailable, prepareInOutlook } from "../mail";
import { FixLinksModal } from "../checks";
import { isRotatable, rotateWithNotice } from "../image-rotate";
import { DeleteCardModal, NewCourtModal, NewPersonModal, annuaireCardKind, peopleSubfolderOf } from "../annuaire";
import { NewBordereauModal, acteOfPath } from "../bordereau";
import { NewMeetingNoteModal } from "../notes";
import { NewProcedureModal, listProcedures, procOfPath } from "../procedure";
import { OWN_MENU_SECTION } from "../ui";
import type FallkastenPlugin from "../main";
import { confirmDate, markDone, renvoi } from "./agenda-actions";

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
  if (it && it.aVerifier) add("Confirmer la date calculée", "badge-check", () => void confirmDate(plugin, it));

  // agenda du cabinet : échéances hors dossier (pas d'audience : une audience relève toujours d'une procédure)
  if (inFolder(file.path, s.officeFolder)) add("Nouvel événement …", "calendar-days", () => new EcheanceModal(plugin, null).open());

  // annuaire : personnes (rôle par défaut = sous-dossier cliqué) et juridictions
  if (inFolder(file.path, s.peopleFolder)) add("Nouvelle personne …", "user-plus", () => new NewPersonModal(plugin, peopleSubfolderOf(file.path, s)).open());
  if (inFolder(file.path, s.courtsFolder)) add("Nouvelle juridiction …", "landmark", () => new NewCourtModal(plugin).open());
  const card = file instanceof TFile ? annuaireCardKind(app, s, file) : null;
  if (card && file instanceof TFile) add("Supprimer la fiche …", "trash-2", () => new DeleteCardModal(plugin, file, card).open());

  // image d'un dossier : rotation de 90°, enregistrée
  if (file instanceof TFile && isRotatable(file, s)) {
    add("Pivoter de 90° ↻ (horaire)", "rotate-cw", () => void rotateWithNotice(plugin, file, true));
    add("Pivoter de 90° ↺ (antihoraire)", "rotate-ccw", () => void rotateWithNotice(plugin, file, false));
  }

  // « 10 Dossiers » ou son contenu (« Nouveau dossier » : bouton + au-dessus de l'explorateur, ui/explorer-toolbar.ts)
  if (inFolder(file.path, s.casesFolder) && plugin.anomalies.length)
    add(`Corriger les propriétés (${plugin.anomalies.length}) …`, "list-checks", () => new FixLinksModal(plugin).open());

  // dans un dossier (ou le dossier lui-même) : créer pour ce dossier
  const caseFolder = caseOfPath(file.path, s) ?? (file instanceof TFolder && file.parent?.path === normalizePath(s.casesFolder) ? file.name : null);
  if (!caseFolder) return;
  add("Nouvelle procédure …", "gavel", () => new NewProcedureModal(plugin, caseFolder).open());
  // acte : son bordereau (numérotation des pièces, règle 3)
  const acte = acteOfPath(app, s, file.path);
  if (acte) add("Nouveau bordereau …", "list-ordered", () => new NewBordereauModal(plugin, acte).open());
  // Notes/ du dossier : compte rendu de rendez-vous
  if (inFolder(file.path, normalizePath(`${s.casesFolder}/${caseFolder}/Notes`)))
    add("Nouveau compte rendu …", "notebook-pen", () => new NewMeetingNoteModal(plugin, caseFolder).open());
  add("Nouvelle échéance …", "alarm-clock", () => new EcheanceModal(plugin, caseFolder).open());
  // une audience relève toujours d'une procédure : proposée seulement si le dossier en a une
  const inProc = procOfPath(file.path, s);
  if (inProc) add("Nouvelle audience …", "landmark", () => new AudienceModal(plugin, { caseFolder, procFolder: inProc.procFolder }).open());
  else if (listProcedures(app, s, caseFolder).length) add("Nouvelle audience …", "landmark", () => new AudienceModal(plugin, { caseFolder }).open());
  add("Nouveau courriel …", "mail-plus", () => new NewMailModal(plugin, caseFolder).open());
}

import { Menu, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import { caseOfPath, collectItems, inFolder, isActive } from "../agenda";
import { EcheanceModal } from "../modals";
import { importMails, mailImportAvailable } from "../import";
import { mailBackendOf } from "../settings";
import { AddAsPieceModal, acteFileCase, acteFilePartie, correspondanceFileCase, resolveBundle, resolveBundles, startClassement } from "../classer";
import { AttachPiecesModal, NewMailModal, canAttachPieces, isOutgoingEmail, isSent, localOutlookEnabled, pieceMainFile, prepareInOutlook } from "../mail";
import { FixLinksModal } from "../checks";
import { isRotatable, rotateWithNotice } from "../image-rotate";
import { MainFileModal, pieceFileChoices, pieceNoteOf } from "../pieces";
import { extractWithNotice, maybeMailFile } from "../mail-attachments";
import { pickPartie } from "../piece-partie";
import { MetadataModal } from "../metadata-modal";
import { OcrModal } from "../ocr";
import { DeleteCardModal, NewCourtModal, NewPersonModal, annuaireCardKind, peopleSubfolderOf } from "../annuaire";
import { NewBordereauModal, acteOfPath } from "../bordereau";
import { NewModeleModal } from "../modeles";
import { NewCaseModal } from "../dossier";
import { menuSection } from "../ui/context-menu";
import type AlexPlugin from "../main";
import { addEcheanceElement, confirmDate, markDone, renvoi } from "./agenda-actions";
import { caseMenuEntries } from "./case-menu";
import { pickAction } from "../action-picker";
import { CORRESPONDANCE_FOLDER_NOTE } from "../schema";
import { canSendBySmtp, cannotSendHere, sendBySmtp, sendUnavailableHelp } from "../smtp";
import { openReply, replyTarget } from "../reply";
import { catalogueOf, catalogueOfFolder, openCreate, openRemove } from "../catalogues";
import { ClassInboxPiecesModal, importDesktopFiles, inboxPieceOf } from "../desktop-inbox";
import { DownloadLinkedModal, correspondanceNote, knownLinkedFiles } from "../linked-files";
import { SIDE_LABELS, type PieceSide } from "../ui/piece-filter";
import { archiveCase, canArchive, canRestore, restoreArchive } from "../archive";
import { anonRootOf, anonymizeCase, canAnonymize, deleteCopy, isCopyRoot, preloadEngine, returnToCase } from "../anonymisation";

/**
 * Entrées de la section « alex-app.fr » du clic droit (fichiers, dossiers, sélection multiple), selon l'endroit
 * cliqué. Présentation (titre, placement, masquage des entrées natives, séparateurs) : ui/context-menu.ts.
 * En pause : pas de section.
 */

export function registerFileMenus(plugin: AlexPlugin): void {
  plugin.registerEvent(plugin.app.workspace.on("file-menu", (menu, file) => !plugin.ui.paused && buildFileMenu(plugin, menu, file)));
  plugin.registerEvent(
    plugin.app.workspace.on("files-menu", (menu, files) => {
      if (plugin.ui.paused) return;
      const bundles = resolveBundles(plugin, files);
      if (bundles.length) menuSection(menu)(`Classer ${bundles.length} courriel(s) dans un dossier…`, "folder-input", () => void startClassement(plugin, bundles));
      // pièces à classer (fichiers du Bureau) : toutes dans le même dossier
      const pieces = [...new Map(files.map((f) => inboxPieceOf(plugin.app, plugin.settings.inboxFolder, f)).filter((n): n is TFile => !!n).map((n) => [n.path, n])).values()];
      if (pieces.length) menuSection(menu)(`Classer ${pieces.length} pièce(s) dans un dossier…`, "folder-input", () => new ClassInboxPiecesModal(plugin, pieces).open());
    })
  );
}

/** Entrée de notre section du clic droit. */
interface MenuEntry {
  title: string;
  icon: string;
  run: () => void;
}

/** Contexte d'un clic droit sur un fichier ou un dossier. */
interface MenuCtx {
  plugin: AlexPlugin;
  file: TAbstractFile;
  s: AlexPlugin["settings"];
}

const entry = (title: string, icon: string, run: () => void): MenuEntry => ({ title, icon, run });

/** Boîte de réception : classer un courriel importé ou une pièce à classer ; importer (messagerie, Bureau). */
function inboxEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  const out: MenuEntry[] = [];
  const bundle = resolveBundle(plugin, file);
  if (bundle) out.push(entry("Classer dans un dossier…", "folder-input", () => void startClassement(plugin, [bundle])));
  const piece = inboxPieceOf(plugin.app, s.inboxFolder, file);
  if (piece) out.push(entry("Classer la pièce dans un dossier…", "folder-input", () => new ClassInboxPiecesModal(plugin, [piece]).open()));
  if (file instanceof TFolder && file.path === normalizePath(s.inboxFolder) && s.desktopInboxEnabled)
    out.push(entry("Importer les fichiers du dossier du Bureau", "monitor-down", () => void importDesktopFiles(plugin, true)));
  // fichier encore à classer : aperçu des métadonnées (lecture seule)
  if (file instanceof TFile && file.extension !== "md" && inFolder(file.path, s.inboxFolder))
    out.push(entry("Métadonnées du fichier…", "scan-search", () => new MetadataModal(plugin.app, file).open()));
  if (file instanceof TFolder && file.path === normalizePath(s.inboxFolder) && mailImportAvailable(plugin))
    out.push(entry(`Importer le dossier ${mailBackendOf(s) === "imap" ? "IMAP" : "Outlook"} « ${s.importFolder} »`, "download", () => void importMails(plugin)));
  return out;
}

/** Courriel sortant prêt à préparer (clic droit sur la note ou sur le dossier de la correspondance). */
function outgoingMailEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  const app = plugin.app;
  const note = file instanceof TFolder ? app.vault.getAbstractFileByPath(`${file.path}/${CORRESPONDANCE_FOLDER_NOTE}`) : file;
  if (!(note instanceof TFile)) return [];
  const out: MenuEntry[] = [];
  if (canSendBySmtp(plugin, note)) out.push(entry("Envoyer le courriel…", "send", () => void sendBySmtp(plugin, note)));
  else if (localOutlookEnabled(plugin) && isOutgoingEmail(app, note) && !isSent(app, note))
    out.push(entry("Préparer l'envoi dans Outlook", "send", () => void prepareInOutlook(plugin, note)));
  else if (cannotSendHere(plugin, note)) out.push(entry("Envoyer le courriel…", "send", () => sendUnavailableHelp(plugin)));
  if (canAttachPieces(plugin, note)) out.push(entry("Ajouter une pièce jointe…", "paperclip", () => new AttachPiecesModal(plugin, note).open()));
  // fichiers envoyés en lien (Google Drive, Dropbox…) : proposé tant que la note n'est pas connue pour n'en avoir aucun
  if (correspondanceNote(plugin, note) && knownLinkedFiles(plugin, note)?.length !== 0)
    out.push(entry("Télécharger les fichiers en lien…", "download", () => new DownloadLinkedModal(plugin, note).open()));
  const reply = replyTarget(plugin, note);
  if (reply) {
    out.push(entry("Répondre…", "reply", () => void openReply(plugin, reply, false)));
    out.push(entry("Répondre à tous…", "reply-all", () => void openReply(plugin, reply, true)));
  }
  return out;
}

/**
 * Courriel déposé comme fichier (.eml, .reml, .msg, sans extension), ou pièce qui en contient un : extraire ses
 * pièces jointes à côté de lui. Le contenu (fichier sans extension) est vérifié au clic.
 */
function mailAttachmentEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  let mails: TFile[] = [];
  if (file instanceof TFile && maybeMailFile(file)) mails = [file];
  else {
    const note = pieceNoteOf(plugin.app, file);
    const main = note ? pieceMainFile(plugin.app, note.path) : null;
    if (note) mails = pieceFileChoices(plugin.app, note).filter(maybeMailFile).sort((a, b) => Number(b.path === main?.path) - Number(a.path === main?.path));
  }
  if (!mails.length) return [];
  return [entry("Extraire les pièces jointes du courriel", "paperclip", () => void extractWithNotice(plugin, mails))];
}

/** Fichier (hors note) d'une correspondance, ou d'un de ses sous-dossiers : le copier comme pièce du dossier. */
function correspondanceFileEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  const caseFolder = correspondanceFileCase(plugin, file);
  if (!caseFolder || !(file instanceof TFile)) return [];
  return [entry("Ajouter comme pièce au dossier…", "file-plus", () => new AddAsPieceModal(plugin, file, caseFolder).open())];
}

/** Fichier (hors note) d'un acte, du dossier ou d'une procédure : le copier comme pièce du dossier. */
function acteFileEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  const caseFolder = acteFileCase(plugin, file);
  if (!caseFolder || !(file instanceof TFile)) return [];
  return [entry("Ajouter comme pièce au dossier…", "file-plus", () => new AddAsPieceModal(plugin, file, caseFolder, "l'acte", acteFilePartie(plugin, file)).open())];
}

/** Note d'agenda : fait / tenue, renvoi, action, éléments liés, confirmation de la date. */
function agendaEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  const it = file instanceof TFile ? collectItems(plugin.app, s).find((i) => i.file.path === file.path) ?? null : null;
  if (!it) return [];
  const out: MenuEntry[] = [];
  if (isActive(it)) {
    out.push(entry(it.kind === "echeance" ? "Fait" : "Marquer l'audience comme tenue", "check-circle", () => void markDone(plugin, it)));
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
  return inFolder(file.path, s.officeFolder) ? [entry("Nouvelle action …", "alarm-clock", () => new EcheanceModal(plugin, null).open())] : [];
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
  for (const a of catDir?.actions ?? []) out.push(entry(`${a.label} …`, a.icon, () => a.run(plugin))); // ex. « Importer un département »
  const catNote = file instanceof TFile ? catalogueOf(app, s, file) : null;
  if (catNote && file instanceof TFile) out.push(entry(`${catNote.deleteLabel} …`, "trash-2", () => openRemove(plugin, catNote, file)));
  // annuaire : personnes (rôle par défaut = sous-dossier cliqué) et juridictions
  if (inFolder(file.path, s.peopleFolder) && !catDir) out.push(entry("Nouvelle personne …", "user-plus", () => new NewPersonModal(plugin, peopleSubfolderOf(file.path, s)).open()));
  if (inFolder(file.path, s.courtsFolder) && !catDir) out.push(entry("Nouvelle juridiction …", "landmark", () => new NewCourtModal(plugin).open()));
  const card = file instanceof TFile ? annuaireCardKind(app, s, file) : null;
  if (card && file instanceof TFile && !catNote) out.push(entry("Supprimer la fiche …", "trash-2", () => new DeleteCardModal(plugin, file, card).open()));
  return out;
}

/** Pièce : choisir le fichier principal (menu déroulant des fichiers de la pièce, hors _Piece.md) ; OCR vers la note. */
function pieceEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  const pieceNote = pieceNoteOf(plugin.app, file);
  if (!pieceNote) return [];
  return [
    entry("Choisir la partie…", "users", () => pickPartie(plugin, pieceNote)),
    entry("Choisir le fichier principal…", "file-check", () => new MainFileModal(plugin, pieceNote).open()),
    entry("Reconnaissance optique de caractères …", "scan-text", () => new OcrModal(plugin, pieceNote).open()),
  ];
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

/** Acte : son bordereau (numérotation des pièces, règle 3), une correspondance liée (fichier de l'acte joint au choix). */
function acteEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  const out: MenuEntry[] = [];
  const acte = acteOfPath(plugin.app, s, file.path);
  if (acte) {
    out.push(entry("Communiquer des pièces …", "list-ordered", () => new NewBordereauModal(plugin, acte).open()));
    out.push(entry("Nouvelle correspondance …", "mail-plus", () => new NewMailModal(plugin, acte.caseFolder, "email", null, acte).open()));
  }
  return out;
}

/** Dans un dossier d'affaire : menu de la zone cliquée (racine, Agenda, Correspondance…), voir case-menu.ts. */
function caseZoneEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  return caseMenuEntries(plugin, file.path, file instanceof TFolder);
}

/**
 * Bac à sable : « Anonymiser » un dossier d'affaire (un seul à la fois) ; dans une copie, « Dé-anonymiser » : notes
 * modifiées renvoyées dans le dossier du même numéro, si l'original n'a pas changé ; sur le dossier d'une copie,
 * « Supprimer la copie » (corbeille) (src/anonymisation/index.ts). Les sous-dossiers et notes d'une copie gardent
 * l'entrée native « Supprimer » (ui/context-menu.ts, sandboxKeepsDelete).
 */
function sandboxEntries({ plugin, file, s }: MenuCtx): MenuEntry[] {
  if (canAnonymize(plugin, file)) {
    preloadEngine(plugin, "menu d'un dossier"); // le moteur charge pendant que l'on choisit « Anonymiser »
    return [entry("Anonymiser", "venetian-mask", () => void anonymizeCase(plugin, file))];
  }
  if (!anonRootOf(plugin.app, s.sandboxFolder, file)) return [];
  const out = [entry("Dé-anonymiser …", "key-round", () => void returnToCase(plugin, file))];
  if (isCopyRoot(plugin.app, s.sandboxFolder, file)) out.push(entry("Supprimer la copie …", "trash-2", () => deleteCopy(plugin, file)));
  return out;
}

/** Dossier d'affaire : « Archiver … » (zip dans 70 Archives, puis retrait du coffre) ; son zip : « Restaurer l'archive … » (src/archive.ts). */
function archiveEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  if (canArchive(plugin, file)) return [entry("Archiver …", "archive", () => void archiveCase(plugin, file))];
  if (canRestore(plugin, file)) return [entry("Restaurer l'archive …", "archive-restore", () => void restoreArchive(plugin, file))];
  return [];
}

/** Sous-dossier « Pièces » d'un dossier ou d'une copie du bac à sable : n'afficher que nos pièces, les adverses, les autres, ou toutes. */
function pieceFilterEntries({ plugin, file }: MenuCtx): MenuEntry[] {
  const f = plugin.ui.pieceFilter;
  if (!f.isPiecesFolder(file)) return [];
  const cur = f.current(file);
  const item = (side: PieceSide | null, title: string) => entry(title, cur === side ? "check" : side ? "filter" : "filter-x", () => f.set(file, side));
  return [
    ...(Object.keys(SIDE_LABELS) as PieceSide[]).map((side) => item(side, `Afficher ${SIDE_LABELS[side]}`)),
    item(null, "Afficher toutes les pièces"),
  ];
}

/** Groupes d'entrées, dans l'ordre d'affichage. */
const MENU_GROUPS: ((c: MenuCtx) => MenuEntry[])[] = [
  inboxEntries,
  outgoingMailEntries,
  correspondanceFileEntries,
  acteFileEntries,
  agendaEntries,
  officeEntries,
  catalogueEntries,
  pieceEntries,
  mailAttachmentEntries,
  imageEntries,
  creationEntries,
  fixEntries,
  acteEntries,
  caseZoneEntries,
  sandboxEntries,
  archiveEntries,
  pieceFilterEntries,
];

function buildFileMenu(plugin: AlexPlugin, menu: Menu, file: TAbstractFile): void {
  const add = menuSection(menu);
  const c: MenuCtx = { plugin, file, s: plugin.settings };
  for (const group of MENU_GROUPS) for (const e of group(c)) add(e.title, e.icon, e.run);
}

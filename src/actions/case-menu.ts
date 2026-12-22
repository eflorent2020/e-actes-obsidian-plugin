import { normalizePath } from "obsidian";
import type EActesPlugin from "../main";
import type { LcmSettings } from "../settings";
import { inFolder } from "../agenda";
import { ACTES_DIR, PIECES_DIR, PROCEDURES_DIR } from "../schema";
import { AudienceModal, EcheanceModal } from "../modals";
import { NewMailModal } from "../mail";
import { NewCaseNoteModal } from "../notes";
import { NewInvoiceModal, TimeEntryModal } from "../facturation";
import { draftInvoiceOf, emitInvoice, invoiceUnbilledTime } from "../facturation-emission";
import { NewPaymentModal, SettleModal, emittedInvoiceOf, remindInvoice, unpaidInvoiceOf } from "../facturation-reglements";
import { einvoiceTargetOf, generateCii } from "../facturx";
import { CreditNoteModal, ProvisionModal, creditableInvoiceOf, provisionTargetOf } from "../facturation-avoirs";
import { NewActeModal } from "../pieces";
import { NewProcedureModal, listProcedures, procOfPath } from "../procedure";
import { acteOfPath } from "../bordereau";
import { digitizeAllPieces } from "../ocr";

/**
 * Clic droit dans un dossier d'affaire (10 Dossiers/<dossier>/…) : un menu par ZONE du dossier.
 *  - racine (le dossier lui-même, _Dossier.md) : créations du dossier (procédure, acte, action, audience, courriel),
 *    « Numériser toutes les pièces » ;
 *  - chaque sous-dossier standard, et tout ce qu'il contient : ses propres entrées seulement (ZONE_MENUS) ;
 *  - autre sous-dossier (créé à la main) : aucune entrée.
 * Les entrées propres à un élément (bordereau d'un acte, marquer fait, préparer l'envoi…) restent dans file-menu.ts.
 *
 * Ajouter une zone ou une entrée : compléter `CaseZone`, `zoneOfSub` et `ZONE_MENUS`.
 */

export type CaseZone = "racine" | "agenda" | "actes" | "correspondance" | "facturation" | "notes" | "pieces" | "procedures";

/** Zone d'un sous-dossier de premier niveau du dossier (nom du sous-dossier → zone). */
function zoneOfSub(sub: string, s: LcmSettings): CaseZone | null {
  const zones: Record<string, CaseZone> = {
    [s.agendaSubfolder]: "agenda",
    [ACTES_DIR]: "actes",
    Correspondance: "correspondance",
    Facturation: "facturation",
    Notes: "notes",
    [PIECES_DIR]: "pieces",
    [PROCEDURES_DIR]: "procedures",
  };
  return zones[sub] ?? null;
}

/**
 * Dossier et zone d'un chemin cliqué ; null hors d'un dossier d'affaire ou dans un sous-dossier non standard.
 * `isFolder` : le chemin est un dossier (un dossier d'affaire cliqué lui-même = racine). (fonction pure, testée)
 */
export function caseZoneOf(path: string, s: LcmSettings, isFolder: boolean): { caseFolder: string; zone: CaseZone } | null {
  const root = normalizePath(s.casesFolder);
  if (!inFolder(path, root) || path === root) return null;
  const parts = path.slice(root.length + 1).split("/");
  const caseFolder = parts[0];
  if (parts.length === 1) return isFolder ? { caseFolder, zone: "racine" } : null; // fichier posé dans 10 Dossiers/
  if (parts.length === 2 && !isFolder) return { caseFolder, zone: "racine" }; // _Dossier.md, autre note à la racine
  const zone = zoneOfSub(parts[1], s);
  return zone ? { caseFolder, zone } : null;
}

export interface MenuEntry {
  title: string;
  icon: string;
  run: () => void;
}

interface ZoneContext {
  plugin: EActesPlugin;
  caseFolder: string;
  path: string;
}

/** « Nouvelle audience » : une audience relève toujours d'une procédure → proposée seulement si le dossier en a une. */
function audienceEntry({ plugin, caseFolder, path }: ZoneContext): MenuEntry[] {
  const inProc = procOfPath(path, plugin.settings);
  if (inProc) return [{ title: "Nouvelle audience …", icon: "landmark", run: () => new AudienceModal(plugin, { caseFolder, procFolder: inProc.procFolder }).open() }];
  if (!listProcedures(plugin.app, plugin.settings, caseFolder).length) return [];
  return [{ title: "Nouvelle audience …", icon: "landmark", run: () => new AudienceModal(plugin, { caseFolder }).open() }];
}

const actionEntry = ({ plugin, caseFolder }: ZoneContext): MenuEntry => ({
  title: "Nouvelle action …",
  icon: "alarm-clock",
  run: () => new EcheanceModal(plugin, caseFolder).open(),
});
const procedureEntry = ({ plugin, caseFolder }: ZoneContext): MenuEntry => ({
  title: "Nouvelle procédure …",
  icon: "gavel",
  run: () => new NewProcedureModal(plugin, caseFolder).open(),
});
/** « Nouvel acte » : un acte appartient au dossier ; procédure pré-remplie si le clic est dans une procédure (facultative). */
const acteEntry = ({ plugin, caseFolder, path }: ZoneContext): MenuEntry => ({
  title: "Nouvel acte …",
  icon: "file-signature",
  run: () => new NewActeModal(plugin, caseFolder, procOfPath(path, plugin.settings)?.procFolder ?? null).open(),
});
const mailEntry = ({ plugin, caseFolder }: ZoneContext): MenuEntry => ({
  title: "Nouveau courriel sortant …",
  icon: "mail-plus",
  run: () => new NewMailModal(plugin, caseFolder, "email").open(),
});

/** « Numériser toutes les pièces » : OCR des pièces sans `numerise_a` (src/ocr.ts). */
const digitizeEntry = ({ plugin, caseFolder }: ZoneContext): MenuEntry => ({
  title: "Numériser toutes les pièces …",
  icon: "scan-text",
  run: () => void digitizeAllPieces(plugin, caseFolder),
});

/** « Émettre la facture » : sur un brouillon de facture (sa note, son dossier ou un de ses fichiers). */
function emitEntry({ plugin, path }: ZoneContext): MenuEntry[] {
  const draft = draftInvoiceOf(plugin, path);
  return draft ? [{ title: "Émettre la facture …", icon: "stamp", run: () => void emitInvoice(plugin, draft) }] : [];
}

/** Brouillon de facture : « Déduire des provisions ». */
function provisionEntry({ plugin, path }: ZoneContext): MenuEntry[] {
  const draft = provisionTargetOf(plugin, path);
  return draft ? [{ title: "Déduire des provisions …", icon: "hand-coins", run: () => new ProvisionModal(plugin, draft).open() }] : [];
}

/** Facture ou avoir émis : « Générer la Factur-X » (copie du PDF émis avec le XML ; à l'émission elle est intégrée). */
function einvoiceEntry({ plugin, path }: ZoneContext): MenuEntry[] {
  const inv = einvoiceTargetOf(plugin, path);
  return inv ? [{ title: "Générer la Factur-X (copie) …", icon: "file-code", run: () => void generateCii(plugin, inv) }] : [];
}

/** Facture émise (hors avoir) : « Annuler par un avoir ». */
function creditEntry({ plugin, path }: ZoneContext): MenuEntry[] {
  const inv = creditableInvoiceOf(plugin, path);
  return inv ? [{ title: "Annuler par un avoir …", icon: "file-minus", run: () => new CreditNoteModal(plugin, inv).open() }] : [];
}

/** Facture émise : « Enregistrer un règlement » ; avec un reste dû : « Relancer le client ». */
function paymentEntries({ plugin, caseFolder, path }: ZoneContext): MenuEntry[] {
  const inv = emittedInvoiceOf(plugin, path);
  if (!inv) return [];
  const out: MenuEntry[] = [{ title: "Enregistrer un règlement de cette facture …", icon: "banknote", run: () => new NewPaymentModal(plugin, caseFolder, inv).open() }];
  if (unpaidInvoiceOf(plugin, path)) {
    out.push({ title: "Relancer le client …", icon: "bell-ring", run: () => void remindInvoice(plugin, inv) });
    out.push({ title: "Solder sans règlement …", icon: "circle-slash", run: () => new SettleModal(plugin, inv).open() });
  }
  return out;
}

/** Entrées de chaque zone, dans l'ordre d'affichage. */
export const ZONE_MENUS: Record<CaseZone, (ctx: ZoneContext) => MenuEntry[]> = {
  racine: (c) => [procedureEntry(c), acteEntry(c), actionEntry(c), ...audienceEntry(c), mailEntry(c), digitizeEntry(c)],
  agenda: (c) => [...audienceEntry(c), actionEntry(c)],
  // « Nouvel acte » seulement sur le dossier Actes/ lui-même ; un acte précis (dossier ou sous-élément) a son
  // entrée propre « Communiquer des pièces… » (file-menu.ts via acteOfPath), pas de création.
  actes: (c) => (normalizePath(c.path) === normalizePath(`${c.plugin.settings.casesFolder}/${c.caseFolder}/${ACTES_DIR}`) ? [acteEntry(c)] : []),
  correspondance: (c) => [
    mailEntry(c),
    { title: "Nouveau courrier sortant …", icon: "mail", run: () => new NewMailModal(c.plugin, c.caseFolder, "courrier postal").open() },
  ],
  facturation: (c) => [
    { title: "Nouvelle facture (brouillon) …", icon: "receipt", run: () => new NewInvoiceModal(c.plugin, c.caseFolder).open() },
    { title: "Saisir du temps passé …", icon: "timer", run: () => new TimeEntryModal(c.plugin, c.caseFolder).open() },
    { title: "Facturer le temps non facturé …", icon: "receipt-text", run: () => void invoiceUnbilledTime(c.plugin, c.caseFolder) },
    { title: "Nouveau règlement …", icon: "banknote", run: () => new NewPaymentModal(c.plugin, c.caseFolder).open() },
    ...emitEntry(c),
    ...provisionEntry(c),
    ...paymentEntries(c),
    ...creditEntry(c),
    ...einvoiceEntry(c),
  ],
  notes: (c) => [{ title: "Nouvelle note …", icon: "notebook-pen", run: () => new NewCaseNoteModal(c.plugin, c.caseFolder, "note").open() }],
  // le dossier Pièces/ lui-même : « Numériser toutes les pièces » (une pièce précise a ses entrées propres, file-menu.ts)
  pieces: (c) => (normalizePath(c.path) === normalizePath(`${c.plugin.settings.casesFolder}/${c.caseFolder}/${PIECES_DIR}`) ? [digitizeEntry(c)] : []),
  // procédure (ou son dossier Actes/) : « Nouvel acte » avec la procédure pré-remplie ; pas à l'intérieur d'un acte
  // précis (il a ses entrées propres, file-menu.ts via acteOfPath)
  procedures: (c) => [procedureEntry(c), ...(acteOfPath(c.plugin.app, c.plugin.settings, c.path) ? [] : [acteEntry(c)])],
};

/** Entrées du menu d'un chemin cliqué dans un dossier d'affaire (vide ailleurs). */
export function caseMenuEntries(plugin: EActesPlugin, path: string, isFolder: boolean): MenuEntry[] {
  const where = caseZoneOf(path, plugin.settings, isFolder);
  return where ? ZONE_MENUS[where.zone]({ plugin, caseFolder: where.caseFolder, path }) : [];
}

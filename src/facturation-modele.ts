import { App, TFile, normalizePath } from "obsidian";
import { stripFrontmatter } from "./schema";

/**
 * Modèle Markdown de la facture imprimée.
 *
 * La facture émise est un texte Markdown (rempli ensuite dans le modèle Word choisi, comme un acte : src/export/).
 * Ce texte vient d'un modèle à variables `{{…}}` :
 *   - le modèle du cabinet, `invoiceModel` (src/arborescence.ts : 60 Documentation/Modèles/Factures/Facture.md),
 *     livré à l'initialisation du coffre (src/vault-init/templates/Facture.md) SANS l'identité du cabinet, que porte
 *     le papier à en-tête du modèle Word ;
 *   - le modèle intégré (BUILTIN_INVOICE_MODEL), AVEC l'identité du cabinet : « sans modèle Word », ou modèle du
 *     cabinet absent.
 * Règles de remplissage (fillInvoiceModel) : frontmatter et commentaires `%% … %%` retirés ; une ligne dont toutes les
 * variables sont vides est supprimée (ex. « N° TVA intracommunautaire : {{cabinet_tva}} » sans n° de TVA) ; plus de
 * deux sauts de ligne consécutifs réduits à une ligne vide. Une variable inconnue bloque l'émission (jamais imprimée).
 * Les valeurs sont du Markdown déjà échappé ; les tableaux et leurs titres (## Honoraires…) sont dans la variable,
 * pour disparaître avec elle quand il n'y a pas de ligne.
 */

/** Variables du modèle de facture, avec leur description (aide du modèle livré, contrôle des variables inconnues). */
export const INVOICE_VARIABLES: Readonly<Record<string, string>> = Object.freeze({
  titre: "« Facture n° … », « Avoir n° … » ou « Facture de provision n° … »",
  numero: "numéro de la facture (AAAA-NNNN)",
  date: "date d'émission, en toutes lettres",
  echeance: "date d'échéance, en toutes lettres",
  dossier: "dossier (nom du dossier de l'affaire)",
  objet: "objet de la facture",
  reference: "avoir : « Avoir sur la facture n° … du … » (vide sinon)",
  destinataires_libelle: "« Destinataire » ou « Destinataires »",
  destinataires: "nom et adresse de chaque client",
  honoraires: "titre « Honoraires » et tableau des lignes (vide s'il n'y a pas de ligne)",
  debours: "titre « Débours » et tableau des débours (vide s'il n'y en a pas)",
  totaux: "titre « Total » et tableau HT / TVA / débours / TTC",
  provisions: "« Provisions déduites : … » (vide s'il n'y en a pas)",
  mention_tva: "mention de TVA à 0 % des réglages (seulement au taux 0)",
  reglement: "« Règlement par virement : IBAN … · BIC … » (vide sans IBAN)",
  mentions: "mentions de la facture (propriété mentions_facture du modèle : pénalités de retard, indemnité forfaitaire…)",
  cabinet_identite: "bloc complet : raison sociale, adresse, SIRET · TVA · barreau",
  cabinet_raison_sociale: "raison sociale du cabinet",
  cabinet_adresse: "adresse du cabinet (rue, code postal et ville)",
  cabinet_siret: "SIRET du cabinet",
  cabinet_tva: "n° de TVA intracommunautaire du cabinet",
  cabinet_barreau: "barreau",
});

/** Modèle intégré : identité du cabinet en tête (pas de papier à en-tête). Retours à la ligne forcés (« ␣␣ ») explicites. */
export const BUILTIN_INVOICE_MODEL = [
  "# {{titre}}",
  "",
  "{{cabinet_identite}}",
  "",
  "**{{destinataires_libelle}}**",
  "",
  "{{destinataires}}",
  "",
  "Date : {{date}}  ",
  "Échéance : {{echeance}}  ",
  "Dossier : {{dossier}}  ",
  "Objet : {{objet}}  ",
  "{{reference}}",
  "",
  ...["honoraires", "debours", "totaux", "provisions", "mention_tva", "reglement", "mentions"].flatMap((k) => [`{{${k}}}`, ""]),
].join("\n");

const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;

export interface FilledInvoice {
  text: string;
  /** Variables du modèle absentes de `vars` (dédoublonnées, dans l'ordre). */
  unknown: string[];
}

/** Modèle rempli (règles en tête du module). (fonction pure, testée) */
export function fillInvoiceModel(model: string, vars: Readonly<Record<string, string>>): FilledInvoice {
  const unknown = new Set<string>();
  const lines: string[] = [];
  const source = stripFrontmatter(model).replace(/%%[\s\S]*?%%/g, "").replace(/\r\n/g, "\n");
  for (const line of source.split("\n")) {
    const keys = [...line.matchAll(PLACEHOLDER)].map((m) => m[1]);
    keys.filter((k) => !(k in vars)).forEach((k) => unknown.add(k));
    if (keys.length && keys.every((k) => k in vars && !vars[k].trim())) continue; // ligne sans valeur : retirée
    lines.push(line.replace(PLACEHOLDER, (m, k: string) => (k in vars ? vars[k] : m)));
  }
  const text = lines.join("\n").replace(/^\s+/, "").replace(/\n{3,}/g, "\n\n").replace(/\s*$/, "\n");
  return { text, unknown: [...unknown] };
}

/** Modèle de facture du cabinet (note `invoiceModel`), ou null s'il manque. */
export async function readInvoiceModel(app: App, path: string): Promise<string | null> {
  const f = app.vault.getAbstractFileByPath(normalizePath(path));
  return f instanceof TFile ? app.vault.cachedRead(f) : null;
}

/**
 * Réglages du modèle de facture du cabinet (ses propriétés) : `delai_paiement_jours` (date d'échéance = date
 * d'émission + ce délai, sauf échéance plus tardive saisie dans le brouillon), `mentions_facture` (mentions imprimées
 * et reprises dans la Factur-X) et `message_relance` (courriel de relance, variables {numero} {date} {ttc} {echeance}
 * {reste}). Les valeurs
 * par défaut sont celles du modèle livré (src/vault-init/templates/Facture.md, même texte : test/facturation-modele).
 */
export interface InvoiceTexts {
  delaiPaiementJours: number;
  mentions: string;
  relance: string;
}

// texte par défaut À FAIRE VÉRIFIER par le cabinet (expert-comptable) : C. com., art. L. 441-10 (pénalités) et
// D. 441-5 (indemnité forfaitaire de 40 €)
export const DEFAULT_INVOICE_TEXTS: Readonly<InvoiceTexts> = Object.freeze({
  delaiPaiementJours: 30,
  mentions:
    "Pas d'escompte pour paiement anticipé. En cas de retard de paiement, pénalités au taux d'intérêt appliqué par la Banque centrale européenne à son opération de refinancement la plus récente, majoré de 10 points, et, pour un client professionnel, indemnité forfaitaire pour frais de recouvrement de 40 € (C. com., art. L. 441-10 et D. 441-5).",
  relance:
    "Sauf erreur de notre part, notre facture n° {numero} du {date}, d'un montant de {ttc} TTC, échue le {echeance}, reste impayée à hauteur de {reste}.\n\nNous vous remercions de bien vouloir procéder à son règlement dans les meilleurs délais. Vous la trouverez en pièce jointe. Si votre règlement a été effectué entre-temps, nous vous prions de ne pas tenir compte de ce message.",
});

/**
 * Réglages depuis les propriétés du modèle : texte absent → texte par défaut, vide → rien ; délai absent ou invalide
 * (nombre entier de jours, 0 ou plus) → délai par défaut. (fonction pure, testée)
 */
export function invoiceTextsOf(fm: Record<string, unknown> | null): InvoiceTexts {
  const pick = (k: string, d: string) => (fm && k in fm ? (typeof fm[k] === "string" ? (fm[k] as string).trim() : "") : d);
  const days = Number(fm?.delai_paiement_jours);
  const delai = fm?.delai_paiement_jours !== null && fm?.delai_paiement_jours !== "" && Number.isInteger(days) && days >= 0 ? days : DEFAULT_INVOICE_TEXTS.delaiPaiementJours;
  return { delaiPaiementJours: delai, mentions: pick("mentions_facture", DEFAULT_INVOICE_TEXTS.mentions), relance: pick("message_relance", DEFAULT_INVOICE_TEXTS.relance) };
}

/** Textes du modèle de facture du cabinet (note `invoiceModel`) ; textes par défaut s'il manque. */
export function invoiceTexts(app: App, path: string): InvoiceTexts {
  const f = app.vault.getAbstractFileByPath(normalizePath(path));
  return invoiceTextsOf(f instanceof TFile ? (app.metadataCache.getFileCache(f)?.frontmatter ?? {}) : null);
}

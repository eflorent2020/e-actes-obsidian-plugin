import { FACTURX_PRODUCER, ciiDataOf, ciiIssues, ciiXml, embedFacturX } from "./facturx";
import { Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type EActesPlugin from "./main";
import { type Cabinet, cabinetFromFiche } from "./cabinet";
import { avocatFile } from "./annuaire";
import { ARBORESCENCE } from "./arborescence";
import type { Anomaly } from "./checks";
import { caseLink, caseOfPath, ensureFolder, inFolder, sanitizeFileName } from "./agenda";
import { addDays, todayISO } from "./dates";
import { renderWithTemplate } from "./export";
import { availableConverters, pdfAvailable } from "./export/pdf";
import { TemplateChoice, TemplatePickerModal, listTemplates } from "./export/template-picker";
import { INVOICE_BODY, InvoiceTotals, TimeRow, caseClients, draftFolderName, ensureTimeNote, invoiceTotals, parseAmount, round2, tableRows, timeRowOf, timeRows } from "./facturation";
import { FACTURATION_DIR, FACTURES_DIR, FACTURE_NOTE, TEMPS_NOTE, asLink, renderFrontmatter, stripFrontmatter, toDatetime } from "./schema";
import { STATUT_FACTURE } from "./vocabulaire";
import { BUILTIN_INVOICE_MODEL, INVOICE_VARIABLES, fillInvoiceModel, invoiceTexts, readInvoiceModel } from "./facturation-modele";

/**
 * Facturation, étape 2 (TODO) : émission d'une facture, registre, empreinte, « Facturer le temps non facturé ».
 *
 * Émettre (commande, bouton de l'en-tête de _Facture.md, clic droit dans le dossier de la facture) :
 *  1. contrôles bloquants (emissionIssues) : brouillon, objet, au moins une ligne, clients avec une fiche et une adresse,
 *     identité du cabinet (fiche de l'avocat par défaut), date ≥ dernière facture émise ;
 *  2. choix du modèle Word du cabinet (comme l'export d'un acte), confirmation (numéro, montants) ;
 *  3. numéro : suivant du REGISTRE (20 Tableaux de bord/Facturation/Registre des factures.md) et des factures déjà émises
 *     (reprises REDACTES comprises), AAAA-NNNN, une seule série pour le cabinet, remise à 1 chaque année ; une ligne du
 *     registre sans facture émise (émission interrompue) pour le même dossier et le même montant est reprise ;
 *  4. Word puis PDF produits en mémoire (export/renderWithTemplate), empreinte calculée ;
 *  5. ligne ajoutée au registre AVANT la note (le registre fait foi) ; .docx et .pdf écrits ; lignes du temps passé
 *     liées au brouillon marquées facturées ; propriétés figées (statut émise, numero_facture, date, date_echeance,
 *     emise_a, empreinte, pdf) ; dossier renommé « <numéro> <objet> » ; journal.
 * Émise = figée : invoiceAnomalies recalcule l'empreinte (propriétés figées + corps + PDF) ; toute différence est
 * signalée « Facture émise modifiée » (pas de correction automatique). Factures reprises de REDACTES (origine_redactes
 * FACTURE/…) : émises sans empreinte ni registre, non contrôlées.
 */

/** Registre des factures (emplacement fixe, src/arborescence.ts). */
export const REGISTRE_PATH = ARBORESCENCE.invoiceRegister;
/** Emplacement des versions antérieures (racine du coffre), déplacé au démarrage par migrateRegistre. */
export const OLD_REGISTRE_PATH = "Facturation/Registre des factures.md";
const REGISTRE_HEADING = "Factures émises";
export const REGISTRE_COLUMNS = ["N°", "Date", "Nature", "Dossier", "Clients", "HT", "TVA", "Débours", "TTC", "Empreinte", "Facture"];

export const REGISTRE_BODY = [
  "# Registre des factures",
  "",
  "Tenu par le plugin e-actes.app : une ligne est ajoutée à chaque émission, avant la facture elle-même. Ne pas modifier ni supprimer de ligne : le registre fait foi pour la numérotation (AAAA-NNNN, une seule série pour le cabinet, remise à 1 chaque année).",
  "",
  `## ${REGISTRE_HEADING}`,
  "",
  `| ${REGISTRE_COLUMNS.join(" | ")} |`,
  `| ${REGISTRE_COLUMNS.map(() => "---").join(" | ")} |`,
  "",
].join("\n");

/** Propriétés figées à l'émission, comprises dans l'empreinte (statut, relances, tags, pdf et calculés : non). */
export const FROZEN_KEYS = ["dossier", "nature", "numero_facture", "date", "clients", "objet", "taux_tva", "montant_ht", "montant_tva", "montant_debours", "montant_ttc", "provisions_deduites", "avoir_de", "date_echeance"];

// ---------------------------------------------------------------- fonctions pures (testées)

export interface RegistreRow {
  numero: string;
  date: string;
  nature: string;
  dossier: string;
  clients: string;
  ht: number | null;
  tva: number | null;
  debours: number | null;
  ttc: number | null;
  empreinte: string;
  facture: string;
}

/** Lignes du registre (tableau « ## Factures émises »). */
export function registreRows(content: string): RegistreRow[] {
  return tableRows(content, REGISTRE_HEADING).map(([numero = "", date = "", nature = "", dossier = "", clients = "", ht = "", tva = "", debours = "", ttc = "", empreinte = "", facture = ""]) => ({
    numero,
    date,
    nature,
    dossier,
    clients,
    ht: parseAmount(ht),
    tva: parseAmount(tva),
    debours: parseAmount(debours),
    ttc: parseAmount(ttc),
    empreinte,
    facture,
  }));
}

const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
const amount = (n: number | null): string => (n === null ? "" : round2(n).toFixed(2));

/** Ligne de tableau du registre. */
export function registreLine(r: RegistreRow): string {
  const cells = [r.numero, r.date, r.nature, r.dossier, r.clients, amount(r.ht), amount(r.tva), amount(r.debours), amount(r.ttc), r.empreinte, r.facture];
  return `| ${cells.map(cell).join(" | ")} |`;
}

/** Ajoute une ligne à la fin du tableau du registre (le crée s'il manque). */
export function appendRegistre(content: string, line: string): string {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => l.trim().toLowerCase() === `## ${REGISTRE_HEADING}`.toLowerCase());
  if (start < 0) return `${content.replace(/\s*$/, "")}\n\n${REGISTRE_BODY.split("\n").slice(4).join("\n").replace(/\n$/, "")}\n${line}\n`.replace(/\n/g, eol);
  let last = -1;
  for (let i = start + 1; i < lines.length && !/^#{1,6}\s/.test(lines[i]); i++) if (lines[i].trim().startsWith("|")) last = i;
  if (last < 0) lines.splice(start + 1, 0, "", ...REGISTRE_BODY.split("\n").slice(6, 8), line);
  else lines.splice(last + 1, 0, line);
  return lines.join(eol);
}

/** Numéro suivant de l'année : plus grand NNNN des numéros « AAAA-NNNN » déjà pris + 1, sur 4 chiffres. */
export function nextInvoiceNumber(year: string, taken: string[]): string {
  let max = 0;
  for (const n of taken) {
    const m = /^(\d{4})-(\d{4,})$/.exec(n.trim());
    if (m && m[1] === year) max = Math.max(max, Number(m[2]));
  }
  return `${year}-${String(max + 1).padStart(4, "0")}`;
}

/** Anomalies du registre : numéro mal formé, doublon, trou dans la suite d'une année, date ou numéro qui recule. */
export function registreIssues(rows: RegistreRow[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const byYear = new Map<string, number[]>();
  let prev: RegistreRow | null = null;
  for (const r of rows) {
    const m = /^(\d{4})-(\d{4,})$/.exec(r.numero);
    if (!m) {
      out.push(`ligne « ${r.numero || "(sans numéro)"} » : numéro mal formé (attendu AAAA-NNNN).`);
      continue;
    }
    if (seen.has(r.numero)) out.push(`n° ${r.numero} en double.`);
    seen.add(r.numero);
    if (!byYear.has(m[1])) byYear.set(m[1], []);
    byYear.get(m[1])!.push(Number(m[2]));
    if (prev && r.date < prev.date) out.push(`n° ${r.numero} daté du ${r.date}, avant le n° ${prev.numero} (${prev.date}) : les factures doivent être émises dans l'ordre chronologique.`);
    if (prev && r.numero < prev.numero) out.push(`n° ${r.numero} inscrit après le n° ${prev.numero} : numéros dans le désordre.`);
    prev = r;
  }
  for (const [year, nums] of byYear) {
    const sorted = [...new Set(nums)].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++)
      if (sorted[i] !== sorted[i - 1] + 1) {
        const from = `${year}-${String(sorted[i - 1] + 1).padStart(4, "0")}`;
        const to = `${year}-${String(sorted[i] - 1).padStart(4, "0")}`;
        out.push(from === to ? `n° ${from} manquant dans le registre.` : `n° ${from} à ${to} manquants dans le registre.`);
      }
  }
  return out;
}

export type { Cabinet } from "./cabinet";

export interface ClientInfo {
  /** Nom de la fiche (texte du lien). */
  link: string;
  /** Fiche trouvée dans le coffre. */
  found: boolean;
  /** Nom imprimé (« Monsieur Jean Dupont », raison sociale…). */
  name: string;
  /** Adresse imprimée, lignes ; vide si la fiche n'en a pas. */
  address: string[];
  /** Client professionnel : SIREN (9 chiffres) et n° de TVA intracommunautaire ; vides pour un particulier. */
  siren?: string;
  tva?: string;
}

export interface EmissionInput {
  statut: string;
  nature: string;
  objet: string;
  clients: ClientInfo[];
  lineCount: number;
  totals: InvoiceTotals;
  tauxTva: number;
  avoirDe: string;
  /** Avoir : montant TTC encore « avoirable » sur la facture d'origine (TTC − avoirs déjà émis) ; null si elle est introuvable ou non émise. */
  avoirMax?: number | null;
  cabinet: Cabinet;
  date: string;
  lastDate: string;
}

/** Contrôles bloquants avant émission : liste vide = émission possible. */
export function emissionIssues(i: EmissionInput): string[] {
  const out: string[] = [];
  if (i.statut !== STATUT_FACTURE.BROUILLON) out.push(`la facture n'est pas un brouillon (statut « ${i.statut} ») : une facture émise ne se réémet pas.`);
  if (!i.objet.trim()) out.push("objet manquant.");
  if (!i.clients.length) out.push("aucun client destinataire (`clients`).");
  for (const c of i.clients) {
    if (!c.found) out.push(`client « ${c.link} » : fiche introuvable dans 40 Personnes.`);
    else if (!c.address.length) out.push(`client « ${c.link} » : adresse manquante dans sa fiche (domicile_adresse_ligne1, domicile_code_postal, domicile_ville, ou adresse).`);
  }
  if (!i.lineCount) out.push("aucune ligne dans « ## Lignes » ni dans « ## Débours ».");
  if (i.nature !== "avoir" && i.totals.montant_ttc <= 0) out.push("total TTC nul ou négatif (un montant négatif s'émet par un avoir).");
  if (i.nature === "avoir") {
    if (!i.avoirDe.trim()) out.push("avoir sans facture d'origine (`avoir_de`).");
    else if (i.avoirMax === null) out.push("avoir : la facture d'origine (`avoir_de`) est introuvable ou n'est pas émise.");
    if (i.totals.montant_ttc >= 0) out.push("un avoir a un total TTC négatif (lignes en moins).");
    else if (typeof i.avoirMax === "number" && -i.totals.montant_ttc > i.avoirMax + 0.005) out.push(`avoir de ${frMoney(-i.totals.montant_ttc)} supérieur à ce qui reste à annuler sur la facture d'origine (${frMoney(i.avoirMax)}).`);
  }
  if (!isFinite(i.tauxTva) || i.tauxTva < 0) out.push("taux de TVA invalide.");
  const missing = [
    ["raison sociale (cabinet)", i.cabinet.raisonSociale],
    ["adresse", i.cabinet.adresse],
    ["code_postal", i.cabinet.codePostal],
    ["ville", i.cabinet.ville],
    ["SIRET (siret)", i.cabinet.siret],
    ...(i.tauxTva > 0 ? [["n° de TVA intracommunautaire (tva_intracommunautaire)", i.cabinet.tva]] : []),
  ].filter(([, v]) => !v.trim());
  if (missing.length) out.push(`fiche de l'avocat par défaut (réglages, « Compte e-actes.app ») : ${missing.map(([k]) => k).join(", ")} à renseigner.`);
  if (i.lastDate && i.date < i.lastDate) out.push(`date d'émission ${i.date} antérieure à la dernière facture émise (${i.lastDate}) : les factures sont numérotées dans l'ordre chronologique.`);
  return out;
}

const canon = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "";
  if (Array.isArray(v)) return v.map(canon).join("\u001f");
  if (typeof v === "number") return round2(v).toFixed(2);
  return String(v).trim();
};

/** Corps d'une note sans frontmatter, normalisé (fins de ligne, espaces en fin de ligne, lignes vides en tête et fin). */
export const normalizedBody = (content: string): string =>
  stripFrontmatter(content)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n")
    .trim();

/** Texte haché pour l'empreinte : propriétés figées, corps, empreinte du PDF émis. */
export function fingerprintSource(fm: Record<string, unknown>, content: string, pdfSha: string): string {
  return [...FROZEN_KEYS.map((k) => `${k}=${canon(fm[k])}`), `pdf=${pdfSha}`, "", normalizedBody(content)].join("\n");
}

export async function sha256Hex(data: string | Uint8Array | ArrayBuffer): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** « 2026-12-01 » → « 1er décembre 2026 ». */
export function frDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = Number(m[3]);
  return `${d === 1 ? "1er" : d} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** 1234.5 → « 1 234,50 € » (espace fine insécable entre milliers). */
export function frMoney(n: number): string {
  const [int, dec] = Math.abs(round2(n)).toFixed(2).split(".");
  return `${n < 0 ? "−" : ""}${int.replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f")},${dec} €`;
}

const frNumber = (n: number): string => (Number.isInteger(n) ? String(n) : String(round2(n)).replace(".", ","));

export interface InvoiceDocData {
  /** Avoir : « Avoir sur la facture n° … du … » ; facture définitive : provisions déduites (lignes « Provisions déduites : … »). */
  reference?: string;
  provisions?: string[];
  numero: string;
  nature: string;
  date: string;
  echeance: string;
  dossier: string;
  objet: string;
  clients: ClientInfo[];
  body: string;
  tauxTva: number;
  totals: InvoiceTotals;
  cabinet: Cabinet;
  mentions: string;
  mentionTvaZero: string;
}

const esc = (s: string): string => s.replace(/([\\*_`[\]<>#|])/g, "\\$1");

/**
 * Texte Markdown de la facture imprimée (rendu puis rempli dans le modèle Word, comme un acte) : `model` rempli par
 * invoiceVariables (src/facturation-modele.ts) ; modèle intégré par défaut (identité du cabinet en tête).
 * Une variable inconnue du modèle est laissée telle quelle ici : l'émission la refuse avant (invoiceModelIssues).
 */
export function invoiceDocument(d: InvoiceDocData, model: string = BUILTIN_INVOICE_MODEL): string {
  return fillInvoiceModel(model, invoiceVariables(d)).text;
}

/** Problèmes bloquants d'un modèle de facture du cabinet : variables inconnues. (fonction pure, testée) */
export function invoiceModelIssues(model: string, path: string): string[] {
  const unknown = fillInvoiceModel(model, Object.fromEntries(Object.keys(INVOICE_VARIABLES).map((k) => [k, "x"]))).unknown;
  return unknown.length ? [`modèle de facture « ${path} » : variable(s) inconnue(s) ${unknown.map((k) => `{{${k}}}`).join(", ")} (variables possibles : en tête du modèle livré)`] : [];
}

/** Valeurs des variables du modèle de facture (Markdown échappé ; "" si sans objet). (fonction pure, testée) */
export function invoiceVariables(d: InvoiceDocData): Record<keyof typeof INVOICE_VARIABLES, string> {
  const title = d.nature === "avoir" ? `Avoir n° ${d.numero}` : d.nature === "provision" ? `Facture de provision n° ${d.numero}` : `Facture n° ${d.numero}`;
  const block = (lines: string[]) => lines.filter(Boolean).map(esc).join("  \n");
  const c = d.cabinet;
  const ids = [c.siret && `SIRET ${c.siret}`, c.tva && `TVA ${c.tva}`, c.barreau && `Barreau de ${c.barreau}`].filter(Boolean).join(" · ");
  const address = [...c.adresse.split(/\r?\n/), [c.codePostal, c.ville].filter(Boolean).join(" ")];
  return {
    titre: esc(title),
    numero: esc(d.numero),
    date: frDate(d.date),
    echeance: frDate(d.echeance),
    dossier: esc(d.dossier),
    objet: esc(d.objet),
    reference: d.reference ? esc(d.reference) : "",
    destinataires_libelle: d.clients.length > 1 ? "Destinataires" : "Destinataire",
    destinataires: d.clients.map((cl) => block([cl.name, ...cl.address])).join("\n\n"),
    honoraires: honorairesTable(d.body),
    debours: deboursTable(d.body),
    totaux: totalsTable(d),
    provisions: d.provisions?.length ? `Provisions déduites : ${d.provisions.map(esc).join(" ; ")}.` : "",
    mention_tva: d.tauxTva === 0 && d.mentionTvaZero.trim() ? esc(d.mentionTvaZero.trim()) : "",
    reglement: c.iban ? `Règlement par virement : IBAN ${esc(c.iban)}${c.bic ? ` · BIC ${esc(c.bic)}` : ""}` : "",
    mentions: d.mentions.trim() ? esc(d.mentions.trim()) : "",
    cabinet_identite: `**${esc(c.raisonSociale)}**  \n${block([...address, ids])}`,
    cabinet_raison_sociale: esc(c.raisonSociale),
    cabinet_adresse: block(address),
    cabinet_siret: esc(c.siret),
    cabinet_tva: esc(c.tva),
    cabinet_barreau: esc(c.barreau),
  };
}

/** « ## Honoraires » et le tableau des lignes de la facture ; "" sans ligne. */
function honorairesTable(body: string): string {
  const lines = tableRows(body, "Lignes").filter((r) => r.some((x) => x.trim()));
  if (!lines.length) return "";
  const out = ["## Honoraires", "", "| Désignation | Quantité | Unité | PU HT | Total HT |", "| --- | ---: | --- | ---: | ---: |"];
  for (const [des = "", qte = "", unite = "", pu = "", total = ""] of lines) {
    const q = parseAmount(qte);
    const u = parseAmount(pu);
    const t = q !== null && u !== null ? q * u : parseAmount(total);
    out.push(`| ${esc(des)} | ${q === null ? esc(qte) : frNumber(q)} | ${esc(unite)} | ${u === null ? esc(pu) : frMoney(u)} | ${t === null ? "" : frMoney(t)} |`);
  }
  return out.join("\n");
}

/** « ## Débours » et leur tableau ; "" sans débours. */
function deboursTable(body: string): string {
  const debours = tableRows(body, "Débours").filter((r) => r.some((x) => x.trim()));
  if (!debours.length) return "";
  const money = (s: string) => {
    const n = parseAmount(s);
    return n === null ? esc(s) : frMoney(n);
  };
  return ["## Débours", "", "| Désignation | Montant |", "| --- | ---: |", ...debours.map(([des = "", m = ""]) => `| ${esc(des)} | ${money(m)} |`)].join("\n");
}

/** « ## Total » : HT, TVA, débours, TTC (ou net à payer / total de l'avoir). */
function totalsTable(d: InvoiceDocData): string {
  const t = d.totals;
  const out = ["## Total", "", "| | |", "| --- | ---: |", `| Total HT | ${frMoney(t.montant_ht)} |`, `| TVA ${frNumber(d.tauxTva)} % | ${frMoney(t.montant_tva)} |`];
  if (t.montant_debours) out.push(`| Débours (non soumis à TVA) | ${frMoney(t.montant_debours)} |`);
  const label = d.nature === "avoir" ? "Total TTC de l'avoir" : d.provisions?.length ? "Net à payer TTC" : "Total TTC";
  out.push(`| **${label}** | **${frMoney(t.montant_ttc)}** |`);
  return out.join("\n");
}

/** Lignes de facture (tableau « ## Lignes ») tirées du temps passé : date et diligence, heures, taux horaire du dossier. */
export function timeInvoiceLines(rows: TimeRow[], taux: number | null): string[] {
  return rows.map((r) => {
    const h = frNumber(Math.round(r.duree * 10) / 10);
    const pu = taux === null ? "" : frNumber(taux);
    const total = taux === null ? "" : frNumber(round2(r.duree * taux));
    return `| ${cell(`${r.date} ${r.diligence}${r.avocat ? ` (${r.avocat})` : ""}`)} | ${h} | h | ${pu} | ${total} |`;
  });
}

/** Corps de facture neuf avec ces lignes dans « ## Lignes ». */
export function invoiceBodyWithLines(lines: string[]): string {
  const sep = "| --- | --- | --- | --- | --- |\n";
  const i = INVOICE_BODY.indexOf(sep) + sep.length;
  return INVOICE_BODY.slice(0, i) + lines.map((l) => `${l}\n`).join("") + INVOICE_BODY.slice(i);
}

/**
 * Colonne « Facture » du tableau « ## Temps passé » : `value` écrit dans les lignes retenues par `pick`
 * (lien vers la facture ; une barre de lien est échappée). Le reste de la note est inchangé.
 */
export function setTimeFacture(content: string, pick: (r: TimeRow) => boolean, value: string): { content: string; count: number } {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => l.trim().toLowerCase() === "## temps passé");
  if (start < 0) return { content, count: 0 };
  let header = false;
  let count = 0;
  for (let i = start + 1; i < lines.length && !/^#{1,6}\s/.test(lines[i]); i++) {
    const l = lines[i];
    if (!l.trim().startsWith("|")) continue;
    if (!header) {
      header = true;
      continue;
    }
    const cells = l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c) || c === "")) continue;
    if (!pick(timeRowOf(cells.map((c) => c.replace(/\\\|/g, "|"))))) continue;
    while (cells.length < 6) cells.push("");
    cells[5] = value.replace(/(?<!\\)\|/g, "\\|");
    lines[i] = `| ${cells.join(" | ")} |`;
    count++;
  }
  return { content: lines.join(eol), count };
}

/** Chemin cible d'un lien « [[chemin|alias]] » (sans .md), ou "". */
export const linkPath = (v: string): string => (/\[\[([^\]|#]+)/.exec(v.replace(/\\\|/g, "|"))?.[1] ?? "").trim().replace(/\.md$/, "");

// ---------------------------------------------------------------- coffre

/** Fichier _Facture.md d'un chemin (la note, ou un fichier / le dossier de la facture), sinon null. */
export function invoiceNoteOf(plugin: EActesPlugin, path: string): TFile | null {
  const s = plugin.settings;
  const caseFolder = caseOfPath(path, s);
  if (!caseFolder) return null;
  const parts = path.slice(normalizePath(s.casesFolder).length + caseFolder.length + 2).split("/");
  if (parts[0] !== FACTURATION_DIR || parts[1] !== FACTURES_DIR || parts.length < 3) return null;
  const f = plugin.app.vault.getAbstractFileByPath(normalizePath(`${s.casesFolder}/${caseFolder}/${FACTURATION_DIR}/${FACTURES_DIR}/${parts[2]}/${FACTURE_NOTE}`));
  return f instanceof TFile && plugin.app.metadataCache.getFileCache(f)?.frontmatter?.type === "facture" ? f : null;
}

/** Brouillon de facture (statut brouillon) : la note, sinon null. */
export function draftInvoiceOf(plugin: EActesPlugin, path: string): TFile | null {
  const f = invoiceNoteOf(plugin, path);
  const st = f ? (plugin.app.metadataCache.getFileCache(f)?.frontmatter?.statut ?? STATUT_FACTURE.BROUILLON) : null;
  return f && st === STATUT_FACTURE.BROUILLON ? f : null;
}

/** Toutes les notes de facture du coffre (dossiers ouverts et archives : la numérotation est commune). */
function allInvoices(plugin: EActesPlugin): { file: TFile; fm: Record<string, unknown> }[] {
  const s = plugin.settings;
  return plugin.app.vault
    .getMarkdownFiles()
    .filter((f) => f.name === FACTURE_NOTE && (inFolder(f.path, s.casesFolder) || inFolder(f.path, s.archivesFolder)))
    .map((file) => ({ file, fm: (plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown> }))
    .filter((x) => x.fm.type === "facture");
}

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const isImported = (fm: Record<string, unknown>): boolean => ([] as unknown[]).concat(fm.origine_redactes ?? []).some((o) => /^FACTURE\//.test(str(o)));

/** Identité du cabinet : fiche de l'avocat par défaut (src/cabinet.ts). */
export function cabinetOf(plugin: EActesPlugin): Cabinet {
  const f = avocatFile(plugin.app, plugin.settings);
  return cabinetFromFiche((f && plugin.app.metadataCache.getFileCache(f)?.frontmatter) || {});
}

/** Client d'une facture : fiche, nom imprimé, adresse. */
export function clientInfo(plugin: EActesPlugin, link: string, from: string): ClientInfo {
  const target = linkPath(link.startsWith("[[") ? link : `[[${link}]]`);
  const f = plugin.app.metadataCache.getFirstLinkpathDest(target, from);
  if (!f) return { link: target, found: false, name: target, address: [] };
  const fm = (plugin.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) as Record<string, unknown>;
  const person = [str(fm.civilite), str(fm.prenom), str(fm.nom)].filter(Boolean).join(" ");
  const name = str(fm.nom) ? person : f.basename;
  const city = [str(fm.domicile_code_postal), str(fm.domicile_ville)].filter(Boolean).join(" ");
  let address = [str(fm.domicile_adresse_ligne1), city, str(fm.domicile_pays) && !/^france$/i.test(str(fm.domicile_pays)) ? str(fm.domicile_pays) : ""].filter(Boolean);
  if (!str(fm.domicile_adresse_ligne1) || !city) address = str(fm.adresse) ? [str(fm.adresse), [str(fm.code_postal), str(fm.ville)].filter(Boolean).join(" ")].filter(Boolean) : [];
  return { link: f.basename, found: true, name, address, siren: str(fm.siren).replace(/\s+/g, ""), tva: str(fm.tva_intracommunautaire).replace(/\s+/g, "").toUpperCase() };
}

async function readRegistre(plugin: EActesPlugin): Promise<{ file: TFile | null; rows: RegistreRow[] }> {
  const f = plugin.app.vault.getAbstractFileByPath(REGISTRE_PATH);
  if (!(f instanceof TFile)) return { file: null, rows: [] };
  return { file: f, rows: registreRows(await plugin.app.vault.read(f)) };
}

async function appendToRegistre(plugin: EActesPlugin, row: RegistreRow): Promise<void> {
  const { vault } = plugin.app;
  const f = vault.getAbstractFileByPath(REGISTRE_PATH);
  if (f instanceof TFile) await vault.process(f, (c) => appendRegistre(c, registreLine(row)));
  else {
    await ensureFolder(plugin.app, REGISTRE_PATH.slice(0, REGISTRE_PATH.lastIndexOf("/")));
    await vault.create(REGISTRE_PATH, appendRegistre(REGISTRE_BODY, registreLine(row)));
  }
}

/**
 * Registre des versions antérieures (Facturation/ à la racine du coffre) déplacé à son emplacement actuel, par
 * Obsidian (liens mis à jour). Rien si l'ancien manque ou si le nouveau existe déjà (signalé : à fusionner à la main).
 */
export async function migrateRegistre(plugin: EActesPlugin): Promise<void> {
  const { app } = plugin;
  const old = app.vault.getAbstractFileByPath(OLD_REGISTRE_PATH);
  if (!(old instanceof TFile)) return;
  if (app.vault.getAbstractFileByPath(REGISTRE_PATH)) {
    await plugin.log("warn", "facturation", `deux registres des factures : « ${OLD_REGISTRE_PATH} » (ancien) et « ${REGISTRE_PATH} » ; à fusionner à la main`);
    return;
  }
  await ensureFolder(app, REGISTRE_PATH.slice(0, REGISTRE_PATH.lastIndexOf("/")));
  await app.fileManager.renameFile(old, REGISTRE_PATH);
  await plugin.log("info", "facturation", `registre des factures déplacé : ${OLD_REGISTRE_PATH} → ${REGISTRE_PATH}`);
}

const caseFolderName = (plugin: EActesPlugin, file: TFile): string => caseOfPath(file.path, plugin.settings) ?? "";

/** Préparation de l'émission : tout ce qui est lu avant de demander confirmation. */
interface Plan {
  file: TFile;
  fm: Record<string, unknown>;
  content: string;
  caseFolder: string;
  input: EmissionInput;
  numero: string;
  resumed: boolean;
  echeance: string;
  /** Avoir : facture d'origine et avoirs déjà émis sur elle (TTC, valeur absolue). */
  origin: { file: TFile; numero: string; date: string; ttc: number; credited: number } | null;
  /** Facture définitive : provisions déduites (« n° … du … (… TTC) »). */
  provisions: string[];
}

async function planEmission(plugin: EActesPlugin, file: TFile): Promise<Plan> {
  const fm = (plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown>;
  const content = await plugin.app.vault.read(file);
  const caseFolder = caseFolderName(plugin, file);
  const taux = typeof fm.taux_tva === "number" ? fm.taux_tva : (parseAmount(str(fm.taux_tva)) ?? 20);
  const totals = invoiceTotals(content, taux);
  const lineCount = [...tableRows(content, "Lignes"), ...tableRows(content, "Débours")].filter((r) => r.some((c) => c.trim())).length;
  const clients = ([] as unknown[]).concat(fm.clients ?? []).map(str).filter(Boolean).map((c) => clientInfo(plugin, c, file.path));
  const today = todayISO();
  const invoices = allInvoices(plugin);
  const { rows } = await readRegistre(plugin);
  const emitted = invoices.filter((x) => x.fm.statut === STATUT_FACTURE.EMISE);
  const lastDate = [...rows.map((r) => r.date), ...emitted.map((x) => str(x.fm.date).slice(0, 10))].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop() ?? "";
  const input: EmissionInput = { statut: str(fm.statut) || STATUT_FACTURE.BROUILLON, nature: str(fm.nature) || "facture", objet: str(fm.objet), clients, lineCount, totals, tauxTva: taux, avoirDe: str(fm.avoir_de), cabinet: cabinetOf(plugin), date: today, lastDate };
  // émission interrompue : n° au registre sans facture émise, même dossier et même TTC → repris
  const emittedNumbers = new Set(emitted.map((x) => str(x.fm.numero_facture)));
  const dossier = caseFolder.split(" ")[0];
  const orphan = rows.find((r) => !emittedNumbers.has(r.numero) && r.dossier === dossier && r.ttc !== null && Math.abs(r.ttc - totals.montant_ttc) < 0.005);
  const numero = orphan?.numero ?? nextInvoiceNumber(today.slice(0, 4), [...rows.map((r) => r.numero), ...invoices.map((x) => str(x.fm.numero_facture)), plugin.settings.dernierNumeroExterne]);
  const wanted = str(fm.date_echeance).slice(0, 10);
  const echeance = /^\d{4}-\d{2}-\d{2}$/.test(wanted) && wanted > today ? wanted : addDays(today, invoiceTexts(plugin.app, plugin.settings.invoiceModel).delaiPaiementJours);
  // avoir : facture d'origine émise, avoirs déjà émis sur elle
  let origin: Plan["origin"] = null;
  const target = linkPath(str(fm.avoir_de));
  const originFile = target ? plugin.app.metadataCache.getFirstLinkpathDest(target, file.path) : null;
  const o = originFile && invoices.find((x) => x.file === originFile);
  if (o && o.fm.statut === STATUT_FACTURE.EMISE) {
    const credited = emitted
      .filter((x) => x.fm.nature === "avoir" && plugin.app.metadataCache.getFirstLinkpathDest(linkPath(str(x.fm.avoir_de)), x.file.path) === originFile)
      .reduce((t, x) => t + Math.abs(typeof x.fm.montant_ttc === "number" ? x.fm.montant_ttc : 0), 0);
    const ttc = typeof o.fm.montant_ttc === "number" ? o.fm.montant_ttc : 0;
    origin = { file: o.file, numero: str(o.fm.numero_facture), date: str(o.fm.date).slice(0, 10), ttc, credited: round2(credited) };
  }
  if (input.nature === "avoir") input.avoirMax = origin ? round2(origin.ttc - origin.credited) : null;
  const provisions = ([] as unknown[]).concat(fm.provisions_deduites ?? []).map(str).filter(Boolean).map((p) => {
    const pf = plugin.app.metadataCache.getFirstLinkpathDest(linkPath(p), file.path);
    const pfm = pf ? invoices.find((x) => x.file === pf)?.fm : undefined;
    return pfm ? `facture de provision n° ${str(pfm.numero_facture)} du ${frDate(str(pfm.date).slice(0, 10))} (${frMoney(typeof pfm.montant_ttc === "number" ? pfm.montant_ttc : 0)} TTC)` : linkPath(p).split("/").slice(-2, -1)[0] ?? p;
  });
  return { file, fm, content, caseFolder, input, numero, resumed: !!orphan, echeance, origin, provisions };
}

/** Fenêtre de confirmation : numéro, montants, avertissements ; « Annuler » a le focus. */
class ConfirmEmissionModal extends Modal {
  private done = false;
  constructor(plugin: EActesPlugin, private plan: Plan, private warnings: string[], private resolve: (ok: boolean) => void) {
    super(plugin.app);
  }
  onOpen(): void {
    const p = this.plan;
    this.titleEl.setText(`Émettre la facture n° ${p.numero}`);
    const ul = this.contentEl.createEl("ul");
    ul.createEl("li", { text: `Dossier : ${p.caseFolder}` });
    ul.createEl("li", { text: `Objet : ${p.input.objet}` });
    ul.createEl("li", { text: `Destinataire(s) : ${p.input.clients.map((c) => c.name).join(", ")}` });
    ul.createEl("li", { text: `Date : ${frDate(p.input.date)} · échéance : ${frDate(p.echeance)}` });
    ul.createEl("li", { text: `Total TTC : ${frMoney(p.input.totals.montant_ttc)} (HT ${frMoney(p.input.totals.montant_ht)}, TVA ${frMoney(p.input.totals.montant_tva)}${p.input.totals.montant_debours ? `, débours ${frMoney(p.input.totals.montant_debours)}` : ""})` });
    if (p.resumed) this.contentEl.createEl("p", { text: `Reprise d'une émission interrompue : le n° ${p.numero} est déjà inscrit au registre pour ce dossier et ce montant.` });
    for (const w of this.warnings) this.contentEl.createEl("p", { text: w, cls: "mod-warning" });
    this.contentEl.createEl("p", { text: "Une facture émise ne peut plus être modifiée ni supprimée : pour la corriger, il faudra émettre un avoir." });
    let cancel: HTMLButtonElement | null = null;
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Émettre").setCta().onClick(() => this.finish(true)))
      .addButton((b) => {
        b.setButtonText("Annuler").onClick(() => this.finish(false));
        cancel = b.buttonEl;
      });
    window.setTimeout(() => cancel?.focus(), 0);
  }
  private finish(ok: boolean): void {
    this.done = true;
    this.resolve(ok);
    this.close();
  }
  onClose(): void {
    if (!this.done) this.resolve(false);
    this.contentEl.empty();
  }
}

/** Contrôles bloquants non satisfaits : fenêtre qui les liste. */
class EmissionIssuesModal extends Modal {
  constructor(plugin: EActesPlugin, private issues: string[]) {
    super(plugin.app);
  }
  onOpen(): void {
    this.titleEl.setText("Émission impossible");
    const ul = this.contentEl.createEl("ul");
    for (const i of this.issues) ul.createEl("li", { text: i });
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

const SIMPLIFIED_PDF = "Ni Microsoft Word ni LibreOffice sur ce poste : le PDF de la facture sera un rendu simplifié du modèle (mise en page pas identique au fichier Word).";

/** « Émettre la facture » : contrôles, choix du modèle Word, confirmation, émission. */
export async function emitInvoice(plugin: EActesPlugin, file: TFile): Promise<void> {
  if (!pdfAvailable(plugin.settings.sofficePath)) return void new Notice("Émission impossible sur cet appareil : le PDF de la facture demande l'application de bureau.");
  let plan: Plan;
  try {
    plan = await planEmission(plugin, file);
  } catch (e) {
    await plugin.log("error", "facturation", `préparation de l'émission impossible : ${file.path}`, e);
    return void new Notice(`Émission impossible : ${(e as Error).message}`);
  }
  // modèle Markdown du cabinet (60 Documentation/Modèles/Factures/Facture.md) : vérifié avant tout choix
  const model = await readInvoiceModel(plugin.app, plugin.settings.invoiceModel);
  const issues = [...emissionIssues(plan.input), ...(model === null ? [] : invoiceModelIssues(model, plugin.settings.invoiceModel))];
  if (issues.length) return void new EmissionIssuesModal(plugin, issues).open();
  const chain = await availableConverters(plugin.settings.sofficePath);
  if (!chain.length) return void new Notice("Émission impossible : ni Microsoft Word, ni LibreOffice, ni impression intégrée disponibles pour le PDF.");
  const go = async (choice: TemplateChoice) => {
    const ok = await new Promise<boolean>((resolve) => new ConfirmEmissionModal(plugin, plan, chain[0] === "electron" ? [SIMPLIFIED_PDF] : [], resolve).open());
    // modèle du cabinet avec un modèle Word (papier à en-tête) ; sinon modèle intégré, identité du cabinet comprise
    if (ok) await runEmission(plugin, plan, choice, chain, choice.kind === "file" && model !== null ? model : BUILTIN_INVOICE_MODEL);
  };
  const templates = listTemplates(plugin.app, plugin.settings.presentationsFolder);
  if (!templates.length) {
    new Notice(`Aucun modèle Word dans « ${plugin.settings.presentationsFolder} » : mise en page simple.`);
    return void go({ kind: "builtin" });
  }
  new TemplatePickerModal(plugin.app, templates, plugin.state.lastInvoiceTemplate, plugin.settings.presentationsFolder, (c) => void go(c)).open();
}

/** Nom du dossier émis : « <numéro> <objet> », court (chemin Windows), unique dans Factures/. */
function emittedFolder(plugin: EActesPlugin, parent: string, numero: string, objet: string, self: string): string {
  const base = sanitizeFileName(`${numero} ${objet}`).slice(0, 70).trim();
  let name = base;
  for (let i = 2; ; i++) {
    const p = normalizePath(`${parent}/${name}`);
    if (p === self || !plugin.app.vault.getAbstractFileByPath(p)) return p;
    name = `${base} (${i})`;
  }
}

async function writeBinary(plugin: EActesPlugin, path: string, bytes: Uint8Array): Promise<void> {
  if (plugin.app.vault.getAbstractFileByPath(path)) throw new Error(`« ${path} » existe déjà`);
  await plugin.app.vault.createBinary(path, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
}

async function runEmission(plugin: EActesPlugin, plan: Plan, choice: TemplateChoice, chain: Awaited<ReturnType<typeof availableConverters>>, model: string): Promise<void> {
  const { app } = plugin;
  const { file, numero, input } = plan;
  const notice = new Notice(`Émission de la facture n° ${numero}…`, 0);
  const started = Date.now();
  try {
    const draftDir = file.parent as TFolder;
    const finalDir = emittedFolder(plugin, draftDir.parent?.path ?? "", numero, input.objet, draftDir.path);
    const finalName = finalDir.slice(finalDir.lastIndexOf("/") + 1);
    // propriétés figées : celles du brouillon + numéro, dates, montants recalculés
    const texts = invoiceTexts(app, plugin.settings.invoiceModel); // mentions du modèle de facture du cabinet
    const frozen: Record<string, unknown> = { ...plan.fm, numero_facture: numero, date: input.date, date_echeance: plan.echeance, ...input.totals };
    // 1. Word puis PDF, en mémoire
    const markdown = invoiceDocument({
      numero,
      nature: input.nature,
      date: input.date,
      echeance: plan.echeance,
      dossier: plan.caseFolder,
      objet: input.objet,
      clients: input.clients,
      body: plan.content,
      tauxTva: input.tauxTva,
      totals: input.totals,
      cabinet: input.cabinet,
      mentions: texts.mentions,
      mentionTvaZero: plugin.settings.mentionTvaZero,
      reference: plan.origin ? `Avoir sur la facture n° ${plan.origin.numero} du ${frDate(plan.origin.date)}` : undefined,
      provisions: plan.provisions,
    }, model);
    const title = `${input.nature === "avoir" ? "Avoir" : "Facture"} n° ${numero}`;
    const doc = await renderWithTemplate(plugin, markdown, file.path, { title, subject: plan.caseFolder }, choice, chain, { pdfa: true });
    // 1 bis. Factur-X : XML CII EN 16931 intégré au PDF (PDF/A-3), AVANT l'empreinte : le PDF émis est la Factur-X
    const fx = ciiDataOf(
      { numero, nature: input.nature, date: input.date, echeance: plan.echeance, body: plan.content, tauxTva: input.tauxTva, totals: { ht: input.totals.montant_ht, tva: input.totals.montant_tva, debours: input.totals.montant_debours, ttc: input.totals.montant_ttc }, origin: plan.origin?.numero ?? "", client: input.clients[0] },
      input.cabinet,
      { factures: texts.mentions, tvaZero: plugin.settings.mentionTvaZero }
    );
    const fxIssues = ciiIssues(fx);
    let facturx = "";
    if (fxIssues.length) facturx = `Factur-X non intégrée : ${fxIssues.join(" ; ")}`;
    else {
      doc.pdf = await embedFacturX(doc.pdf, ciiXml(fx), { title, author: input.cabinet.raisonSociale, producer: FACTURX_PRODUCER });
      if (!doc.pdfa) facturx = `Factur-X intégrée, mais le PDF n'est pas PDF/A (convertisseur : ${doc.via}) : non conforme PDF/A-3, Word sous Windows ou LibreOffice nécessaire`;
    }
    // 2. empreinte : propriétés figées + corps + PDF
    const empreinte = `sha256:${await sha256Hex(fingerprintSource(frozen, plan.content, await sha256Hex(doc.pdf)))}`;
    // 3. registre, AVANT la note (une émission interrompue y laisse son numéro, repris à la relance)
    if (!plan.resumed)
      await appendToRegistre(plugin, {
        numero,
        date: input.date,
        nature: input.nature,
        dossier: plan.caseFolder.split(" ")[0],
        clients: input.clients.map((c) => c.name).join(", "),
        ht: input.totals.montant_ht,
        tva: input.totals.montant_tva,
        debours: input.totals.montant_debours,
        ttc: input.totals.montant_ttc,
        empreinte,
        facture: `[[${finalDir}/_Facture|${numero}]]`,
      });
    // 4. fichiers émis, dans le dossier du brouillon (renommé ensuite)
    const pdfName = `${finalName}.pdf`;
    await writeBinary(plugin, `${draftDir.path}/${pdfName}`, doc.pdf);
    await writeBinary(plugin, `${draftDir.path}/${finalName}.docx`, doc.docx);
    // 5. temps passé lié au brouillon → lié à la facture émise (chemin final)
    const timeNote = app.vault.getAbstractFileByPath(normalizePath(`${plugin.settings.casesFolder}/${plan.caseFolder}/${FACTURATION_DIR}/${TEMPS_NOTE}`));
    let billed = 0;
    if (timeNote instanceof TFile) {
      const draftTarget = file.path.replace(/\.md$/, "");
      const pick = (r: TimeRow) => {
        const t = linkPath(r.facture);
        return !!t && (t === draftTarget || app.metadataCache.getFirstLinkpathDest(t, timeNote.path)?.path === file.path);
      };
      await app.vault.process(timeNote, (c) => {
        const r = setTimeFacture(c, pick, `[[${finalDir}/_Facture|${numero}]]`);
        billed = r.count;
        return r.content;
      });
    }
    // 6. propriétés figées sur la note
    await app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => {
      Object.assign(f, {
        statut: STATUT_FACTURE.EMISE,
        numero_facture: numero,
        date: input.date,
        date_echeance: plan.echeance,
        ...input.totals,
        emise_a: toDatetime(new Date()),
        empreinte,
        pdf: `[[${finalDir}/${pdfName}|${pdfName}]]`,
      });
    });
    // 6 bis. avoir couvrant tout le reste de la facture d'origine : elle passe « annulée » (statut hors empreinte)
    if (plan.origin && input.nature === "avoir" && plan.origin.credited - input.totals.montant_ttc >= plan.origin.ttc - 0.005) {
      await app.fileManager.processFrontMatter(plan.origin.file, (f: Record<string, unknown>) => (f.statut = STATUT_FACTURE.ANNULEE));
      await plugin.log("info", "facturation", `facture ${plan.origin.numero} annulée par l'avoir ${numero}`);
    }
    // 7. dossier renommé « <numéro> <objet> »
    if (finalDir !== draftDir.path) await app.fileManager.renameFile(draftDir, finalDir);
    if (choice.kind === "file" && plugin.state.lastInvoiceTemplate !== choice.file.path) {
      plugin.state.lastInvoiceTemplate = choice.file.path;
      await plugin.saveSettings();
    }
    await plugin.log("info", "facturation", `facture ${numero} émise : ${finalDir} (TTC ${input.totals.montant_ttc}, PDF ${doc.via}, modèle ${choice.kind === "file" ? choice.file.basename : "sans modèle"}, texte ${model === BUILTIN_INVOICE_MODEL ? "intégré" : plugin.settings.invoiceModel}, ${billed} ligne(s) de temps, ${Date.now() - started} ms, ${facturx || "Factur-X PDF/A-3 intégrée"})${doc.warnings.length ? " ; " + doc.warnings.join(" ; ") : ""}`);
    new Notice(`Facture n° ${numero} émise (${frMoney(input.totals.montant_ttc)} TTC).${facturx ? `\n⚠ ${facturx}.` : "\nFactur-X intégrée au PDF."}${billed ? `\n${billed} ligne(s) de temps passé marquée(s) facturée(s).` : ""}`, 8000);
  } catch (e) {
    await plugin.log("error", "facturation", `émission de la facture ${numero} interrompue : ${file.path}`, e);
    new Notice(`Émission de la facture n° ${numero} interrompue : ${(e as Error).message}\nLe registre a pu garder le numéro : relancer « Émettre la facture » le reprend.`, 15000);
  } finally {
    notice.hide();
  }
}

// ---------------------------------------------------------------- « Facturer le temps non facturé »

/** Brouillon de facture avec le temps passé facturable non facturé du dossier ; les lignes reprises sont liées au brouillon. */
export async function invoiceUnbilledTime(plugin: EActesPlugin, caseFolder: string): Promise<void> {
  const { app } = plugin;
  const timeNote = await ensureTimeNote(plugin, caseFolder);
  const rows = timeRows(await app.vault.read(timeNote)).filter((r) => r.facturable && !r.facture.trim() && r.duree > 0);
  if (!rows.length) return void new Notice("Aucun temps passé facturable non facturé dans ce dossier.");
  const caseNote = app.vault.getAbstractFileByPath(normalizePath(`${plugin.settings.casesFolder}/${caseFolder}/_Dossier.md`));
  const cfm = ((caseNote instanceof TFile && app.metadataCache.getFileCache(caseNote)?.frontmatter) || {}) as Record<string, unknown>;
  const taux = typeof cfm.taux_horaire === "number" ? cfm.taux_horaire : null;
  const root = normalizePath(`${plugin.settings.casesFolder}/${caseFolder}/${FACTURATION_DIR}/${FACTURES_DIR}`);
  await ensureFolder(app, root);
  const objet = `Honoraires au temps passé du ${rows[0].date} au ${rows[rows.length - 1].date}`;
  const base = draftFolderName(objet);
  let dir = `${root}/${base}`;
  for (let i = 2; app.vault.getAbstractFileByPath(dir); i++) dir = `${root}/${base} (${i})`;
  await ensureFolder(app, dir);
  const body = invoiceBodyWithLines(timeInvoiceLines(rows, taux));
  const fm = renderFrontmatter("facture", {
    dossier: caseLink(caseFolder).replace(/^"|"$/g, ""),
    statut: STATUT_FACTURE.BROUILLON,
    nature: "facture",
    clients: caseClients(cfm).map(asLink),
    objet,
    taux_tva: 20,
    ...invoiceTotals(body, 20),
  });
  const note = await app.vault.create(`${dir}/${FACTURE_NOTE}`, `${fm}\n${body}`);
  const keys = new Set(rows.map((r) => `${r.date}|${r.avocat}|${r.duree}|${r.diligence}`));
  await app.vault.process(timeNote, (c) => setTimeFacture(c, (r) => r.facturable && !r.facture.trim() && r.duree > 0 && keys.has(`${r.date}|${r.avocat}|${r.duree}|${r.diligence}`), `[[${note.path.replace(/\.md$/, "")}|brouillon]]`).content);
  new Notice(`Brouillon créé avec ${rows.length} ligne(s) de temps passé${taux === null ? " — taux horaire du dossier absent : PU à compléter" : ""}.`, 8000);
  await app.workspace.getLeaf(false).openFile(note);
}

// ---------------------------------------------------------------- contrôle d'inaltérabilité (sync/index.ts)

/** Empreintes déjà vérifiées : chemin → (dates de modification de la note et du PDF, résultat). */
const verified = new Map<string, { key: string; ok: boolean }>();

/**
 * Anomalies de la facturation : facture émise modifiée (empreinte), émise sans numéro / empreinte / PDF, registre
 * (trous, doublons, ordre ; numéro sans facture émise), temps passé lié à une facture introuvable.
 */
export async function invoiceAnomalies(plugin: EActesPlugin): Promise<Anomaly[]> {
  const { app } = plugin;
  const out: Anomaly[] = [];
  const s = plugin.settings;
  const invoices = allInvoices(plugin).filter((x) => inFolder(x.file.path, s.casesFolder));
  const emitted = new Set<string>();
  for (const { file, fm } of invoices) {
    if (fm.statut !== STATUT_FACTURE.EMISE && fm.statut !== STATUT_FACTURE.ANNULEE) continue;
    if (str(fm.numero_facture)) emitted.add(str(fm.numero_facture));
    if (isImported(fm) && !str(fm.empreinte)) continue; // reprise REDACTES : émise hors du plugin
    const caseFolder = caseOfPath(file.path, s) ?? undefined;
    if (!str(fm.numero_facture)) out.push({ file, key: "numero_facture", caseFolder, message: "facture émise sans numéro : émission interrompue ? (le registre des factures fait foi)" });
    if (!str(fm.empreinte)) {
      out.push({ file, key: "empreinte", caseFolder, message: "facture émise sans empreinte : son inaltérabilité ne peut pas être contrôlée." });
      continue;
    }
    const pdf = app.metadataCache.getFirstLinkpathDest(linkPath(str(fm.pdf)), file.path);
    if (!pdf) {
      out.push({ file, key: "pdf", caseFolder, message: "PDF de la facture émise introuvable (propriété `pdf`) : le remettre en place depuis la corbeille ou une sauvegarde." });
      continue;
    }
    const key = `${file.stat.mtime}|${pdf.stat.mtime}|${pdf.stat.size}`;
    let ok = verified.get(file.path)?.key === key ? verified.get(file.path)!.ok : null;
    if (ok === null) {
      const content = await app.vault.read(file);
      const actual = `sha256:${await sha256Hex(fingerprintSource(fm, content, await sha256Hex(await app.vault.readBinary(pdf))))}`;
      ok = actual === str(fm.empreinte);
      verified.set(file.path, { key, ok });
    }
    if (!ok)
      out.push({ file, key: "empreinte", caseFolder, message: "Facture émise modifiée depuis son émission (empreinte différente) : revenir à la version émise (récupération de fichiers d'Obsidian) ou émettre un avoir. Seuls statut, relances et tags peuvent changer." });
  }
  const { file: registre, rows } = await readRegistre(plugin);
  if (registre) {
    for (const m of registreIssues(rows)) out.push({ file: registre, key: "registre", message: `registre des factures : ${m}` });
    for (const r of rows) if (/^\d{4}-\d{4,}$/.test(r.numero) && !emitted.has(r.numero)) out.push({ file: registre, key: "registre", message: `registre des factures : n° ${r.numero} sans facture émise dans les dossiers (émission interrompue : relancer « Émettre la facture » sur le brouillon ; ou dossier archivé).` });
  }
  for (const t of app.vault.getMarkdownFiles().filter((f) => f.name === TEMPS_NOTE && inFolder(f.path, s.casesFolder))) {
    const c = caseOfPath(t.path, s) ?? undefined;
    const dead = timeRows(await app.vault.cachedRead(t)).filter((r) => linkPath(r.facture) && !app.metadataCache.getFirstLinkpathDest(linkPath(r.facture), t.path));
    if (dead.length) out.push({ file: t, key: "facture", caseFolder: c, message: `${dead.length} ligne(s) de temps passé liée(s) à une facture introuvable (brouillon supprimé ?) : vider leur colonne Facture pour les refacturer.` });
  }
  return out;
}

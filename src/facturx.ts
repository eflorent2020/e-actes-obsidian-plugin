import { invoiceTexts } from "./facturation-modele";
import { Notice, TFile } from "obsidian";
import type EActesPlugin from "./main";
import { parseAmount, round2, tableRows } from "./facturation";
import { cabinetOf, clientInfo, invoiceNoteOf, linkPath, type Cabinet, type ClientInfo } from "./facturation-emission";
import { STATUT_FACTURE } from "./vocabulaire";

/**
 * Facturation, étape 5 (TODO) : facture électronique au format CII (UN/CEFACT Cross Industry Invoice D16B), profil
 * EN 16931 — un des trois formats de base de la réforme (UBL, CII, Factur-X). « Générer la facture électronique
 * (XML) » sur une facture émise écrit `<facture>.xml` à côté de son PDF (le PDF émis et l'empreinte ne changent pas).
 * NON VALIDÉ par un validateur officiel (schematron EN 16931) : à faire valider par la plateforme agréée choisie, qui
 * transmettra (e-invoicing entre professionnels ; e-reporting pour les clients particuliers). Factur-X (XML inclus dans
 * un PDF/A-3) et la transmission : quand la plateforme sera choisie.
 *
 * Règles appliquées : prix net jamais négatif (BR-27 : une ligne en moins a une quantité négative) ; avoir (381) en
 * montants positifs ; TVA catégorie S au taux de la facture, E (exonérée) pour le taux 0 (motif : mention TVA 0 % des
 * réglages) et pour les débours (motif : « Débours », À VÉRIFIER par le comptable : art. 267 II 2° CGI) ; unités HUR
 * (heure) ou C62 (unité) ; virement SEPA (58) si un IBAN est réglé.
 */

export interface CiiParty {
  name: string;
  /** SIREN (9 chiffres) ; vide pour un particulier. */
  siren: string;
  tva: string;
  address: string[];
}

export interface CiiLine {
  name: string;
  qty: number;
  unit: string;
  price: number;
  total: number;
  debours: boolean;
}

export interface CiiData {
  numero: string;
  nature: string;
  date: string;
  echeance: string;
  seller: CiiParty;
  buyer: CiiParty;
  lines: CiiLine[];
  tauxTva: number;
  totals: { ht: number; tva: number; debours: number; ttc: number };
  iban: string;
  bic: string;
  /** Avoir : n° de la facture d'origine. */
  origin: string;
  notes: string[];
  exemptionZero: string;
}

// ---------------------------------------------------------------- fonctions pures (testées)

const x = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const amt = (n: number): string => round2(n).toFixed(2);
const qty = (n: number): string => String(Math.round(n * 10000) / 10000);
const d102 = (iso: string): string => iso.replace(/-/g, "").slice(0, 8);
const TYPE: Record<string, string> = { facture: "380", avoir: "381", provision: "386" };

/** Code postal, ville et première ligne d'une adresse sur plusieurs lignes (« 1 rue A », « 69001 Lyon »). */
export function splitAddress(lines: string[]): { line1: string; postcode: string; city: string } {
  const clean = lines.map((l) => l.trim()).filter(Boolean);
  const i = clean.findIndex((l) => /^\d{5}\s+\S/.test(l));
  const pc = i >= 0 ? /^(\d{5})\s+(.*)$/.exec(clean[i]) : null;
  return { line1: clean.filter((_, k) => k !== i).join(", "), postcode: pc?.[1] ?? "", city: pc?.[2] ?? "" };
}

/** Lignes d'une facture (tableaux « ## Lignes » et « ## Débours » de la note). */
export function ciiLines(body: string): CiiLine[] {
  const out: CiiLine[] = [];
  for (const [name = "", q = "", unit = "", pu = "", total = ""] of tableRows(body, "Lignes")) {
    if (!name.trim() && !total.trim() && !pu.trim()) continue;
    const qn = parseAmount(q) ?? 1;
    const p = parseAmount(pu);
    const t = p !== null ? round2(qn * p) : (parseAmount(total) ?? 0);
    out.push({ name: name.trim() || "Honoraires", qty: qn, unit: /^h(eures?)?$/i.test(unit.trim()) ? "HUR" : "C62", price: p ?? (qn ? round2(t / qn) : t), total: t, debours: false });
  }
  for (const [name = "", m = ""] of tableRows(body, "Débours")) {
    const t = parseAmount(m);
    if (t === null) continue;
    out.push({ name: name.trim() || "Débours", qty: 1, unit: "C62", price: t, total: t, debours: true });
  }
  return out;
}

/** Données manquantes pour un XML exploitable. */
export function ciiIssues(d: CiiData): string[] {
  const out: string[] = [];
  if (!/^\d{9}$/.test(d.seller.siren)) out.push("SIREN du cabinet : propriété siret de la fiche de l'avocat par défaut (14 chiffres) à renseigner.");
  if (!d.seller.tva && d.tauxTva > 0) out.push("n° de TVA du cabinet à renseigner.");
  const sa = splitAddress(d.seller.address);
  if (!sa.postcode || !sa.city) out.push("code postal et ville du cabinet à renseigner (fiche de l'avocat par défaut).");
  if (!d.buyer.name) out.push("client sans nom.");
  if (d.buyer.siren && !/^\d{9}$/.test(d.buyer.siren)) out.push(`SIREN du client « ${d.buyer.siren} » : 9 chiffres attendus (fiche du client).`);
  if (d.buyer.tva && !/^[A-Z]{2}[0-9A-Z]{2,13}$/.test(d.buyer.tva)) out.push(`n° de TVA du client « ${d.buyer.tva} » invalide (ex. FR12345678901).`);
  const ba = splitAddress(d.buyer.address);
  if (!ba.postcode) out.push("adresse du client : code postal manquant.");
  if (!d.lines.length) out.push("aucune ligne.");
  return out;
}

function party(tag: string, p: CiiParty): string {
  const a = splitAddress(p.address);
  return [
    `<ram:${tag}>`,
    `<ram:Name>${x(p.name)}</ram:Name>`,
    p.siren ? `<ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">${x(p.siren)}</ram:ID></ram:SpecifiedLegalOrganization>` : "",
    `<ram:PostalTradeAddress>${a.postcode ? `<ram:PostcodeCode>${x(a.postcode)}</ram:PostcodeCode>` : ""}${a.line1 ? `<ram:LineOne>${x(a.line1)}</ram:LineOne>` : ""}${a.city ? `<ram:CityName>${x(a.city)}</ram:CityName>` : ""}<ram:CountryID>FR</ram:CountryID></ram:PostalTradeAddress>`,
    p.tva ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${x(p.tva)}</ram:ID></ram:SpecifiedTaxRegistration>` : "",
    `</ram:${tag}>`,
  ].join("");
}

/** XML CII (EN 16931) d'une facture. */
export function ciiXml(d: CiiData): string {
  const credit = d.nature === "avoir";
  const sign = credit ? -1 : 1; // avoir : montants positifs
  const lines = d.lines.map((l) => {
    const total = round2(l.total * sign);
    const price = Math.abs(l.price);
    // BR-27 : prix net positif ; une ligne en moins a une quantité négative
    const q = total < 0 ? -Math.abs(l.qty || 1) : Math.abs(l.qty || 1);
    return { ...l, total, price: price || Math.abs(total), qty: q };
  });
  const cat = (l: { debours: boolean }) => (l.debours || d.tauxTva === 0 ? "E" : "S");
  const rate = (l: { debours: boolean }) => (l.debours ? 0 : d.tauxTva);
  // ventilation de la TVA par catégorie et taux
  const groups = new Map<string, { cat: string; rate: number; basis: number; reason: string }>();
  for (const l of lines) {
    const k = `${cat(l)}|${rate(l)}|${l.debours}`;
    const g = groups.get(k) ?? { cat: cat(l), rate: rate(l), basis: 0, reason: l.debours ? "Débours" : cat(l) === "E" ? d.exemptionZero || "Exonération de TVA" : "" };
    g.basis = round2(g.basis + l.total);
    groups.set(k, g);
  }
  const taxes = [...groups.values()].map((g) => ({ ...g, tax: round2((g.basis * g.rate) / 100) }));
  const lineTotal = round2(lines.reduce((t, l) => t + l.total, 0));
  const taxTotal = round2(taxes.reduce((t, g) => t + g.tax, 0));
  const grand = round2(lineTotal + taxTotal);
  const out = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100">`,
    `<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>`,
    `<rsm:ExchangedDocument><ram:ID>${x(d.numero)}</ram:ID><ram:TypeCode>${TYPE[d.nature] ?? "380"}</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">${d102(d.date)}</udt:DateTimeString></ram:IssueDateTime>${d.notes
      .filter(Boolean)
      .map((n) => `<ram:IncludedNote><ram:Content>${x(n)}</ram:Content></ram:IncludedNote>`)
      .join("")}</rsm:ExchangedDocument>`,
    `<rsm:SupplyChainTradeTransaction>`,
    ...lines.map(
      (l, i) =>
        `<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument><ram:SpecifiedTradeProduct><ram:Name>${x(l.name)}</ram:Name></ram:SpecifiedTradeProduct><ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${amt(l.price)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement><ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${l.unit}">${qty(l.qty)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery><ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${cat(l)}</ram:CategoryCode><ram:RateApplicablePercent>${rate(l)}</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${amt(l.total)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`
    ),
    `<ram:ApplicableHeaderTradeAgreement>${party("SellerTradeParty", d.seller)}${party("BuyerTradeParty", d.buyer)}</ram:ApplicableHeaderTradeAgreement>`,
    `<ram:ApplicableHeaderTradeDelivery/>`,
    `<ram:ApplicableHeaderTradeSettlement>`,
    `<ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>`,
    d.iban ? `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${x(d.iban.replace(/\s+/g, ""))}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>${d.bic ? `<ram:PayeeSpecifiedCreditorFinancialInstitution><ram:BICID>${x(d.bic)}</ram:BICID></ram:PayeeSpecifiedCreditorFinancialInstitution>` : ""}</ram:SpecifiedTradeSettlementPaymentMeans>` : "",
    ...taxes.map(
      (g) =>
        `<ram:ApplicableTradeTax><ram:CalculatedAmount>${amt(g.tax)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode>${g.reason ? `<ram:ExemptionReason>${x(g.reason)}</ram:ExemptionReason>` : ""}<ram:BasisAmount>${amt(g.basis)}</ram:BasisAmount><ram:CategoryCode>${g.cat}</ram:CategoryCode><ram:RateApplicablePercent>${g.rate}</ram:RateApplicablePercent></ram:ApplicableTradeTax>`
    ),
    d.echeance ? `<ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">${d102(d.echeance)}</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>` : "",
    `<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${amt(lineTotal)}</ram:LineTotalAmount><ram:TaxBasisTotalAmount>${amt(lineTotal)}</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">${amt(taxTotal)}</ram:TaxTotalAmount><ram:GrandTotalAmount>${amt(grand)}</ram:GrandTotalAmount><ram:DuePayableAmount>${amt(grand)}</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>`,
    d.origin ? `<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${x(d.origin)}</ram:IssuerAssignedID></ram:InvoiceReferencedDocument>` : "",
    `</ram:ApplicableHeaderTradeSettlement>`,
    `</rsm:SupplyChainTradeTransaction>`,
    `</rsm:CrossIndustryInvoice>`,
  ];
  return out.filter(Boolean).join("\n") + "\n";
}

// ---------------------------------------------------------------- Factur-X : XML dans le PDF (PDF/A-3)

export const FACTURX_FILE = "factur-x.xml";
const FX_NS = "urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#";

/** Données de la facture électronique depuis l'identité du cabinet (fiche de l'avocat par défaut) et la fiche du premier client. */
export function ciiDataOf(
  inv: { numero: string; nature: string; date: string; echeance: string; body: string; tauxTva: number; totals: { ht: number; tva: number; debours: number; ttc: number }; origin: string; client: ClientInfo | undefined },
  cab: Cabinet,
  mentions: { factures: string; tvaZero: string }
): CiiData {
  const c = inv.client;
  return {
    numero: inv.numero,
    nature: inv.nature,
    date: inv.date,
    echeance: inv.echeance,
    seller: { name: cab.raisonSociale, siren: cab.siret.replace(/\s+/g, "").slice(0, 9), tva: cab.tva.replace(/\s+/g, ""), address: [...cab.adresse.split(/\r?\n/), [cab.codePostal, cab.ville].filter(Boolean).join(" ")] },
    buyer: { name: c?.name ?? "", siren: c?.siren ?? "", tva: c?.tva ?? "", address: c?.address ?? [] },
    lines: ciiLines(inv.body),
    tauxTva: inv.tauxTva,
    totals: inv.totals,
    iban: cab.iban,
    bic: cab.bic,
    origin: inv.origin,
    notes: [mentions.factures, inv.tauxTva === 0 ? mentions.tvaZero : ""],
    exemptionZero: mentions.tvaZero,
  };
}

/** Date XMP (UTC, à la seconde : identique à la date du dictionnaire Info écrite par pdf-lib). */
const xmpDate = (d: Date): string => d.toISOString().replace(/\.\d{3}Z$/, "Z");

/** Métadonnées XMP d'une Factur-X : PDF/A-3B, schéma d'extension fx (Factur-X 1.0, profil EN 16931). */
export function facturxXmp(m: { title: string; author: string; producer: string; created: Date; modified: Date }): string {
  const prop = (name: string, desc: string) =>
    `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${name}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${desc}</pdfaProperty:description></rdf:li>`;
  return [
    `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>`,
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`,
    `<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>`,
    `<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:format>application/pdf</dc:format><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${x(m.title)}</rdf:li></rdf:Alt></dc:title>${m.author ? `<dc:creator><rdf:Seq><rdf:li>${x(m.author)}</rdf:li></rdf:Seq></dc:creator>` : ""}</rdf:Description>`,
    `<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>${x(m.producer)}</pdf:Producer></rdf:Description>`,
    `<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>${x(m.producer)}</xmp:CreatorTool><xmp:CreateDate>${xmpDate(m.created)}</xmp:CreateDate><xmp:ModifyDate>${xmpDate(m.modified)}</xmp:ModifyDate></rdf:Description>`,
    `<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"><pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>${FX_NS}</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq>${prop("DocumentFileName", "name of the embedded XML invoice file")}${prop("DocumentType", "INVOICE")}${prop("Version", "The actual version of the Factur-X XML schema")}${prop("ConformanceLevel", "The conformance level of the embedded Factur-X data")}</rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>`,
    `<rdf:Description rdf:about="" xmlns:fx="${FX_NS}"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>${FACTURX_FILE}</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description>`,
    `</rdf:RDF></x:xmpmeta>`,
    `<?xpacket end="w"?>`,
  ].join("\n");
}

/** Le PDF contient-il déjà un factur-x.xml ? */
export const hasFacturX = (pdf: Uint8Array): boolean => new TextDecoder("latin1").decode(pdf).includes(`(${FACTURX_FILE})`);

/**
 * Factur-X : le XML CII est joint au PDF (`factur-x.xml`, relation « Alternative » : le XML a la même valeur que le
 * PDF, profil EN 16931), déclaré dans /AF du catalogue, et les métadonnées XMP sont remplacées (PDF/A-3B + schéma fx),
 * en accord avec le dictionnaire Info. Le PDF d'entrée doit être PDF/A (Word -PdfA, LibreOffice PDF/A-3) pour que le
 * résultat soit conforme.
 */
export async function embedFacturX(pdf: Uint8Array, xml: string, meta: { title: string; author: string; producer: string; now?: Date }): Promise<Uint8Array> {
  // pdf-lib chargé à la première facture seulement (son initialisation coûte au démarrage d'Obsidian)
  const { AFRelationship, PDFDocument, PDFName, PDFRef } = await import("pdf-lib");
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const now = meta.now ?? new Date();
  now.setMilliseconds(0);
  const created = doc.getCreationDate() ?? now;
  created.setMilliseconds(0);
  await doc.attach(new TextEncoder().encode(xml), FACTURX_FILE, {
    mimeType: "text/xml",
    description: "Factur-X (CII EN 16931)",
    creationDate: now,
    modificationDate: now,
    afRelationship: AFRelationship.Alternative,
  });
  doc.setTitle(meta.title);
  if (meta.author) doc.setAuthor(meta.author);
  doc.setProducer(meta.producer);
  doc.setCreator(meta.producer);
  doc.setCreationDate(created);
  doc.setModificationDate(now);
  const xmp = new TextEncoder().encode(facturxXmp({ title: meta.title, author: meta.author, producer: meta.producer, created, modified: now }));
  const old = doc.catalog.get(PDFName.of("Metadata"));
  if (old instanceof PDFRef) doc.context.delete(old); // XMP d'origine (Word : PDF/A-3A) remplacé, pas laissé orphelin
  const stream = doc.context.stream(xmp, { Type: "Metadata", Subtype: "XML", Length: xmp.length });
  doc.catalog.set(PDFName.of("Metadata"), doc.context.register(stream));
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}

// ---------------------------------------------------------------- coffre

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: unknown): number => (typeof v === "number" ? v : (parseAmount(str(v)) ?? 0));
export const FACTURX_PRODUCER = "e-actes.app (Factur-X 1.0, EN 16931)";

/** Facture ou avoir émis (ou annulé), sinon null. */
export function einvoiceTargetOf(plugin: EActesPlugin, path: string): TFile | null {
  const f = invoiceNoteOf(plugin, path);
  const st = f ? plugin.app.metadataCache.getFileCache(f)?.frontmatter?.statut : null;
  return f && (st === STATUT_FACTURE.EMISE || st === STATUT_FACTURE.ANNULEE) ? f : null;
}

/**
 * « Générer la Factur-X » pour une facture DÉJÀ émise (avant l'intégration à l'émission, ou reprise REDACTES) : le PDF
 * émis n'est pas modifié (son empreinte le fige) ; une copie « <nom> Factur-X.pdf » est écrite à côté (jamais écrasée).
 * Une facture émise par le plugin depuis l'intégration est déjà une Factur-X : rien à faire.
 */
export async function generateCii(plugin: EActesPlugin, invoice: TFile): Promise<void> {
  const { app } = plugin;
  const s = plugin.settings;
  const fm = (app.metadataCache.getFileCache(invoice)?.frontmatter ?? {}) as Record<string, unknown>;
  if (fm.statut !== STATUT_FACTURE.EMISE && fm.statut !== STATUT_FACTURE.ANNULEE) return void new Notice("Seule une facture émise a une Factur-X.");
  const pdfLink = str(fm.pdf);
  const pdfFile = pdfLink ? app.metadataCache.getFirstLinkpathDest(linkPath(pdfLink), invoice.path) : null;
  if (!pdfFile) return void new Notice("Facture sans PDF émis (propriété `pdf`) : Factur-X impossible.");
  const pdf = new Uint8Array(await app.vault.readBinary(pdfFile));
  if (hasFacturX(pdf)) return void new Notice(`« ${pdfFile.name} » est déjà une Factur-X (XML intégré à l'émission).`, 6000);
  const avoirDe = str(fm.avoir_de);
  const origin = avoirDe ? (/\|([^\]]+)\]\]/.exec(avoirDe)?.[1] ?? avoirDe.replace(/^\[\[|\]\]$/g, "")) : "";
  const first = ([] as unknown[]).concat(fm.clients ?? []).map(str).filter(Boolean)[0];
  const data = ciiDataOf(
    {
      numero: str(fm.numero_facture),
      nature: str(fm.nature) || "facture",
      date: str(fm.date).slice(0, 10),
      echeance: str(fm.date_echeance).slice(0, 10),
      body: await app.vault.read(invoice),
      tauxTva: typeof fm.taux_tva === "number" ? fm.taux_tva : 20,
      totals: { ht: num(fm.montant_ht), tva: num(fm.montant_tva), debours: num(fm.montant_debours), ttc: num(fm.montant_ttc) },
      origin,
      client: first ? clientInfo(plugin, first, invoice.path) : undefined,
    },
    cabinetOf(plugin),
    { factures: invoiceTexts(app, s.invoiceModel).mentions, tvaZero: s.mentionTvaZero }
  );
  const issues = ciiIssues(data);
  if (issues.length) return void new Notice(`Factur-X impossible :\n- ${issues.join("\n- ")}`, 12000);
  const title = `${data.nature === "avoir" ? "Avoir" : "Facture"} n° ${data.numero}`;
  const out = await embedFacturX(pdf, ciiXml(data), { title, author: data.seller.name, producer: FACTURX_PRODUCER });
  const dir = pdfFile.parent?.path ?? "";
  let path = `${dir}/${pdfFile.basename} Factur-X.pdf`;
  for (let i = 2; app.vault.getAbstractFileByPath(path); i++) path = `${dir}/${pdfFile.basename} Factur-X (${i}).pdf`;
  await app.vault.createBinary(path, out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer);
  await plugin.log("info", "facturation", `Factur-X (copie d'une facture déjà émise, PDF d'origine non PDF/A) : ${path}`);
  new Notice(`Factur-X écrite : ${path.split("/").pop()}.\nLe PDF émis d'origine n'étant pas PDF/A, la copie n'est pas conforme PDF/A-3 : à utiliser seulement si la plateforme l'accepte.`, 10000);
}

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { csvCell, journalRows, receiptRows, toCsv, type JournalInvoice, type Receipt } from "../src/facturation-export";
import { ciiIssues, ciiLines, ciiXml, splitAddress, type CiiData } from "../src/facturx";
import { INVOICE_BODY } from "../src/facturation";

const F1 = { numero: "2026-0440", ht: 1000, tva: 200, debours: 35, ttc: 1235 };
const F2 = { numero: "2026-0441", ht: 500, tva: 100, debours: 0, ttc: 600 };

test("CSV : virgule décimale, guillemets, BOM et CRLF", () => {
  assert.equal(csvCell(1234.5), "1234,50");
  assert.equal(csvCell('a;b "c"'), '"a;b ""c"""');
  assert.equal(csvCell(null), "");
  assert.equal(toCsv([["a", 1]]), "\ufeffa;1,00\r\n");
});

test("livre des recettes : encaissements de la période, ventilés au prorata", () => {
  const receipts: Receipt[] = [
    { date: "2026-03-10", dossier: "2026-014", payeur: "Dupont", mode: "virement", reference: "", montant: 1235, imputations: [{ invoice: F1, label: "2026-0440", amount: 1235 }] },
    { date: "2026-02-01", dossier: "2026-014", payeur: "Dupont", mode: "chèque", reference: "123", montant: 400, imputations: [{ invoice: F2, label: "2026-0441", amount: 300 }] },
    { date: "2025-12-31", dossier: "2025-001", payeur: "X", mode: "espèces", reference: "", montant: 50, imputations: [] },
  ];
  const rows = receiptRows(receipts, "2026-01-01", "2026-12-31");
  assert.equal(rows.length, 4, "en-tête + 2 encaissements + total");
  assert.deepEqual(rows[1].slice(0, 2), ["2026-02-01", "2026-014"], "ordre des dates");
  assert.deepEqual(rows[1].slice(6), [400, 250, 50, 0, 100], "moitié de F2 : 250 HT + 50 TVA, 100 non ventilés");
  assert.deepEqual(rows[2].slice(6), [1235, 1000, 200, 35, 0]);
  assert.deepEqual(rows[3].slice(6), [1635, 1250, 250, 35, 100]);
});

test("journal des factures : période, ordre des numéros, totaux nets des avoirs", () => {
  const base: Omit<JournalInvoice, keyof typeof F1 | "date"> = { nature: "facture", statut: "émise", dossier: "2026-014", clients: "Dupont", tauxTva: 20, avoirDe: "", echeance: "", regle: null, resteDu: null, etat: "" };
  const inv: JournalInvoice[] = [
    { ...base, ...F2, date: "2026-02-01" },
    { ...base, ...F1, date: "2026-01-15", statut: "annulée" },
    { ...base, numero: "2026-0442", ht: -1000, tva: -200, debours: -35, ttc: -1235, date: "2026-03-01", nature: "avoir", avoirDe: "2026-0440" },
    { ...base, ...F1, numero: "2025-0400", date: "2025-12-01" },
  ];
  const rows = journalRows(inv, "2026-01-01", "2026-12-31");
  assert.deepEqual(rows.slice(1, -1).map((r) => r[0]), ["2026-0440", "2026-0441", "2026-0442"]);
  assert.deepEqual(rows.at(-1)!.slice(7, 11), [500, 100, 0, 600]);
});

const cabinet = { name: "Cabinet X", siren: "123456789", tva: "FR12123456789", address: ["1 rue A", "69001 Lyon"] };
const data = (extra: Partial<CiiData> = {}): CiiData => ({
  numero: "2026-0440",
  nature: "facture",
  date: "2026-12-17",
  echeance: "2027-01-16",
  seller: cabinet,
  buyer: { name: "Jean Dupont", siren: "", tva: "", address: ["2 rue B", "69002 Lyon"] },
  lines: ciiLines(INVOICE_BODY.replace("| --- | --- | --- | --- | --- |\n", "| --- | --- | --- | --- | --- |\n| Rendez-vous | 2 | h | 250 |  |\n| Provision n° 2026-0400, à déduire | 1 | forfait | -100 | -100 |\n").replace(/(## Débours[\s\S]*?\| --- \| --- \|\n)/, "$1| Timbre | 35 |\n")),
  tauxTva: 20,
  totals: { ht: 400, tva: 80, debours: 35, ttc: 515 },
  iban: "FR76 3000 1007 9412 3456 7890 185",
  bic: "BDFEFRPP",
  origin: "",
  notes: ["Pénalités de retard…"],
  exemptionZero: "TVA non applicable, art. 293 B du CGI.",
  ...extra,
});

test("adresse : code postal et ville", () => {
  assert.deepEqual(splitAddress(["1 rue A", "Bât. C", "69001 Lyon 1er"]), { line1: "1 rue A, Bât. C", postcode: "69001", city: "Lyon 1er" });
  assert.deepEqual(splitAddress(["1 rue A"]).postcode, "");
});

test("lignes CII : heures, forfait, débours", () => {
  const l = data().lines;
  assert.deepEqual(l.map((x) => [x.unit, x.qty, x.price, x.total, x.debours]), [["HUR", 2, 250, 500, false], ["C62", 1, -100, -100, false], ["C62", 1, 35, 35, true]]);
});

test("XML CII EN 16931 : en-tête, lignes, TVA ventilée, totaux", () => {
  const xml = ciiXml(data());
  assert.ok(xml.includes("<ram:ID>urn:cen.eu:en16931:2017</ram:ID>"));
  assert.ok(xml.includes("<ram:TypeCode>380</ram:TypeCode>"));
  assert.ok(xml.includes('<udt:DateTimeString format="102">20261217</udt:DateTimeString>'));
  // BR-27 : prix net positif, la ligne en moins a une quantité négative
  assert.ok(xml.includes('<ram:ChargeAmount>100.00</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement><ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">-1</ram:BilledQuantity>'));
  assert.ok(!/<ram:ChargeAmount>-/.test(xml));
  assert.ok(xml.includes("<ram:CalculatedAmount>80.00</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>400.00</ram:BasisAmount><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>20</ram:RateApplicablePercent>"));
  assert.ok(xml.includes("<ram:ExemptionReason>Débours</ram:ExemptionReason><ram:BasisAmount>35.00</ram:BasisAmount><ram:CategoryCode>E</ram:CategoryCode>"));
  assert.ok(xml.includes("<ram:LineTotalAmount>435.00</ram:LineTotalAmount><ram:TaxBasisTotalAmount>435.00</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID=\"EUR\">80.00</ram:TaxTotalAmount><ram:GrandTotalAmount>515.00</ram:GrandTotalAmount>"));
  assert.ok(xml.includes("<ram:IBANID>FR7630001007941234567890185</ram:IBANID>"));
  assert.ok(xml.includes('<ram:ID schemeID="0002">123456789</ram:ID>'));
  assert.ok(xml.includes("<ram:PostcodeCode>69002</ram:PostcodeCode><ram:LineOne>2 rue B</ram:LineOne><ram:CityName>Lyon</ram:CityName>"));
  assert.deepEqual(ciiIssues(data()), []);
});

test("XML CII d'un avoir : 381, montants positifs, facture d'origine", () => {
  const lines = [{ name: "Annulation", qty: 1, unit: "C62", price: -500, total: -500, debours: false }];
  const xml = ciiXml(data({ nature: "avoir", origin: "2026-0440", lines, totals: { ht: -500, tva: -100, debours: 0, ttc: -600 } }));
  assert.ok(xml.includes("<ram:TypeCode>381</ram:TypeCode>"));
  assert.ok(xml.includes("<ram:GrandTotalAmount>600.00</ram:GrandTotalAmount>"));
  assert.ok(xml.includes('<ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity>'));
  assert.ok(xml.includes("<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>2026-0440</ram:IssuerAssignedID>"));
});

test("XML CII : données manquantes signalées", () => {
  const issues = ciiIssues(data({ seller: { name: "X", siren: "", tva: "", address: ["1 rue A"] }, buyer: { name: "Y", siren: "", tva: "", address: [] } }));
  assert.equal(issues.length, 4);
  assert.ok(ciiXml(data({ buyer: { name: "A & B <x>", siren: "", tva: "", address: [] } })).includes("A &amp; B &lt;x&gt;"));
});

import { PDFDocument, PDFName, PDFArray, PDFDict, PDFHexString, PDFRawStream } from "pdf-lib";
import { FACTURX_FILE, ciiDataOf, embedFacturX, facturxXmp, hasFacturX } from "../src/facturx";

test("données Factur-X : cabinet (code postal, ville, SIREN du SIRET) et client professionnel", () => {
  const d = ciiDataOf(
    { numero: "2026-0440", nature: "facture", date: "2026-12-18", echeance: "", body: INVOICE_BODY, tauxTva: 20, totals: { ht: 0, tva: 0, debours: 0, ttc: 0 }, origin: "", client: { link: "SCI X", found: true, name: "SCI X", address: ["3 rue C", "69003 Lyon"], siren: "552100554", tva: "FR40552100554" } },
    { raisonSociale: "Cabinet X", adresse: "1 rue A", codePostal: "69001", ville: "Lyon", siret: "123 456 789 00011", tva: "FR12123456789", barreau: "Lyon", iban: "", bic: "" },
    { factures: "Pénalités", tvaZero: "TVA non applicable" }
  );
  assert.deepEqual(d.seller.address, ["1 rue A", "69001 Lyon"]);
  assert.equal(d.seller.siren, "123456789");
  const xml = ciiXml({ ...d, lines: [{ name: "Honoraires", qty: 1, unit: "C62", price: 100, total: 100, debours: false }] });
  assert.ok(xml.includes('<ram:BuyerTradeParty><ram:Name>SCI X</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">552100554</ram:ID>'));
  assert.ok(xml.includes('<ram:ID schemeID="VA">FR40552100554</ram:ID></ram:SpecifiedTaxRegistration></ram:BuyerTradeParty>'));
  assert.ok(ciiIssues({ ...d, buyer: { ...d.buyer, siren: "12345" } }).some((i) => /SIREN du client/.test(i)));
  assert.ok(ciiIssues({ ...d, buyer: { ...d.buyer, tva: "12" } }).some((i) => /TVA du client/.test(i)));
});

test("XMP Factur-X : PDF/A-3B, profil EN 16931, dates UTC à la seconde", () => {
  const x = facturxXmp({ title: "Facture n° 1 & co", author: "Cabinet X", producer: "p", created: new Date("2026-12-18T09:00:00Z"), modified: new Date("2026-12-18T10:00:00.123Z") });
  assert.ok(x.includes("<pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>"));
  assert.ok(x.includes("<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>"));
  assert.ok(x.includes("<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>"));
  assert.ok(x.includes("<xmp:ModifyDate>2026-12-18T10:00:00Z</xmp:ModifyDate>"));
  assert.ok(x.includes("Facture n° 1 &amp; co"));
});

test("Factur-X : XML joint (Alternative, /AF), XMP remplacé, PDF relisible", async () => {
  const src = await PDFDocument.create();
  src.addPage();
  const pdf = await src.save();
  assert.equal(hasFacturX(pdf), false);
  const xml = ciiXml(data());
  const out = await embedFacturX(pdf, xml, { title: "Facture n° 2026-0440", author: "Cabinet X", producer: "test", now: new Date("2026-12-18T10:00:00Z") });
  assert.equal(hasFacturX(out), true);
  const doc = await PDFDocument.load(out, { updateMetadata: false });
  assert.equal(doc.getPageCount(), 1);
  assert.equal(doc.getTitle(), "Facture n° 2026-0440");
  const af = doc.catalog.lookup(PDFName.of("AF"), PDFArray);
  assert.equal(af.size(), 1);
  const spec = af.lookup(0, PDFDict);
  assert.equal(spec.get(PDFName.of("AFRelationship"))?.toString(), "/Alternative");
  const names = doc.catalog.lookup(PDFName.of("Names"), PDFDict).lookup(PDFName.of("EmbeddedFiles"), PDFDict);
  const key = names.lookup(PDFName.of("Names"), PDFArray).lookup(0) as PDFHexString;
  assert.equal(key.decodeText(), "factur-x.xml");
  const ef = spec.lookup(PDFName.of("EF"), PDFDict).lookup(PDFName.of("F")) as PDFRawStream;
  assert.equal(ef.dict.get(PDFName.of("Subtype"))?.toString(), "/text#2Fxml");
  const meta = doc.catalog.lookup(PDFName.of("Metadata")) as PDFRawStream;
  const xmp = new TextDecoder().decode(meta.getContents());
  assert.ok(xmp.includes(`<fx:DocumentFileName>${FACTURX_FILE}</fx:DocumentFileName>`));
  assert.ok(xmp.includes("<xmp:ModifyDate>2026-12-18T10:00:00Z</xmp:ModifyDate>"));
});

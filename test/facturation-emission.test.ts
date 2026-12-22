import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  REGISTRE_BODY,
  appendRegistre,
  emissionIssues,
  fingerprintSource,
  frDate,
  frMoney,
  invoiceBodyWithLines,
  invoiceDocument,
  linkPath,
  nextInvoiceNumber,
  registreIssues,
  registreLine,
  registreRows,
  setTimeFacture,
  sha256Hex,
  timeInvoiceLines,
  type Cabinet,
  type EmissionInput,
  type RegistreRow,
} from "../src/facturation-emission";
import { INVOICE_BODY, TEMPS_BODY, invoiceTotals, tableRows, timeRows, unbilledHours } from "../src/facturation";

const row = (numero: string, date: string, extra: Partial<RegistreRow> = {}): RegistreRow => ({
  numero,
  date,
  nature: "facture",
  dossier: "2026-014",
  clients: "Jean Dupont",
  ht: 100,
  tva: 20,
  debours: 0,
  ttc: 120,
  empreinte: "sha256:ab",
  facture: "[[10 Dossiers/x/_Facture|" + numero + "]]",
  ...extra,
});

test("registre : ajout d'une ligne, relecture (lien de la facture échappé dans le tableau)", () => {
  let c = appendRegistre(REGISTRE_BODY, registreLine(row("2026-0440", "2026-12-17")));
  c = appendRegistre(c, registreLine(row("2026-0441", "2026-12-18", { ttc: 1234.5 })));
  const rows = registreRows(c);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].numero, "2026-0441");
  assert.equal(rows[1].ttc, 1234.5);
  assert.equal(rows[0].facture, "[[10 Dossiers/x/_Facture|2026-0440]]");
  assert.ok(c.includes("_Facture\\|2026-0440]]"), "barre du lien échappée dans le tableau");
  assert.ok(c.startsWith("# Registre des factures"), "en-tête conservé");
  // registre CRLF : fins de ligne gardées
  const crlf = appendRegistre(REGISTRE_BODY.replace(/\n/g, "\r\n"), registreLine(row("2026-0001", "2026-01-02")));
  assert.ok(!/[^\r]\n/.test(crlf));
  assert.equal(registreRows(crlf).length, 1);
});

test("numérotation : suivant de l'année, remise à 1, numéros d'autres années et mal formés ignorés", () => {
  assert.equal(nextInvoiceNumber("2026", ["2026-0439", "2026-0012", "2025-0900", "", "brouillon"]), "2026-0440");
  assert.equal(nextInvoiceNumber("2027", ["2026-0439"]), "2027-0001");
  assert.equal(nextInvoiceNumber("2026", ["2026-9999"]), "2026-10000");
  assert.equal(nextInvoiceNumber("2026", [" 2026-0005 "]), "2026-0006");
});

test("registre : trous, doublons, ordre chronologique", () => {
  assert.deepEqual(registreIssues([row("2026-0440", "2026-12-17"), row("2026-0441", "2026-12-17"), row("2027-0001", "2027-01-02")]), []);
  const issues = registreIssues([row("2026-0440", "2026-12-17"), row("2026-0443", "2026-12-16"), row("2026-0443", "2026-12-18"), row("x", "2026-12-18")]);
  assert.ok(issues.some((i) => /2026-0441 à 2026-0442 manquants/.test(i)), issues.join("\n"));
  assert.ok(issues.some((i) => /2026-0443 en double/.test(i)));
  assert.ok(issues.some((i) => /ordre chronologique/.test(i)));
  assert.ok(issues.some((i) => /mal formé/.test(i)));
  assert.ok(registreIssues([row("2026-0001", "2026-01-02"), row("2026-0003", "2026-01-03")]).some((i) => /n° 2026-0002 manquant/.test(i)));
});

const cabinet: Cabinet = { raisonSociale: "Cabinet X", adresse: "1 rue A", codePostal: "69001", ville: "Lyon", siret: "12345678900011", tva: "FR00123456789", barreau: "Lyon", iban: "", bic: "" };
const input = (extra: Partial<EmissionInput> = {}): EmissionInput => ({
  statut: "brouillon",
  nature: "facture",
  objet: "Honoraires",
  clients: [{ link: "Jean Dupont", found: true, name: "Monsieur Jean Dupont", address: ["2 rue B", "69002 Lyon"] }],
  lineCount: 1,
  totals: { montant_ht: 100, montant_tva: 20, montant_debours: 0, montant_ttc: 120 },
  tauxTva: 20,
  avoirDe: "",
  cabinet,
  date: "2026-12-17",
  lastDate: "2026-12-16",
  ...extra,
});

test("émission : contrôles bloquants", () => {
  assert.deepEqual(emissionIssues(input()), []);
  assert.ok(emissionIssues(input({ statut: "émise" }))[0].includes("pas un brouillon"));
  assert.ok(emissionIssues(input({ clients: [] })).some((i) => /aucun client/.test(i)));
  assert.ok(emissionIssues(input({ clients: [{ link: "X", found: false, name: "X", address: [] }] })).some((i) => /fiche introuvable/.test(i)));
  assert.ok(emissionIssues(input({ clients: [{ link: "X", found: true, name: "X", address: [] }] })).some((i) => /adresse manquante/.test(i)));
  assert.ok(emissionIssues(input({ lineCount: 0 })).some((i) => /aucune ligne/.test(i)));
  assert.ok(emissionIssues(input({ lastDate: "2026-12-18" })).some((i) => /antérieure/.test(i)));
  assert.ok(emissionIssues(input({ nature: "avoir", totals: { montant_ht: -100, montant_tva: -20, montant_debours: 0, montant_ttc: -120 } })).some((i) => /avoir_de/.test(i)));
  assert.ok(emissionIssues(input({ totals: { montant_ht: 0, montant_tva: 0, montant_debours: 0, montant_ttc: 0 } })).some((i) => /nul ou négatif/.test(i)));
  // n° de TVA exigé seulement avec TVA
  const noTva = { ...cabinet, tva: "" };
  assert.ok(emissionIssues(input({ cabinet: noTva })).some((i) => /TVA intracommunautaire/.test(i)));
  assert.deepEqual(emissionIssues(input({ cabinet: noTva, tauxTva: 0 })), []);
  assert.ok(emissionIssues(input({ cabinet: { ...cabinet, siret: "" } })).some((i) => /SIRET/.test(i)));
});

test("empreinte : propriétés figées et corps ; statut, relances, tags, pdf et espaces de fin exclus", async () => {
  const fm = { dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]", numero_facture: "2026-0440", date: "2026-12-17", clients: ["[[Jean Dupont]]"], objet: "Honoraires", taux_tva: 20, montant_ht: 100, montant_ttc: 120, statut: "brouillon" };
  const body = `---\ntype: facture\n---\n${INVOICE_BODY}`;
  const a = fingerprintSource(fm, body, "pdf1");
  assert.equal(a, fingerprintSource({ ...fm, statut: "émise", relances: 2, tags: ["x"], pdf: "[[y.pdf]]", montant_ht: 100.0001 }, body.replace(/\n/g, "\r\n") + "  \n\n", "pdf1"));
  assert.notEqual(a, fingerprintSource({ ...fm, montant_ttc: 121 }, body, "pdf1"));
  assert.notEqual(a, fingerprintSource({ ...fm, clients: ["[[Marie Dupont]]"] }, body, "pdf1"));
  assert.notEqual(a, fingerprintSource(fm, body.replace("## Notes", "## Notes\nmodifié"), "pdf1"));
  assert.notEqual(a, fingerprintSource(fm, body, "pdf2"), "PDF remplacé");
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("facture imprimée : titre, destinataires, lignes, totaux, mentions", () => {
  const body = INVOICE_BODY.replace("| --- | --- | --- | --- | --- |\n", "| --- | --- | --- | --- | --- |\n| Rendez-vous | 1,5 | h | 200 |  |\n").replace("| Désignation | Montant |\n| --- | --- |\n", "| Désignation | Montant |\n| --- | --- |\n| Timbre | 13 |\n");
  const totals = invoiceTotals(body, 0);
  const md = invoiceDocument({ numero: "2026-0440", nature: "facture", date: "2026-12-01", echeance: "2026-12-31", dossier: "2026-014 Dupont c. Dupont", objet: "Honoraires", clients: input().clients, body, tauxTva: 0, totals, cabinet, mentions: "Pénalités…", mentionTvaZero: "TVA non applicable, art. 293 B du CGI." });
  assert.ok(md.startsWith("# Facture n° 2026-0440"));
  assert.ok(md.includes("Date : 1er décembre 2026"));
  assert.ok(md.includes("**Destinataire**"));
  assert.ok(md.includes("Monsieur Jean Dupont  \n2 rue B  \n69002 Lyon"));
  assert.ok(md.includes("| Rendez-vous | 1,5 | h | 200,00 € | 300,00 € |"), md);
  assert.ok(md.includes("| Timbre | 13,00 € |"));
  assert.ok(md.includes("| **Total TTC** | **313,00 €** |"));
  assert.ok(md.includes("TVA non applicable"));
  assert.ok(md.includes("SIRET 12345678900011 · TVA FR00123456789 · Barreau de Lyon"));
  assert.ok(invoiceDocument({ numero: "2026-0441", nature: "avoir", date: "2026-12-01", echeance: "2026-12-31", dossier: "d", objet: "o", clients: input().clients, body: INVOICE_BODY, tauxTva: 20, totals: invoiceTotals(INVOICE_BODY, 20), cabinet, mentions: "", mentionTvaZero: "x" }).startsWith("# Avoir n° 2026-0441"));
  assert.equal(frMoney(1234.5), "1\u202f234,50 €");
  assert.equal(frMoney(-20), "−20,00 €");
  assert.equal(frDate("2026-12-17"), "17 décembre 2026");
});

test("temps passé → lignes de facture, puis marquées facturées", () => {
  const content = `---\ntype: temps\n---\n${TEMPS_BODY}| 2026-12-01 | Me A | 1,5 | Rendez-vous | oui |  |\n| 2026-12-02 | Me A | 2 | Conclusions | oui |  |\n| 2026-12-03 | Me A | 1 | Appel | non |  |\n`;
  const rows = timeRows(content).filter((r) => r.facturable && !r.facture);
  const lines = timeInvoiceLines(rows, 200);
  assert.deepEqual(lines, ["| 2026-12-01 Rendez-vous (Me A) | 1,5 | h | 200 | 300 |", "| 2026-12-02 Conclusions (Me A) | 2 | h | 200 | 400 |"]);
  const body = invoiceBodyWithLines(lines);
  assert.equal(tableRows(body, "Lignes").length, 2);
  assert.equal(invoiceTotals(body, 20).montant_ttc, 840);
  // liées au brouillon : plus « non facturées »
  const draft = "10 Dossiers/2026-014 Dupont c. Dupont/Facturation/Factures/Brouillon Honoraires/_Facture";
  const linked = setTimeFacture(content, (r) => r.facturable && !r.facture, `[[${draft}|brouillon]]`);
  assert.equal(linked.count, 2);
  assert.equal(unbilledHours(linked.content), 0);
  assert.ok(linked.content.includes(`[[${draft}\\|brouillon]]`));
  // émission : les lignes liées au brouillon pointent vers la facture émise
  const emitted = setTimeFacture(linked.content, (r) => linkPath(r.facture) === draft, "[[10 Dossiers/2026-014 Dupont c. Dupont/Facturation/Factures/2026-0440 Honoraires/_Facture|2026-0440]]");
  assert.equal(emitted.count, 2);
  assert.ok(emitted.content.includes("2026-0440 Honoraires/_Facture\\|2026-0440]] |"));
  assert.equal(timeRows(emitted.content)[2].facture, "", "ligne non facturable intacte");
  assert.equal(timeRows(emitted.content).length, 3);
});

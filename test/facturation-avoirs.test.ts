import { test } from "node:test";
import * as assert from "node:assert/strict";
import { creditNoteRows, insertTableRows, provisionRows } from "../src/facturation-avoirs";
import { emissionIssues, invoiceDocument, type Cabinet, type EmissionInput } from "../src/facturation-emission";
import { invoiceState } from "../src/facturation-reglements";
import { INVOICE_BODY, invoiceTotals, tableRows } from "../src/facturation";

test("avoir : lignes en moins (honoraires, débours), totaux négatifs", () => {
  const r = creditNoteRows("Annulation de la facture n° 2026-0440 du 1er décembre 2026", 600, 13);
  const body = insertTableRows(insertTableRows(INVOICE_BODY, "Lignes", r.lignes), "Débours", r.debours);
  assert.equal(tableRows(body, "Lignes").length, 1);
  assert.equal(tableRows(body, "Débours").length, 1);
  assert.deepEqual(invoiceTotals(body, 20), { montant_ht: -600, montant_tva: -120, montant_debours: -13, montant_ttc: -733 });
  assert.deepEqual(creditNoteRows("x", 99.5, 0), { lignes: ["| x | 1 | forfait | -99,50 | -99,50 |"], debours: [] });
  // corps sans le titre : inchangé ; CRLF conservé
  assert.equal(insertTableRows("rien", "Lignes", ["| a |"]), "rien");
  assert.ok(!/[^\r]\n/.test(insertTableRows(INVOICE_BODY.replace(/\n/g, "\r\n"), "Lignes", r.lignes)));
});

test("provisions déduites : une ligne par provision, net à payer", () => {
  const body0 = INVOICE_BODY.replace("| --- | --- | --- | --- | --- |\n", "| --- | --- | --- | --- | --- |\n| Honoraires | 1 | forfait | 2000 |  |\n");
  const r = provisionRows([{ numero: "2026-0441", date: "2026-03-01", ht: 500, debours: 0 }, { numero: "2026-0450", date: "2026-06-01", ht: 300, debours: 20 }]);
  assert.equal(r.lignes.length, 2);
  assert.equal(r.debours.length, 1);
  assert.ok(r.lignes[0].includes("Provision facturée n° 2026-0441 du 1er mars 2026, à déduire"));
  const body = insertTableRows(insertTableRows(body0, "Lignes", r.lignes), "Débours", r.debours);
  assert.deepEqual(invoiceTotals(body, 20), { montant_ht: 1200, montant_tva: 240, montant_debours: -20, montant_ttc: 1420 });
});

test("état d'une facture : avoir, annulée, partiellement avoirée, soldée", () => {
  const base = { statut: "émise", nature: "facture", ttc: 720, regle: 0, credit: 0, soldee: false };
  assert.deepEqual(invoiceState({ ...base, nature: "avoir", ttc: -720 }), { regle: 0, reste_du: 0, etat_paiement: "" });
  assert.deepEqual(invoiceState({ ...base, statut: "annulée", credit: 720 }), { regle: 0, reste_du: 0, etat_paiement: "" });
  assert.equal(invoiceState({ ...base, statut: "annulée", credit: 720, regle: 720 }).reste_du, -720, "annulée après paiement : à rembourser");
  assert.deepEqual(invoiceState({ ...base, credit: 120 }), { regle: 0, reste_du: 600, etat_paiement: "impayée" });
  assert.deepEqual(invoiceState({ ...base, credit: 120, regle: 600 }), { regle: 600, reste_du: 0, etat_paiement: "payée" });
  assert.deepEqual(invoiceState({ ...base, regle: 200, soldee: true }), { regle: 200, reste_du: 0, etat_paiement: "soldée" });
  assert.equal(invoiceState({ ...base, regle: 720, soldee: true }).etat_paiement, "payée", "soldée mais entièrement payée : payée");
});

const cabinet: Cabinet = { raisonSociale: "Cabinet X", adresse: "1 rue A", codePostal: "69001", ville: "Lyon", siret: "1", tva: "FR1", barreau: "Lyon", iban: "", bic: "" };
const avoir = (extra: Partial<EmissionInput> = {}): EmissionInput => ({
  statut: "brouillon",
  nature: "avoir",
  objet: "Avoir sur facture n° 2026-0440",
  clients: [{ link: "A", found: true, name: "A", address: ["x"] }],
  lineCount: 1,
  totals: { montant_ht: -100, montant_tva: -20, montant_debours: 0, montant_ttc: -120 },
  tauxTva: 20,
  avoirDe: "[[f/_Facture|2026-0440]]",
  avoirMax: 720,
  cabinet,
  date: "2026-12-17",
  lastDate: "",
  ...extra,
});

test("émission d'un avoir : origine émise, total négatif, pas plus que le reste à annuler", () => {
  assert.deepEqual(emissionIssues(avoir()), []);
  assert.ok(emissionIssues(avoir({ avoirDe: "" })).some((i) => /sans facture d'origine/.test(i)));
  assert.ok(emissionIssues(avoir({ avoirMax: null })).some((i) => /introuvable ou n'est pas émise/.test(i)));
  assert.ok(emissionIssues(avoir({ totals: { montant_ht: 100, montant_tva: 20, montant_debours: 0, montant_ttc: 120 } })).some((i) => /total TTC négatif/.test(i)));
  assert.ok(emissionIssues(avoir({ avoirMax: 100 })).some((i) => /supérieur à ce qui reste/.test(i)));
});

test("avoir et facture avec provisions imprimés", () => {
  const md = invoiceDocument({ numero: "2026-0442", nature: "avoir", date: "2026-12-17", echeance: "2026-12-17", dossier: "d", objet: "o", clients: avoir().clients, body: INVOICE_BODY, tauxTva: 20, totals: avoir().totals, cabinet, mentions: "", mentionTvaZero: "", reference: "Avoir sur la facture n° 2026-0440 du 1er décembre 2026" });
  assert.ok(md.startsWith("# Avoir n° 2026-0442"));
  assert.ok(md.includes("Avoir sur la facture n° 2026-0440 du 1er décembre 2026"));
  assert.ok(md.includes("Total TTC de l'avoir"));
  const fac = invoiceDocument({ numero: "2026-0443", nature: "facture", date: "2026-12-17", echeance: "2026-12-17", dossier: "d", objet: "o", clients: avoir().clients, body: INVOICE_BODY, tauxTva: 20, totals: { montant_ht: 1200, montant_tva: 240, montant_debours: 0, montant_ttc: 1440 }, cabinet, mentions: "", mentionTvaZero: "", provisions: ["facture de provision n° 2026-0441 du 1er mars 2026 (600,00 € TTC)"] });
  assert.ok(fac.includes("Net à payer TTC"));
  assert.ok(fac.includes("Provisions déduites : facture de provision n° 2026-0441"));
});

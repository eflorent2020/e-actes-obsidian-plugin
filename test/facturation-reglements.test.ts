import { test } from "node:test";
import * as assert from "node:assert/strict";
import { allocate, imputationLine, parseImputation, paymentFileName, paymentState, reminderText } from "../src/facturation-reglements";

test("imputations : lien et montant, lien seul, n° en texte, montant illisible", () => {
  assert.deepEqual(parseImputation("[[10 Dossiers/X/Facturation/Factures/2026-0403 Honoraires/_Facture|2026-0403]]: 200"), { target: "10 Dossiers/X/Facturation/Factures/2026-0403 Honoraires/_Facture", amount: 200 });
  assert.deepEqual(parseImputation("[[a/_Facture.md|2026-0001]]:1 200,50"), { target: "a/_Facture", amount: 1200.5 });
  assert.deepEqual(parseImputation("[[a/_Facture|2026-0001]]"), { target: "a/_Facture", amount: null });
  assert.deepEqual(parseImputation("2026-0403: 200"), { target: "2026-0403", amount: 200 });
  assert.ok(Number.isNaN(parseImputation("[[a]]: deux cents").amount as number));
  const l = imputationLine("10 Dossiers/X/Facturation/Factures/2026-0440 H/_Facture.md", "2026-0440", 99.999);
  assert.equal(l, "[[10 Dossiers/X/Facturation/Factures/2026-0440 H/_Facture|2026-0440]]: 100");
  assert.equal(parseImputation(l).amount, 100);
});

test("état de paiement : impayée, partielle, payée (au centime), avoir négatif", () => {
  assert.deepEqual(paymentState(720, 0), { regle: 0, reste_du: 720, etat_paiement: "impayée" });
  assert.deepEqual(paymentState(720, 600), { regle: 600, reste_du: 120, etat_paiement: "partielle" });
  assert.deepEqual(paymentState(720, 719.999), { regle: 720, reste_du: 0, etat_paiement: "payée" });
  assert.equal(paymentState(720, 800).etat_paiement, "payée", "trop-perçu : payée (signalé par le contrôle)");
  assert.equal(paymentState(-120, 0).etat_paiement, "impayée", "avoir pas encore remboursé");
  assert.equal(paymentState(-120, -120).etat_paiement, "payée");
});

test("répartition d'un règlement : la plus ancienne d'abord, sans dépasser le reste dû", () => {
  const inv = [{ key: "a", reste: 100 }, { key: "b", reste: 250.5 }, { key: "c", reste: 0 }, { key: "d", reste: 40 }];
  assert.deepEqual([...allocate(300, inv)], [["a", 100], ["b", 200]]);
  assert.deepEqual([...allocate(1000, inv)], [["a", 100], ["b", 250.5], ["d", 40]]);
  assert.deepEqual([...allocate(0, inv)], []);
});

test("nom d'un règlement et message de relance", () => {
  assert.equal(paymentFileName("2026-12-17", "chèque", 1200), "2026-12-17 chèque 1200");
  assert.equal(paymentFileName("2026-12-17", "", 99.5), "2026-12-17 règlement 99,50");
  const m = reminderText("Facture {numero} du {date}, {ttc} TTC, échue le {echeance}, reste {reste}. {inconnu}", { numero: "2026-0440", date: "2026-12-01", ttc: 720, echeance: "2026-12-31", reste: 120 });
  assert.equal(m, "Facture 2026-0440 du 1er décembre 2026, 720,00 € TTC, échue le 31 décembre 2026, reste 120,00 €. {inconnu}");
});

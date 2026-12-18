import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  INVOICE_BODY,
  TEMPS_BODY,
  appendTimeRow,
  caseClients,
  draftFolderName,
  invoiceTotals,
  parseAmount,
  tableRows,
  timeRowMarkdown,
  timeRows,
  unbilledHours,
} from "../src/facturation";
import { expectedTypes } from "../src/checks";
import { DOSSIER_SUBFOLDERS, SCHEMA, fieldIssues, renderFrontmatter } from "../src/schema";
import { DEFAULT_SETTINGS } from "../src/settings";
import { vaultSpec } from "../src/vault-init";
import { vocabTokens } from "../src/vocabulaire";

const s = { ...DEFAULT_SETTINGS };
const D = "10 Dossiers/2026-014 Dupont c. Dupont";

test("facturation : montants écrits à la française ou non", () => {
  assert.equal(parseAmount("1 200,50 €"), 1200.5);
  assert.equal(parseAmount("1200.5"), 1200.5);
  assert.equal(parseAmount("1.200,5"), 1200.5);
  assert.equal(parseAmount("1,200.50"), 1200.5);
  assert.equal(parseAmount("250 € HT"), 250);
  assert.equal(parseAmount("1,5 h"), 1.5);
  assert.equal(parseAmount("-300"), -300);
  assert.equal(parseAmount(""), null);
  assert.equal(parseAmount("forfait"), null);
});

test("facturation : lignes d'un tableau sous un titre", () => {
  const body = ["## Lignes", "", "| A | B |", "| --- | --- |", "| x \\| y | 2 |", "|  |  |", "", "## Autre", "| C |", "| - |", "| z |"].join("\n");
  assert.deepEqual(tableRows(body, "Lignes"), [["x | y", "2"]], "en-tête, séparateur et ligne vide écartés ; barre échappée");
  assert.deepEqual(tableRows(body, "Absent"), []);
});

test("facturation : totaux d'une facture (quantité × PU, sinon total ; débours hors TVA)", () => {
  const body = INVOICE_BODY.replace(
    "| --- | --- | --- | --- | --- |\n",
    "| --- | --- | --- | --- | --- |\n| Rédaction des conclusions | 2,5 | h | 200 |  |\n| Forfait audience |  | forfait |  | 300 € |\n"
  ).replace("| Désignation | Montant |\n| --- | --- |\n", "| Désignation | Montant |\n| --- | --- |\n| Droit de plaidoirie | 13 |\n");
  assert.deepEqual(invoiceTotals(body, 20), { montant_ht: 800, montant_tva: 160, montant_debours: 13, montant_ttc: 973 });
  assert.deepEqual(invoiceTotals(body, 0), { montant_ht: 800, montant_tva: 0, montant_debours: 13, montant_ttc: 813 }, "franchise de TVA");
  assert.equal(invoiceTotals(body, null).montant_tva, 160, "20 % par défaut");
  assert.deepEqual(invoiceTotals(INVOICE_BODY, 20), { montant_ht: 0, montant_tva: 0, montant_debours: 0, montant_ttc: 0 }, "brouillon vide");
  assert.equal(invoiceTotals("| 1 | 1 | h | 0,1 | |\n## Lignes\n| a | b | c | d | e |\n|-|-|-|-|-|\n| x | 3 | h | 33,333 | |", 20).montant_ht, 100, "arrondi au centime");
});

test("facturation : nom du dossier d'un brouillon", () => {
  assert.equal(draftFolderName("Honoraires : divorce"), "Brouillon Honoraires - divorce");
  assert.equal(draftFolderName("x".repeat(80)).length, "Brouillon ".length + 60);
});

test("temps passé : lignes, heures non facturées, ajout d'une ligne", () => {
  let note = `---\ntype: temps\n---\n${TEMPS_BODY}`;
  note = appendTimeRow(note, timeRowMarkdown({ date: "2026-12-01", avocat: "Me Rostaing-Tayard", duree: 1.25, diligence: "Rendez-vous | client", facturable: true }));
  note = appendTimeRow(note, timeRowMarkdown({ date: "2026-12-02", avocat: "Me Rostaing-Tayard", duree: 2, diligence: "Recherches", facturable: false }));
  note = appendTimeRow(note, "| 2026-12-03 | Me R | 0,5 | Appel | oui | [[2026-0001]] |");
  const rows = timeRows(note);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { date: "2026-12-01", avocat: "Me Rostaing-Tayard", duree: 1.3, diligence: "Rendez-vous | client", facturable: true, facture: "" }, "durée au dixième ; barre échappée");
  assert.equal(rows[1].facturable, false);
  assert.equal(unbilledHours(note), 1.3, "ni le non facturable, ni le déjà facturé");
  assert.ok(note.trimEnd().endsWith("| 2026-12-03 | Me R | 0,5 | Appel | oui | [[2026-0001]] |"), "ajout en fin de tableau");
  const sansTableau = appendTimeRow("---\ntype: temps\n---\n\n## Notes\n", "| 2026-12-01 | Me R | 1 | x | oui |  |");
  assert.equal(timeRows(sansTableau).length, 1, "tableau créé s'il manque");
  const titreSeul = appendTimeRow("## Temps passé\n\n## Notes\n", "| 2026-12-01 | Me R | 1 | x | oui |  |");
  assert.equal(timeRows(titreSeul).length, 1, "titre sans tableau : en-tête ajouté");
  assert.ok(appendTimeRow("a\r\n## Temps passé\r\n| h |\r\n| - |\r\n", "| r |").includes("| - |\r\n| r |"), "fins de ligne conservées");
});

test("facturation : clients du dossier (client + clients associés, sans doublon)", () => {
  assert.deepEqual(caseClients({ client: "[[Jean Dupont]]", clients_associes: ["[[Marie Dupont|Marie]]", "[[Jean Dupont]]"] }), ["Jean Dupont", "Marie Dupont"]);
  assert.deepEqual(caseClients({}), []);
});

test("facturation : type attendu selon l'emplacement", () => {
  assert.deepEqual(expectedTypes(`${D}/Facturation/Factures/Brouillon Honoraires/_Facture.md`, s), ["facture"]);
  assert.equal(expectedTypes(`${D}/Facturation/Factures/Brouillon Honoraires/notes.md`, s), null);
  assert.deepEqual(expectedTypes(`${D}/Facturation/Règlements/2026-12-01 virement 1200.md`, s), ["reglement"]);
  assert.deepEqual(expectedTypes(`${D}/Facturation/Temps passés.md`, s), ["temps"]);
  assert.deepEqual(expectedTypes(`${D}/Facturation/2024-01-05 Facture 1234 - Honoraires.md`, s), ["facturation"], "anciennes notes REDACTES");
  assert.ok(DOSSIER_SUBFOLDERS.includes("Facturation/Factures") && DOSSIER_SUBFOLDERS.includes("Facturation/Règlements"));
});

test("facturation : schéma (plusieurs clients, montants calculés, brouillon par défaut)", () => {
  const fm = renderFrontmatter("facture", { dossier: "[[x/_Dossier|x]]", clients: ["[[Jean Dupont]]", "[[Marie Dupont]]"], objet: "Honoraires" });
  assert.match(fm, /statut: brouillon/);
  assert.match(fm, /nature: facture/);
  assert.match(fm, /taux_tva: 20/);
  assert.doesNotMatch(fm, /numero_facture:/, "numéro géré par le plugin, absent du brouillon");
  assert.equal(SCHEMA.facture.montant_ttc.owner, "P");
  const issues = fieldIssues("facture", { type: "facture", dossier: "[[x/_Dossier|x]]", statut: "brouillon", nature: "facture", clients: [], objet: "" });
  assert.ok(issues.some((i) => i.key === "clients"), "au moins un client");
  assert.ok(issues.some((i) => i.key === "objet"));
  assert.ok(fieldIssues("facture", { statut: "payée" }).some((i) => i.key === "statut"), "statut hors liste");
  assert.equal(vocabTokens()["STATUT_FACTURE.EMISE"], "émise");
});

test("facturation : tableaux de bord créés dans 20 Tableaux de bord/Facturation", () => {
  const spec = vaultSpec(s);
  const dash = "20 Tableaux de bord/Facturation";
  assert.ok(spec.some((i) => i.kind === "folder" && i.path === dash));
  for (const n of ["Factures.base", "Règlements.base", "Temps non facturé.base"]) {
    const f = spec.find((i) => i.path === `${dash}/${n}`);
    assert.ok(f, n);
    assert.ok(!/\{\{/.test(f!.content!), `${n} : variables remplacées`);
  }
  assert.ok(spec.find((i) => i.path === `${dash}/Factures.base`)!.content!.includes('statut == "émise"'));
});

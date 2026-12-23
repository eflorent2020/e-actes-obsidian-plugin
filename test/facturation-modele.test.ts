import { test } from "node:test";
import * as assert from "node:assert/strict";
import { BUILTIN_INVOICE_MODEL, INVOICE_VARIABLES, fillInvoiceModel, DEFAULT_INVOICE_TEXTS, invoiceTextsOf } from "../src/facturation-modele";
import { invoiceDocument, invoiceModelIssues, invoiceVariables, type Cabinet, type InvoiceDocData } from "../src/facturation-emission";
import { INVOICE_BODY, invoiceTotals } from "../src/facturation";
import { renderTemplate } from "../src/vault-init";
import { DEFAULT_SETTINGS } from "../src/settings";
import deliveredModel from "../src/vault-init/templates/Facture.md";

// Modèle Markdown de la facture imprimée (src/facturation-modele.ts) : remplissage, modèle livré, modèle intégré.

const cabinet: Cabinet = { raisonSociale: "Cabinet X", adresse: "1 rue A", codePostal: "69001", ville: "Lyon", siret: "12345678900011", tva: "FR00123456789", barreau: "Lyon", iban: "FR76 1234", bic: "" };
const body = INVOICE_BODY.replace("| --- | --- | --- | --- | --- |\n", "| --- | --- | --- | --- | --- |\n| Rendez-vous | 1,5 | h | 200 |  |\n");
const data = (over: Partial<InvoiceDocData> = {}): InvoiceDocData => ({
  numero: "2026-0440", nature: "facture", date: "2026-12-01", echeance: "2026-12-31", dossier: "2026-014 Dupont c. Dupont", objet: "Honoraires",
  clients: [{ link: "Jean Dupont", found: true, name: "Monsieur Jean Dupont", address: ["2 rue B", "69002 Lyon"] }],
  body, tauxTva: 20, totals: invoiceTotals(body, 20), cabinet, mentions: "Pénalités…", mentionTvaZero: "TVA non applicable.", ...over,
});
const delivered = renderTemplate(deliveredModel, DEFAULT_SETTINGS);

test("fillInvoiceModel : variables remplacées ; ligne aux variables toutes vides retirée ; texte fixe gardé ; commentaires et frontmatter retirés", () => {
  const r = fillInvoiceModel("---\ntype: documentation\n---\n%%\naide {{inconnue_dans_commentaire}}\n%%\n# {{a}}\n\nTVA : {{b}}\n{{b}}\nFixe\n\n\n\n{{c}} et {{b}}\n", { a: "Titre", b: "", c: "C" });
  assert.equal(r.text, "# Titre\n\nFixe\n\nC et\n");
  assert.deepEqual(r.unknown, []);
});

test("fillInvoiceModel : variable inconnue signalée et laissée telle quelle ; valeur multiligne", () => {
  const r = fillInvoiceModel("{{a}}\n{{zz}}\n{{ a }}", { a: "l1  \nl2" });
  assert.deepEqual(r.unknown, ["zz"]);
  assert.equal(r.text, "l1  \nl2\n{{zz}}\nl1  \nl2\n");
});

test("modèle intégré : identité du cabinet, destinataire, tableaux, mentions (comme avant le modèle)", () => {
  const md = invoiceDocument(data());
  assert.ok(md.startsWith("# Facture n° 2026-0440\n\n**Cabinet X**  \n1 rue A  \n69001 Lyon  \nSIRET 12345678900011 · TVA FR00123456789 · Barreau de Lyon\n"), md);
  assert.ok(md.includes("**Destinataire**\n\nMonsieur Jean Dupont  \n2 rue B  \n69002 Lyon\n\nDate : 1er décembre 2026"));
  assert.ok(md.includes("Objet : Honoraires  \n\n## Honoraires"), "ligne {{reference}} vide retirée");
  assert.ok(!md.includes("## Débours"), "pas de débours : titre absent");
  assert.ok(md.includes("| **Total TTC** | **360,00 €** |"));
  assert.ok(md.includes("Règlement par virement : IBAN FR76 1234"));
  assert.ok(!md.includes("TVA non applicable"), "mention TVA 0 % seulement au taux 0");
  assert.ok(md.endsWith("Pénalités…\n"));
  assert.ok(!/\{\{|\n\n\n/.test(md));
});

test("modèle livré : sans identité du cabinet, avec le n° de TVA ; ligne de TVA retirée sans n° ; variables toutes connues", () => {
  assert.deepEqual(invoiceModelIssues(delivered, "Facture.md"), []);
  const md = invoiceDocument(data(), delivered);
  assert.ok(md.startsWith("# Facture n° 2026-0440\n\n**Destinataire**"), md);
  assert.ok(!md.includes("Cabinet X") && !md.includes("1 rue A") && !md.includes("SIRET"), "identité portée par le papier à en-tête");
  assert.ok(md.includes("N° TVA intracommunautaire : FR00123456789"));
  assert.ok(!md.includes("%%") && !md.includes("type: documentation"));
  const sansTva = invoiceDocument(data({ cabinet: { ...cabinet, tva: "" } }), delivered);
  assert.ok(!sansTva.includes("N° TVA intracommunautaire"));
});

test("modèle livré : avoir (référence) et plusieurs destinataires", () => {
  const md = invoiceDocument(data({ nature: "avoir", reference: "Avoir sur la facture n° 2026-0400 du 1er mars 2026", clients: [data().clients[0], { link: "Marie", found: true, name: "Madame Marie Dupont", address: [] }] }), delivered);
  assert.ok(md.startsWith("# Avoir n° 2026-0440"));
  assert.ok(md.includes("**Destinataires**\n\nMonsieur Jean Dupont  \n2 rue B  \n69002 Lyon\n\nMadame Marie Dupont\n"));
  assert.ok(md.includes("Objet : Honoraires  \nAvoir sur la facture n° 2026-0400 du 1er mars 2026"));
});

test("invoiceModelIssues : variable inconnue bloquante ; toutes les variables ont une valeur", () => {
  assert.match(invoiceModelIssues("# {{titre}}\n{{numero_client}}", "M.md")[0], /\{\{numero_client\}\}/);
  assert.deepEqual(Object.keys(invoiceVariables(data())).sort(), Object.keys(INVOICE_VARIABLES).sort());
  assert.deepEqual(fillInvoiceModel(BUILTIN_INVOICE_MODEL, invoiceVariables(data())).unknown, []);
});

test("mentions et message de relance : propriétés du modèle, textes par défaut = ceux du modèle livré", () => {
  assert.deepEqual(invoiceTextsOf(null), DEFAULT_INVOICE_TEXTS, "modèle absent : textes par défaut");
  assert.deepEqual(invoiceTextsOf({ type: "documentation" }), DEFAULT_INVOICE_TEXTS, "propriété absente : texte par défaut");
  assert.deepEqual(invoiceTextsOf({ mentions_facture: "  Payable à réception.  ", message_relance: null, delai_paiement_jours: 45 }), { delaiPaiementJours: 45, mentions: "Payable à réception.", relance: "" }, "propriété vide : rien");
  assert.equal(invoiceTextsOf({ delai_paiement_jours: 0 }).delaiPaiementJours, 0, "paiement à réception");
  for (const bad of [null, "", "trente", -5, 2.5]) assert.equal(invoiceTextsOf({ delai_paiement_jours: bad }).delaiPaiementJours, 30, String(bad));
  assert.match(deliveredModel, /^delai_paiement_jours: 30$/m, "modèle livré : délai par défaut");
  // bloc YAML littéral (|-) du modèle livré : lignes indentées de deux espaces, ligne vide entre paragraphes
  const block = (key: string) => {
    const m = new RegExp(`^${key}: \\|-\\n((?:  .*\\n|\\n)*)`, "m").exec(deliveredModel)!;
    return m[1].split("\n").map((l) => l.replace(/^  /, "")).join("\n").trim();
  };
  assert.equal(block("mentions_facture"), DEFAULT_INVOICE_TEXTS.mentions);
  assert.equal(block("message_relance"), DEFAULT_INVOICE_TEXTS.relance);
});

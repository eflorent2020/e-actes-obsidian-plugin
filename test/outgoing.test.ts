import { test } from "node:test";
import * as assert from "node:assert/strict";
import { extractMessage, extractSubject, hasMessageSection, repairOutgoing, splitAddresses } from "../src/mail";
import { outgoingProblems } from "../src/outgoing";

const FM = "---\ntype: correspondance\nobjet: Ancien objet\n---\n";
const NOTE = `${FM}# Courriel à Me Martin\n\n## Objet\nDupont c. Dupont - RG 26/01234\n\n## Message\nMon cher Confrère,\n\nBien confraternellement,\n`;

test("objet : section ## Objet, première ligne non vide", () => {
  assert.deepEqual(extractSubject(NOTE), { subject: "Dupont c. Dupont - RG 26/01234", found: true, multiline: false });
  const multi = extractSubject(`${FM}## Objet\n\nLigne 1\nLigne 2\n## Message\nx`);
  assert.deepEqual([multi.subject, multi.multiline], ["Ligne 1", true]);
});

test("objet : titre tolérant (niveau, casse, accents, « : »)", () => {
  for (const h of ["# objet", "### OBJET :", "## Objet:", "## **Objet**", "## Öbjet"]) assert.equal(extractSubject(`${h}\nSujet\n## Message\nx`).subject, "Sujet", h);
  assert.equal(extractSubject("## Objets\nSujet").found, false, "autre mot : pas reconnu");
});

test("objet : ligne « Objet : … » à défaut de section, jamais prise dans le message", () => {
  assert.deepEqual(extractSubject(`${FM}**Objet :** Relance éléments\n\n## Message\nx`), { subject: "Relance éléments", found: true, multiline: false });
  assert.equal(extractSubject(`${FM}## Message\nObjet : dans le texte\n`).found, false);
});

test("objet : la propriété n'est jamais lue", () => {
  assert.equal(extractSubject(`${FM}## Message\nx`).found, false);
});

test("message : tolérant, jusqu'au titre ## suivant ou à la section Objet ; absent = vide", () => {
  assert.equal(extractMessage(NOTE), "Mon cher Confrère,\n\nBien confraternellement,");
  assert.equal(extractMessage(`### message :\nTexte\n### détail\nsuite\n## Notes internes\nsecret`), "Texte\n### détail\nsuite");
  assert.equal(extractMessage(`## Message\nTexte\n## Objet\nSujet`), "Texte");
  assert.equal(extractMessage(`${FM}# Courriel\nTexte sans section`), "", "jamais la note entière");
  assert.equal(hasMessageSection(`## Message\n`), true);
  assert.equal(hasMessageSection(`Message\n`), false);
});

test("réparation : titres remis, texte intact, objet de la propriété", () => {
  const broken = `${FM}# Courriel à X\n\nMon cher Confrère,\nTexte.\n`;
  const r = repairOutgoing(broken, "Ancien objet");
  assert.deepEqual(r.changes, ["section « ## Objet » ajoutée", "section « ## Message » ajoutée"]);
  assert.ok(r.content.startsWith(FM), "propriétés intactes");
  assert.equal(extractSubject(r.content).subject, "Ancien objet");
  assert.equal(extractMessage(r.content), "Mon cher Confrère,\nTexte.");
});

test("réparation : section Message existante → Objet inséré avant ; Objet existant → Message après sa ligne", () => {
  const a = repairOutgoing(`${FM}# T\n\n## Message\nBonjour\n`, "Sujet");
  assert.deepEqual([extractSubject(a.content).subject, extractMessage(a.content)], ["Sujet", "Bonjour"]);
  assert.ok(a.content.indexOf("## Objet") < a.content.indexOf("## Message"));
  const b = repairOutgoing(`${FM}## Objet\nSujet\nBonjour Maître,\nTexte\n`, "");
  assert.deepEqual(b.changes, ["section « ## Message » ajoutée"]);
  assert.deepEqual([extractSubject(b.content).subject, extractMessage(b.content)], ["Sujet", "Bonjour Maître,\nTexte"]);
  assert.deepEqual(repairOutgoing(NOTE, "x"), { content: NOTE, changes: [] }, "note saine : inchangée");
});

test("problèmes d'un courriel non envoyé", () => {
  assert.deepEqual(outgoingProblems(NOTE), []);
  assert.deepEqual(outgoingProblems(`${FM}# T\ntexte`), ["section « ## Objet » introuvable", "section « ## Message » introuvable"]);
  assert.deepEqual(outgoingProblems(`## Objet\n\n## Message\n`), ["objet vide", "message vide"]);
});

test("adresses tapées librement : séparateurs, « Nom <adresse> », invalides gardées", () => {
  assert.deepEqual(splitAddresses("a@b.fr"), { valid: ["a@b.fr"], invalid: [] });
  assert.deepEqual(splitAddresses(" a@b.fr, c@d.fr; e@f.fr g@h.fr "), { valid: ["a@b.fr", "c@d.fr", "e@f.fr", "g@h.fr"], invalid: [] });
  assert.deepEqual(splitAddresses("Jean Dupont <jean@x.fr>, mailto:k@y.fr"), { valid: ["jean@x.fr", "k@y.fr"], invalid: [] });
  assert.deepEqual(splitAddresses("a@b.fr, pas-une-adresse"), { valid: ["a@b.fr"], invalid: ["pas-une-adresse"] });
  assert.deepEqual(splitAddresses("Nom <faux>"), { valid: [], invalid: ["Nom <faux>"] });
  assert.deepEqual(splitAddresses("  "), { valid: [], invalid: [] });
});

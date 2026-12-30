import { test } from "node:test";
import * as assert from "node:assert/strict";
import { contactDetections, contactsFromDisplay, contactsToDisplay, isPronoun, mailHeaderNames, nameTokens, stellaFriendly } from "../src/anonymisation/core";

// Courriels et téléphones anonymisés, noms des en-têtes de courriel, pronoms des propriétés de personne.

test("contactDetections : courriels et téléphones français (espaces, points, tirets, +33, collés)", () => {
  const t = "Écrire à noemie.barbier.93@gmail.com ou au 06 12 34 56 78, 04.78.12.34.56, 04-78-12-34-56, +33 4 78 12 34 56, 0033612345678, 0612345678.";
  const d = contactDetections(t);
  const got = d.map((x) => [x.label, t.slice(x.start, x.end)]);
  assert.deepEqual(got, [
    ["email address", "noemie.barbier.93@gmail.com"],
    ["phone number", "06 12 34 56 78"],
    ["phone number", "04.78.12.34.56"],
    ["phone number", "04-78-12-34-56"],
    ["phone number", "+33 4 78 12 34 56"],
    ["phone number", "0033612345678"],
    ["phone number", "0612345678"],
  ]);
  assert.equal(new Set(d.map((x) => x.detectionId)).size, d.length, "identifiants uniques");
  assert.deepEqual(contactDetections("RG 21/04567, n° 123456789012, SIRET 12345678901234"), [], "pas un téléphone");
});

test("stellaFriendly : points d'un numéro en espaces, même longueur, le reste intact", () => {
  const t = "Tél. 04.78.12.34.56 — v1.2.3 — 3.14";
  const f = stellaFriendly(t);
  assert.equal(f, "Tél. 04 78 12 34 56 — v1.2.3 — 3.14");
  assert.equal(f.length, t.length);
});

test("contactsToDisplay / contactsFromDisplay : aller-retour, variantes, jetons d'une autre session intacts", () => {
  const stella = "[EMAIL_ADDRESS_k3f9_3] ou [PHONE_NUMBER_k3f9_12], variante [PHONE_NUMBER_k3f9_12_2] ; autre [EMAIL_ADDRESS_zz99_1]";
  const shown = contactsToDisplay(stella, "k3f9");
  assert.equal(shown, "courriel-3@anonyme.invalid ou TEL-12, variante TEL-12b ; autre [EMAIL_ADDRESS_zz99_1]");
  assert.equal(contactsFromDisplay(shown, "k3f9"), stella);
  assert.equal(contactsFromDisplay("HOTEL-12, TEL-12x9, TEL-3a", "k3f9"), "HOTEL-12, TEL-12x9, TEL-3a", "pas des jetons");
});

test("mailHeaderNames : « Prénom Nom <adresse> » (Markdown, guillemets, particule), pas les adresses seules", () => {
  const t = [
    "Romane <romanedufour.tsa3@gmail.com>",
    "Cc : Margaux Rotivel \\<margauxrotivel.tsa3@gmail.com>, kevaguera@gmail.com <kevaguera@gmail.com>",
    "De : \"Jean-Pierre de La Tour\" <jp@exemple.fr> À : Kev Aguera <kevaguera@gmail.com>",
  ].join("\n");
  assert.deepEqual(mailHeaderNames(t), ["Romane", "Margaux Rotivel", "Jean-Pierre de La Tour", "Kev Aguera"]);
  assert.deepEqual(mailHeaderNames("écrire à x@y.fr ou <x@y.fr>"), [], "adresse sans nom");
});

test("pronoms : `de: nous` n'est pas un nom", () => {
  assert.ok(isPronoun("nous") && isPronoun(" Nous ") && isPronoun("vous"));
  assert.ok(!isPronoun("Nouvel"));
  assert.deepEqual(nameTokens("nous", true), [], "nom déclaré en minuscules : « nous » écarté");
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { mailTestLines } from "../src/mail-test";
import { MAIL_PRESETS, mailFromOf, needsAnonymisationPassword, parseEntreprise, presetForEmail, randomAnonymisationPassword, sirenOf, tvaFromSiren } from "../src/onboarding-data";

// Assistant de configuration initiale : identité du cabinet, messagerie, mot de passe des copies anonymisées.

test("SIREN d'un SIREN ou d'un SIRET (espaces tolérés) ; n° de TVA français calculé", () => {
  assert.equal(sirenOf("529 672 735"), "529672735");
  assert.equal(sirenOf("529 672 735 00030"), "529672735");
  assert.equal(sirenOf("1234"), "");
  assert.equal(tvaFromSiren("404833048"), "FR83404833048", "exemple publié");
  assert.equal(tvaFromSiren("52967273500030"), tvaFromSiren("529672735"));
  assert.match(tvaFromSiren("000000001"), /^FR\d{2}000000001$/, "clé sur deux chiffres");
  assert.equal(tvaFromSiren("12"), "");
});

test("annuaire des entreprises : siège lisible (voie développée, casse), SIRET, TVA ; SIREN absent → null", () => {
  const json = {
    results: [
      {
        siren: "529672735",
        nom_complet: "ISABELLE ROSTAING-TAYARD",
        nom_raison_sociale: null,
        siege: { siret: "52967273500030", numero_voie: "123", indice_repetition: null, type_voie: "BD", libelle_voie: "DES BROTTEAUX", complement_adresse: null, code_postal: "69006", libelle_commune: "LYON" },
      },
    ],
  };
  assert.deepEqual(parseEntreprise(json, "529 672 735 00030"), {
    cabinet: "Isabelle Rostaing-Tayard",
    adresse: "123 boulevard des Brotteaux",
    code_postal: "69006",
    ville: "Lyon",
    siret: "52967273500030",
    tva_intracommunautaire: tvaFromSiren("529672735"),
  });
  assert.equal(parseEntreprise(json, "404833048"), null, "autre entreprise");
  assert.equal(parseEntreprise({}, "529672735"), null);
});

test("messagerie : préréglage deviné d'après l'adresse (grand public seulement) ; expéditeur", () => {
  assert.equal(presetForEmail("me@gmail.com"), "gmail");
  assert.equal(presetForEmail("me@Hotmail.fr"), "microsoft");
  assert.equal(presetForEmail("me@wanadoo.fr"), "orange");
  assert.equal(presetForEmail("contact@cabinet-martin.fr"), "", "domaine du cabinet : fournisseur à choisir");
  assert.ok(Object.values(MAIL_PRESETS).every((p) => p.imapHost && p.smtpHost && p.imapPort && p.smtpPort));
  assert.equal(mailFromOf("Jeanne", "Martin", "j@m.fr"), "Me Jeanne Martin <j@m.fr>");
  assert.equal(mailFromOf("", "", "j@m.fr"), "j@m.fr");
  assert.equal(mailFromOf("Jeanne", "Martin", ""), "");
});

test("mot de passe des copies anonymisées : créé s'il est vide ou « 1234 », jamais si des copies existent", () => {
  assert.equal(needsAnonymisationPassword("", false), true);
  assert.equal(needsAnonymisationPassword("1234", false), true);
  assert.equal(needsAnonymisationPassword("1234", true), false, "copies faites avec l'ancien : gardé");
  assert.equal(needsAnonymisationPassword("x".repeat(43), false), false);
  const a = randomAnonymisationPassword();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, randomAnonymisationPassword());
});

test("test de la messagerie : une ligne par serveur, réussite ou problème", () => {
  assert.deepEqual(mailTestLines({ imap: null, smtp: null }), [
    { ok: true, text: "Réception (IMAP) : connexion réussie." },
    { ok: true, text: "Envoi (SMTP) : connexion réussie." },
  ]);
  const ko = mailTestLines({ imap: "identifiant ou mot de passe refusé par le serveur IMAP.", smtp: null });
  assert.equal(ko[0].ok, false);
  assert.match(ko[0].text, /^Réception \(IMAP\) : identifiant/);
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { defaultPartie, isTechnicalFile, mailCorrespondents, parseAddresses, pieceDescription, previewable, proposeCases } from "../src/classer";
import { CaseCandidate, ImportedMail, keyCorrespondents, linkedName, matchCases, suggestCase } from "../src/import";

const cases: CaseCandidate[] = [
  { folder: "2025-031 Dupont c. Durand", open: false, contacts: new Map([["Jean Dupont", "client" as const]]) },
  { folder: "2026-014 Dupont c. Dupont", open: true, contacts: new Map([["Jean Dupont", "client" as const], ["Me Martin", "avocat adverse" as const], ["Notaire Blanc", "tiers" as const]]) },
  { folder: "2026-020 Roux c. Petit", open: true, contacts: new Map([["Me Martin", "avocat adverse" as const]]) },
];

test("dossiers d'une personne : ouverts d'abord, puis les plus récents ; rôle et raison", () => {
  assert.deepEqual(matchCases(["Jean Dupont"], cases).map((m) => m.folder), ["2026-014 Dupont c. Dupont", "2025-031 Dupont c. Durand"], "clos en dernier");
  assert.deepEqual(matchCases(["Me Martin"], cases).map((m) => m.folder), ["2026-020 Roux c. Petit", "2026-014 Dupont c. Dupont"]);
  assert.equal(matchCases(["Notaire Blanc"], cases)[0].reason, "Notaire Blanc (tiers)");
  assert.equal(matchCases(["Inconnu"], cases).length, 0);
});

const mail = (over: Partial<ImportedMail>): ImportedMail => ({
  messageId: "<x>", folder: "f", msg: "m.eml", attachments: [], subject: "RG 26/01234", senderName: "", senderEmail: "",
  to: [], cc: [], when: "2026-12-01T10:00:00", outgoing: false, body: "", ...over,
});
const emails = new Map([["martin@avocat.fr", "Me Martin"], ["jean@dupont.fr", "Jean Dupont"], ["moi@cabinet.fr", "Me Florent"]]);

test("suggestion : adresse de l'expéditeur (reçu), des destinataires (envoyé) ; rien d'autre (objet, RG ignorés)", () => {
  const ctx = { inbox: "00 A classer", emailToPerson: emails, cases, today: "2026-12-09", now: "2026-12-09T10:00" };
  assert.deepEqual(suggestCase(mail({ senderEmail: "Jean@Dupont.fr" }), ctx), { folder: "2026-014 Dupont c. Dupont", reason: "expéditeur Jean Dupont (client)" });
  const sent = mail({ outgoing: true, senderEmail: "moi@cabinet.fr", to: [{ name: "", email: "martin@avocat.fr" }] });
  assert.deepEqual(keyCorrespondents(sent, emails), ["Me Martin"]);
  assert.equal(suggestCase(sent, ctx)?.reason, "destinataire Me Martin (avocat adverse)");
  assert.equal(suggestCase(mail({ senderEmail: "x@y.fr", subject: "Dupont c. Dupont RG 26/01234" }), ctx), null);
});

test("nom de fiche d'un lien", () => {
  assert.equal(linkedName("[[40 Personnes/Avocats/Me Martin|Me Martin]]"), "Me Martin");
  assert.equal(linkedName("[[Jean Dupont]]"), "Jean Dupont");
  assert.equal(linkedName("Greffe <g@j.fr>"), "");
});

test("assistant : fichiers techniques, description de pièce, partie, aperçu", () => {
  for (const n of ["winmail.dat", "invite.ics", "Me Martin.vcf", "smime.p7s"]) assert.ok(isTechnicalFile(n), n);
  for (const n of ["Conclusions.pdf", "contrat.p7m", "photo.jpg"]) assert.ok(!isTechnicalFile(n), n);
  assert.equal(pieceDescription("2026-11-27 Avis_d_imposition_2025.pdf"), "Avis d imposition 2025");
  assert.equal(pieceDescription("Livret de famille.PDF"), "Livret de famille");
  assert.equal(defaultPartie(true, { role: "avocat adverse" }), "adverse");
  assert.equal(defaultPartie(true, { role: "partie adverse" }), "adverse");
  assert.equal(defaultPartie(true, { role: "client" }), "nous");
  assert.equal(defaultPartie(true, null), "nous");
  assert.equal(defaultPartie(false, { role: "avocat adverse" }), "nous", "courriel envoyé : nos pièces");
  assert.ok(previewable("PDF") && previewable("jpeg") && !previewable("docx"));
});

test("correspondants d'un courriel : en-têtes, puis message transféré ; cabinet écarté, sans doublon", () => {
  assert.deepEqual(parseAddresses('Jean Dupont <Jean@Dupont.fr>; [[Me Martin]], x@y.fr'), [
    { name: "Jean Dupont", email: "jean@dupont.fr" },
    { name: "Me Martin", email: "" },
    { name: "", email: "x@y.fr" },
  ]);
  const fm = { sens: "entrant", de: "confrere@exemple.fr", a: ["moi@cabinet.fr"], cc: [] };
  const body = "> De : Paul Martin <martin@avocat.fr>\n> Envoyé : lundi\n> À : Confrère <confrere@exemple.fr>\n> Objet : dossier";
  assert.deepEqual(mailCorrespondents(fm, body, ["moi@cabinet.fr"]), [
    { name: "", email: "confrere@exemple.fr", where: "expéditeur" },
    { name: "Paul Martin", email: "martin@avocat.fr", where: "message transféré" },
  ]);
});

test("dossiers proposés : par l'adresse, sinon par le nom de la fiche ; dans l'ordre des correspondants, raison donnée", () => {
  const people = [
    { name: "", email: "inconnu@exemple.fr", where: "expéditeur" },
    { name: "Paul Martin", email: "martin@avocat.fr", where: "message transféré" },
    { name: "Jean DUPONT", email: "", where: "en copie" },
  ];
  const props = proposeCases(people, emails, ["Me Martin", "Jean Dupont"], cases);
  assert.deepEqual(props.map((m) => m.folder), ["2026-020 Roux c. Petit", "2026-014 Dupont c. Dupont", "2025-031 Dupont c. Durand"]);
  assert.equal(props[0].reason, "Me Martin (avocat adverse), message transféré (martin@avocat.fr)");
  assert.equal(props[2].reason, "Jean Dupont (client), en copie");
  assert.equal(proposeCases([{ name: "Martin", email: "", where: "expéditeur" }], new Map(), ["Me Martin"], cases)[0].folder, "2026-020 Roux c. Petit", "« Me » ignoré");
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { CaseCandidate, CaseIndex, mailCorrespondents, matchCase, nameWords, parseAddresses, refInSubject, splitFolder } from "../src/case-match";
import { ImportedMail, suggestCase } from "../src/import";

// Le dossier d'un courriel (src/case-match.ts) : objet, correspondants, noms des parties. Données fictives.

const cases: CaseCandidate[] = [
  { folder: "2025-031 Dupont c. Durand", open: false, contacts: new Map([["Jean Dupont", "client" as const]]) },
  {
    folder: "2026-014 Dupont c. Dupont",
    open: true,
    contacts: new Map([["Jean Dupont", "client" as const], ["Me Martin", "avocat adverse" as const], ["Notaire Blanc", "tiers" as const]]),
    refs: ["26/01234"],
  },
  { folder: "2026-020 Roux c. Petit", open: true, contacts: new Map([["Me Martin", "avocat adverse" as const], ["Claire Petitjean", "partie adverse" as const]]) },
];
const emails = new Map([["martin@avocat.fr", "Me Martin"], ["jean@dupont.fr", "Jean Dupont"]]);
const index: CaseIndex = { cases, emailToPerson: emails, personNames: ["Me Martin", "Jean Dupont", "Notaire Blanc"] };
const who = (email: string, where: "expéditeur" | "message transféré" | "en copie" = "expéditeur", name = "") => ({ email, name, where });

test("adresses : « Nom <adresse> », adresse seule, lien de fiche", () => {
  assert.deepEqual(parseAddresses("Jean Dupont <Jean@Dupont.fr>; [[Me Martin]], x@y.fr"), [
    { name: "Jean Dupont", email: "jean@dupont.fr" },
    { name: "Me Martin", email: "" },
    { name: "", email: "x@y.fr" },
  ]);
});

test("correspondants : en-têtes, puis message transféré ; cabinet écarté, sans doublon", () => {
  const fm = { sens: "entrant", de: "confrere@exemple.fr", a: ["moi@cabinet.fr"], cc: [] };
  const body = "> De : Paul Martin <martin@avocat.fr>\n> Envoyé : lundi\n> À : Confrère <confrere@exemple.fr>\n> Objet : dossier";
  assert.deepEqual(mailCorrespondents(fm, body, ["moi@cabinet.fr"]), [
    { name: "", email: "confrere@exemple.fr", where: "expéditeur" },
    { name: "Paul Martin", email: "martin@avocat.fr", where: "message transféré" },
  ]);
});

test("objet : numéro du dossier ou RG (séparateurs indifférents), mots des parties", () => {
  assert.deepEqual(splitFolder("2026-014 Dupont c. Dupont"), { numero: "2026-014", title: "Dupont c. Dupont" });
  assert.ok(refInSubject("2026-014", "Votre dossier 2026/014 : pièces"));
  assert.ok(refInSubject("26/01234", "RG 26 / 01234"));
  assert.ok(!refInSubject("2026-014", "réf. 20260140"), "pas au milieu d'un autre nombre");
  assert.deepEqual(nameWords("TR: Dossier Dupont c. SCI Les Tilleuls"), ["dupont", "tilleuls"]);
});

test("matchCase : la référence dans l'objet l'emporte ; raisons en clair ; rôle du correspondant", () => {
  const byRef = matchCase({ correspondents: [], subject: "Audience RG 26/01234" }, index);
  assert.equal(byRef[0].folder, "2026-014 Dupont c. Dupont");
  assert.equal(byRef[0].reason, "RG 26/01234 dans l'objet");
  assert.equal(byRef[0].role, null);

  // l'avocat adverse de deux dossiers : l'objet (nom d'une partie) départage
  const m = matchCase({ correspondents: [who("martin@avocat.fr")], subject: "Conclusions Petitjean" }, index);
  assert.deepEqual(m.map((x) => x.folder), ["2026-020 Roux c. Petit", "2026-014 Dupont c. Dupont"]);
  assert.equal(m[0].reason, "Me Martin (avocat adverse), expéditeur (martin@avocat.fr) ; « petitjean » dans l'objet");
  assert.equal(m[0].role, "avocat adverse");
});

test("matchCase : expéditeur d'un message transféré, par l'adresse ou par le nom (« Me » ignoré) ; dossiers ouverts d'abord", () => {
  const fwd = matchCase({ correspondents: [who("inconnu@exemple.fr"), who("", "message transféré", "Jean DUPONT")], subject: "TR: pièces" }, index);
  assert.deepEqual(fwd.map((x) => x.folder), ["2026-014 Dupont c. Dupont", "2025-031 Dupont c. Durand"], "clos en dernier");
  assert.equal(matchCase({ correspondents: [who("", "en copie", "Martin")], subject: "" }, index)[0].folder, "2026-020 Roux c. Petit");
  assert.equal(matchCase({ correspondents: [who("x@y.fr")], subject: "Bonjour" }, index).length, 0);
});

const mail = (over: Partial<ImportedMail>): ImportedMail => ({
  messageId: "<x>", folder: "f", msg: "m.eml", attachments: [], subject: "", senderName: "", senderEmail: "",
  to: [], cc: [], when: "2026-12-01T10:00:00", outgoing: false, body: "", ...over,
});

test("import : dossier suggéré d'après l'expéditeur (reçu), les destinataires (envoyé) et l'objet", () => {
  const ctx = { inbox: "00 A classer", emailToPerson: emails, cases, today: "2026-12-09", now: "2026-12-09T10:00" };
  assert.deepEqual(suggestCase(mail({ senderEmail: "Jean@Dupont.fr" }), ctx), { folder: "2026-014 Dupont c. Dupont", reason: "Jean Dupont (client), expéditeur (jean@dupont.fr)" });
  const sent = mail({ outgoing: true, senderEmail: "moi@cabinet.fr", to: [{ name: "", email: "martin@avocat.fr" }] });
  assert.equal(suggestCase(sent, ctx)?.reason, "Me Martin (avocat adverse), destinataire (martin@avocat.fr)");
  assert.equal(suggestCase(mail({ senderEmail: "x@y.fr", subject: "Dupont c. Dupont RG 26/01234" }), ctx)?.folder, "2026-014 Dupont c. Dupont");
});

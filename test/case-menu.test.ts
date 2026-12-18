import { test } from "node:test";
import * as assert from "node:assert/strict";
import { caseMenuEntries, caseZoneOf } from "../src/actions/case-menu";
import { draftFolderName } from "../src/facturation";
import { DEFAULT_SETTINGS } from "../src/settings";

const s = { ...DEFAULT_SETTINGS };
const D = "10 Dossiers/2026-014 Dupont c. Dupont";
const zone = (p: string, folder: boolean) => caseZoneOf(p, s, folder)?.zone ?? null;

test("clic droit : zone du dossier cliquée", () => {
  assert.deepEqual(caseZoneOf(D, s, true), { caseFolder: "2026-014 Dupont c. Dupont", zone: "racine" });
  assert.equal(zone(`${D}/_Dossier.md`, false), "racine");
  assert.equal(zone(`${D}/Agenda`, true), "agenda");
  assert.equal(zone(`${D}/Agenda/2026-12-01 Échéance - Conclusions.md`, false), "agenda");
  assert.equal(zone(`${D}/Correspondance/pièces jointes/x.pdf`, false), "correspondance");
  assert.equal(zone(`${D}/Facturation`, true), "facturation");
  assert.equal(zone(`${D}/Notes/2026-01-20 Rendez-vous.md`, false), "notes");
  assert.equal(zone(`${D}/Pièces/2018-01-25 Livret de famille/_Piece.md`, false), "pieces");
  assert.equal(zone(`${D}/Procédures/2026-02-20 Divorce - JAF Lyon/Actes/x/x.md`, false), "procedures");
});

test("clic droit : hors dossier ou sous-dossier non standard → pas de menu de dossier", () => {
  assert.equal(zone("10 Dossiers", true), null);
  assert.equal(zone("10 Dossiers/fichier.md", false), null);
  assert.equal(zone(`${D}/Divers`, true), null);
  assert.equal(zone(`${D}/Divers/note.md`, false), null);
  assert.equal(zone("40 Personnes/Clients/Jean Dupont.md", false), null);
  // le sous-dossier d'agenda suit le réglage
  assert.equal(caseZoneOf(`${D}/Calendrier`, { ...s, agendaSubfolder: "Calendrier" }, true)?.zone, "agenda");
});

test("clic droit sur un acte : « Nouvel acte » seulement sur le conteneur Actes/, pas sur un acte précis ni ses sous-éléments", () => {
  const plugin = { settings: s } as unknown as Parameters<typeof caseMenuEntries>[0];
  const titles = (p: string, f: boolean) => caseMenuEntries(plugin, p, f).map((e) => e.title);
  assert.ok(titles(`${D}/Actes`, true).includes("Nouvel acte …"), "le conteneur Actes/ propose Nouvel acte");
  const acte = `${D}/Actes/2026-12-06 Requête n°2 (nous)`;
  assert.deepEqual(titles(acte, true), [], "dossier d'acte : pas de Nouvel acte");
  assert.deepEqual(titles(`${acte}/_Acte.md`, false), []);
  assert.deepEqual(titles(`${acte}/Bordereau des pièces.md`, false), []);
  assert.deepEqual(titles(`${acte}/Correspondances.md`, false), []);
  assert.deepEqual(titles(`${acte}/2026-12-06 Requête n°2 (nous).pdf`, false), []);
  assert.deepEqual(titles(`${D}/Actes/2026-12-06 Requête n°2 (nous).md`, false), [], "note plate (ancien format) : pas de Nouvel acte");
});

test("facture : nom de la note", () => {
  assert.equal(draftFolderName("Honoraires divorce"), "Brouillon Honoraires divorce");
  assert.equal(draftFolderName(" Provision 2026/1 "), "Brouillon Provision 2026-1");
  assert.equal(draftFolderName(""), "Brouillon facture");
});

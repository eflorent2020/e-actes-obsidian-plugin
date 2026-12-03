import { test } from "node:test";
import * as assert from "node:assert/strict";
import { caseAgendaDates } from "../src/agenda";
import { buildOutlookEvents } from "../src/outlook-calendar";
import { agendaItem } from "./helpers";

const CASE = "2026-014 Dupont c. Dupont";
const TODAY = "2026-12-03";

test("dates recopiées dans _Dossier.md : prochaine audience / échéance, plus ancien retard", () => {
  const items = [
    agendaItem({ kind: "audience", date: "2026-12-10", statut: "à venir" }),
    agendaItem({ kind: "audience", date: "2026-12-05", statut: "à venir" }),
    agendaItem({ kind: "audience", date: "2026-12-04", statut: "renvoyée" }), // inactive
    agendaItem({ kind: "echeance", date: "2026-12-03", statut: "à faire" }), // aujourd'hui = à venir
    agendaItem({ kind: "echeance", date: "2026-11-20", statut: "à faire" }),
    agendaItem({ kind: "echeance", date: "2026-11-25", statut: "à faire" }),
    agendaItem({ kind: "echeance", date: "2026-11-01", statut: "fait" }), // inactive
    agendaItem({ kind: "echeance", date: "2026-12-04", statut: "à faire", caseFolder: "autre" }), // autre dossier
  ];
  assert.deepEqual(caseAgendaDates(items, CASE, TODAY), {
    prochaine_audience: "2026-12-05",
    prochaine_echeance: "2026-12-03",
    echeance_en_retard: "2026-11-20",
  });
});

test("sans agenda actif : tout à null", () => {
  assert.deepEqual(caseAgendaDates([agendaItem({ date: "2026-12-10", statut: "fait" })], CASE, TODAY), {
    prochaine_audience: null,
    prochaine_echeance: null,
    echeance_en_retard: null,
  });
});

const opts = { anonymize: false, hearingDurationMinutes: 60, vaultName: "Coffre" };

test("Outlook : audience à heure fixe, rappel la veille à la même heure", () => {
  const [ev] = buildOutlookEvents(
    [agendaItem({ kind: "audience", date: "2026-12-10", heure: "9:30", statut: "à venir", prochainRappel: "2026-12-09", juridiction: "JAF Lyon", salle: "3" })],
    opts,
    TODAY
  );
  assert.equal(ev.allDay, false);
  assert.equal(ev.start, "2026-12-10T09:30");
  assert.equal(ev.end, "2026-12-10T10:30");
  assert.equal(ev.reminderMinutes, 1440);
  assert.equal(ev.location, "JAF Lyon, 3");
  assert.equal(ev.busy, true);
});

test("Outlook : échéance fatale = journée entière, importance haute, rappel à 9 h la veille", () => {
  const [ev] = buildOutlookEvents(
    [agendaItem({ date: "2026-12-10", statut: "à faire", criticite: "fatale", prochainRappel: "2026-12-09" })],
    opts,
    TODAY
  );
  assert.equal(ev.allDay, true);
  assert.equal(ev.start, "2026-12-10T00:00");
  assert.equal(ev.end, "2026-12-11T00:00");
  assert.equal(ev.importance, 2);
  assert.equal(ev.reminderMinutes, 1440 - 9 * 60);
  assert.match(ev.subject, /FATALE/);
});

test("Outlook : anonymisation (pas de nom de client, ni lieu, ni détail)", () => {
  const [ev] = buildOutlookEvents([agendaItem({ date: "2026-12-10", statut: "à faire", titre: "Conclusions Dupont" })], { ...opts, anonymize: true }, TODAY);
  assert.ok(!ev.subject.includes("Dupont"));
  assert.ok(!ev.body.includes("Dupont"));
  assert.equal(ev.location, "");
});

test("Outlook : éléments inactifs ou trop anciens exclus", () => {
  const evs = buildOutlookEvents(
    [agendaItem({ date: "2026-12-10", statut: "fait" }), agendaItem({ date: "2026-10-01", statut: "à faire" }), agendaItem({ date: null, statut: "à faire" })],
    opts,
    TODAY
  );
  assert.equal(evs.length, 0);
});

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

// ---------------------------------------------------------------- événements communs .ics / Outlook (src/calendar-events.ts)

import { afterMinutes, calendarEvents } from "../src/calendar-events";
import { buildIcs } from "../src/ics";

const CAL = { anonymize: false, hearingDurationMinutes: 90, vaultName: "Coffre" };

test("afterMinutes : fin d'audience, passage au lendemain", () => {
  assert.deepEqual(afterMinutes("2026-12-04", "09:30", 90), { date: "2026-12-04", time: "11:00" });
  assert.deepEqual(afterMinutes("2026-12-31", "23:30", 90), { date: "2027-01-01", time: "01:00" });
});

test("calendarEvents : actives et datées, 30 jours passés au plus ; journée entière sauf audience à l'heure ; importance", () => {
  const evs = calendarEvents(
    [
      agendaItem({ path: "a.md", date: "2026-12-10", statut: "à faire", criticite: "fatale" }),
      agendaItem({ path: "b.md", date: "2026-12-10", statut: "fait" }),
      agendaItem({ path: "c.md", date: "2026-11-02", statut: "à faire" }),
      agendaItem({ path: "d.md", date: "2026-11-03", statut: "à faire", criticite: "interne" }),
      agendaItem({ path: "e.md", date: null, statut: "à faire" }),
      agendaItem({ path: "f.md", kind: "audience", date: "2026-12-04", heure: "9:30", statut: "à venir", juridiction: "JAF Lyon", salle: "3" }),
    ],
    CAL,
    TODAY
  );
  assert.deepEqual(evs.map((e) => e.id), ["a.md", "d.md", "f.md"], "fait, plus de 30 jours, sans date : écartés");
  assert.deepEqual(evs.map((e) => e.level), ["high", "low", "normal"]);
  assert.deepEqual([evs[0].timed, evs[0].end], [false, { date: "2026-12-11", time: "" }]);
  assert.deepEqual([evs[2].timed, evs[2].start, evs[2].end, evs[2].location], [true, { date: "2026-12-04", time: "09:30" }, { date: "2026-12-04", time: "11:00" }, "JAF Lyon, 3"]);
  const anon = calendarEvents([agendaItem({ date: "2026-12-10", statut: "à faire", nature: "CCLS" })], { ...CAL, anonymize: true }, TODAY)[0];
  assert.deepEqual([anon.summary, anon.description, anon.location], ["[Échéance] 2026-014 - CCLS", [], ""]);
});

test("buildIcs : audience minutée, échéance journée entière avec priorité et alarmes", () => {
  const ics = buildIcs(
    [
      agendaItem({ path: "a.md", date: "2026-12-10", statut: "à faire", criticite: "fatale", rappels: [1, 0], titre: "Conclusions, n°2" }),
      agendaItem({ path: "f.md", kind: "audience", date: "2026-12-04", heure: "09:30", statut: "à venir" }),
    ],
    CAL,
    TODAY
  );
  assert.match(ics, /DTSTART;VALUE=DATE:20261210\r\nDTEND;VALUE=DATE:20261211\r\nTRANSP:TRANSPARENT\r\nSUMMARY:\[Échéance ⚠ FATALE\] 2026-014 - Conclusions\\, n°2/);
  assert.match(ics, /PRIORITY:1\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:[^\r]*\r\nTRIGGER:-P1D\r\nEND:VALARM\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:[^\r]*\r\nTRIGGER:PT0S/);
  assert.match(ics, /DTSTART:20261204T093000\r\nDTEND:20261204T110000/);
  assert.ok(!ics.split("BEGIN:VEVENT")[2].includes("PRIORITY"), "pas de priorité pour une audience");
});

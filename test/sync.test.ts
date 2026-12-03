import { test } from "node:test";
import * as assert from "node:assert/strict";
import { dueReminders } from "../src/sync/reminders";
import { statusSummary } from "../src/sync/status-bar";
import { isAbsolutePath } from "../src/sync/ics-export";
import { formatLogLine } from "../src/core/journal";
import { agendaItem } from "./helpers";

const TODAY = "2026-12-03";
const P = "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/x.md";

test("rappels : seuil J-1 atteint → un rappel, puis plus rien le même jour", () => {
  const it = agendaItem({ date: "2026-12-04", statut: "à faire", rappels: [1, 0], titre: "Conclusions" });
  const r1 = dueReminders([it], {}, TODAY, false);
  assert.equal(r1.messages.length, 1);
  assert.match(r1.messages[0].text, /J-1 · 2026-014 · Conclusions/);
  assert.equal(r1.notified[`${P}|2026-12-04|1`], TODAY);
  assert.ok(r1.changed);
  const r2 = dueReminders([it], r1.notified, TODAY, false);
  assert.equal(r2.messages.length, 0);
  assert.equal(r2.changed, false);
});

test("rappels : jour J, icône fatale ; audience 🏛", () => {
  const fatal = agendaItem({ date: TODAY, statut: "à faire", rappels: [1, 0], criticite: "fatale" });
  const aud = agendaItem({ kind: "audience", date: TODAY, statut: "à venir", rappels: [1], path: "a.md" });
  const r = dueReminders([fatal, aud], {}, TODAY, false);
  assert.match(r.messages[0].text, /^⚠ AUJOURD'HUI/);
  assert.ok(r.messages[0].fatal);
  assert.match(r.messages[1].text, /^🏛 AUJOURD'HUI/);
});

test("rappels : échéance en retard signalée une fois par jour ; audience passée ignorée", () => {
  const late = agendaItem({ date: "2026-11-30", statut: "à faire" });
  const aud = agendaItem({ kind: "audience", date: "2026-11-30", statut: "à venir", path: "a.md" });
  const r = dueReminders([late, aud], {}, TODAY, false);
  assert.equal(r.messages.length, 1);
  assert.match(r.messages[0].text, /EN RETARD \(J\+3\)/);
  assert.equal(dueReminders([late], r.notified, TODAY, false).messages.length, 0);
  assert.equal(dueReminders([late], r.notified, TODAY, true).messages.length, 1, "vérification manuelle : réaffiché");
});

test("rappels : seuil pas encore atteint, ou note inactive → rien", () => {
  const far = agendaItem({ date: "2026-12-20", statut: "à faire", rappels: [1, 0] });
  const done = agendaItem({ date: TODAY, statut: "fait", rappels: [0] });
  assert.equal(dueReminders([far, done], {}, TODAY, false).messages.length, 0);
});

test("rappels : entrées de plus de 120 jours oubliées", () => {
  const r = dueReminders([], { vieux: "2026-07-01", recent: "2026-11-01" }, TODAY, false);
  assert.deepEqual(Object.keys(r.notified), ["recent"]);
  assert.ok(r.changed);
});

test("barre d'état", () => {
  const items = [
    agendaItem({ date: "2026-11-30", statut: "à faire" }),
    agendaItem({ date: "2026-12-05", statut: "à faire" }),
    agendaItem({ kind: "audience", date: "2026-12-10", statut: "à venir" }),
    agendaItem({ date: "2026-12-30", statut: "à faire" }),
  ];
  assert.deepEqual(statusSummary(items, TODAY, 2), { text: "⚖ 1 en retard · 2 cette semaine · ✉ 2 à envoyer dans Outlook", late: 1 });
  assert.deepEqual(statusSummary([], TODAY, 0), { text: "⚖ agenda à jour", late: 0 });
});

test("export .ics : chemin absolu hors du coffre ou relatif au coffre", () => {
  assert.ok(isAbsolutePath("C:\\Users\\agenda.ics"));
  assert.ok(isAbsolutePath("/home/x/agenda.ics"));
  assert.ok(isAbsolutePath("\\\\serveur\\partage\\agenda.ics"));
  assert.ok(!isAbsolutePath("agenda.ics"));
  assert.ok(!isAbsolutePath("20 Tableaux de bord/agenda.ics"));
});

test("ligne du journal", () => {
  const d = new Date("2026-12-03T10:00:00.000Z");
  assert.equal(formatLogLine("warn", "réglages", "chemins réparés", undefined, d), "2026-12-03T10:00:00.000Z [WARN] réglages : chemins réparés\n");
  const e = new Error("boum");
  e.stack = undefined;
  assert.equal(formatLogLine("error", "sync", "erreur", e, d), "2026-12-03T10:00:00.000Z [ERROR] sync : erreur | Error: boum\n");
});

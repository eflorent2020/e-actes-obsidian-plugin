import { test } from "node:test";
import * as assert from "node:assert/strict";
import { addMonths, itemClass, itemLabel, itemsByDay, mondayOf, monthGrid, periodTitle, shiftAnchor, weekDays, withCalendarView } from "../src/agenda-calendar";
import { agendaItem } from "./helpers";

// Vue « Calendrier » d'Agenda.base (src/agenda-calendar.ts) : grilles, navigation, tri, couleurs, ajout au .base.

test("mondayOf / weekDays : semaine du lundi au dimanche, à cheval sur deux années", () => {
  assert.equal(mondayOf("2026-12-31"), "2026-12-28"); // jeudi
  assert.equal(mondayOf("2027-01-03"), "2026-12-28"); // dimanche
  assert.equal(mondayOf("2026-12-28"), "2026-12-28"); // lundi
  assert.deepEqual(weekDays("2026-12-31"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
});

test("monthGrid : 42 jours depuis le lundi de la semaine du 1er", () => {
  const g = monthGrid("2026-12-15"); // 1er décembre 2026 : mardi
  assert.equal(g.length, 42);
  assert.equal(g[0], "2026-11-30");
  assert.equal(g[1], "2026-12-01");
  assert.equal(g[41], "2027-01-10");
  assert.equal(monthGrid("2027-02-01")[0], "2027-02-01"); // 1er février 2027 : lundi
});

test("addMonths / shiftAnchor : fin de mois ramenée, changement d'année ; semaine = 7 jours", () => {
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(addMonths("2026-12-15", 1), "2027-01-15");
  assert.equal(addMonths("2027-01-15", -1), "2026-12-15");
  assert.equal(shiftAnchor("2026-12-31", "mois", 1), "2027-01-31");
  assert.equal(shiftAnchor("2026-12-31", "semaine", -1), "2026-12-24");
});

test("periodTitle : mois, ou semaine du lundi au dimanche", () => {
  assert.equal(periodTitle("2026-12-15", "mois", "fr-FR"), "décembre 2026");
  assert.equal(periodTitle("2026-12-31", "semaine", "fr-FR"), "28 déc. – 3 janv. 2027");
});

test("itemsByDay : par jour, actifs d'abord par heure (sans heure en tête), sans date ignoré", () => {
  const items = [
    agendaItem({ date: "2026-12-31", heure: "14:00", titre: "B", kind: "audience", statut: "à venir" }),
    agendaItem({ date: "2026-12-31", titre: "Fait", statut: "fait" }),
    agendaItem({ date: "2026-12-31", titre: "A", statut: "à faire" }),
    agendaItem({ date: "2026-12-31", heure: "09:30", titre: "C", kind: "audience", statut: "" }),
    agendaItem({ date: null, titre: "Sans date" }),
  ];
  const m = itemsByDay(items);
  assert.deepEqual([...m.keys()], ["2026-12-31"]);
  assert.deepEqual(m.get("2026-12-31")!.map((i) => i.titre), ["A", "C", "B", "Fait"]);
});

test("itemClass / itemLabel : criticité, audience, retard, fait ; heure + numéro de dossier + titre", () => {
  const today = "2026-12-31";
  assert.equal(itemClass(agendaItem({ date: today, criticite: "fatale", statut: "à faire" }), today), "is-fatale");
  assert.equal(itemClass(agendaItem({ date: today, criticite: "", statut: "" }), today), "is-importante");
  assert.equal(itemClass(agendaItem({ date: "2026-12-30", criticite: "interne", statut: "à faire" }), today), "is-late");
  assert.equal(itemClass(agendaItem({ date: "2026-12-30", kind: "audience", statut: "à venir" }), today), "is-audience");
  assert.equal(itemClass(agendaItem({ date: today, statut: "fait" }), today), "is-done");
  assert.equal(itemLabel(agendaItem({ heure: "09:30", titre: "Plaidoirie" })), "09:30 2026-014 Plaidoirie");
  assert.equal(itemLabel(agendaItem({ caseFolder: null, titre: "TVA" })), "TVA");
});

test("withCalendarView : onglet en premier (vue par défaut), ajouté ou déplacé avec ses réglages ; déjà premier : rien", () => {
  const doc = { filters: { and: ["x"] }, views: [{ type: "table", name: "7 prochains jours" }] };
  const next = withCalendarView(doc)!;
  assert.deepEqual(next.views, [{ type: "alex-calendrier", name: "Calendrier" }, { type: "table", name: "7 prochains jours" }]);
  assert.deepEqual(next.filters, doc.filters);
  assert.equal(doc.views.length, 1, "document d'origine inchangé");
  assert.equal(withCalendarView(next), null);
  // ajouté en dernier par une version précédente, mode « semaine » choisi : remis en tête tel quel
  const last = { views: [{ type: "table", name: "A" }, { type: "table", name: "B" }, { type: "alex-calendrier", name: "Calendrier", mode: "semaine" }] };
  assert.deepEqual(withCalendarView(last)!.views, [{ type: "alex-calendrier", name: "Calendrier", mode: "semaine" }, { type: "table", name: "A" }, { type: "table", name: "B" }]);
  assert.equal(withCalendarView({}), null);
});

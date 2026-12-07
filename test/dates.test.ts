import { test } from "node:test";
import * as assert from "node:assert/strict";
import { computeDeadline, formatDate, formatDateLong, holidays, nonWorkingReason, parseUnit, weekdayName } from "../src/dates";
import { setAppLocale } from "../src/locale";

// Calcul des délais (art. 641 et 642 CPC) : une erreur ici peut faire manquer un délai fatal.

test("jours fériés mobiles : Pâques 2026 = 5 avril, 2025 = 20 avril", () => {
  const h26 = holidays(2026, false);
  assert.equal(h26.get("2026-04-06"), "lundi de Pâques");
  assert.equal(h26.get("2026-05-14"), "Ascension");
  assert.equal(h26.get("2026-05-25"), "lundi de Pentecôte");
  const h25 = holidays(2025, false);
  assert.equal(h25.get("2025-04-21"), "lundi de Pâques");
  assert.equal(h25.get("2025-05-29"), "Ascension");
  assert.equal(h25.get("2025-06-09"), "lundi de Pentecôte");
  assert.equal(h26.size, 11);
});

test("Alsace-Moselle : Vendredi saint et Saint-Étienne en plus", () => {
  const h = holidays(2026, true);
  assert.ok(h.get("2026-04-03")?.startsWith("Vendredi saint"));
  assert.ok(h.get("2026-12-26")?.startsWith("Saint-Étienne"));
  assert.equal(h.size, 13);
});

test("jours non ouvrables", () => {
  assert.equal(nonWorkingReason("2026-02-28", false), "samedi");
  assert.equal(nonWorkingReason("2026-03-01", false), "dimanche");
  assert.match(nonWorkingReason("2026-05-08", false) ?? "", /victoire 1945/);
  assert.equal(nonWorkingReason("2026-03-02", false), null);
});

test("délai en jours, sans prorogation (art. 641)", () => {
  const r = computeDeadline("2026-04-21", 15, "jours", false)!;
  assert.equal(r.brut, "2026-05-06");
  assert.equal(r.final, "2026-05-06");
});

test("délai en jours expirant un jour férié puis un week-end : prorogé au lundi (art. 642)", () => {
  const r = computeDeadline("2026-04-23", 15, "jours", false)!;
  assert.equal(r.brut, "2026-05-08"); // vendredi 8 mai, férié
  assert.equal(r.final, "2026-05-11");
});

test("délai en mois : même quantième, à défaut dernier jour du mois, puis prorogation", () => {
  const r = computeDeadline("2026-01-31", 1, "mois", false)!;
  assert.equal(r.brut, "2026-02-28"); // samedi
  assert.equal(r.final, "2026-03-02");
});

test("délai en années depuis un 29 février", () => {
  const r = computeDeadline("2024-02-29", 1, "ans", false)!;
  assert.equal(r.brut, "2025-02-28");
  assert.equal(r.final, "2025-02-28");
});

test("Alsace-Moselle : Vendredi saint + week-end + lundi de Pâques", () => {
  assert.equal(computeDeadline("2026-03-27", 7, "jours", false)!.final, "2026-04-03");
  assert.equal(computeDeadline("2026-03-27", 7, "jours", true)!.final, "2026-04-07");
});

test("entrées invalides", () => {
  assert.equal(computeDeadline("pas une date", 1, "mois", false), null);
  assert.equal(computeDeadline("2026-01-01", -1, "jours", false), null);
  assert.equal(parseUnit("Semaines"), "semaines");
  assert.equal(parseUnit("années"), "ans");
  assert.equal(parseUnit("heures"), null);
});

test("formatDateLong : date en toutes lettres, « 1er » pour le premier du mois, entrée invalide telle quelle", () => {
  assert.equal(formatDateLong("1959-11-15"), "15 novembre 1959");
  assert.equal(formatDateLong("1959-11-01"), "1er novembre 1959");
  assert.equal(formatDateLong("2024-02-29"), "29 février 2024");
  assert.equal(formatDateLong("2026-02-29"), "2026-02-29"); // date inexistante
  assert.equal(formatDateLong("15/11/1959"), "15/11/1959");
  assert.equal(formatDateLong(""), "");
});

test("formatDate / weekdayName : format court et nom du jour selon la locale (fr par défaut)", () => {
  assert.equal(formatDate("1959-11-15"), "15/11/1959");
  assert.equal(weekdayName("1959-11-15"), "dimanche");
  assert.equal(formatDate("pas une date"), "pas une date");
  assert.equal(weekdayName(""), "");
});

test("locale explicite ou courante : le format suit la langue ; « 1er » réservé au français", () => {
  assert.equal(formatDate("1959-11-15", "en-US"), "11/15/1959");
  assert.equal(formatDateLong("1959-11-15", "en-US"), "November 15, 1959");
  assert.equal(formatDateLong("1959-11-01", "en-US"), "November 1, 1959");
  assert.equal(weekdayName("1959-11-15", "en-US"), "Sunday");
  setAppLocale("en-US");
  assert.equal(formatDate("1959-11-15"), "11/15/1959");
  assert.equal(formatDateLong("1959-11-15"), "November 15, 1959");
  setAppLocale("fr");
  assert.equal(formatDate("1959-11-15"), "15/11/1959");
});

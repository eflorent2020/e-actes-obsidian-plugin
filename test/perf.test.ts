import { test } from "node:test";
import * as assert from "node:assert/strict";
import { count, formatGauges, formatPerf, gauge, perfGauges, perfReport, perfStats, resetPerf, timed } from "../src/core/perf";

// Mesures de performance (src/core/perf.ts) : cumul, compteurs, promesses, tableau texte.

test("timed : cumule appels, total et max ; renvoie le résultat ; une exception est mesurée puis relancée", () => {
  resetPerf();
  assert.equal(timed("a", () => 42), 42);
  timed("a", () => 0);
  assert.throws(() => timed("a", () => { throw new Error("x"); }));
  const [a] = perfStats();
  assert.equal(a.label, "a");
  assert.equal(a.calls, 3);
  assert.ok(a.total >= 0 && a.max <= a.total);
});

test("timed : une promesse est mesurée à sa fin", async () => {
  resetPerf();
  const p = timed("async", () => new Promise<number>((r) => setTimeout(() => r(7), 20)));
  assert.equal(perfStats().length, 0);
  assert.equal(await p, 7);
  assert.ok(perfStats()[0].total >= 15);
});

test("perfStats : tri par durée totale puis par nombre d'appels ; count sans durée", () => {
  resetPerf();
  count("c");
  count("c");
  count("d");
  assert.deepEqual(perfStats().map((s) => [s.label, s.calls, s.total]), [["c", 2, 0], ["d", 1, 0]]);
});

test("formatPerf : en-tête, colonnes alignées, compteur sans durées, aucune mesure", () => {
  const rows = [
    { label: "sync · passe", calls: 4, total: 1000, max: 400, last: 100 },
    { label: "sync · demande (changed)", calls: 12, total: 0, max: 0, last: 0 },
  ];
  const out = formatPerf(rows, 0, 5 * 60000).split("\n");
  assert.match(out[0], /^Mesures sur 5 min/);
  assert.equal(out[2].trimEnd(), "mesure                    appels  total  moyenne  max");
  assert.equal(out[3], "sync · passe                   4   1000      250  400");
  assert.equal(out[4].trimEnd(), "sync · demande (changed)      12");
  assert.match(formatPerf([], 0, 0), /aucune mesure/);
});

test("gauge : dernière valeur par libellé, tri par libellé ; remise à zéro avec resetPerf", () => {
  resetPerf();
  gauge("règles CSS", 6467);
  gauge("règles CSS", 6470);
  gauge("fichiers", 41654);
  assert.deepEqual(perfGauges(), [["fichiers", 41654], ["règles CSS", 6470]]);
  resetPerf();
  assert.deepEqual(perfGauges(), []);
});

test("formatGauges : vide sans valeurs ; en-tête et colonnes alignées", () => {
  assert.equal(formatGauges([]), "");
  const out = formatGauges([["règles CSS", 6467]]).split("\n");
  assert.equal(out[0], "");
  assert.equal(out[1].trimEnd(), "valeur      dernière");
  assert.equal(out[2].trimEnd(), "règles CSS      6467");
});

test("perfReport : la section des valeurs instantanées suit le tableau des durées", () => {
  resetPerf();
  count("c");
  gauge("règles CSS", 3);
  const report = perfReport();
  assert.match(report, /valeur\s+dernière/);
  assert.match(report, /règles CSS\s+3/);
});

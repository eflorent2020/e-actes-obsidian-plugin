import { test } from "node:test";
import * as assert from "node:assert/strict";
import { CheckCache, checkCase, checkLinks } from "../src/checks";
import { DEFAULT_SETTINGS } from "../src/settings";
import { fakeVault } from "./helpers";
import { DirtyCases } from "../src/sync";

// Contrôles gardés en mémoire par affaire (src/checks.ts, CheckCache) : une passe ne recontrôle que les affaires
// modifiées ; le résultat doit rester celui de checkLinks sur tout le coffre.

const D = "10 Dossiers/2026-014 Dupont c. Dupont";
const E = "10 Dossiers/2026-015 Martin c. Martin";
const S = { ...DEFAULT_SETTINGS };

function vault() {
  return fakeVault({
    [`${D}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-014" } },
    [`${D}/Notes/2026-01-20 RDV.md`]: { fm: { type: "note", dossier: `[[${D}/_Dossier|2026-014]]` } },
    [`${E}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-015" } },
    [`${E}/Notes/2026-01-21 Appel.md`]: { fm: { type: "note", dossier: `[[${E}/_Dossier|2026-015]]` } },
    ["30 Agenda Cabinet/2026-12-11 Audience - Erreur.md"]: { fm: { type: "audience", dossier: "" } },
  });
}

const lines = (a: ReturnType<typeof checkLinks>) => a.map((x) => `${x.file.path} | ${x.key} | ${x.message}`).sort();
const fmOf = (file: unknown) => (file as { fm: Record<string, unknown> }).fm;

test("CheckCache : premier appel = tout le coffre, même résultat que checkLinks (affaires et hors affaire)", () => {
  const { app } = vault();
  const got = new CheckCache().run(app, S, new Set([D.split("/")[1]]));
  assert.deepEqual(lines(got), lines(checkLinks(app, S)));
  assert.ok(got.some((a) => a.file.path.startsWith("30 Agenda Cabinet/")), "anomalie hors affaire gardée");
});

test("CheckCache : seule l'affaire modifiée est recontrôlée ; les autres gardent leur résultat jusqu'à la passe complète", () => {
  const { app, file } = vault();
  const cache = new CheckCache();
  cache.run(app, S, null);
  fmOf(file(`${D}/_Dossier.md`)).numero_dossier = "2026-099"; // anomalie dans D
  fmOf(file(`${E}/_Dossier.md`)).numero_dossier = "2026-098"; // anomalie dans E, affaire non signalée
  const partial = cache.run(app, S, new Set(["2026-014 Dupont c. Dupont"]));
  assert.ok(partial.some((a) => a.file.path === `${D}/_Dossier.md` && a.key === "numero_dossier"), "D recontrôlée");
  assert.ok(!partial.some((a) => a.file.path === `${E}/_Dossier.md` && a.key === "numero_dossier"), "E : résultat gardé en mémoire");
  assert.deepEqual(lines(cache.run(app, S, null)), lines(checkLinks(app, S)), "passe complète : tout à jour");
});

test("CheckCache : anomalie corrigée retirée ; affaire disparue vidée ; invalidate → passe complète", () => {
  const { app, file } = vault();
  const cache = new CheckCache();
  fmOf(file(`${D}/_Dossier.md`)).numero_dossier = "2026-099";
  assert.ok(cache.run(app, S, null).some((a) => a.key === "numero_dossier"));
  fmOf(file(`${D}/_Dossier.md`)).numero_dossier = "2026-014";
  assert.ok(!cache.run(app, S, new Set(["2026-014 Dupont c. Dupont"])).some((a) => a.key === "numero_dossier"));
  assert.deepEqual(checkCase(app, S, "2099-001 Inconnue"), []);
  fmOf(file(`${E}/_Dossier.md`)).numero_dossier = "2026-098";
  cache.invalidate();
  assert.ok(cache.run(app, S, new Set()).some((a) => a.file.path === `${E}/_Dossier.md` && a.key === "numero_dossier"));
});

test("checkCase : seulement les notes de l'affaire, sous-dossiers compris", () => {
  const { app } = vault();
  const all = checkLinks(app, S).filter((a) => a.file.path.startsWith(`${D}/`));
  assert.deepEqual(lines(checkCase(app, S, "2026-014 Dupont c. Dupont")), lines(all));
});

test("DirtyCases : 1re passe complète ; affaires cumulées puis remises à zéro ; hors affaire, sans fichier ou forcé → tout", () => {
  const d = new DirtyCases();
  assert.equal(d.take(false), null, "démarrage : tout le coffre");
  assert.deepEqual(d.take(false), new Set(), "rien de changé");
  d.mark(["A"]);
  d.mark(["B", "A"]);
  assert.deepEqual(d.take(false), new Set(["A", "B"]));
  assert.deepEqual(d.take(false), new Set());
  d.mark(["A", null]);
  assert.equal(d.take(false), null, "fichier hors affaire");
  d.mark(null);
  assert.equal(d.take(false), null, "demande sans fichier");
  d.mark(["A"]);
  assert.equal(d.take(true), null, "intervalle / manuel");
  assert.deepEqual(d.take(false), new Set(), "remis à zéro après une passe forcée");
});

test("contrôles : tout le coffre en manuel, au premier intervalle du jour, ou quand tout est à refaire ; sinon les affaires modifiées", async () => {
  const { checksScope } = await import("../src/sync");
  const dirty = new Set(["2026-001 Dupont"]);
  assert.equal(checksScope(true, "manuelle", dirty, "2027-01-02", "2027-01-02"), null, "manuel");
  assert.equal(checksScope(false, "changed", null, "2027-01-02", "2027-01-02"), null, "tout à refaire (fin d'indexation, reprise)");
  assert.equal(checksScope(false, "intervalle", dirty, "2027-01-01", "2027-01-02"), null, "premier intervalle du jour");
  assert.equal(checksScope(false, "intervalle", dirty, "2027-01-02", "2027-01-02"), dirty, "intervalles suivants : affaires modifiées");
  assert.equal(checksScope(false, "changed", dirty, "", "2027-01-02"), dirty);
});

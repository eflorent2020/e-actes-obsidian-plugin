import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DEFAULT_SETTINGS, knownSettings, parseNumberList, persistedSettings } from "../src/settings";
import { ARBORESCENCE, systemPathMoved } from "../src/arborescence";
import { migrateSettings } from "../src/core/store";

test("réglages : clés inconnues retirées, clés manquantes complétées", () => {
  const s = knownSettings({ icsPath: "x.ics", vieilleCle: 1 }) as unknown as Record<string, unknown>;
  assert.equal(s.icsPath, "x.ics");
  assert.ok(!("vieilleCle" in s));
  assert.equal(s.mailMaxMb, DEFAULT_SETTINGS.mailMaxMb);
});

test("emplacements du coffre : toujours ceux d'ARBORESCENCE, jamais lus ni enregistrés dans data.json", () => {
  const s = knownSettings({ casesFolder: "Ancien", inboxFolder: "Autre" });
  assert.equal(s.casesFolder, ARBORESCENCE.casesFolder, "ancienne valeur de data.json ignorée");
  assert.equal(s.inboxFolder, ARBORESCENCE.inboxFolder);
  const saved = persistedSettings(s);
  for (const k of Object.keys(ARBORESCENCE)) assert.ok(!(k in saved), k);
  assert.equal(saved.icsPath, DEFAULT_SETTINGS.icsPath);
});

test("arborescence : renommage ou déplacement d'un dossier système repéré (lui-même ou un parent)", () => {
  assert.equal(systemPathMoved("10 Dossiers"), "10 Dossiers");
  assert.equal(systemPathMoved("60 Documentation"), "60 Documentation/Délais", "parent de catalogues");
  assert.equal(systemPathMoved("20 Tableaux de bord"), "20 Tableaux de bord/Agenda.base");
  assert.equal(systemPathMoved("10 Dossiers/2026-014 Dupont c. Dupont"), null, "une affaire n'est pas un dossier système");
  assert.equal(systemPathMoved("Agenda"), null, "nom relatif du sous-dossier d'agenda : ignoré");
});

test("liste de nombres (rappels)", () => {
  assert.deepEqual(parseNumberList("1, 0"), [1, 0]);
  assert.deepEqual(parseNumberList("7;30 2 x"), [30, 7, 2]);
});

test("migration : ancien nom du calendrier Outlook → Fallkasten ; nom personnalisé conservé", () => {
  const s = { ...DEFAULT_SETTINGS, outlookCalendarName: "Gestion de dossiers" };
  migrateSettings(s);
  assert.equal(s.outlookCalendarName, "Fallkasten");
  const t = { ...DEFAULT_SETTINGS, outlookCalendarName: "Mon agenda" };
  migrateSettings(t);
  assert.equal(t.outlookCalendarName, "Mon agenda");
});

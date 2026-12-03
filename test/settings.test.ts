import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DEFAULT_SETTINGS, healPaths, knownSettings, parseNumberList, retargetPaths } from "../src/settings";
import { migrateSettings } from "../src/core/store";

test("réparation d'un chemin introuvable vers la valeur par défaut existante", () => {
  const s = { ...DEFAULT_SETTINGS, casesFolder: "Ancien" };
  const changes = healPaths(s, (p) => p === "10 Dossiers");
  assert.equal(s.casesFolder, "10 Dossiers");
  assert.equal(changes.length, 1);
});

test("pas de réparation si la valeur par défaut n'existe pas non plus (coffre vide)", () => {
  const s = { ...DEFAULT_SETTINGS, casesFolder: "Ancien" };
  assert.deepEqual(healPaths(s, () => false), []);
  assert.equal(s.casesFolder, "Ancien");
});

test("renommage d'un dossier suivi par les réglages", () => {
  const s = { ...DEFAULT_SETTINGS };
  const keys = retargetPaths(s, "20 Tableaux de bord", "20 Bords");
  assert.deepEqual(keys, ["sidebarDashboard"]);
  assert.equal(s.sidebarDashboard, "20 Bords/Agenda.base");
});

test("réglages : clés inconnues retirées, clés manquantes complétées", () => {
  const s = knownSettings({ casesFolder: "X", vieilleCle: 1 }) as unknown as Record<string, unknown>;
  assert.equal(s.casesFolder, "X");
  assert.ok(!("vieilleCle" in s));
  assert.equal(s.inboxFolder, DEFAULT_SETTINGS.inboxFolder);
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

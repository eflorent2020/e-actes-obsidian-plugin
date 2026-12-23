import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "../src/settings";
import { SHARED_KEYS, mergeSharedSettings, sharedSettingsJson } from "../src/shared-settings";

// Réglages du cabinet partagés par la sauvegarde : copie filtrée de data.json, reprise réglage par réglage.

test("fichier partagé : seulement la liste fermée, sans réglage propre au poste ni état", () => {
  const s = { ...DEFAULT_SETTINGS, avocatParDefaut: "Me Jeanne Martin", mailPassword: "secret", sofficePath: "/opt/lo", mailBackend: "outlook" as const, showAllCases: true };
  const d = JSON.parse(sharedSettingsJson(s));
  assert.equal(d.version, 1);
  assert.deepEqual(Object.keys(d.settings), [...SHARED_KEYS]);
  assert.equal(d.settings.avocatParDefaut, "Me Jeanne Martin");
  assert.equal(d.settings.mailPassword, "secret", "mots de passe inclus");
  for (const k of ["sofficePath", "mailBackend", "showAllCases", "paused", "desktopInboxPath", "icsPath", "authDeviceId", "backupAppId"]) assert.ok(!(k in d.settings), k);
  assert.equal(sharedSettingsJson(s), sharedSettingsJson({ ...s }), "stable");
});

test("réception : réglages partagés repris un par un (bon type), le reste du poste intact ; fichier illisible ignoré", () => {
  const local = { ...DEFAULT_SETTINGS, sofficePath: "/opt/lo", mailBackend: "imap" as const, avocatParDefaut: "" };
  const text = JSON.stringify({
    version: 1,
    settings: { avocatParDefaut: "Me Paul Dupont", rappelsFatale: [7, 1, 0], smtpPort: "587", mailBackend: "outlook", sofficePath: "C:\\LO", inconnu: 1 },
  });
  assert.deepEqual(mergeSharedSettings(local, text), ["avocatParDefaut", "rappelsFatale"]);
  assert.equal(local.avocatParDefaut, "Me Paul Dupont");
  assert.deepEqual(local.rappelsFatale, [7, 1, 0]);
  assert.equal(local.smtpPort, DEFAULT_SETTINGS.smtpPort, "mauvais type : ignoré");
  assert.equal(local.mailBackend, "imap", "propre au poste : jamais repris");
  assert.equal(local.sofficePath, "/opt/lo");
  assert.deepEqual(mergeSharedSettings(local, text), [], "déjà à jour");
  assert.deepEqual(mergeSharedSettings(local, "{pas du json"), []);
  assert.deepEqual(mergeSharedSettings(local, JSON.stringify({ settings: [1] })), []);
});

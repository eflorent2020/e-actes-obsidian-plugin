import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DEFAULT_SETTINGS, knownSettings, defaultPort, mailBackendOf, mailSecurityOf, parseNumberList, portAfterSecurityChange, parsePort, persistedSettings } from "../src/settings";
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
  assert.equal(systemPathMoved("60 Documentation"), "60 Documentation/Juridictions", "parent de catalogues");
  assert.equal(systemPathMoved("60 Documentation/Juridictions"), "60 Documentation/Juridictions");
  assert.equal(systemPathMoved("20 Tableaux de bord"), "20 Tableaux de bord/Agenda.base");
  assert.equal(systemPathMoved("10 Dossiers/2026-014 Dupont c. Dupont"), null, "une affaire n'est pas un dossier système");
  assert.equal(systemPathMoved("Agenda"), null, "nom relatif du sous-dossier d'agenda : ignoré");
});

test("liste de nombres (rappels)", () => {
  assert.deepEqual(parseNumberList("1, 0"), [1, 0]);
  assert.deepEqual(parseNumberList("7;30 2 x"), [30, 7, 2]);
});

test("migration : anciens noms du calendrier Outlook → alex-app.fr ; nom personnalisé conservé", () => {
  const s = { ...DEFAULT_SETTINGS, outlookCalendarName: "Gestion de dossiers" };
  migrateSettings(s);
  assert.equal(s.outlookCalendarName, "alex-app.fr");
  const f = { ...DEFAULT_SETTINGS, outlookCalendarName: "Fallkasten" };
  migrateSettings(f);
  assert.equal(f.outlookCalendarName, "alex-app.fr");
  const t = { ...DEFAULT_SETTINGS, outlookCalendarName: "Mon agenda" };
  migrateSettings(t);
  assert.equal(t.outlookCalendarName, "Mon agenda");
  const e = { ...DEFAULT_SETTINGS, outlookCalendarName: "e-actes.app" };
  migrateSettings(e);
  assert.equal(e.outlookCalendarName, "alex-app.fr");
});

test("migration : l'agenda « agenda.ics » (visible) devient « .agenda.ics » (caché) ; un chemin choisi est conservé", () => {
  const s = { ...DEFAULT_SETTINGS, icsPath: "agenda.ics" };
  migrateSettings(s);
  assert.equal(s.icsPath, ".agenda.ics");
  const c = { ...DEFAULT_SETTINGS, icsPath: "C:\\Users\\moi\\OneDrive\\agenda.ics" };
  migrateSettings(c);
  assert.equal(c.icsPath, "C:\\Users\\moi\\OneDrive\\agenda.ics");
});

test("messagerie : Outlook par défaut (ancien data.json) ; IMAP conservé ; valeur inconnue → Outlook", () => {
  const old = knownSettings({ icsPath: "x.ics" });
  assert.equal(mailBackendOf(old), "outlook");
  assert.equal(old.imapPort, 993);
  assert.equal(old.smtpPort, 465);
  const imap = knownSettings({ mailBackend: "imap", imapHost: "imap.exemple.fr", mailPassword: " secret " });
  assert.equal(mailBackendOf(imap), "imap");
  assert.equal(persistedSettings(imap).imapHost, "imap.exemple.fr");
  assert.equal(persistedSettings(imap).mailPassword, " secret ", "mot de passe enregistré tel quel");
  assert.equal(mailBackendOf(knownSettings({ mailBackend: "pop3" })), "outlook");
});

test("port : entier de 1 à 65535, sinon null", () => {
  assert.equal(parsePort("993"), 993);
  assert.equal(parsePort(" 587 "), 587);
  assert.equal(parsePort("0"), null);
  assert.equal(parsePort("70000"), null);
  assert.equal(parsePort("99a"), null);
  assert.equal(parsePort(""), null);
  assert.equal(parsePort("-1"), null);
});

test("sécurité : SSL/TLS par défaut ; port usuel suivi au changement, port personnalisé conservé", () => {
  const old = knownSettings({});
  assert.equal(old.imapSecurity, "tls");
  assert.equal(old.smtpSecurity, "tls");
  assert.equal(mailSecurityOf("ssl"), "tls", "valeur inconnue");
  assert.equal(defaultPort("smtp", "starttls"), 587);
  assert.equal(portAfterSecurityChange("smtp", 465, "tls", "starttls"), 587);
  assert.equal(portAfterSecurityChange("imap", 993, "tls", "starttls"), 143);
  assert.equal(portAfterSecurityChange("imap", 143, "starttls", "none"), 143);
  assert.equal(portAfterSecurityChange("smtp", 2525, "tls", "starttls"), 2525, "port personnalisé");
});

test("dossiers de la messagerie : import et « à envoyer » par défaut, valeur enregistrée conservée", () => {
  const old = knownSettings({ importFolder: "EXPORT" });
  assert.equal(old.importFolder, "EXPORT");
  assert.equal(old.toSendFolder, "A envoyer");
  assert.equal(persistedSettings(knownSettings({ toSendFolder: "" })).toSendFolder, "", "vide = aucun dossier");
});

import { defaultImportFolder, importFolderAfterSwitch } from "../src/settings";

test("dossier à importer par défaut : INBOX/a_classer en IMAP, A classer avec Outlook ; valeur personnalisée gardée au changement", () => {
  assert.equal(defaultImportFolder("imap"), "INBOX/a_classer");
  assert.equal(defaultImportFolder("outlook"), "A classer");
  assert.equal(importFolderAfterSwitch("A classer", "outlook", "imap"), "INBOX/a_classer");
  assert.equal(importFolderAfterSwitch("INBOX/a_classer", "imap", "outlook"), "A classer");
  assert.equal(importFolderAfterSwitch("", "outlook", "imap"), "INBOX/a_classer");
  assert.equal(importFolderAfterSwitch("INBOX/Clients", "imap", "outlook"), "INBOX/Clients");
});

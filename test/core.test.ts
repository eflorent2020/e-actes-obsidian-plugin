import { test } from "node:test";
import * as assert from "node:assert/strict";
import { joinVaultPath } from "../src/core/paths";
import { processFailure, runOrThrow, runProcess } from "../src/core/process";
import { DEFAULT_GEOMETRY, pageGeometry, styleBlocks } from "../src/export/template-reader";

// Modules partagés : chemins du coffre, programmes externes (src/core/), lecture des modèles Word (src/export/template-reader.ts).

test("joinVaultPath : séparateur du système, barres de fin et doubles barres ignorées", () => {
  assert.equal(joinVaultPath("C:\\Coffre\\", "10 Dossiers/A/pièces jointes", "\\"), "C:\\Coffre\\10 Dossiers\\A\\pièces jointes");
  assert.equal(joinVaultPath("/home/u/coffre", "/a//b/", "/"), "/home/u/coffre/a/b");
  assert.equal(joinVaultPath("/home/u/coffre", "", "/"), "/home/u/coffre");
});

test("processFailure : succès, code d'erreur, délai, programme introuvable", () => {
  assert.equal(processFailure("x", { code: 0, stderr: "", timedOut: false }), null);
  assert.equal(processFailure("x", { code: 2, stderr: "boom", timedOut: false }), "boom");
  assert.equal(processFailure("x", { code: 2, stderr: "", timedOut: false }), "x : code 2");
  assert.equal(processFailure("x", { code: null, stderr: "", timedOut: true }), "x : délai dépassé");
  assert.equal(processFailure("x", { code: null, stderr: "", timedOut: false, error: new Error("ENOENT") }), "ENOENT");
});

test("runProcess / runOrThrow : vrai programme (Node), sortie d'erreur, délai, introuvable", async () => {
  const ok = await runProcess(process.execPath, ["-e", "process.exit(0)"]);
  assert.equal(ok.code, 0);
  const ko = await runProcess(process.execPath, ["-e", "console.error('raté'); process.exit(3)"]);
  assert.deepEqual([ko.code, ko.stderr], [3, "raté"]);
  const slow = await runProcess(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { timeoutMs: 200 });
  assert.equal(slow.timedOut, true);
  const missing = await runProcess("programme-qui-n-existe-pas-fk", []);
  assert.ok(missing.error);
  await assert.rejects(runOrThrow(process.execPath, ["-e", "console.error('non'); process.exit(1)"]), /non/);
});

test("pageGeometry : format et marges de la sectPr ; valeurs par défaut sinon ; marge négative (Word) en valeur absolue", () => {
  assert.deepEqual(pageGeometry(""), DEFAULT_GEOMETRY);
  const g = pageGeometry(`<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="-1814" w:right="1417" w:bottom="1361" w:left="1000" w:header="680" w:footer="600" w:gutter="0"/></w:sectPr>`);
  assert.deepEqual(g, { width: 12240, height: 15840, top: 1814, bottom: 1361, left: 1000, right: 1417, header: 680, footer: 600 });
});

test("styleBlocks : identifiant, nom interne en minuscules, contenu", () => {
  const s = styleBlocks(`<w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/><w:rPr><w:b/></w:rPr></w:style><w:style w:type="character"><w:name w:val="x"/></w:style>`);
  assert.equal(s.length, 1, "style sans identifiant ignoré");
  assert.deepEqual([s[0].id, s[0].name], ["Titre1", "heading 1"]);
  assert.match(s[0].body, /<w:b\/>/);
});

// ---------------------------------------------------------------- data.json : réglages / état mémorisé (src/core/store.ts)

import { DEFAULT_STATE, hasObsoleteKeys, loadState } from "../src/core/store";
import { DEFAULT_SETTINGS, knownSettings } from "../src/settings";

test("loadState : section state lue ; sinon reprise des clés rangées dans les réglages par une version antérieure", () => {
  const old = { casesFolder: "10 Dossiers", diagnosticSignature: "1.15.1|", lastExportTemplate: "60 Documentation/Modèles/Présentations/standard.docx", vaultConfigApplied: ["showUnsupportedFiles"] };
  assert.deepEqual(loadState(undefined, old), { diagnosticSignature: "1.15.1|", lastExportTemplate: "60 Documentation/Modèles/Présentations/standard.docx", lastInvoiceTemplate: "", vaultConfigApplied: ["showUnsupportedFiles"], mailFoldersSignature: "", authDeviceId: "", claudeRules: [], claudeAllowRules: [], onboardingDone: false, claudianPlacementBefore: "", claudianReglages: {}, remplirPresentation: false, connecterClaudian: false, claudianOutils: "", backupEnabled: false, backupVaultId: "", backupActivatedAt: "", backupDiskRemindedAt: "", backupCloudAccepted: "", backupAppId: "", billingPublishedKey: "", billingPublishedAt: "" });
  assert.deepEqual(loadState({ lastExportTemplate: "b.docx", vaultConfigApplied: [] }, old), { diagnosticSignature: "1.15.1|", lastExportTemplate: "b.docx", lastInvoiceTemplate: "", vaultConfigApplied: [], mailFoldersSignature: "", authDeviceId: "", claudeRules: [], claudeAllowRules: [], onboardingDone: false, claudianPlacementBefore: "", claudianReglages: {}, remplirPresentation: false, connecterClaudian: false, claudianOutils: "", backupEnabled: false, backupVaultId: "", backupActivatedAt: "", backupDiskRemindedAt: "", backupCloudAccepted: "", backupAppId: "", billingPublishedKey: "", billingPublishedAt: "" }, "la section state l'emporte, clé par clé");
  assert.deepEqual(loadState(null, null), DEFAULT_STATE);
  assert.deepEqual(loadState({ lastExportTemplate: 3, vaultConfigApplied: ["a", 1] }, {}), { diagnosticSignature: "", lastExportTemplate: "", lastInvoiceTemplate: "", vaultConfigApplied: ["a"], mailFoldersSignature: "", authDeviceId: "", claudeRules: [], claudeAllowRules: [], onboardingDone: false, claudianPlacementBefore: "", claudianReglages: {}, remplirPresentation: false, connecterClaudian: false, claudianOutils: "", backupEnabled: false, backupVaultId: "", backupActivatedAt: "", backupDiskRemindedAt: "", backupCloudAccepted: "", backupAppId: "", billingPublishedKey: "", billingPublishedAt: "" }, "valeurs invalides écartées");
});

test("réglages : l'état mémorisé n'en fait plus partie (retiré de data.json au prochain enregistrement)", () => {
  const s = knownSettings({ ...DEFAULT_SETTINGS, diagnosticSignature: "x", lastExportTemplate: "y", vaultConfigApplied: ["z"] } as Record<string, unknown>) as unknown as Record<string, unknown>;
  for (const k of ["diagnosticSignature", "lastExportTemplate", "vaultConfigApplied"]) assert.ok(!(k in s), k);
});

test("hasObsoleteKeys : identifiants PISTE et ancien serveur MCP local repérés dans data.json", () => {
  assert.equal(hasObsoleteKeys({ pisteClientSecret: "s" }, {}), true);
  assert.equal(hasObsoleteKeys({ mcpPort: 31780 }, undefined), true);
  assert.equal(hasObsoleteKeys({}, { mcpToken: "abc" }), true, "ancien jeton du serveur MCP local");
  assert.equal(hasObsoleteKeys({ ocrApiKey: "k" }, {}), true, "clé d'API de l'OCR");
  assert.equal(hasObsoleteKeys({ backupToken: "ghp_x" }, {}), true, "jeton de la sauvegarde git");
  assert.equal(hasObsoleteKeys({ ocrLanguage: "fr" }, { claudeRules: [] }), false);
  assert.equal(hasObsoleteKeys(undefined, null), false);
});

test("loadState : identifiant d'appareil du compte gardé s'il est valide (32 hexadécimaux minuscules)", () => {
  assert.equal(loadState({ authDeviceId: "0123456789abcdef0123456789abcdef" }, {}).authDeviceId, "0123456789abcdef0123456789abcdef");
  assert.equal(loadState({ authDeviceId: "ABC" }, {}).authDeviceId, "");
  assert.equal(loadState({ authDeviceId: 3 }, {}).authDeviceId, "");
});

test("loadState : sauvegarde activée et identité du coffre (vaultId), valeurs invalides écartées", () => {
  const ok = loadState({ backupEnabled: true, backupVaultId: "0f8e5a9c-1b2d-4e3f-8a7b-6c5d4e3f2a1b" }, {});
  assert.equal(ok.backupEnabled, true);
  assert.equal(ok.backupVaultId, "0f8e5a9c-1b2d-4e3f-8a7b-6c5d4e3f2a1b");
  const bad = loadState({ backupEnabled: "oui", backupVaultId: "pas-un-uuid" }, {});
  assert.equal(bad.backupEnabled, false);
  assert.equal(bad.backupVaultId, "");
});

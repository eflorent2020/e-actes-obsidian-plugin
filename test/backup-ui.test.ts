import { test } from "node:test";
import * as assert from "node:assert/strict";
import { accessView, blockingMessage, diskWarning, pickPositions, renames, riskMessages, statusText, wordMatches } from "../src/backup/ui";
import { backupAccessFrom, claimsOf } from "../src/auth";
import { changedPaths, osName, pushSucceeded, statusOf } from "../src/backup/decisions";
import type { FileRecord } from "../src/backup/local-index";

// Interface de la sauvegarde (phase 3c) : barre d'état, vérification de la phrase de récupération, rôles du jeton.

test("barre d'état : texte selon l'état, vide si inactive", () => {
  assert.equal(statusText({ state: "off" }), "");
  assert.equal(statusText({ state: "idle", lastPushAt: null }), "Sauvegarde à jour");
  assert.equal(statusText({ state: "pending", files: 1 }), "Sauvegarde : 1 fichier en attente");
  assert.equal(statusText({ state: "pending", files: 12 }), "Sauvegarde : 12 fichiers en attente");
  assert.equal(statusText({ state: "sending" }), "Sauvegarde : envoi…");
  assert.equal(statusText({ state: "blocked", reason: "quota" }), "Sauvegarde : en pause");
});

test("phrase de récupération : trois positions distinctes, mot reconnu par ses quatre premières lettres", () => {
  assert.deepEqual(pickPositions(Uint8Array.from([5, 17, 29, 3, 9])), [3, 5, 9]); // 17 et 29 redonnent 5 (mod 12)
  assert.deepEqual(pickPositions(Uint8Array.from([7, 19])), [0, 1, 7]); // aléa épuisé : complété dans l’ordre
  assert.deepEqual(pickPositions(new Uint8Array(16)), [0, 1, 2]);
  for (let i = 0; i < 50; i++) {
    const p = pickPositions();
    assert.equal(new Set(p).size, 3);
    assert.ok(p.every((x) => x >= 0 && x < 12));
  }
  assert.ok(wordMatches("ABEI", "abeille"));
  assert.ok(wordMatches("académie", "académie"));
  assert.ok(wordMatches("academie", "académie"));
  assert.ok(!wordMatches("abeille", "abolir"));
  assert.ok(!wordMatches("abe", "abeille"));
  assert.ok(!wordMatches("", "abeille"));
});

test("jeton d'accès : charge utile lue (rôles, identifiant d'appareil), accents compris", () => {
  const b64u = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const token = `${b64u({ alg: "ES256" })}.${b64u({ sid: "g-1", roles: ["USER", "BACKUP_BETA"], name: "Étude" })}.sig`;
  const c = claimsOf(token);
  assert.equal(c.sid, "g-1");
  assert.deepEqual(c.roles, ["USER", "BACKUP_BETA"]);
  assert.equal(c.name, "Étude");
});

test("accès à la sauvegarde : prête, autorisation à compléter, hors offre ; texte et bouton des réglages", () => {
  assert.equal(backupAccessFrom(true, null), "ready");
  assert.equal(backupAccessFrom(false, ["USER", "CUSTOMER", "BACKUP_BETA"]), "needs-consent");
  assert.equal(backupAccessFrom(false, ["USER", "CUSTOMER"]), "not-included");
  assert.equal(backupAccessFrom(false, null), "not-included");
  assert.equal(accessView("needs-consent").action, "consent");
  assert.equal(accessView("ready").action, "activate");
  assert.equal(accessView("not-included").action, null);
  assert.match(accessView("signed-out").desc, /Connectez/);
});

test("état affiché : inactive, envoi, pause (garde-fou d'abord), en attente, à jour", () => {
  const base = { active: true, running: false, paused: null, blocked: null, waiting: 0, lastPushAt: 5 };
  assert.deepEqual(statusOf({ ...base, active: false }), { state: "off" });
  assert.deepEqual(statusOf({ ...base, running: true, paused: "x" }), { state: "sending" });
  assert.deepEqual(statusOf({ ...base, paused: "OneDrive", blocked: "réseau" }), { state: "blocked", reason: "OneDrive" });
  assert.deepEqual(statusOf({ ...base, blocked: "réseau" }), { state: "blocked", reason: "réseau" });
  assert.deepEqual(statusOf({ ...base, waiting: 3 }), { state: "pending", files: 3 });
  assert.deepEqual(statusOf(base), { state: "idle", lastPushAt: 5 });
  assert.equal(osName("win32"), "windows");
  assert.equal(osName("darwin"), "macos");
  assert.equal(osName("linux"), "linux");
});

test("comparaison du coffre avec l'index : nouveau, modifié, déplacé, supprimé ; inchangé laissé", () => {
  const synced = (path: string, size: number, mtime: number) => ({ path, revision: 1, objectId: null, objectEpoch: 0, blobSha256: null, encryptedSize: 1, contentMac: null, size, mtime, deleted: false });
  const records: FileRecord[] = [
    { fileId: "1", path: "a.md", synced: synced("a.md", 10, 1000), dirty: false },
    { fileId: "2", path: "b.md", synced: synced("b.md", 10, 1000), dirty: false },
    { fileId: "3", path: "c.md", synced: synced("c.md", 10, 1000), dirty: false },
    { fileId: "4", path: "parti.md", synced: synced("parti.md", 10, 1000), dirty: false },
    { fileId: "5", path: "déjà-supprimé.md", synced: { ...synced("x", 0, 0), deleted: true }, dirty: false },
    { fileId: "6", path: "renommé.md", synced: synced("ancien.md", 10, 1000), dirty: false },
  ];
  const disk = [
    { path: "a.md", size: 10, mtime: 1000.7 },
    { path: "b.md", size: 11, mtime: 1000 },
    { path: "c.md", size: 10, mtime: 2000 },
    { path: "nouveau.md", size: 1, mtime: 1 },
    { path: "renommé.md", size: 10, mtime: 1000 },
  ];
  assert.deepEqual(changedPaths(disk, records).sort(), ["b.md", "c.md", "nouveau.md", "parti.md", "renommé.md"]);
});

test("assistant d'activation : refus, risques à accepter, bandeau du disque, noms à corriger", () => {
  const none = { blocking: [], cloud: null, git: false };
  assert.equal(blockingMessage(none), null);
  assert.match(blockingMessage({ ...none, blocking: ["Obsidian Sync"] }) ?? "", /Obsidian Sync/);
  assert.deepEqual(riskMessages("ON", none), []);
  assert.equal(riskMessages("OFF", { ...none, cloud: "OneDrive" }).length, 2);
  assert.match(riskMessages("UNKNOWN", none)[0], /pas pu être vérifié/);
  assert.equal(diskWarning("ON"), null);
  assert.equal(diskWarning(null), null);
  assert.match(diskWarning("OFF") ?? "", /pas chiffré/);
  assert.deepEqual(renames(["ok.md", "a:b.md", "Pie\u0300ce.pdf"]), [["a:b.md", "a-b.md"], ["Pie\u0300ce.pdf", "Pièce.pdf"]]);
});

test("relevé de la tête : réception seulement si elle a avancé ou changé de jeton", async () => {
  const { headMoved } = await import("../src/backup/decisions");
  const t = Uint8Array.from([1, 2, 3]);
  assert.equal(headMoved(0, null, null), false);
  assert.equal(headMoved(1, t, null), true);
  assert.equal(headMoved(3, t, { n: 3, token: Uint8Array.from([1, 2, 3]) }), false);
  assert.equal(headMoved(4, t, { n: 3, token: t }), true);
  assert.equal(headMoved(3, Uint8Array.from([9, 2, 3]), { n: 3, token: t }), true);
});

test("réception arrêtée : raison affichée, alerte pour un miroir reculé", async () => {
  const { pullStop } = await import("../src/backup/decisions");
  assert.equal(pullStop({ status: "done" }), null);
  assert.deepEqual(pullStop({ status: "rollback", detail: "tête 2 < 5" })?.alert, true);
  assert.deepEqual(pullStop({ status: "confirm", detail: "55 fichiers" }), { reason: "55 fichiers", alert: false, confirm: true });
  // envoi abouti (ou rien à envoyer) ; une réception arrêtée ou un envoi refusé ne l'est pas
  assert.ok(pushSucceeded({ status: "done", sent: 3, committed: 1 }));
  assert.ok(pushSucceeded({ status: "nothing" }));
  assert.ok(!pushSucceeded({ status: "done", applied: 2, conflicts: 0 }));
  assert.ok(!pushSucceeded({ status: "quota", detail: "" }));
  assert.ok(!pushSucceeded({ status: "rollback", detail: "" }));
  assert.match(pullStop({ status: "error", detail: "réseau" })?.reason ?? "", /réception impossible : réseau/);
});

test("reconstitution : avancement affiché, place disque vérifiée", async () => {
  const { enoughSpace } = await import("../src/backup/ui-join");
  assert.deepEqual(statusOf({ active: true, running: true, paused: null, blocked: null, waiting: 0, lastPushAt: null, progress: { done: 120, total: 4900 } }), { state: "receiving", done: 120, total: 4900 });
  assert.equal(statusText({ state: "receiving", done: 120, total: 4900 }), "Sauvegarde : réception 120 / 4900");
  assert.ok(enoughSpace(1000, 2000));
  assert.ok(!enoughSpace(1000, 1050));
  assert.ok(enoughSpace(1000, null));
});

test("attente d'une réponse : s'arrête dès que c'est prêt, ou au bout du délai", async () => {
  const { pollUntil } = await import("../src/backup/ui-join");
  let n = 0;
  const waits: number[] = [];
  assert.equal(await pollUntil(async () => ++n, (v) => v === 3, 10, async () => waits.push(n)), 3);
  assert.deepEqual(waits, [1, 2]);
  assert.equal(await pollUntil(async () => "pas encore", () => false, 4, async () => undefined), undefined);
});

test("dossier de coffre copié : détecté par l'identifiant d'emplacement", async () => {
  const { isCopiedVault } = await import("../src/backup/decisions");
  assert.equal(isCopiedVault("a1b2", "a1b2"), false);
  assert.equal(isCopiedVault("a1b2", "c3d4"), true);
  assert.equal(isCopiedVault("", "c3d4"), false);
  assert.equal(isCopiedVault("a1b2", ""), false);
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { pickPositions, statusText, wordMatches } from "../src/backup/ui";
import { claimsOf } from "../src/auth";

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

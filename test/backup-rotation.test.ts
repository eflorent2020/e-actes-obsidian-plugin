import { test } from "node:test";
import * as assert from "node:assert/strict";
import { BackupApi, BackupApiError, uuidBytes } from "../src/backup/api";
import { decryptObject, generateKeyPair } from "../src/backup/crypto";
import { joinWithRecovery } from "../src/backup/join";
import { LocalIndex, MemoryKeyValue } from "../src/backup/local-index";
import { DeviceKey, createMirror, keysOf } from "../src/backup/mirror";
import { Puller } from "../src/backup/pull";
import { Pusher } from "../src/backup/push";
import { reencryptBatch, remainingDevices, rotateMirror } from "../src/backup/rotation";
import { MemoryVault, newId, setup, te } from "./backup-fake";

// Révocation et rotation (BACKUP-SPEC.md §7.7, BACKUP-CRYPTO.md §8.3) : l'appareil révoqué ne lit plus rien de
// nouveau ; écritures refusées avant la rotation ; rotation par un appareil restant, ou par le poste neuf rejoint par
// la phrase de récupération ; rechiffrement progressif ; index local conservé à travers la rotation.

const td = new TextDecoder();

async function newDevice(): Promise<{ device: DeviceKey; grantId: string }> {
  const kp = await generateKeyPair();
  return { device: { privateKey: kp.privateKey, publicKey: kp.publicKey }, grantId: newId() };
}

/** A crée le miroir et envoie un fichier ; B le rejoint par la phrase de récupération. */
async function twoDevices() {
  const s = await setup();
  const { mirror, words } = await createMirror(s.api, s.device, s.grantId, crypto.getRandomValues(new Uint8Array(16)));
  const kv = new MemoryKeyValue();
  const ia = await LocalIndex.open(kv, mirror.keys.local);
  const a = new MemoryVault();
  a.files.set("Notes.md", te.encode("avant la révocation"));
  await ia.markDirty("Notes.md", newId);
  await new Pusher(s.api, mirror, ia, a.disk, s.server.put, s.grantId).pushAll();
  const b = await newDevice();
  const apiB = new BackupApi(s.server.as(b.grantId));
  const mirrorB = await joinWithRecovery(apiB, b.device, b.grantId, words.join(" "));
  return { ...s, mirror, words, kv, ia, a, b, apiB, mirrorB };
}

test("révocation : refus immédiat, écritures refusées jusqu'à la rotation, puis rien de nouveau lisible par l'appareil retiré", async () => {
  const t = await twoDevices();
  await t.api.revokeDevice(t.b.grantId, true);
  // l'appareil retiré est refusé, et sait qu'il doit effacer son coffre ; il peut le signaler, une fois
  const refused = await t.apiB.head().catch((e) => e as BackupApiError);
  assert.ok(refused instanceof BackupApiError && refused.code === "DEVICE_REVOKED" && refused.body.wipe === true);
  await t.apiB.wiped();
  await assert.rejects(t.apiB.wiped(), /DEVICE_REVOKED/);

  // A ne peut plus écrire avant la rotation
  assert.equal((await t.api.head()).rotationRequired, true);
  t.a.files.set("Nouveau.md", te.encode("après la révocation"));
  await t.ia.markDirty("Nouveau.md", newId);
  const blocked = await new Pusher(t.api, t.mirror, t.ia, t.a.disk, t.server.put, t.grantId).pushAll();
  assert.equal(blocked.status, "error");

  // rotation par A : époque 1, B retiré du trousseau ; l'index de A se relit (clé locale de l'époque 0)
  const m1 = await rotateMirror(t.api, t.mirror, t.device, t.grantId);
  assert.equal(m1.epoch, 1);
  assert.deepEqual(t.server.devices.map((d) => d.grantId), [t.grantId]);
  const ia1 = await LocalIndex.open(t.kv, m1.keys.local, [(await keysOf(m1, 0)).local]);
  assert.equal(ia1.byPath("Notes.md")?.synced?.objectEpoch, 0);
  assert.equal(ia1.byPath("Nouveau.md")?.dirty, true);
  const pushA = new Pusher(t.api, m1, ia1, t.a.disk, t.server.put, t.grantId);
  assert.equal((await pushA.pushAll()).status, "done");

  // le nouvel objet est chiffré sous l'époque 1 : la clé de l'époque 0, que B connaît, ne l'ouvre pas
  const fresh = ia1.byPath("Nouveau.md")!.synced!;
  assert.equal(fresh.objectEpoch, 1);
  const blob = await t.server.get(`s3://${Buffer.from(fresh.objectId!).toString("base64url")}`);
  await assert.rejects(decryptObject(t.mirrorB.keys.content, uuidBytes(t.mirror.vaultId), { objectId: fresh.objectId!, epoch: 1 }, blob));

  // rechiffrement progressif : Notes.md (époque 0) est renvoyé sous l'époque 1, puis il ne reste rien
  const todo = reencryptBatch(ia1.all(), m1.epoch, 50);
  assert.deepEqual(todo.map((r) => r.path), ["Notes.md"]);
  for (const r of todo) await ia1.put({ ...r, dirty: true });
  assert.equal((await pushA.pushAll()).status, "done");
  assert.equal(ia1.byPath("Notes.md")?.synced?.objectEpoch, 1);
  assert.deepEqual(reencryptBatch(ia1.all(), m1.epoch, 50), []);

  // un poste neuf rejoint par la phrase lit tout, commits des deux époques compris
  const c = await newDevice();
  const apiC = new BackupApi(t.server.as(c.grantId));
  const mc = await joinWithRecovery(apiC, c.device, c.grantId, t.words.join(" "));
  assert.equal(mc.epoch, 1);
  const vc = new MemoryVault();
  const pull = new Puller(apiC, mc, await LocalIndex.open(new MemoryKeyValue(), mc.keys.local), vc.writer, t.server.get);
  assert.equal((await pull.pullAll()).status, "done");
  assert.equal(td.decode(vc.files.get("Notes.md")), "avant la révocation");
  assert.equal(td.decode(vc.files.get("Nouveau.md")), "après la révocation");
});

test("appareil unique volé : le poste neuf rejoint par la phrase fait la rotation avant toute chose", async () => {
  const t = await twoDevices();
  // A (le seul vrai poste) est volé et retiré depuis le site ; B n'existe pas dans ce scénario : retiré aussi
  t.server.revoked.set(t.grantId, false);
  t.server.revoked.set(t.b.grantId, false);
  t.server.rotationRequired = true;
  const c = await newDevice();
  const apiC = new BackupApi(t.server.as(c.grantId));
  const mc = await joinWithRecovery(apiC, c.device, c.grantId, t.words.join(" "));
  const rotated = await rotateMirror(apiC, mc, c.device, c.grantId);
  assert.equal(rotated.epoch, 1);
  assert.deepEqual(t.server.devices.map((d) => d.grantId), [c.grantId]);
  assert.equal((await apiC.head()).rotationRequired, false);
});

test("rotation interrompue puis reprise ; rotation déjà faite par un autre appareil", async () => {
  const t = await twoDevices();
  await t.api.revokeDevice(t.b.grantId, false);
  const api = new BackupApi(t.server.transport);
  const realRotate = api.rotate.bind(api);
  let fail = true;
  api.rotate = async (e, r) => {
    if (fail) {
      fail = false;
      throw new Error("réseau coupé");
    }
    return realRotate(e, r);
  };
  await assert.rejects(rotateMirror(api, t.mirror, t.device, t.grantId), /réseau coupé/);
  assert.equal(t.server.epoch, 0);
  const m1 = await rotateMirror(api, t.mirror, t.device, t.grantId);
  assert.equal(m1.epoch, 1);
  // une seconde tentative avec l'ancien miroir ne refait rien : le miroir est simplement rouvert
  const again = await rotateMirror(api, t.mirror, t.device, t.grantId);
  assert.equal(again.epoch, 1);
  assert.equal(t.server.epoch, 1);
});

test("appareils restants et lot de rechiffrement", () => {
  assert.deepEqual(remainingDevices([{ grantId: "a" }, { grantId: "b" }, { grantId: "c" }], [{ grantId: "c" }, { grantId: "a" }]), [{ grantId: "a" }, { grantId: "c" }]);
  const rec = (path: string, objectEpoch: number | null, extra: Partial<{ dirty: boolean; deleted: boolean }> = {}) => ({ path, dirty: !!extra.dirty, synced: { deleted: !!extra.deleted, objectEpoch } });
  const list = [rec("a", 0), rec("b", 1), rec("c", 0, { dirty: true }), rec("d", 0, { deleted: true }), rec("e", null), rec("f", 0)];
  assert.deepEqual(reencryptBatch(list, 1, 10).map((r) => r.path), ["a", "f"]);
  assert.deepEqual(reencryptBatch(list, 1, 1).map((r) => r.path), ["a"]);
});

test("libellé d'un poste ; refus qui demandent de rouvrir le miroir", async () => {
  const { deviceLabel } = await import("../src/backup/ui-join");
  const { reopenOn } = await import("../src/backup/decisions");
  const d = { grantId: "g", name: "Portable", self: false, holdsKey: true, os: "windows", diskEncryption: "OFF", lastUsedAt: null };
  assert.equal(deviceLabel(d), "Windows · disque NON chiffré");
  assert.equal(deviceLabel({ ...d, self: true, os: null, diskEncryption: "ON" }), "ce poste · disque chiffré");
  assert.equal(deviceLabel({ ...d, os: null, diskEncryption: null }), "poste");
  assert.ok(reopenOn("EPOCH_CHANGED") && reopenOn("ROTATION_REQUIRED") && !reopenOn("HEAD_MOVED"));
  const { keysChanged } = await import("../src/backup/decisions");
  assert.ok(keysChanged({ rotationRequired: true, epoch: 0 }, 0));
  assert.ok(keysChanged({ rotationRequired: false, epoch: 1 }, 0));
  assert.ok(!keysChanged({ rotationRequired: false, epoch: 1 }, 1));
});

test("événements signalés au compte et libellé d'affichage", async () => {
  const s = await setup();
  await createMirror(s.api, s.device, s.grantId);
  await s.api.reportEvent("ROLLBACK_DETECTED");
  await s.api.reportEvent("MASS_DELETE", 120);
  assert.deepEqual(s.server.events.map((e) => [e.kind, e.files]), [["ROLLBACK_DETECTED", null], ["MASS_DELETE", 120]]);
  await s.api.setLabel("Cabinet");
  assert.equal(s.server.label, "Cabinet");
  await assert.rejects(s.api.setLabel("x".repeat(65)), /VALIDATION_FAILED/);
  await s.api.setLabel(null);
  assert.equal(s.server.label, null);
});

test("service restauré : republier recommandé pendant 7 jours", async () => {
  const { serviceRestored } = await import("../src/backup/decisions");
  const now = Date.parse("2027-03-10T12:00:00Z");
  assert.ok(serviceRestored("2027-03-09T08:00:00Z", now));
  assert.ok(!serviceRestored("2027-03-01T08:00:00Z", now));
  assert.ok(!serviceRestored(null, now));
  assert.ok(!serviceRestored("2027-03-11T08:00:00Z", now));
});

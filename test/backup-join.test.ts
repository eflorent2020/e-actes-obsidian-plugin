import { test } from "node:test";
import * as assert from "node:assert/strict";
import { BackupApi, b64u } from "../src/backup/api";
import { compare, describe, overlap } from "../src/backup/compare";
import { contentMac, entropyToWords, generateKeyPair } from "../src/backup/crypto";
import { acceptPairing, approvePairing, finishPairing, joinWithRecovery, requestPairing, sendPairingCode } from "../src/backup/join";
import { LocalIndex, MemoryKeyValue } from "../src/backup/local-index";
import { DeviceKey, createMirror } from "../src/backup/mirror";
import { Puller, applyOrder } from "../src/backup/pull";
import { Pusher } from "../src/backup/push";
import { MemoryVault, newId, setup, te } from "./backup-fake";

// Rejoindre une sauvegarde (BACKUP-CRYPTO.md §8.2) : par la phrase de récupération, par appairage depuis un appareil
// autorisé ; comparaison du coffre local avec le miroir (BACKUP-SPEC.md §7.3) ; reconstitution d'un poste neuf.

const td = new TextDecoder();

async function newDevice(): Promise<{ device: DeviceKey; grantId: string }> {
  const kp = await generateKeyPair();
  return { device: { privateKey: kp.privateKey, publicKey: kp.publicKey }, grantId: newId() };
}

/** Un compte avec un miroir créé et rempli par l'appareil A. */
async function accountWithFiles() {
  const s = await setup();
  const entropy = crypto.getRandomValues(new Uint8Array(16));
  const { mirror, words } = await createMirror(s.api, s.device, s.grantId, entropy);
  const a = new MemoryVault();
  const ia = await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local);
  a.files.set("10 Dossiers/Dupont/Notes.md", te.encode("# Notes Dupont\n"));
  a.files.set("10 Dossiers/Dupont/Pièces/scan.pdf", crypto.getRandomValues(new Uint8Array(5000)));
  a.files.set("20 Tableaux de bord/Agenda.base", te.encode("views: []\n"));
  for (const p of a.files.keys()) await ia.markDirty(p, newId);
  await new Pusher(s.api, mirror, ia, a.disk, s.server.put, s.grantId).pushAll();
  return { ...s, mirror, words, a };
}

test("rejoindre par la phrase de récupération, puis reconstituer le coffre à l'identique", async () => {
  const t = await accountWithFiles();
  const b = await newDevice();
  const apiB = new BackupApi(t.server.as(b.grantId));
  const mirrorB = await joinWithRecovery(apiB, b.device, b.grantId, t.words.join(" "));
  assert.equal(mirrorB.vaultId, t.mirror.vaultId);
  assert.equal(t.server.devices.length, 2);

  const vb = new MemoryVault();
  const ib = await LocalIndex.open(new MemoryKeyValue(), mirrorB.keys.local);
  const steps: number[] = [];
  const pull = new Puller(apiB, mirrorB, ib, vb.writer, t.server.get, undefined, (done) => steps.push(done));
  assert.deepEqual(await pull.pullAll(), { status: "done", applied: 3, conflicts: 0 });
  for (const [p, d] of t.a.files) assert.deepEqual(vb.files.get(p), d, p);
  assert.deepEqual(steps, [1, 2, 3]);
});

test("phrase de récupération d'un autre coffre, ou trousseau altéré : refusés sans rien envoyer", async () => {
  const t = await accountWithFiles();
  const b = await newDevice();
  const apiB = new BackupApi(t.server.as(b.grantId));
  const other = (await entropyToWords(crypto.getRandomValues(new Uint8Array(16)))).join(" ");
  await assert.rejects(joinWithRecovery(apiB, b.device, b.grantId, other), /pas celle de la sauvegarde/);
  await assert.rejects(joinWithRecovery(apiB, b.device, b.grantId, t.words.slice(0, 11).join(" ")));
  // le serveur ajoute une clé d'appareil à la liste servie : en-tête et tag ne correspondent plus
  const intruder = await newDevice();
  t.server.devices.push({ grantId: intruder.grantId, devicePub: b64u(intruder.device.publicKey), envDev: "" });
  await assert.rejects(joinWithRecovery(apiB, b.device, b.grantId, t.words.join(" ")));
  assert.equal(t.server.devices.filter((d) => d.grantId === b.grantId).length, 0);
});

test("appairage : code affiché sur l'appareil autorisé, saisi sur le nouveau ; code faux refusé", async () => {
  const t = await accountWithFiles();
  const b = await newDevice();
  const apiB = new BackupApi(t.server.as(b.grantId));
  const id = await requestPairing(apiB, b.device);
  assert.equal(await finishPairing(apiB, b.device, b.grantId, id), null);
  const [p] = await t.api.openPairings();
  const code = await acceptPairing(t.api, p.requestId);
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  await sendPairingCode(apiB, b.device, b.grantId, id, code.toLowerCase().replace("-", " "));
  const [sent] = await t.api.openPairings();
  assert.equal(sent.status, "CODE_SENT");
  assert.equal(await approvePairing(t.api, t.mirror, sent, code), true);
  const mirrorB = await finishPairing(apiB, b.device, b.grantId, id);
  assert.equal(mirrorB?.vaultId, t.mirror.vaultId);

  // un autre appareil tape un code faux : refusé, et il le sait
  const c = await newDevice();
  const apiC = new BackupApi(t.server.as(c.grantId));
  const idC = await requestPairing(apiC, c.device);
  const codeC = await acceptPairing(t.api, idC);
  await sendPairingCode(apiC, c.device, c.grantId, idC, codeC.slice(0, 10) + (codeC[10] === "A" ? "B" : "A"));
  const pc = (await t.api.openPairings()).find((x) => x.requestId === idC)!;
  assert.equal(await approvePairing(t.api, t.mirror, pc, codeC), false);
  await assert.rejects(finishPairing(apiC, c.device, c.grantId, idC), /refusée/);
  assert.equal(t.server.devices.length, 2);
});

test("comparaison à la connexion : même contenu, différent, seulement ici, seulement dans la sauvegarde", async () => {
  const t = await accountWithFiles();
  const ib = await LocalIndex.open(new MemoryKeyValue(), t.mirror.keys.local);
  const { files: remote } = await new Puller(t.api, t.mirror, ib, new MemoryVault().writer, t.server.get).remoteState();
  assert.deepEqual([...remote.keys()].sort(), [...t.a.files.keys()].sort());
  const local = new Map([
    ["10 Dossiers/Dupont/Notes.md", await contentMac(t.mirror.kCmp, te.encode("# Notes Dupont\n"))],
    ["20 Tableaux de bord/Agenda.base", await contentMac(t.mirror.kCmp, te.encode("autre\n"))],
    ["ici seulement.md", await contentMac(t.mirror.kCmp, te.encode("x"))],
  ]);
  const c = compare(local, new Map([...remote].map(([p, m]) => [p, m.contentMac])));
  assert.deepEqual(c, { same: 1, differ: 1, onlyLocal: 1, onlyRemote: 1 });
  assert.equal(Math.round(overlap(c) * 100), 33);
  assert.match(describe(c), /1 fichier\(s\) sur 3 sont déjà dans la sauvegarde/);
  assert.equal(td.decode(te.encode("ok")), "ok");
});

test("ordre d'application : renommages, notes, autres fichiers du plus petit au plus gros, suppressions", () => {
  const v = (path: string, size: number | null, deleted = false) => ({ meta: { path, size: size === null ? null : BigInt(size), deleted } as never });
  const items = [
    { v: v("gros.pdf", 9000), rename: false },
    { v: v("supprimé.md", null, true), rename: false },
    { v: v("note.md", 50), rename: false },
    { v: v("petit.pdf", 10), rename: false },
    { v: v("renommé.pdf", 9000), rename: true },
    { v: v("vue.base", 5), rename: false },
  ];
  const sorted = [...items].sort((a, b) => applyOrder(a.v, b.v, a.rename, b.rename)).map((x) => (x.v.meta as { path: string }).path);
  assert.deepEqual(sorted, ["renommé.pdf", "vue.base", "note.md", "petit.pdf", "gros.pdf", "supprimé.md"]);
});

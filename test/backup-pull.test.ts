import { test } from "node:test";
import * as assert from "node:assert/strict";
import { b64u, fromB64u } from "../src/backup/api";
import { LocalIndex, MemoryKeyValue } from "../src/backup/local-index";
import { createMirror } from "../src/backup/mirror";
import { Puller } from "../src/backup/pull";
import { Pusher } from "../src/backup/push";
import { MemoryVault, newId, setup, te } from "./backup-fake";

// Réception de bout en bout (BACKUP-SPEC.md §7.5) : un appareil envoie, un autre reçoit et doit retrouver exactement
// les mêmes fichiers ; un miroir altéré ou reculé est refusé sans rien appliquer.

const td = new TextDecoder();

/** Deux appareils du même coffre (même clé ouverte), chacun avec son disque et son index. */
async function twoDevices() {
  const { api, device, grantId, server } = await setup();
  const { mirror } = await createMirror(api, device, grantId);
  const a = new MemoryVault();
  const b = new MemoryVault();
  const ia = await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local);
  const ib = await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local);
  const push = new Pusher(api, mirror, ia, a.disk, server.put, grantId);
  const pull = new Puller(api, mirror, ib, b.writer, server.get);
  return { api, server, mirror, a, b, ia, ib, push, pull, grantId, device };
}

test("réception : le second appareil retrouve les fichiers, puis renommage, modification, suppression", async () => {
  const t = await twoDevices();
  t.a.files.set("10 Dossiers/Dupont/Notes.md", te.encode("# Notes\n" + "conclusions\n".repeat(50)));
  t.a.files.set("10 Dossiers/Dupont/Pièces/Pièce 1.pdf", crypto.getRandomValues(new Uint8Array(2000)));
  t.a.files.set("10 Dossiers/Martin/seul.md", te.encode("seul"));
  for (const p of t.a.files.keys()) await t.ia.markDirty(p, newId);
  await t.push.pushAll();

  assert.deepEqual(await t.pull.pullAll(), { status: "done", applied: 3, conflicts: 0 });
  assert.deepEqual([...t.b.files.keys()].sort(), [...t.a.files.keys()].sort());
  for (const [p, d] of t.a.files) assert.deepEqual(t.b.files.get(p), d, p);
  assert.equal(t.ib.head?.n, 1);
  assert.deepEqual(await t.pull.pullAll(), { status: "done", applied: 0, conflicts: 0 });

  // A : renommage, modification, suppression (le dossier Martin se vide)
  const pdf = t.a.files.get("10 Dossiers/Dupont/Pièces/Pièce 1.pdf")!;
  t.a.files.delete("10 Dossiers/Dupont/Pièces/Pièce 1.pdf");
  t.a.files.set("10 Dossiers/Dupont/Pièces/01 Assignation.pdf", pdf);
  await t.ia.rename("10 Dossiers/Dupont/Pièces/Pièce 1.pdf", "10 Dossiers/Dupont/Pièces/01 Assignation.pdf", newId);
  t.a.files.set("10 Dossiers/Dupont/Notes.md", te.encode("# Notes v2\n"));
  await t.ia.markDirty("10 Dossiers/Dupont/Notes.md", newId);
  t.a.files.delete("10 Dossiers/Martin/seul.md");
  await t.ia.markDirty("10 Dossiers/Martin/seul.md", newId);
  await t.push.pushAll();

  const r = await t.pull.pullAll();
  assert.deepEqual(r, { status: "done", applied: 3, conflicts: 0 });
  assert.deepEqual([...t.b.files.keys()].sort(), ["10 Dossiers/Dupont/Notes.md", "10 Dossiers/Dupont/Pièces/01 Assignation.pdf"]);
  assert.equal(td.decode(t.b.files.get("10 Dossiers/Dupont/Notes.md")), "# Notes v2\n");
  assert.deepEqual(t.b.files.get("10 Dossiers/Dupont/Pièces/01 Assignation.pdf"), pdf);
  assert.deepEqual(t.b.trashed, ["10 Dossiers/Martin/seul.md"]);
  assert.ok(t.b.removed.includes("10 Dossiers/Martin"));
  // le renommage n'a rien téléchargé ni réécrit : même identifiant de fichier des deux côtés
  assert.equal(t.ib.byPath("10 Dossiers/Dupont/Pièces/01 Assignation.pdf")?.fileId, t.ia.byPath("10 Dossiers/Dupont/Pièces/01 Assignation.pdf")?.fileId);
});

test("réception : une modification locale non envoyée n'est jamais écrasée (copie de conflit) ; un fichier inconnu différent non plus", async () => {
  const t = await twoDevices();
  t.a.files.set("a.md", te.encode("v1"));
  t.a.files.set("b.md", te.encode("serveur"));
  await t.ia.markDirty("a.md", newId);
  await t.ia.markDirty("b.md", newId);
  await t.push.pushAll();
  // B avait déjà son propre b.md (autre contenu), et reçoit a.md
  t.b.files.set("b.md", te.encode("local"));
  await t.pull.pullAll();
  assert.equal(td.decode(t.b.files.get("b.md")), "local");
  assert.equal(td.decode(t.b.files.get("b (reçu).md")), "serveur");
  // B modifie a.md sans l'envoyer ; A le modifie aussi
  t.b.files.set("a.md", te.encode("v2 de B"));
  await t.ib.markDirty("a.md", newId);
  t.a.files.set("a.md", te.encode("v2 de A"));
  await t.ia.markDirty("a.md", newId);
  await t.push.pushAll();
  // contenu changé des deux côtés : version de A au chemin, celle de B gardée à côté (à envoyer), rien d'écrasé
  assert.deepEqual(await t.pull.pullAll(), { status: "done", applied: 1, conflicts: 1 });
  assert.equal(td.decode(t.b.files.get("a.md")), "v2 de A");
  const copy = [...t.b.files.keys()].find((p) => p.startsWith("a (conflit ce poste "));
  assert.ok(copy, [...t.b.files.keys()].join(", "));
  assert.equal(td.decode(t.b.files.get(copy!)), "v2 de B");
  assert.equal(t.ib.byPath(copy!)?.dirty, true);
});

test("réception : miroir reculé, commit forgé, métadonnée substituée : refusés, rien n'est appliqué", async () => {
  const t = await twoDevices();
  t.a.files.set("a.md", te.encode("a"));
  t.a.files.set("b.md", te.encode("b"));
  await t.ia.markDirty("a.md", newId);
  await t.ia.markDirty("b.md", newId);
  await t.push.pushAll();
  await t.pull.pullAll();

  // retour en arrière : le serveur présente une tête plus ancienne que celle vérifiée
  t.server.headN = 0;
  assert.equal((await t.pull.pullAll()).status, "rollback");
  t.server.headN = 1;

  // nouveau commit, puis le serveur échange les métadonnées des deux entrées
  t.a.files.set("a.md", te.encode("a2"));
  t.a.files.set("b.md", te.encode("b2"));
  await t.ia.markDirty("a.md", newId);
  await t.ia.markDirty("b.md", newId);
  await t.push.pushAll();
  const [fa, fb] = [...t.server.files.values()];
  [fa.meta, fb.meta] = [fb.meta, fa.meta];
  const r = await t.pull.pullAll();
  assert.equal(r.status, "error");
  assert.equal(td.decode(t.b.files.get("a.md")), "a");
  assert.equal(t.ib.head?.n, 1);
  [fa.meta, fb.meta] = [fb.meta, fa.meta];

  // un jeton de commit forgé
  const c = t.server.commits[1];
  const token = fromB64u(c.token);
  token[0] ^= 1;
  c.token = b64u(token);
  assert.equal((await t.pull.pullAll()).status, "error");
  assert.equal(td.decode(t.b.files.get("a.md")), "a");
});

test("deux appareils écrivent : le second reçoit d'abord le commit du premier, puis envoie (pushWithPull)", async () => {
  const { pushWithPull } = await import("../src/backup/push");
  const t = await twoDevices();
  const pushB = new Pusher(t.api, t.mirror, t.ib, t.b.disk, t.server.put, t.grantId);
  t.a.files.set("de A.md", te.encode("A"));
  await t.ia.markDirty("de A.md", newId);
  await t.push.pushAll();
  t.b.files.set("de B.md", te.encode("B"));
  await t.ib.markDirty("de B.md", newId);
  const r = await pushWithPull(() => pushB.pushAll(), () => t.pull.pullAll());
  assert.deepEqual(r, { status: "done", sent: 1, committed: 1 });
  assert.equal(t.server.headN, 2);
  assert.equal(td.decode(t.b.files.get("de A.md")), "A");
  // une réception arrêtée arrête tout : tête annoncée sans ses commits (journal incomplet), ou tête reculée
  t.b.files.set("encore.md", te.encode("x"));
  await t.ib.markDirty("encore.md", newId);
  t.server.headN = 5;
  const incomplete = await pushWithPull(() => pushB.pushAll(), () => t.pull.pullAll());
  assert.equal(incomplete.status, "error");
  assert.match((incomplete as { detail: string }).detail, /sans en fournir les commits/);
  t.server.headN = 1;
  t.server.headToken = b64u(crypto.getRandomValues(new Uint8Array(32)));
  assert.equal((await pushWithPull(() => pushB.pushAll(), () => t.pull.pullAll())).status, "rollback");
  assert.equal(t.ib.dirty().length, 1);
});

test("fusion à la réception : déplacé ici, modifié ailleurs ; supprimé ailleurs, modifié ici ; puis envoi sans conflit", async () => {
  const t = await twoDevices();
  const pushB = new Pusher(t.api, t.mirror, t.ib, t.b.disk, t.server.put, t.grantId);
  t.a.files.set("x.md", te.encode("x1"));
  t.a.files.set("y.md", te.encode("y1"));
  for (const p of ["x.md", "y.md"]) await t.ia.markDirty(p, newId);
  await t.push.pushAll();
  await t.pull.pullAll();
  // B déplace x.md et modifie y.md ; A modifie x.md et supprime y.md
  t.b.files.set("dossier/x.md", t.b.files.get("x.md")!);
  t.b.files.delete("x.md");
  await t.ib.rename("x.md", "dossier/x.md", newId);
  t.b.files.set("y.md", te.encode("y2 de B"));
  await t.ib.markDirty("y.md", newId);
  t.a.files.set("x.md", te.encode("x2 de A"));
  await t.ia.markDirty("x.md", newId);
  t.a.files.delete("y.md");
  await t.ia.markDirty("y.md", newId);
  await t.push.pushAll();

  const { pushWithPull } = await import("../src/backup/push");
  const r = await pushWithPull(() => pushB.pushAll(), () => t.pull.pullAll());
  assert.equal(r.status, "done", JSON.stringify(r));
  // x : nouveau contenu de A au nouvel emplacement de B ; y : la modification de B l'emporte sur la suppression de A
  assert.equal(td.decode(t.b.files.get("dossier/x.md")), "x2 de A");
  assert.ok(!t.b.files.has("x.md"));
  assert.equal(td.decode(t.b.files.get("y.md")), "y2 de B");
  // A reçoit : les deux postes sont identiques
  await t.pull.pullAll().then(() => undefined);
  const pullA = new Puller(t.api, t.mirror, t.ia, t.a.writer, t.server.get);
  assert.equal((await pullA.pullAll()).status, "done");
  assert.deepEqual([...t.a.files.keys()].sort(), [...t.b.files.keys()].sort());
  for (const [p, d] of t.b.files) assert.deepEqual(t.a.files.get(p), d, p);
});

test("suppression massive : à confirmer avant de l'envoyer comme avant de l'appliquer", async () => {
  const t = await twoDevices();
  for (let i = 0; i < 60; i++) {
    t.a.files.set(`f${i}.md`, te.encode(`f${i}`));
    await t.ia.markDirty(`f${i}.md`, newId);
  }
  await t.push.pushAll();
  assert.equal((await t.pull.pullAll()).status, "done");
  for (let i = 0; i < 55; i++) {
    t.a.files.delete(`f${i}.md`);
    await t.ia.markDirty(`f${i}.md`, newId);
  }
  const pushed = await t.push.pushAll();
  assert.equal(pushed.status, "confirm");
  t.push.allowMassDeletion = true;
  assert.equal((await t.push.pushAll()).status, "done");
  const received = await t.pull.pullAll();
  assert.equal(received.status, "confirm");
  assert.equal((received as { deletions: number }).deletions, 55);
  assert.equal(t.b.files.size, 60);
  t.pull.allowMassDeletion = true;
  assert.equal((await t.pull.pullAll()).status, "done");
  assert.equal(t.b.files.size, 5);
});

test("retour en arrière du miroir : republier l'état de ce poste, ou accepter celui du miroir, sans rien perdre", async () => {
  const t = await twoDevices();
  t.a.files.set("a.md", te.encode("a1"));
  t.a.files.set("b.md", te.encode("b1"));
  for (const p of ["a.md", "b.md"]) await t.ia.markDirty(p, newId);
  await t.push.pushAll();
  await t.pull.pullAll();
  // le miroir « recule » : base restaurée, les commits récents perdus ; B avait modifié a.md entre-temps
  const snapshot = { files: new Map(t.server.files), commits: [...t.server.commits], headN: t.server.headN, headToken: t.server.headToken, seq: t.server.seq };
  const pushB = new Pusher(t.api, t.mirror, t.ib, t.b.disk, t.server.put, t.grantId);
  t.b.files.set("a.md", te.encode("a2 de B"));
  await t.ib.markDirty("a.md", newId);
  await pushB.pushAll();
  Object.assign(t.server, { files: snapshot.files, commits: snapshot.commits, headN: snapshot.headN, headToken: snapshot.headToken, seq: snapshot.seq });
  t.server.files = new Map([...snapshot.files].map(([k, v]) => [k, { ...v }]));
  assert.equal((await t.pull.pullAll()).status, "rollback");

  // republier : l'état de B repart vers le miroir, puis A le reçoit
  await t.pull.rebase("republish");
  const { pushWithPull } = await import("../src/backup/push");
  assert.equal((await pushWithPull(() => pushB.pushAll(), () => t.pull.pullAll())).status, "done");
  const pullA = new Puller(t.api, t.mirror, t.ia, t.a.writer, t.server.get);
  assert.equal((await pullA.pullAll()).status, "done");
  assert.equal(td.decode(t.a.files.get("a.md")), "a2 de B");

  // accepter : sur un autre « recul », la version de B est gardée à côté et l'état du miroir revient
  t.b.files.set("b.md", te.encode("b2 de B"));
  await t.ib.markDirty("b.md", newId);
  await t.pull.rebase("accept");
  assert.equal(td.decode(t.b.files.get("b.md")), "b1");
  const copy = [...t.b.files.keys()].find((p) => p.startsWith("b (conflit"));
  assert.equal(td.decode(t.b.files.get(copy!)), "b2 de B");
});

test("quarantaine rétablie à la demande du site : le poste republie l'état d'avant, les autres le reçoivent", async () => {
  const t = await twoDevices();
  const before = new Map<string, Uint8Array>();
  for (let i = 0; i < 20; i++) {
    t.a.files.set(`d/f${i}.md`, te.encode(`contenu ${i}`));
    before.set(`d/f${i}.md`, t.a.files.get(`d/f${i}.md`)!);
    await t.ia.markDirty(`d/f${i}.md`, newId);
  }
  await t.push.pushAll();
  await t.pull.pullAll();
  // un poste compromis efface 5 fichiers, en déplace un et en chiffre un autre (rançongiciel)
  for (let i = 0; i < 5; i++) {
    t.a.files.delete(`d/f${i}.md`);
    await t.ia.markDirty(`d/f${i}.md`, newId);
  }
  t.a.files.set("ailleurs/f5.md", t.a.files.get("d/f5.md")!);
  t.a.files.delete("d/f5.md");
  await t.ia.rename("d/f5.md", "ailleurs/f5.md", newId);
  t.a.files.set("d/f6.md", te.encode("chiffré !"));
  await t.ia.markDirty("d/f6.md", newId);
  t.push.allowMassDeletion = true;
  assert.equal((await t.push.pushAll()).status, "done");
  t.pull.allowMassDeletion = true;
  assert.equal((await t.pull.pullAll()).status, "done");
  assert.equal(t.b.files.size, 15);

  // sur le site : « rétablir l'état d'avant » ; le poste B le fait
  t.server.quarantine = { n: 2, decision: "RESTORE" };
  const q = await t.api.quarantine();
  assert.equal(q?.entries.length, 7);
  assert.equal(await t.pull.restoreQuarantine(q!), 7);
  const pushB = new Pusher(t.api, t.mirror, t.ib, t.b.disk, t.server.put, t.grantId);
  const { pushWithPull } = await import("../src/backup/push");
  assert.equal((await pushWithPull(() => pushB.pushAll(), () => t.pull.pullAll())).status, "done");
  await t.api.quarantineRestored(q!.n);
  assert.equal(await t.api.quarantine(), null);
  assert.deepEqual([...t.b.files.keys()].sort(), [...before.keys()].sort());
  for (const [p, d] of before) assert.deepEqual(t.b.files.get(p), d, p);

  // le poste A reçoit l'état rétabli
  const pullA = new Puller(t.api, t.mirror, t.ia, t.a.writer, t.server.get);
  assert.equal((await pullA.pullAll()).status, "done");
  assert.deepEqual([...t.a.files.keys()].sort(), [...before.keys()].sort());
  for (const [p, d] of before) assert.deepEqual(t.a.files.get(p), d, p);
});

test("remplacer le miroir : rien ne change avant la confirmation sur le site", async () => {
  const t = await twoDevices();
  const { openMirror } = await import("../src/backup/mirror");
  const { confirmOnSite } = await import("./backup-fake");
  const old = t.mirror.vaultId;
  const key = t.device;
  const r = await createMirror(t.api, key, t.grantId, undefined, true);
  assert.equal(r.confirmation?.status, "PENDING");
  assert.equal((await t.api.vault()).vaultId, old);
  confirmOnSite(t.server, r.confirmation!.id);
  assert.equal((await t.api.confirmation(r.confirmation!.id)).status, "CONFIRMED");
  assert.equal((await t.api.vault()).vaultId, r.mirror.vaultId);
  assert.equal((await openMirror(t.api, key, t.grantId)).vaultId, r.mirror.vaultId);
});

test("réception : un fichier de départ du plugin resté intact est remplacé par la version reçue (coffre neuf qui rejoint)", async () => {
  const t = await twoDevices();
  t.a.files.set("60 Documentation/Modèles/Courriels/Signature.md", te.encode("signature du cabinet"));
  t.a.files.set("autre.md", te.encode("serveur"));
  for (const p of t.a.files.keys()) await t.ia.markDirty(p, newId);
  await t.push.pushAll();
  // B : coffre neuf, fichiers de départ posés par le plugin ; « autre.md » local n'est pas un fichier de départ
  t.b.files.set("60 Documentation/Modèles/Courriels/Signature.md", te.encode("Maître Prénom NOM"));
  t.b.files.set("autre.md", te.encode("local"));
  const starter = (p: string, d: Uint8Array) => p.endsWith("Signature.md") && td.decode(d) === "Maître Prénom NOM";
  const pull = new Puller(t.api, t.mirror, t.ib, t.b.writer, t.server.get, undefined, undefined, undefined, starter);
  await pull.pullAll();
  assert.equal(td.decode(t.b.files.get("60 Documentation/Modèles/Courriels/Signature.md")), "signature du cabinet");
  assert.ok(![...t.b.files.keys()].some((k) => k.includes("Signature (reçu)")), "pas de copie à côté");
  assert.equal(td.decode(t.b.files.get("autre.md")), "local");
  assert.equal(td.decode(t.b.files.get("autre (reçu).md")), "serveur");
});

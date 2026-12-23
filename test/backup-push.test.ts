import { test } from "node:test";
import * as assert from "node:assert/strict";
import { b64u, fromB64u, uuidBytes } from "../src/backup/api";
import { FakeServer, newId, setup, te } from "./backup-fake";
import { Bytes, decryptMeta, decryptObject, generateKeyPair, sha256, toHex, unpackContent } from "../src/backup/crypto";
import { LocalIndex, MemoryKeyValue } from "../src/backup/local-index";
import { createMirror, headFingerprint, openMirror } from "../src/backup/mirror";
import { Pusher } from "../src/backup/push";

// Envoi de bout en bout contre un serveur en mémoire qui applique les règles de l'API (BACKUP-SPEC.md §5) : ce que le
// serveur reçoit doit redonner, avec les clés du coffre, exactement les fichiers du poste.

/** Ce que le serveur détient, déchiffré avec les clés du coffre : chemin → contenu. */
async function restored(server: FakeServer, mirror: Awaited<ReturnType<typeof openMirror>>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const vid = uuidBytes(mirror.vaultId);
  for (const f of server.files.values()) {
    const visible = { vaultId: vid, epoch: BigInt(0), fileId: uuidBytes(f.fileId), revision: BigInt(f.revision), commit: BigInt(f.commitN), deleted: f.deleted, objectId: f.objectId ? fromB64u(f.objectId) : null };
    const m = await decryptMeta(mirror.keys.meta, visible, fromB64u(f.meta));
    if (m.deleted) continue;
    const blob = server.s3.get(f.objectId) as Bytes;
    assert.deepEqual(await sha256(blob), m.blobSha256);
    const clear = await decryptObject(mirror.contentKeys.get(0) as Bytes, vid, { objectId: m.objectId as Bytes, epoch: 0 }, blob);
    out.set(m.path, new TextDecoder().decode(await unpackContent(clear, m.size as bigint, mirror.kCmp, m.contentMac as Bytes)));
  }
  return out;
}

test("sauvegarde : création du miroir, ouverture par l'appareil, phrase de récupération", async () => {
  const { api, device, grantId, server } = await setup();
  const created = await createMirror(api, device, grantId);
  assert.equal(created.words.length, 12);
  const opened = await openMirror(api, device, grantId);
  assert.equal(toHex(opened.mk), toHex(created.mirror.mk));
  assert.equal(toHex(opened.kCmp), toHex(created.mirror.kCmp));
  // un serveur qui substitue la clé de l'appareil dans la liste servie : refusé avant toute utilisation
  const other = await generateKeyPair();
  server.devices[0].devicePub = b64u(other.publicKey);
  await assert.rejects(openMirror(api, device, grantId));
});

test("sauvegarde : envoi, renommage sans nouvel objet, modification, suppression, réécriture identique", async () => {
  const { api, device, grantId, server, disk } = await setup();
  const { mirror } = await createMirror(api, device, grantId);
  const index = await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local);
  const pusher = new Pusher(api, mirror, index, disk, server.put, grantId);

  disk.files.set("10 Dossiers/Dupont/Notes.md", te.encode("# Notes\n" + "Conclusions récapitulatives.\n".repeat(100)));
  disk.files.set("10 Dossiers/Dupont/Pièce.pdf", crypto.getRandomValues(new Uint8Array(3000)));
  disk.files.set("vide.md", new Uint8Array(0));
  for (const p of disk.files.keys()) await index.markDirty(p, newId);
  assert.deepEqual(await pusher.pushAll(), { status: "done", sent: 3, committed: 3 });
  assert.equal(server.headN, 1);
  assert.equal(server.s3.size, 3);
  assert.equal(index.dirty().length, 0);
  assert.equal((await restored(server, mirror)).get("10 Dossiers/Dupont/Notes.md")?.length, "# Notes\n".length + "Conclusions récapitulatives.\n".length * 100);
  // la note se compresse : son objet est bien plus petit que le fichier
  const notesObject = server.files.get(index.byPath("10 Dossiers/Dupont/Notes.md")!.fileId)!.objectId;
  assert.ok(server.s3.get(notesObject)!.length < 600);

  // renommage : même identifiant, même objet, nouveau chemin
  const pdf = index.byPath("10 Dossiers/Dupont/Pièce.pdf")!;
  disk.files.set("10 Dossiers/Dupont/Pièces/Pièce 1.pdf", disk.files.get("10 Dossiers/Dupont/Pièce.pdf")!);
  disk.files.delete("10 Dossiers/Dupont/Pièce.pdf");
  await index.rename("10 Dossiers/Dupont/Pièce.pdf", "10 Dossiers/Dupont/Pièces/Pièce 1.pdf", newId);
  assert.deepEqual(await pusher.pushAll(), { status: "done", sent: 0, committed: 1 });
  assert.equal(server.s3.size, 3);
  assert.equal(server.files.get(pdf.fileId)!.revision, 2);

  // modification : nouvel objet ; suppression : marque sans objet ; réécriture identique : rien
  disk.files.set("10 Dossiers/Dupont/Notes.md", te.encode("# Notes v2\n"));
  await index.markDirty("10 Dossiers/Dupont/Notes.md", newId);
  disk.files.delete("vide.md");
  await index.markDirty("vide.md", newId);
  assert.deepEqual(await pusher.pushAll(), { status: "done", sent: 1, committed: 2 });
  await index.markDirty("10 Dossiers/Dupont/Pièces/Pièce 1.pdf", newId);
  assert.deepEqual(await pusher.pushAll(), { status: "nothing" });
  assert.equal(server.headN, 3);

  const now = await restored(server, mirror);
  assert.deepEqual([...now.keys()].sort(), ["10 Dossiers/Dupont/Notes.md", "10 Dossiers/Dupont/Pièces/Pièce 1.pdf"]);
  assert.equal(now.get("10 Dossiers/Dupont/Notes.md"), "# Notes v2\n");

  // la métadonnée ne montre au serveur ni chemin ni taille en clair ; un nouvel index (même clé) relit tout
  assert.ok(!JSON.stringify([...server.files.values()]).includes("Dupont"));
  const reopened = await LocalIndex.open((index as unknown as { kv: MemoryKeyValue }).kv, mirror.keys.local);
  assert.equal(reopened.head?.n, 3);
  assert.equal(reopened.byPath("10 Dossiers/Dupont/Pièces/Pièce 1.pdf")?.fileId, pdf.fileId);
  assert.notEqual(await headFingerprint(reopened.head!.token), "—");
});

test("sauvegarde : un autre appareil a écrit d'abord : rien n'est perdu, les fichiers restent en attente", async () => {
  const { api, device, grantId, server, disk } = await setup();
  const { mirror } = await createMirror(api, device, grantId);
  const index = await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local);
  const pusher = new Pusher(api, mirror, index, disk, server.put, grantId);
  disk.files.set("a.md", te.encode("a"));
  await index.markDirty("a.md", newId);
  server.headN = 5;
  server.headToken = b64u(crypto.getRandomValues(new Uint8Array(32)));
  const r = await pusher.pushAll();
  assert.equal(r.status, "head-moved");
  assert.equal(index.dirty().length, 1);
  assert.equal(index.head, null);
});

test("index local : chiffré au repos, un enregistrement illisible est ignoré", async () => {
  const kv = new MemoryKeyValue();
  const key = crypto.getRandomValues(new Uint8Array(32));
  const idx = await LocalIndex.open(kv, key);
  await idx.markDirty("10 Dossiers/Secret/Notes.md", newId);
  const stored = [...kv.map.values()].map((v) => Buffer.from(v).toString("latin1")).join("");
  assert.ok(!stored.includes("Secret"));
  await kv.put("f:corrompu", new Uint8Array(40));
  const again = await LocalIndex.open(kv, key);
  assert.equal(again.all().length, 1);
  assert.equal((await LocalIndex.open(kv, crypto.getRandomValues(new Uint8Array(32)))).all().length, 0);
});

test("sauvegarde : un fichier « à la demande » n'est ni lu ni pris pour une suppression", async () => {
  const { api, device, grantId, server, disk } = await setup();
  const { mirror } = await createMirror(api, device, grantId);
  const index = await LocalIndex.open(new MemoryKeyValue(), mirror.keys.local);
  const pusher = new Pusher(api, mirror, index, disk, server.put, grantId);
  disk.files.set("Pièces/scan.pdf", te.encode("%PDF scan"));
  await index.markDirty("Pièces/scan.pdf", newId);
  await pusher.pushAll();
  // OneDrive libère l'espace : le fichier reste, son contenu n'est plus sur le disque
  disk.placeholders.add("Pièces/scan.pdf");
  await index.markDirty("Pièces/scan.pdf", newId);
  assert.deepEqual(await pusher.pushAll(), { status: "nothing" });
  assert.equal(server.headN, 1);
  assert.equal(index.dirty().length, 0);
  assert.equal(index.byPath("Pièces/scan.pdf")?.synced?.deleted, false);
});

test("envois en parallèle : jamais plus que la limite, tous faits, la première erreur renvoyée après les autres", async () => {
  const { inParallel } = await import("../src/backup/push");
  let running = 0;
  let peak = 0;
  const done: number[] = [];
  await inParallel([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5 + (n % 3)));
    done.push(n);
    running--;
  });
  assert.equal(peak, 3);
  assert.deepEqual(done.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  let finished = 0;
  await assert.rejects(
    inParallel([1, 2, 3, 4], 2, async (n) => {
      await new Promise((r) => setTimeout(r, n));
      if (n === 1) throw new Error("refusé");
      finished++;
    }),
    /refusé/
  );
  assert.equal(running, 0);
  assert.ok(finished >= 1);
  await inParallel([], 4, async () => assert.fail("rien à faire"));
});

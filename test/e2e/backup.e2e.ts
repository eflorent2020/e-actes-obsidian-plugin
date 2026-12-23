/**
 * Scénario de bout en bout de la sauvegarde (lancé par scripts/e2e-backup.mjs) contre la vraie API, Postgres et
 * Garage, avec le code du plugin : compte, connexion (PKCE + DPoP), création du miroir, envoi, appairage d'un second
 * poste, réception, modifications croisées, poste neuf rejoint par la phrase de récupération et reconstitué, poste
 * retiré (refus immédiat, rotation, rechiffrement).
 */
import * as assert from "node:assert/strict";
import { BackupApiError, uuidBytes } from "../../src/backup/api";
import { Bytes, decryptObject } from "../../src/backup/crypto";
import { acceptPairing, approvePairing, finishPairing, joinWithRecovery, requestPairing, sendPairingCode } from "../../src/backup/join";
import { createMirror, openMirror } from "../../src/backup/mirror";
import { reencryptBatch, rotateMirror } from "../../src/backup/rotation";
import { te, randomBytes, td, sql, Browser, account, device, getObject, station, done, same } from "./harness";

async function main(): Promise<void> {
  const site = new Browser();
  await account(site);

  // poste A : crée le miroir et envoie un coffre d'exemple
  const a = await device(site, "Poste A");
  const { mirror, words } = await createMirror(a.api, a.key, a.grantId);
  const A = await station(a, mirror);
  A.vault.files.set("10 Dossiers/Dupont c. Société Générale/Notes.md", te.encode("# Notes\n" + "Conclusions récapitulatives.\n".repeat(200)));
  A.vault.files.set("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation.pdf", randomBytes(300_000));
  A.vault.files.set("10 Dossiers/Martin/Courriel.eml", te.encode("From: a@b.fr\n\n" + "Bonjour,\n".repeat(500)));
  A.vault.files.set("20 Tableaux de bord/Agenda.base", te.encode("views: []\n"));
  for (const p of A.vault.files.keys()) await A.index.markDirty(p, () => crypto.randomUUID());
  done(await A.sync());
  console.log("✔ poste A : miroir créé, coffre envoyé");

  // la base ne contient aucun chemin en clair (zero-knowledge) ; ici psql est superutilisateur (pas de Row Level Security)
  assert.equal(sql("SELECT count(*) FROM eactes.backup_file"), "4");
  assert.equal(sql("SELECT count(*) FROM eactes.backup_file WHERE position('Dupont'::bytea IN meta_ciphertext) > 0 OR position('Notes'::bytea IN meta_ciphertext) > 0"), "0", "chemins en clair dans la base");

  // poste B : appairage depuis A, puis réception
  const b = await device(site, "Poste B");
  const requestId = await requestPairing(b.api, b.key);
  const code = await acceptPairing(a.api, requestId);
  await sendPairingCode(b.api, b.key, b.grantId, requestId, code);
  const pending = (await a.api.openPairings()).find((p) => p.requestId === requestId);
  assert.ok(pending && (await approvePairing(a.api, mirror, pending, code)), "appairage approuvé");
  const mirrorB = await finishPairing(b.api, b.key, b.grantId, requestId);
  assert.ok(mirrorB);
  const B = await station(b, mirrorB);
  done(await B.puller.pullAll());
  same(A.vault, B.vault, "poste B après appairage");
  console.log("✔ poste B : appairé, coffre reçu à l'identique");

  // modifications croisées : B renomme et modifie, A supprime et ajoute ; chacun synchronise
  const pdf = B.vault.files.get("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation.pdf") as Bytes;
  B.vault.files.delete("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation.pdf");
  B.vault.files.set("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation du 12 mars.pdf", pdf);
  await B.index.rename("10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation.pdf", "10 Dossiers/Dupont c. Société Générale/Pièces/01 Assignation du 12 mars.pdf", () => crypto.randomUUID());
  B.vault.files.set("10 Dossiers/Dupont c. Société Générale/Notes.md", te.encode("# Notes (B)\n"));
  await B.index.markDirty("10 Dossiers/Dupont c. Société Générale/Notes.md", () => crypto.randomUUID());
  done(await B.sync());
  A.vault.files.delete("10 Dossiers/Martin/Courriel.eml");
  await A.index.markDirty("10 Dossiers/Martin/Courriel.eml", () => crypto.randomUUID());
  A.vault.files.set("10 Dossiers/Dupont c. Société Générale/Pièces/02 Conclusions.md", te.encode("Conclusions"));
  await A.index.markDirty("10 Dossiers/Dupont c. Société Générale/Pièces/02 Conclusions.md", () => crypto.randomUUID());
  done(await A.sync());
  done(await B.puller.pullAll());
  same(A.vault, B.vault, "modifications croisées");
  assert.equal(td.decode(A.vault.files.get("10 Dossiers/Dupont c. Société Générale/Notes.md")), "# Notes (B)\n");
  console.log("✔ modifications croisées : les deux postes identiques");

  // poste C : neuf, rejoint par la phrase de récupération, reconstitue le coffre
  const c = await device(site, "Poste C");
  const mirrorC = await joinWithRecovery(c.api, c.key, c.grantId, words.join(" "));
  const C = await station(c, mirrorC);
  done(await C.puller.pullAll());
  same(A.vault, C.vault, "poste neuf");
  console.log("✔ poste C : rejoint par la phrase de récupération, coffre reconstitué à l'identique");

  // poste B perdu : A le retire (avec effacement) ; B est refusé aussitôt, avant l'expiration de son jeton
  await a.api.revokeDevice(b.grantId, true);
  const refused = await b.api.head().then(() => null, (e: BackupApiError) => e);
  assert.ok(refused instanceof BackupApiError && refused.code === "DEVICE_REVOKED" && refused.body.wipe === true, "B refusé");
  await b.api.wiped();
  // écritures refusées tant que la rotation n'est pas faite
  assert.equal((await a.api.head()).rotationRequired, true);
  A.vault.files.set("10 Dossiers/Dupont c. Société Générale/Pièces/03 Jugement.pdf", randomBytes(50_000));
  await A.index.markDirty("10 Dossiers/Dupont c. Société Générale/Pièces/03 Jugement.pdf", () => crypto.randomUUID());
  assert.equal((await A.sync()).status, "error");
  // rotation par A (sans saisie), puis envoi à la nouvelle époque ; son index se relit
  const mirror1 = await rotateMirror(a.api, mirror, a.key, a.grantId);
  assert.equal(mirror1.epoch, 1);
  const A1 = await station(a, mirror1, { vault: A.vault, kv: A.kv });
  done(await A1.sync());
  const jugement = A1.index.byPath("10 Dossiers/Dupont c. Société Générale/Pièces/03 Jugement.pdf")?.synced;
  assert.equal(jugement?.objectEpoch, 1);
  // l'objet écrit après la rotation : illisible avec la clé que B connaissait
  const [dl] = await a.api.download([jugement!.objectId!]);
  const blob = await getObject(dl.url);
  await assert.rejects(decryptObject(mirrorB.keys.content, uuidBytes(mirror.vaultId), { objectId: jugement!.objectId!, epoch: 1 }, blob));
  // rechiffrement progressif des objets de l'époque 0
  const started = Date.now();
  for (let batch = reencryptBatch(A1.index.all(), 1, 50); batch.length; batch = reencryptBatch(A1.index.all(), 1, 50)) {
    for (const r of batch) await A1.index.put({ ...r, dirty: true });
    done(await A1.sync());
  }
  console.log(`  rechiffrement : ${A1.index.all().length} fichiers en ${Date.now() - started} ms`);
  // plus aucun fichier courant sous l'époque 0 (les anciens objets, orphelins, sont effacés après le délai de grâce)
  assert.equal(sql("SELECT count(*) FROM eactes.backup_file f JOIN eactes.backup_object o ON o.user_id = f.user_id AND o.object_id = f.object_id WHERE o.epoch = 0"), "0");
  // C (resté relié) suit la rotation et reçoit tout
  const C1 = await station(c, await openMirror(c.api, c.key, c.grantId), { vault: C.vault, kv: C.kv });
  done(await C1.puller.pullAll());
  same(A.vault, C.vault, "après rotation");
  console.log("✔ poste B retiré : refusé aussitôt, rotation, nouvel objet illisible pour lui, rechiffrement fait");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(`✖ ${(e as Error).stack ?? e}`);
    process.exit(1);
  }
);

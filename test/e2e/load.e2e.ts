/**
 * Mesure de charge de la sauvegarde (BACKUP-PLAN.md, phase 8) contre la vraie API, Postgres et Garage locaux : envoi
 * initial d'un gros coffre, reconstitution d'un poste neuf, rechiffrement complet après une rotation. Les chiffres
 * mesurent le code (chiffrement, journal, commits, API) ; le réseau et le stockage de l'hébergeur retenu se mesurent
 * chez lui.
 *
 *   E2E_ENTRY=load E2E_LOAD_FILES=50000 E2E_LOAD_BIG_MB=500 npm run e2e:backup
 */
import * as assert from "node:assert/strict";
import { BackupApi } from "../../src/backup/api";
import { joinWithRecovery } from "../../src/backup/join";
import { createMirror } from "../../src/backup/mirror";
import { reencryptBatch, rotateMirror } from "../../src/backup/rotation";
import { Browser, account, device, done, randomBytes, sql, station, te } from "./harness";

const FILES = Number(process.env.E2E_LOAD_FILES ?? 5000);
const BIG_MB = Number(process.env.E2E_LOAD_BIG_MB ?? 100);

const seconds = (t0: number) => (Date.now() - t0) / 1000;
const rate = (n: number, s: number, unit: string) => `${(n / s).toFixed(n / s < 10 ? 1 : 0)} ${unit}/s`;

/** Temps passé dans chaque appel de l'API (somme, en secondes), pour savoir où va le temps. */
const spent = new Map<string, number>();
for (const name of ["prepare", "complete", "commit", "changes", "download"] as const) {
  const real = BackupApi.prototype[name] as (...a: unknown[]) => Promise<unknown>;
  (BackupApi.prototype as unknown as Record<string, unknown>)[name] = async function (this: BackupApi, ...args: unknown[]) {
    const t = Date.now();
    try {
      return await real.apply(this, args);
    } finally {
      spent.set(name, (spent.get(name) ?? 0) + (Date.now() - t) / 1000);
    }
  };
}
const report = () => {
  console.log(`  dont API : ${[...spent].map(([k, v]) => `${k} ${v.toFixed(1)} s`).join(", ")}`);
  spent.clear();
};

async function main(): Promise<void> {
  const site = new Browser();
  await account(site);
  sql(`UPDATE eactes.app_user SET backup_quota_bytes = ${(FILES * 8_000 + BIG_MB * 2_000_000) * 2} WHERE 'BACKUP_BETA' = ANY (roles)`);
  const a = await device(site, "Poste A");
  const { mirror, words } = await createMirror(a.api, a.key, a.grantId);
  const A = await station(a, mirror);

  // un coffre de cabinet : beaucoup de petites notes, quelques grosses pièces
  let bytes = 0;
  for (let i = 0; i < FILES; i++) {
    const data = te.encode(`# Note ${i}\n` + "Conclusions récapitulatives, moyens et pièces.\n".repeat(20 + (i % 80)));
    A.vault.files.set(`10 Dossiers/Dossier ${Math.floor(i / 100)}/Note ${i}.md`, data);
    bytes += data.length;
  }
  const big = Math.max(0, Math.round(BIG_MB / 25));
  for (let i = 0; i < big; i++) {
    const data = randomBytes(25_000_000);
    A.vault.files.set(`10 Dossiers/Pièces/Scan ${i}.pdf`, data);
    bytes += data.length;
  }
  for (const p of A.vault.files.keys()) await A.index.markDirty(p, () => crypto.randomUUID());
  const total = A.vault.files.size;
  console.log(`coffre : ${total} fichiers, ${(bytes / 1e6).toFixed(0)} Mo`);

  let t0 = Date.now();
  done(await A.sync());
  const push = seconds(t0);
  console.log(`envoi initial : ${push.toFixed(0)} s (${rate(total, push, "fichiers")}, ${rate(bytes / 1e6, push, "Mo")})`);
  report();

  const b = await device(site, "Poste neuf");
  const mb = await joinWithRecovery(b.api, b.key, b.grantId, words.join(" "));
  const B = await station(b, mb);
  t0 = Date.now();
  done(await B.puller.pullAll());
  const pull = seconds(t0);
  assert.equal(B.vault.files.size, total);
  console.log(`poste neuf reconstitué : ${pull.toFixed(0)} s (${rate(total, pull, "fichiers")}, ${rate(bytes / 1e6, pull, "Mo")})`);
  report();

  // rotation puis rechiffrement de tout le coffre (en production : 50 fichiers par relevé de 10 minutes)
  await a.api.revokeDevice(b.grantId, false);
  const m1 = await rotateMirror(a.api, mirror, a.key, a.grantId);
  const A1 = await station(a, m1, { vault: A.vault, kv: A.kv });
  t0 = Date.now();
  for (let batch = reencryptBatch(A1.index.all(), 1, 5000); batch.length; batch = reencryptBatch(A1.index.all(), 1, 5000)) {
    for (const r of batch) await A1.index.put({ ...r, dirty: true });
    done(await A1.sync());
  }
  const reenc = seconds(t0);
  console.log(`rechiffrement complet : ${reenc.toFixed(0)} s (${rate(total, reenc, "fichiers")}) ; au rythme de production : ${Math.ceil(total / 7200)} jour(s)`);

  console.log(`base : ${sql("SELECT pg_size_pretty(pg_database_size(current_database()))")}, ${sql("SELECT count(*) FROM eactes.backup_commit")} commits`);
  console.log("✔ mesure de charge faite");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(`✖ ${(e as Error).stack ?? e}`);
    process.exit(1);
  }
);

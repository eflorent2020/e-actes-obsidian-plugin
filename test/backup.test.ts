import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import git from "isomorphic-git";
import { DEFAULT_GITIGNORE, ensureRepo, pendingChanges, planBatches, pushErrorMessage, save } from "../src/backup/git";

const noHttp = {} as never; // pas de dépôt distant dans ces tests
const author = { name: "Test", email: "t@example.fr" };

function vault(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "coffre-"));
  const w = (rel: string, content: string | Buffer) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  };
  w("10 Dossiers/2026-014 Dupont c. Dupont/_Dossier.md", "---\ntype: dossier\n---\n");
  w("10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret/scan.pdf", Buffer.alloc(3000, 7));
  w(".obsidian/plugins/e-actes/data.json", '{"settings":{"pisteClientSecret":"SECRET"}}');
  w(".obsidian/plugins/e-actes/main.js", "// code");
  w(".obsidian/plugins/e-actes/node_modules/x/index.js", "// dépendance");
  w(".obsidian/workspace.json", "{}");
  return dir;
}

test("sauvegarde : lots d'au plus N octets, un gros fichier seul dans son lot", () => {
  const c = (path: string, size: number) => ({ path, size, removed: false });
  assert.deepEqual(planBatches([c("a", 60), c("b", 50), c("c", 10), c("gros", 500), c("d", 5)], 100).map((b) => b.map((x) => x.path)), [["a"], ["b", "c"], ["gros"], ["d"]]);
  assert.deepEqual(planBatches([], 100), []);
});

test("sauvegarde : git init + .gitignore, .obsidian exclu, lots committés", async () => {
  const dir = vault();
  try {
    assert.equal(await ensureRepo(fs, dir, "main"), true);
    assert.equal(fs.readFileSync(path.join(dir, ".gitignore"), "utf8"), DEFAULT_GITIGNORE);
    assert.equal(await ensureRepo(fs, dir, "main"), false, "déjà créé");
    const changes = (await pendingChanges(fs, dir)).map((c) => c.path).sort();
    assert.deepEqual(changes, [".gitignore", "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret/scan.pdf", "10 Dossiers/2026-014 Dupont c. Dupont/_Dossier.md"], ".obsidian exclu");
    const progress: string[] = [];
    const r = await save(fs, noHttp, dir, { branch: "main", author, message: "Ouverture 2026-12-15 09:00", remote: null, maxBytes: 2000, onProgress: (p) => progress.push(`${p.phase}:${p.batch}/${p.batches}`) });
    // ordre des chemins : .gitignore | scan.pdf (3000 o, seul) | _Dossier.md
    assert.deepEqual([r.changes, r.commits, r.pushed], [3, 3, false]);
    assert.ok(!progress.some((p) => p.startsWith("push")), "pas de dépôt distant : pas d'envoi");
    const log = await git.log({ fs, dir });
    assert.deepEqual(log.map((l) => l.commit.message.trim()), ["Ouverture 2026-12-15 09:00 (lot 3/3)", "Ouverture 2026-12-15 09:00 (lot 2/3)", "Ouverture 2026-12-15 09:00 (lot 1/3)"]);
    const files = await git.listFiles({ fs, dir, ref: "HEAD" });
    assert.ok(!files.some((f) => f.startsWith(".obsidian/")), ".obsidian (configuration, plugins, data.json) jamais committé");
    assert.equal((await pendingChanges(fs, dir)).length, 0, "tout est sauvegardé");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("sauvegarde : à l'ouverture suivante, seuls les fichiers modifiés, ajoutés ou supprimés", async () => {
  const dir = vault();
  try {
    await ensureRepo(fs, dir, "main");
    await save(fs, noHttp, dir, { branch: "main", author, message: "Ouverture", remote: null });
    fs.writeFileSync(path.join(dir, "10 Dossiers/2026-014 Dupont c. Dupont/_Dossier.md"), "---\ntype: dossier\nstatut: clos\n---\n");
    fs.writeFileSync(path.join(dir, "10 Dossiers/2026-014 Dupont c. Dupont/Note.md"), "note");
    fs.rmSync(path.join(dir, "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret/scan.pdf"));
    const changes = await pendingChanges(fs, dir);
    assert.deepEqual(changes.map((c) => `${c.removed ? "-" : "+"}${c.path.split("/").pop()}`).sort(), ["+Note.md", "+_Dossier.md", "-scan.pdf"]);
    const r = await save(fs, noHttp, dir, { branch: "main", author, message: "Fermeture", remote: null });
    assert.deepEqual([r.changes, r.commits], [3, 1]);
    const files = await git.listFiles({ fs, dir, ref: "HEAD" });
    assert.ok(!files.some((f) => f.endsWith("scan.pdf")), "fichier supprimé retiré du dépôt");
    assert.deepEqual(await save(fs, noHttp, dir, { branch: "main", author, message: "Ouverture", remote: null }), { changes: 0, commits: 0, pushed: false }, "rien de nouveau : pas de commit");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("sauvegarde : messages d'échec du push", () => {
  assert.match(pushErrorMessage({ message: "x", code: "PushRejectedError" }), /dépôt distant plus récent/);
  assert.match(pushErrorMessage({ message: "HTTP Error: 401", code: "HttpError", data: { statusCode: 401 } }), /identifiants refusés/);
  assert.match(pushErrorMessage({ message: "remote: error: File big.pdf is 465.00 MB; this exceeds GitHub's file size limit" }), /100 Mo/);
  assert.match(pushErrorMessage({ message: "HTTP Error: 500", code: "HttpError", data: { statusCode: 500 } }), /HTTP 500/);
  assert.match(pushErrorMessage({ message: "ECONNREFUSED" }), /push impossible : ECONNREFUSED/);
});

test("sauvegarde : .gitignore modifié → fichiers suivis désormais ignorés retirés du dépôt, gardés sur le disque", async () => {
  const dir = vault();
  try {
    await ensureRepo(fs, dir, "main");
    fs.writeFileSync(path.join(dir, ".gitignore"), ".obsidian/plugins/*/data.json\n"); // ancienne version : .obsidian suivi
    await save(fs, noHttp, dir, { branch: "main", author, message: "Ouverture", remote: null });
    assert.ok((await git.listFiles({ fs, dir, ref: "HEAD" })).some((f) => f.startsWith(".obsidian/")), "suivi avant");
    fs.writeFileSync(path.join(dir, ".gitignore"), DEFAULT_GITIGNORE);
    const changes = await pendingChanges(fs, dir);
    assert.ok(changes.some((c) => c.removed && c.path === ".obsidian/plugins/e-actes/main.js"));
    await save(fs, noHttp, dir, { branch: "main", author, message: "Fermeture", remote: null });
    assert.ok(!(await git.listFiles({ fs, dir, ref: "HEAD" })).some((f) => f.startsWith(".obsidian/")), "retiré du dépôt");
    assert.ok(fs.existsSync(path.join(dir, ".obsidian/plugins/e-actes/main.js")), "toujours sur le disque");
    assert.equal((await pendingChanges(fs, dir)).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

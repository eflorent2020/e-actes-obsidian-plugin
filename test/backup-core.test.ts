import { test } from "node:test";
import * as assert from "node:assert/strict";
import { caseKey, freeName, normalizePathName, normalizeSegment } from "../src/backup/names";
import { isSynced } from "../src/backup/exclusions";
import { CALM_MS, MAX_WAIT_MS, due, readyAt, touch } from "../src/backup/schedule";
import { cloudFolder, diskEncryption, otherSync, parseBitLocker, parseFileVault, parseLsblk, parsePlaceholders, placeholderScript, placeholderStat, shouldRemindDisk, syncPause } from "../src/backup/guards";

// Cœur de la sauvegarde côté plugin (BACKUP-SPEC.md §7.5, §8) : noms, exclusions, calendrier d'envoi.

test("noms : NFC, caractères interdits sous Windows, point ou espace final, noms réservés", () => {
  assert.equal(normalizeSegment("Pièce.pdf"), "Pièce.pdf");
  assert.equal(normalizeSegment('a:b<c>d"e|f?g*h\\i.pdf'), "a-b-c-d-e-f-g-h-i.pdf");
  assert.equal(normalizeSegment("tab\tici.md"), "tab-ici.md");
  assert.equal(normalizeSegment("fin. . "), "fin");
  assert.equal(normalizeSegment("..."), "-");
  assert.equal(normalizeSegment("CON"), "CON_");
  assert.equal(normalizeSegment("nul.txt"), "nul_.txt");
  assert.equal(normalizeSegment("com1.md"), "com1_.md");
  assert.equal(normalizeSegment("console.md"), "console.md");
  assert.equal(normalizeSegment("15 Bac à sable"), "15 Bac à sable");
  assert.equal(normalizePathName("10 Dossiers/Dupont: appel/Pièce?.pdf"), "10 Dossiers/Dupont- appel/Pièce-.pdf");
  assert.equal(normalizePathName("déjà/conforme.md"), "déjà/conforme.md");
});

test("noms : casse et premier nom libre", () => {
  assert.equal(caseKey("Note.MD"), caseKey("note.md"));
  const taken = new Set(["a/b.pdf", "a/b (2).pdf", "a/sans"].map(caseKey));
  const isTaken = (p: string) => taken.has(caseKey(p));
  assert.equal(freeName("a/B.pdf", isTaken), "a/B (3).pdf");
  assert.equal(freeName("a/libre.pdf", isTaken), "a/libre.pdf");
  assert.equal(freeName("a/sans", isTaken), "a/sans (2)");
  assert.equal(freeName("a.b/sans", (p) => p === "a.b/sans"), "a.b/sans (2)");
});

test("exclusions : configuration, corbeille, git, temporaires, agenda, boîte d'arrivée, réglables", () => {
  const s = { configDir: ".obsidian", icsPath: "agenda.ics", inboxFolder: "00 A classer", extra: ["Privé", " "] };
  for (const p of ["10 Dossiers/Dupont/Notes.md", "agenda.ics.md", "00 A classer bis/x.md", "Privée/x.md", "Pièce.pdf"]) {
    assert.ok(isSynced(p, s), p);
  }
  for (const p of [".obsidian/plugins/x/data.json", ".trash/a.md", ".git/HEAD", "a/~$rapport.docx", "a/x.tmp", "a/.DS_Store",
    "agenda.ics", "00 A classer/courriel.eml", "Privé/x.md", "Privé", "a/Thumbs.db", "a/dl.crdownload"]) {
    assert.ok(!isSynced(p, s), p);
  }
  assert.ok(isSynced("agenda.ics", { ...s, icsPath: "Agenda/agenda.ics" }));
});

test("calendrier d'envoi : 30 s de calme, 5 min au plus en saisie continue", () => {
  let p = touch(undefined, 0);
  assert.equal(readyAt(p), CALM_MS);
  for (let t = 10_000; t <= 400_000; t += 10_000) p = touch(p, t);
  assert.equal(p.firstAt, 0);
  assert.equal(readyAt(p), MAX_WAIT_MS);
  const pending = new Map([["a.md", touch(undefined, 0)], ["b.md", touch(undefined, 20_000)], ["c.md", p]]);
  assert.deepEqual(due(pending, 29_999), { ready: [], next: 30_000 });
  assert.deepEqual(due(pending, 30_000), { ready: ["a.md"], next: 50_000 });
  assert.deepEqual(due(pending, 300_000).ready.sort(), ["a.md", "b.md", "c.md"]);
  assert.deepEqual(due(new Map(), 0), { ready: [], next: null });
});

test("chiffrement du disque : BitLocker, FileVault, LUKS", async () => {
  assert.equal(parseBitLocker("1\r\n"), "ON");
  assert.equal(parseBitLocker("5"), "OFF");
  assert.equal(parseBitLocker(""), "UNKNOWN");
  assert.equal(parseFileVault("FileVault is On.\n"), "ON");
  assert.equal(parseFileVault("FileVault is Off.\n"), "OFF");
  assert.equal(parseLsblk("part\ncrypt\ndisk\n"), "ON");
  assert.equal(parseLsblk("part\ndisk\n"), "OFF");
  assert.equal(parseLsblk(""), "UNKNOWN");
  const calls: string[] = [];
  const run = async (cmd: string, args: string[]) => {
    calls.push([cmd, ...args].join(" "));
    if (cmd === "findmnt") return "/dev/mapper/home[/coffres]\n";
    if (cmd === "lsblk") return "crypt\npart\ndisk\n";
    if (cmd === "powershell.exe") return "2\n";
    return null;
  };
  assert.equal(await diskEncryption("linux", "/home/me/coffre", run), "ON");
  assert.ok(calls.includes("lsblk -s -n -o TYPE /dev/mapper/home"));
  assert.equal(await diskEncryption("win32", "D:\\Cabinet\\coffre", run), "OFF");
  assert.ok(calls.at(-1)?.includes("NameSpace('D:\\')"));
  assert.equal(await diskEncryption("darwin", "/Users/me/coffre", run), "UNKNOWN");
  assert.equal(await diskEncryption("win32", "\\\\serveur\\partage", run), "UNKNOWN");
});

test("autres synchronisations : Obsidian Sync et plugins bloquent, dossiers cloud avertissent, git informe", () => {
  const none = (_: string) => [] as string[];
  const env = (vaultPath: string, list = none, vars: Record<string, string> = {}) => ({ vaultPath, home: "/Users/me", env: vars, list });
  const off = () => false;
  assert.deepEqual(otherSync(true, (id) => id === "remotely-save", env("/data/coffre")), { blocking: ["Obsidian Sync", "Remotely Save"], cloud: null, git: false });
  assert.equal(cloudFolder(env("C:\\Users\\me\\OneDrive - Cabinet\\Coffre", none, { OneDriveCommercial: "C:\\Users\\me\\OneDrive - Cabinet" })), "OneDrive");
  assert.equal(cloudFolder(env("/Users/me/Library/CloudStorage/GoogleDrive-avocat@cabinet.fr/Mon Drive/Coffre")), "Google Drive");
  assert.equal(cloudFolder(env("/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Coffre")), "iCloud Drive");
  assert.equal(cloudFolder(env("/Users/me/Dropbox/Coffre")), "Dropbox");
  assert.equal(cloudFolder(env("/srv/partage/coffre", (d) => (d === "/srv/partage" ? [".stfolder", "x"] : []))), "Syncthing");
  assert.equal(cloudFolder(env("/home/me/nc/coffre", (d) => (d === "/home/me/nc" ? [".sync_3f2a1b.db"] : []))), "Nextcloud");
  assert.equal(cloudFolder(env("/home/me/coffre")), null);
  const r = otherSync(false, (id) => id === "obsidian-git", env("/home/me/coffre", (d) => (d === "/home/me/coffre" ? [".git"] : [])));
  assert.deepEqual(r, { blocking: [], cloud: null, git: true });
  assert.equal(otherSync(false, off, env("/home/me/coffre", (d) => (d === "/home/me/coffre" ? [".git"] : []))).git, true);
});

test("après l'activation : rappels du disque, pause si une autre synchronisation apparaît, fichiers à la demande", () => {
  assert.ok(shouldRemindDisk("2026-12-23", "2026-12-23", ""));
  assert.ok(!shouldRemindDisk("2026-12-23", "2026-12-20", "2026-12-23"));
  assert.ok(shouldRemindDisk("2026-12-24", "2026-12-20", "2026-12-23"));
  assert.ok(!shouldRemindDisk("2027-01-02", "2026-12-20", "2026-12-28"));
  assert.ok(shouldRemindDisk("2027-01-04", "2026-12-20", "2026-12-28"));
  const none = { blocking: [], cloud: null, git: false };
  assert.equal(syncPause(none, ""), null);
  assert.equal(syncPause({ ...none, cloud: "OneDrive" }, "OneDrive"), null);
  assert.match(syncPause({ ...none, cloud: "OneDrive" }, "") ?? "", /OneDrive/);
  assert.match(syncPause({ ...none, blocking: ["Obsidian Sync"], cloud: "OneDrive" }, "OneDrive") ?? "", /Obsidian Sync/);
  assert.ok(placeholderStat({ size: 4096, blocks: 0 }));
  assert.ok(!placeholderStat({ size: 4096, blocks: 8 }));
  assert.ok(!placeholderStat({ size: 0, blocks: 0 }));
  assert.ok(!placeholderStat({ size: 4096 }));
  assert.match(placeholderScript("C:\\Users\\me\\OneDrive\\L'étude"), /'C:\\Users\\me\\OneDrive\\L''étude'/);
  assert.deepEqual(parsePlaceholders("C:\\Users\\me\\OneDrive\\Coffre\\Pièces\\a.pdf\r\nC:\\Ailleurs\\b.pdf\r\n\r\n", "C:\\Users\\me\\OneDrive\\Coffre"), ["Pièces/a.pdf"]);
});

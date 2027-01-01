import { test } from "node:test";
import * as assert from "node:assert/strict";
import JSZip from "jszip";
import { expandZip, isZipName, unzipEntries, zipEntryName } from "../src/zip-extract";

test("zip : nom des entrées (arborescence aplatie, fichiers système ignorés)", () => {
  assert.ok(isZipName("Bulletins.ZIP"));
  assert.ok(!isZipName("zip.pdf"));
  assert.equal(zipEntryName("Bulletins/2025/sept.pdf"), "sept.pdf");
  assert.equal(zipEntryName("a\\b\\c.pdf"), "c.pdf");
  assert.equal(zipEntryName("../../etc/passwd"), "passwd");
  for (const n of ["dossier/", "__MACOSX/._sept.pdf", ".DS_Store", "x/Thumbs.db", "~$lettre.docx", "a.tmp"]) assert.equal(zipEntryName(n), null, n);
});

const bytes = (s: string) => new TextEncoder().encode(s);

test("zip : fichiers lus, archive imbriquée décompressée", async () => {
  const inner = new JSZip();
  inner.file("caf.pdf", "CAF");
  const z = new JSZip();
  z.file("Bulletins/sept.pdf", "SEPT");
  z.file("__MACOSX/Bulletins/._sept.pdf", "x");
  z.folder("vide");
  z.file("autres.zip", await inner.generateAsync({ type: "uint8array" }));
  const list = await unzipEntries(await z.generateAsync({ type: "uint8array" }));
  assert.deepEqual(list.map((e) => [e.name, new TextDecoder().decode(e.content)]).sort(), [["caf.pdf", "CAF"], ["sept.pdf", "SEPT"]]);
});

test("zip : archive illisible ou vide gardée telle quelle, autre fichier inchangé", async () => {
  const errs: string[] = [];
  assert.deepEqual((await expandZip("abime.zip", bytes("pas un zip"), (w) => errs.push(w))).map((e) => e.name), ["abime.zip"]);
  assert.equal(errs.length, 1);
  const empty = await new JSZip().generateAsync({ type: "uint8array" });
  assert.deepEqual((await expandZip("vide.zip", empty)).map((e) => e.name), ["vide.zip"]);
  assert.deepEqual((await expandZip("lettre.pdf", bytes("x"))).map((e) => e.name), ["lettre.pdf"]);
});

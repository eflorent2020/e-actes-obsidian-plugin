import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DESKTOP_INBOX_NAME, IMPORTED_DIR, desktopInboxDir, freeName, importableFiles, isIgnoredFile } from "../src/desktop-inbox";

test("Bureau : dossier surveillé — réglage, sinon <Bureau>/A classer e-actes (Windows, macOS, Linux, sans Electron)", () => {
  assert.equal(desktopInboxDir("", "C:\\Users\\Me\\OneDrive\\Bureau", "C:\\Users\\Me", "\\"), `C:\\Users\\Me\\OneDrive\\Bureau\\${DESKTOP_INBOX_NAME}`);
  assert.equal(desktopInboxDir("", "/Users/me/Desktop/", "/Users/me", "/"), `/Users/me/Desktop/${DESKTOP_INBOX_NAME}`);
  assert.equal(desktopInboxDir("", null, "/home/me", "/"), `/home/me/Desktop/${DESKTOP_INBOX_NAME}`, "sans Electron : ~/Desktop");
  assert.equal(desktopInboxDir("  /srv/scans  ", "/home/me/Bureau", "/home/me", "/"), "/srv/scans", "réglage prioritaire");
});

test("Bureau : fichiers ignorés (cachés, système, temporaires, téléchargements en cours)", () => {
  for (const n of [".DS_Store", "Thumbs.db", "desktop.ini", "~$lettre.docx", "scan.tmp", "pdf.crdownload", "x.part", ".cache"]) assert.ok(isIgnoredFile(n), n);
  for (const n of ["Jugement 2024.pdf", "photo.JPG", "lettre.docx"]) assert.ok(!isIgnoredFile(n), n);
});

test("Bureau : fichiers à importer — sous-dossiers parcourus (chaque fichier séparément), « Importés » ignoré", () => {
  const tree: Record<string, { name: string; dir: boolean }[]> = {
    "": [{ name: "b.pdf", dir: false }, { name: "Courrier Dupont", dir: true }, { name: IMPORTED_DIR, dir: true }, { name: ".DS_Store", dir: false }],
    "Courrier Dupont": [{ name: "lettre.pdf", dir: false }, { name: "annexe 1.jpg", dir: false }, { name: "Importés", dir: true }],
    "Courrier Dupont/Importés": [{ name: "x.pdf", dir: false }],
    [IMPORTED_DIR]: [{ name: "deja.pdf", dir: false }],
  };
  assert.deepEqual(importableFiles((rel) => tree[rel] ?? []), ["b.pdf", "Courrier Dupont/annexe 1.jpg", "Courrier Dupont/Importés/x.pdf", "Courrier Dupont/lettre.pdf"], "seul « Importés » de la racine est ignoré");
});

test("Bureau : nom libre (jamais d'écrasement)", () => {
  const taken = new Set(["scan.pdf", "scan (2).pdf", "2026-12-15 Jugement"]);
  assert.equal(freeName("scan", "pdf", (n) => taken.has(n)), "scan (3).pdf");
  assert.equal(freeName("autre", "pdf", (n) => taken.has(n)), "autre.pdf");
  assert.equal(freeName("2026-12-15 Jugement", "", (n) => taken.has(n)), "2026-12-15 Jugement (2)", "dossier");
});

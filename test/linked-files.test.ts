import { test } from "node:test";
import * as assert from "node:assert/strict";
import { downloadOf, downloadedName, findLinkedFiles, linkHealth, rowState, rowsSummary } from "../src/linked-files";

// Fichiers envoyés en lien dans un courriel reçu (src/linked-files.ts).

const MAIL = `> Objet : Pièces du dossier
>
>  <https://drive.google.com/file/d/1FakeDriveIdAAAAAAAAAAAAAAAAAAAAA/view?usp=drive_web>  Bordereau.pdf
>
>  <https://drive.google.com/file/d/1FakeDriveIdCCCCCCCCCCCCCCCCCCCCC/view?usp=drive_web>  Pièce 1.pdf
>  <https://drive.google.com/file/d/1FakeDriveIdCCCCCCCCCCCCCCCCCCCCC/view?usp=drive_web>  Pièce 1.pdf
Voir aussi [le contrat](https://www.dropbox.com/scl/fi/abc/contrat.pdf?rlkey=x&dl=0) et https://we.tl/t-AbCdEf
Site du cabinet : https://www.exemple.fr/contact
Annexe : https://exemple.fr/docs/Annexe%202.pdf.`;

test("liens vers des fichiers : Google Drive (nom à côté du lien), Dropbox, WeTransfer ; sans doublon ni simple page", () => {
  const f = findLinkedFiles(MAIL);
  assert.deepEqual(
    f.map((x) => [x.source, x.label, !!x.download]),
    [
      ["Google Drive", "Bordereau.pdf", true],
      ["Google Drive", "Pièce 1.pdf", true],
      ["Dropbox", "", true],
      ["WeTransfer / Smash", "", false],
      ["lien direct", "", true],
    ]
  );
  assert.equal(f[0].download, "https://drive.usercontent.google.com/download?id=1FakeDriveIdAAAAAAAAAAAAAAAAAAAAA&export=download&confirm=t");
  assert.match(f[2].download, /dl=1/);
  assert.equal(f[4].url, "https://exemple.fr/docs/Annexe%202.pdf", "ponctuation finale retirée");
});

test("downloadOf : nom de fichier en Markdown, OneDrive, pages ordinaires écartées", () => {
  assert.equal(findLinkedFiles("[Pièce 3.pdf](https://drive.google.com/open?id=1FakeDriveIdBBBBBBBBBBBBBBBBBBBBB)")[0].label, "Pièce 3.pdf");
  assert.match(downloadOf("https://1drv.ms/b/s!Abc")?.download ?? "", /download=1/);
  assert.equal(downloadOf("https://drive.google.com/drive/folders/xyz"), null);
  assert.equal(downloadOf("pas un lien"), null);
});

test("downloadedName : nom du courriel, sinon du serveur, sinon du lien ; extension d'après le type", () => {
  assert.equal(downloadedName("Pièce 1.pdf", 'attachment; filename="x.pdf"', "https://a", "application/pdf", 0), "Pièce 1.pdf");
  assert.equal(downloadedName("", "attachment; filename*=UTF-8''Pi%C3%A8ce%202.pdf", "https://a", "", 0), "Pièce 2.pdf");
  assert.equal(downloadedName("", 'attachment; filename="RIB: cabinet.pdf"', "https://a", "", 0), "RIB- cabinet.pdf");
  assert.equal(downloadedName("", "", "https://exemple.fr/docs/Annexe%202.pdf", "", 0), "Annexe 2.pdf");
  assert.equal(downloadedName("", "", "https://a/b", "application/pdf", 2), "Fichier en lien 3.pdf");
});

test("état d'un lien : valide, expiré, réservé (connexion demandée), non vérifiable", () => {
  assert.equal(linkHealth(200, "application/pdf"), "ok");
  assert.equal(linkHealth(404, ""), "expired");
  assert.equal(linkHealth(410, ""), "expired");
  assert.equal(linkHealth(403, ""), "private");
  assert.equal(linkHealth(200, "text/html; charset=utf-8"), "private");
  assert.equal(linkHealth(503, ""), "unknown");
});

test("état d'un fichier sans mémoire : déjà là par son nom, sinon d'après son lien ; résumé en une ligne", () => {
  const drive = { url: "u", download: "d", label: "Pièce 1.pdf", source: "Google Drive" };
  const wt = { url: "u", download: "", label: "", source: "WeTransfer / Smash" };
  assert.equal(rowState(drive, "Pièce 1.pdf", true, null), "present", "déjà téléchargé : pas besoin de vérifier le lien");
  assert.equal(rowState(drive, "Pièce 1.pdf", false, null), "checking");
  assert.equal(rowState(drive, "Pièce 1.pdf", false, "expired"), "expired");
  assert.equal(rowState(drive, "Pièce 1.pdf", false, "ok"), "new");
  assert.equal(rowState(wt, "", false, null), "browser");
  assert.equal(
    rowsSummary([{ state: "new" }, { state: "new" }, { state: "present" }, { state: "done" }, { state: "expired" }]),
    "2 à télécharger · 2 déjà téléchargés · 1 lien qui ne fonctionne plus"
  );
  assert.equal(rowsSummary([{ state: "browser" }, { state: "checking" }]), "1 à ouvrir dans le navigateur · vérification des liens…");
});

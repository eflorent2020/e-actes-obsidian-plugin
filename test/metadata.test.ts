import { test } from "node:test";
import * as assert from "node:assert/strict";
import { cameraName, formatCoords, fromExif, fromPdf, hasReadableMetadata, isoDay, joinTools, parsePdfDate, sha256 } from "../src/metadata";

test("date d'un PDF : dictionnaire d'information (D:…) ou XMP ; invalide → rien", () => {
  assert.equal(parsePdfDate("D:20261209103000+01'00'"), "2026-12-09T10:30");
  assert.equal(parsePdfDate("D:2026"), "2026-01-01T00:00");
  assert.equal(parsePdfDate("D:20261209"), "2026-12-09T00:00");
  assert.equal(parsePdfDate("2026-12-09T10:30:00+01:00"), "2026-12-09T10:30");
  assert.equal(parsePdfDate("D:19691231"), undefined, "année implausible");
  assert.equal(parsePdfDate("D:20261309"), undefined, "mois 13");
  assert.equal(parsePdfDate(undefined), undefined);
  assert.equal(parsePdfDate("abc"), undefined);
});

test("EXIF : date de prise de vue, sinon de création ; coordonnées valides seulement", () => {
  assert.deepEqual(
    fromExif({ DateTimeOriginal: new Date(2025, 5, 14, 9), CreateDate: new Date(2025, 5, 15), ModifyDate: new Date(2025, 6, 1), latitude: 45.764043, longitude: 4.835659, Make: "Apple", Model: "iPhone 14 Pro", Artist: " J. Dupont " }),
    { date: "2025-06-14T09:00", location: "45.764043, 4.835659", tool: "Apple iPhone 14 Pro", modified: "2025-07-01", author: "J. Dupont" }
  );
  assert.equal(fromExif({ CreateDate: new Date(2024, 0, 2, 14, 7) }).date, "2024-01-02T14:07");
  assert.equal(fromExif({ Software: "Adobe Photoshop 25.0" }).tool, "Adobe Photoshop 25.0", "logiciel sans appareil");
  assert.deepEqual(fromExif(null), {});
  assert.equal(formatCoords(0, 0), undefined, "0,0 = GPS absent");
  assert.equal(formatCoords(91, 2), undefined);
  assert.equal(formatCoords("x", 2), undefined);
  assert.equal(formatCoords(-33.8688, 151.2093), "-33.868800, 151.209300");
  assert.equal(isoDay(new Date("invalid")), undefined);
  assert.ok(hasReadableMetadata("JPG") && hasReadableMetadata("heic") && hasReadableMetadata("pdf") && !hasReadableMetadata("docx"));
});

test("PDF : outil (Creator / Producer sans doublon), dates, auteur ; XMP en secours", () => {
  assert.deepEqual(fromPdf({ CreationDate: "D:20240102", ModDate: "D:20240305101010Z", Creator: "Microsoft® Word pour Microsoft 365", Producer: "Microsoft® Word pour Microsoft 365", Author: "Cabinet X" }), {
    date: "2024-01-02T00:00", tool: "Microsoft® Word pour Microsoft 365", modified: "2024-03-05", author: "Cabinet X",
  });
  const xmp: Record<string, unknown> = { "xmp:createdate": "2023-05-06T10:00:00Z", "xmp:creatortool": "Adobe Scan", "pdf:producer": "Adobe PDF Library", "dc:creator": ["A", "B"] };
  assert.deepEqual(fromPdf({}, (k) => xmp[k]), { date: "2023-05-06T10:00", tool: "Adobe Scan / Adobe PDF Library", modified: undefined, author: "A, B" });
  assert.deepEqual(fromPdf(null), { date: undefined, tool: undefined, modified: undefined, author: undefined });
  assert.equal(joinTools("", undefined, " HP  Smart ", "hp smart"), "HP Smart");
  assert.equal(cameraName("SAMSUNG", "SAMSUNG SM-S918B"), "SAMSUNG SM-S918B");
  assert.equal(cameraName(undefined, "X100V"), "X100V");
});

test("empreinte SHA-256", async () => {
  assert.equal(await sha256(new TextEncoder().encode("abc").buffer as ArrayBuffer), "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

import { metadataRows } from "../src/metadata-modal";

test("dialogue des métadonnées : noms des propriétés de pièce, « — » si absent", () => {
  const rows = metadataRows({ date: "2025-06-14T09:00", hash: "sha256:ab" });
  assert.deepEqual(rows.map((r) => r[0]), ["date_document", "localisation", "outil_creation", "date_modification", "piece_auteur", "empreinte"]);
  assert.equal(rows[0][2], "2025-06-14 09:00");
  assert.equal(rows[1][2], "—");
  assert.equal(rows[5][2], "sha256:ab");
});

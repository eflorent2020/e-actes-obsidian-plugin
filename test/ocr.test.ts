import { test } from "node:test";
import * as assert from "node:assert/strict";
import { OCR_MAX_RETRIES, autoOcrFile, digitizeSelection, digitizeStatus, hasBody, isDigitized, ocrErrorMessage, ocrLanguageOf, ocrRetryDelay, ocrSupported, replaceBody, stripLargeImages } from "../src/ocr";

test("OCR : formats acceptés par l'API (PDF, Word .doc / .docx, images), pas les résultats d'OCR ni les tableurs", () => {
  for (const n of ["a.pdf", "b.PDF", "c.docx", "c2.doc", "c3.DOC", "d.jpg", "e.jpeg", "f.png", "g.tif", "h.tiff", "i.webp", "j.bmp"]) assert.ok(ocrSupported(n), n);
  for (const n of ["scan.ocr.json", "x.xlsx", "y.odt", "y2.docm", "z.heic", "original.eml", "sans-extension"]) assert.ok(!ocrSupported(n), n);
});

test("OCR : corps remplacé, propriétés conservées", () => {
  const note = "---\ntype: piece\ndescription: \"Livret\"\n---\nObservations à contester\n\n## Ancien\n";
  assert.equal(replaceBody(note, "# Titre\n\nTexte reconnu.\n\n"), "---\ntype: piece\ndescription: \"Livret\"\n---\n\n# Titre\n\nTexte reconnu.\n");
  assert.equal(replaceBody("---\ntype: piece\n---\n", "Texte"), "---\ntype: piece\n---\n\nTexte\n");
  assert.equal(replaceBody("---\ntype: piece\n---", "Texte"), "---\ntype: piece\n---\n\nTexte\n"); // sans saut final
  assert.equal(replaceBody("---\r\ntype: piece\r\n---\r\nvieux", "neuf"), "---\r\ntype: piece\r\n---\r\n\nneuf\n");
  assert.equal(replaceBody("---\ntype: piece\n---\nvieux\n", "  \n"), "---\ntype: piece\n---\n"); // rien de reconnu
  assert.equal(replaceBody("pas de propriétés", "neuf"), "\nneuf\n");
  // un « --- » dans le corps n'est pas la fin des propriétés
  assert.equal(replaceBody("---\na: 1\n---\nx\n---\ny\n", "z"), "---\na: 1\n---\n\nz\n");
});

test("OCR : présence de texte sous les propriétés", () => {
  assert.ok(!hasBody("---\ntype: piece\n---\n"));
  assert.ok(!hasBody("---\ntype: piece\n---\n\n  \n"));
  assert.ok(hasBody("---\ntype: piece\n---\nÀ contester\n"));
});

test("OCR : messages d'erreur de l'API en français", () => {
  assert.match(ocrErrorMessage(401, { error: { code: "INVALID_TOKEN", message: "x" } }), /heure de l'ordinateur/);
  assert.match(ocrErrorMessage(403, { error: { code: "INSUFFICIENT_SCOPE", message: "x" } }), /abonnement/);
  assert.match(ocrErrorMessage(402, { error: { code: "USAGE_LIMIT_EXCEEDED", message: "x" } }), /quota/);
  assert.equal(ocrErrorMessage(418, { error: { code: "AUTRE", message: "Teapot" } }), "erreur 418 : Teapot");
  assert.equal(ocrErrorMessage(502, null), "erreur 502");
});

test("OCR : retry sur service occupé / trop de demandes, délai du service suivi, abandon au-delà", () => {
  const busy = { error: { code: "SERVER_BUSY" } };
  const rate = { error: { code: "RATE_LIMIT_EXCEEDED" } };
  assert.equal(ocrRetryDelay(503, busy, "5", 0), 5000, "Retry-After suivi");
  assert.equal(ocrRetryDelay(429, rate, "12", 1), 12000);
  assert.equal(ocrRetryDelay(503, busy, "0", 0), 1000, "au moins 1 s");
  assert.equal(ocrRetryDelay(503, busy, null, 0), 3000, "sans Retry-After : barème");
  assert.equal(ocrRetryDelay(503, busy, null, 1), 8000);
  assert.equal(ocrRetryDelay(503, busy, null, 2), 15000);
  assert.equal(ocrRetryDelay(503, busy, null, 3), 30000);
  assert.equal(ocrRetryDelay(503, busy, "n'importe quoi", 0), 3000, "Retry-After illisible : barème");
  assert.equal(ocrRetryDelay(503, busy, null, OCR_MAX_RETRIES), null, "plus de tentative");
  assert.equal(ocrRetryDelay(503, busy, "200", 0), null, "attente trop longue : abandon");
  assert.equal(ocrRetryDelay(503, busy, "120", 0), 120000, "120 s : suivi");
  assert.equal(ocrRetryDelay(400, { error: { code: "INVALID_FILE" } }, "5", 0), null, "autre erreur : pas de retry");
  assert.equal(ocrRetryDelay(502, null, "5", 0), null, "pas de code : pas de retry");
});

test("OCR automatique : fichier principal s'il est accepté, sinon le premier fichier accepté", () => {
  const f = (name: string) => ({ path: `P/${name}`, name });
  const files = [f("a.xlsx"), f("b.jpg"), f("c.pdf"), f("scan.ocr.json")];
  assert.equal(autoOcrFile(files, "P/c.pdf")?.name, "c.pdf");
  assert.equal(autoOcrFile(files, "P/a.xlsx")?.name, "b.jpg"); // principal non accepté
  assert.equal(autoOcrFile(files, null)?.name, "b.jpg");
  assert.equal(autoOcrFile([f("a.xlsx"), f("x.ocr.json")], null), null);
});

test("OCR : langue du document, « fr » à défaut", () => {
  assert.equal(ocrLanguageOf("fr"), "fr");
  assert.equal(ocrLanguageOf("nl"), "nl");
  for (const v of [undefined, null, "", "FR", "zh", 3]) assert.equal(ocrLanguageOf(v), "fr", String(v));
});

test("OCR automatique : choix du fichier avec un filtre (courriels convertis localement)", () => {
  const files = [{ path: "p/a.pdf", name: "a.pdf" }, { path: "p/m.eml", name: "m.eml" }];
  assert.equal(autoOcrFile(files, "p/m.eml", () => true)?.name, "m.eml");
  assert.equal(autoOcrFile(files, "p/m.eml")?.name, "a.pdf"); // par défaut : formats du service seulement
  assert.equal(autoOcrFile(files, null, (f) => f.name.endsWith(".eml"))?.name, "m.eml");
});

test("OCR : numerise_a, pièces à numériser pour « Numériser toutes les pièces »", () => {
  assert.equal(isDigitized({ numerise_a: "2026-12-14T09:30" }), true);
  for (const fm of [{}, { numerise_a: null }, { numerise_a: "" }, { numerise_a: "  " }, null, undefined]) assert.equal(isDigitized(fm as never), false, JSON.stringify(fm));
  assert.equal(digitizeStatus({ digitized: true, body: true, file: true }), "deja-numerisee");
  assert.equal(digitizeStatus({ digitized: false, body: true, file: true }), "texte-present", "rien n'est écrasé");
  assert.equal(digitizeStatus({ digitized: false, body: false, file: true }), "a-numeriser");
  assert.equal(digitizeStatus({ digitized: false, body: false, file: false }), "sans-fichier");
  assert.equal(digitizeStatus({ digitized: false, body: true, file: false }), "sans-fichier");
  // poste non connecté : un PDF ou une image attend le compte, ce n'est pas « sans fichier »
  assert.equal(digitizeStatus({ digitized: false, body: false, file: false, needsAccount: true }), "connexion-requise");
  assert.equal(digitizeStatus({ digitized: true, body: false, file: false, needsAccount: true }), "deja-numerisee");
  const items = (["a-numeriser", "deja-numerisee", "texte-present", "sans-fichier"] as const).map((status) => ({ status }));
  assert.deepEqual(digitizeSelection(items, false).map((i) => i.status), ["a-numeriser"]);
  assert.deepEqual(digitizeSelection(items, true).map((i) => i.status), ["a-numeriser", "texte-present"], "case « Écraser » cochée");
});

test("OCR : images incorporées de plus de 64 Ko retirées, petites gardées", () => {
  const img = (bytes: number, alt = "img") => `![${alt}](data:image/png;base64,${"A".repeat(Math.ceil(bytes / 3) * 4)})`;
  const small = img(1000, "logo");
  const md = `# Titre\n\n${small}\n\nTexte.\n\n${img(200 * 1024)}\n\nSuite ${img(64 * 1024 - 2)} fin.\n\n${img(65 * 1024)}`;
  const r = stripLargeImages(md);
  assert.equal(r.removed, 2);
  assert.equal(r.markdown, `# Titre\n\n${small}\n\nTexte.\n\nSuite ${img(64 * 1024 - 2)} fin.\n\n`);
  // seuil en octets décodés, padding et retours à la ligne ignorés
  assert.equal(stripLargeImages("![](data:image/jpeg;base64,QUJD\nREVG==)", 4).removed, 1);
  assert.equal(stripLargeImages("![](data:image/jpeg;base64,QUJD\nREVG==)", 6).removed, 0);
  // liens ordinaires et texte sans image intacts
  const plain = "Voir ![x](annexe.png) et [lien](https://a.fr).";
  assert.deepEqual(stripLargeImages(plain), { markdown: plain, removed: 0 });
});

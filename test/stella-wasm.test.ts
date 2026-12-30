import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { dictionaryValue, packedDictionaryModule, packedWasmModule, patchStellaWasm } from "../scripts/esbuild-stella-wasm.mjs";
import * as zlib from "node:zlib";
import { anonymisedLabels, stellaPipeline } from "../src/anonymisation/stella";
import { caseNumberForms, caseNumberOf, intituleNames, mailHeaderNames, safeSegment, uniqueTokens } from "../src/anonymisation/core";
import { newRedactor, redact, restore } from "../src/anonymisation/redactor";

// le moteur testé ici est celui du BUNDLE (scripts/run-tests.mjs applique le même plugin esbuild que main.js) :
// WebAssembly et dictionnaires intégrés, sans fichier voisin

test("moteur intégré : le remplacement s'applique à la version installée, et refuse un code inattendu", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "node_modules/@stll/anonymize-wasm/dist/wasm.mjs"), "utf8");
  const out: string = patchStellaWasm(src);
  assert.match(out, /^import \* as __alexGlue from "\.\/native\/index\.js";/);
  assert.ok(out.includes('new URL("file:///alex-moteur-integre/native/")'));
  assert.ok(out.includes("moteur intégré : pas de fichier"));
  assert.throws(() => patchStellaWasm(src.replace("const loadWasmBinding = async () => {", "const loadWasmBinding = async (x) => {")), /version changée/);
});

test("moteur intégré : anonymisation en français et archive chiffrée restituée (sans node_modules à l'exécution)", async () => {
  const p = await stellaPipeline("fr");
  const r = p.redactText("Monsieur Jean-Pierre Dupont, né le 12 mars 1975 à Lyon, demeurant 14 rue Victor Hugo 69002 Lyon.");
  const found = r.resolvedEntities.map((e) => `${e.label}:${e.text}`);
  assert.ok(found.includes("person:Monsieur Jean-Pierre Dupont"), found.join(" | "));
  const session = p.createRedactionSession("T1");
  const plan = session.planTextBatchWithCallerDetections({ inputs: [{ fullText: "Maître Sophie Garnier plaide.", detections: [] }] });
  plan.commit();
  const key = new Uint8Array(32).fill(7);
  const back = p.restoreEncryptedRedactionSession({ archive: session.toEncryptedArchive(key), key, expectedSessionId: "T1" });
  assert.equal(back.toPlaintextJson(), session.toPlaintextJson(), "même dictionnaire après chiffrement / déchiffrement");
});

/** Chaîne compressée d'un module produit par le plugin, décompressée comme à l'exécution. */
const unpacked = (mod: string): Buffer => zlib.brotliDecompressSync(Buffer.from(/"([A-Za-z0-9+/=]+)"/.exec(mod)![1], "base64"));

test("démarrage : dictionnaire intégré compressé, même valeur ; forme inattendue laissée telle quelle", () => {
  const src = '//#region dictionaries/names/fr.json\nvar fr_default = [\n\t"Élodie",\n\t"Zoë"\n];\n//#endregion\nexport { fr_default as default };\n\n//# sourceMappingURL=fr.mjs.map';
  const out: string = packedDictionaryModule(src)!;
  assert.match(out, /^import \{ unpackJson \} from "alex-unpack";\nexport default unpackJson\("[A-Za-z0-9+/=]+"\);\n$/);
  assert.deepEqual(JSON.parse(unpacked(out).toString("utf8")), ["Élodie", "Zoë"]);
  assert.equal(packedDictionaryModule(src.replace('"Zoë"', "'Zo\\u00eb'")), null, "pas du JSON");
  assert.equal(packedDictionaryModule("//#region dictionaries/index.ts\nconst LOADERS = {};\n"), null, "module de code");
});

test("démarrage : dictionnaires installés presque tous compressés", () => {
  const dir = path.join(process.cwd(), "node_modules/@stll/anonymize-data/dist");
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = walk(dir).filter((f) => f.endsWith(".mjs") && fs.readFileSync(f, "utf8").startsWith("//#region dictionaries/") && !f.endsWith("index.mjs"));
  const packed = files.filter((f) => dictionaryValue(fs.readFileSync(f, "utf8")) !== undefined);
  // si une nouvelle version change le format, le gain disparaît sans erreur : ce test le signale
  assert.ok(packed.length >= files.length - 10, `${packed.length} / ${files.length}`);
});

test("démarrage : WebAssembly intégré compressé, octets restitués", () => {
  const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...new Array(1000).fill(7)]);
  const out: string = packedWasmModule(bytes);
  assert.match(out, /export default \(\) => unpackBytes\(packed\);/);
  assert.deepEqual(new Uint8Array(unpacked(out)), bytes);
});

test("anonymisation de bout en bout : dossier saisi en minuscules (« 2026-001 dupont c. durand »), nom du dossier compris", async () => {
  const p = await stellaPipeline("fr");
  const folder = "2026-001 dupont c. durand";
  const tokens = uniqueTokens([...intituleNames(folder), "dupont", "lunettes", "durand"]);
  const red = newRedactor(p.createRedactionSession("ab12"), "ab12", tokens, caseNumberForms(caseNumberOf(folder)), anonymisedLabels());
  const name = safeSegment(redact(red, folder, "d").text);
  assert.match(name, /^2026-001 /, "numéro de dossier en clair");
  assert.doesNotMatch(name.toLowerCase(), /dupont|durand/, name);
  const body = redact(red, "intitule: dupont c. durand\nclient: \"[[dupont]]\"\npartie_adverse: \"durand\"\navocat_adverse: \"[[lunettes]]\"\nM. Dupont a écrit à Me Lunettes.", "t").text;
  assert.doesNotMatch(body.toLowerCase(), /dupont|durand|lunettes/, body);
});

test("mise à jour d'une copie : dictionnaire restauré, un nom garde son jeton, un nouveau nom en reçoit un", async () => {
  const p = await stellaPipeline("fr");
  const folder = "2026-002 Dupont c. Durand";
  const names = [...intituleNames(folder), "Dupont", "Durand"];
  const first = newRedactor(p.createRedactionSession("cd34"), "cd34", uniqueTokens(names), caseNumberForms(caseNumberOf(folder)), anonymisedLabels());
  const a = redact(first, "M. Dupont a assigné M. Durand.", "t1").text;
  const dupont = /(\w+_\d+)[^\n]*assigné/.exec(a)?.[1];
  assert.ok(dupont, a);
  // la copie est refermée : session chiffrée dans _Anonymisation.md, puis rouverte pour la mise à jour
  const key = new Uint8Array(32).fill(9);
  const session = p.restoreEncryptedRedactionSession({ archive: first.session.toEncryptedArchive(key), key, expectedSessionId: "cd34" });
  const again = newRedactor(session, "cd34", uniqueTokens([...names, "Garnier"]), caseNumberForms(caseNumberOf(folder)), anonymisedLabels());
  for (const [k, v] of first.variantes) again.variantes.set(k, v);
  const b = redact(again, "Nouvelle note : M. Dupont rencontre Maître Garnier.", "u1").text;
  assert.ok(b.includes(dupont!), `même jeton pour Dupont : ${a} / ${b}`);
  assert.doesNotMatch(b, /Dupont|Garnier/, b);
  const garnier = b.match(/\w+_\d+/g)!.find((t) => t !== dupont);
  assert.ok(garnier && garnier !== dupont, `nouveau jeton pour Garnier : ${b}`);
});

test("courriels, téléphones et noms des en-têtes de courriel remplacés, « nous » gardé, restitution à l'identique", async () => {
  const p = await stellaPipeline("fr");
  const text = [
    "Cc : Noémie Barbier <noemie.barbier.93@gmail.com>, Margaux Rotivel \\<margauxrotivel.tsa3@gmail.com>",
    "Bonjour, nous avons échangé ce matin avec Margaux Rotivel concernant la situation.",
    "Joignable au 06 12 34 56 78, au cabinet 04.78.12.34.56 ou au +33 4 78 12 34 56.",
  ].join("\n");
  const names = mailHeaderNames(text);
  assert.deepEqual(names, ["Noémie Barbier", "Margaux Rotivel"]);
  const red = newRedactor(p.createRedactionSession("ef56"), "ef56", uniqueTokens(names), [], anonymisedLabels());
  const out = redact(red, text, "m").text;
  assert.doesNotMatch(out, /Rotivel|Margaux|Barbier|Noémie|@gmail|06 12 34|04\.78|\+33 4/, out);
  assert.match(out, /courriel-\d+@anonyme\.invalid/, out);
  assert.match(out, /TEL-\d+/, out);
  assert.match(out, /\bnous avons\b/, "« nous » n'est pas un nom");
  const variantes = Object.fromEntries(red.variantes);
  assert.equal(restore(red.session, "ef56", variantes, out), text, "restitution exacte (points du numéro compris)");
});

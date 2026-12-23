#!/usr/bin/env node
/**
 * Génère les vecteurs de test croisés du protocole de sauvegarde (BACKUP-CRYPTO.md §11.1) :
 * test/fixtures/backup-vectors-v1.json.
 *
 * Implémentation INDÉPENDANTE de src/backup/crypto/ : primitives de node:crypto (OpenSSL, pas WebCrypto), encodage à
 * longueurs préfixées, CBOR et BIP-39 réécrits ici. Le plugin (test/backup-vectors.test.ts) et l'API (Java) doivent
 * reproduire chaque sortie à l'octet près et refuser chaque vecteur négatif.
 *
 * Tous les aléas sont fixés (dérivés d'étiquettes par SHA-256) : le fichier est reproductible.
 *   node scripts/backup-vectors.mjs           écrit le fichier
 *   node scripts/backup-vectors.mjs --check   vérifie que le fichier est à jour (CI)
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(root, "test/fixtures/backup-vectors-v1.json");
const WORDS = path.join(root, "src/backup/crypto/wordlist-fr.ts");

// ---------- octets ----------
const hex = (b) => Buffer.from(b).toString("hex");
const H = (h) => Buffer.from(h, "hex");
const sha256 = (b) => crypto.createHash("sha256").update(b).digest();
/** Aléa fixé : SHA-256 étendu en compteur. */
function fixed(label, n) {
  const parts = [];
  for (let i = 0; Buffer.concat(parts).length < n; i++) parts.push(sha256(Buffer.from(`e-actes backup vector ${label} ${i}`)));
  return Buffer.concat(parts).subarray(0, n);
}
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
const str = (s) => Buffer.from(s.normalize("NFC"), "utf8");
const lp = (x) => Buffer.concat([u32(x.length), x]);
const enc = (label, ...fields) => Buffer.concat([lp(Buffer.from("eab1")), lp(str(label)), ...fields.map((f) => lp(Buffer.from(f)))]);
const bool = (b) => Buffer.from([b ? 1 : 0]);

// ---------- primitives (node:crypto) ----------
const hkdf = (ikm, info, len = 32) => Buffer.from(crypto.hkdfSync("sha256", ikm, Buffer.alloc(32), info, len));
const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest();
function gcm(key, nonce, plain, aad) {
  const c = crypto.createCipheriv("aes-256-gcm", key, nonce);
  c.setAAD(aad);
  return Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
}
const N = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
function ecKey(scalar) {
  const e = crypto.createECDH("prime256v1");
  e.setPrivateKey(scalar);
  return e;
}
const pubOf = (scalar) => ecKey(scalar).getPublicKey(); // non compressée, 65 octets
/** Scalaire valide déterministe. */
function scalar(label) {
  for (let i = 0; ; i++) {
    const d = fixed(`${label}/${i}`, 32);
    const v = BigInt("0x" + hex(d));
    if (v >= 1n && v < N) return d;
  }
}

// ---------- CBOR (profil) ----------
function head(major, v) {
  v = BigInt(v);
  const m = major << 5;
  if (v < 24n) return Buffer.from([m | Number(v)]);
  if (v < 0x100n) return Buffer.from([m | 24, Number(v)]);
  if (v < 0x10000n) { const b = Buffer.alloc(3); b[0] = m | 25; b.writeUInt16BE(Number(v), 1); return b; }
  if (v < 0x100000000n) { const b = Buffer.alloc(5); b[0] = m | 26; b.writeUInt32BE(Number(v), 1); return b; }
  const b = Buffer.alloc(9); b[0] = m | 27; b.writeBigUInt64BE(v, 1); return b;
}
/** Valeurs typées du fichier : { t: "uint"|"nint"|"bytes"|"text"|"bool"|"null"|"array"|"map", v }. */
function cbor(x) {
  switch (x.t) {
    case "uint": return head(0, x.v);
    case "nint": return head(1, -1n - BigInt(x.v));
    case "bytes": return Buffer.concat([head(2, x.v.length / 2), H(x.v)]);
    case "text": { const b = str(x.v); return Buffer.concat([head(3, b.length), b]); }
    case "bool": return Buffer.from([x.v ? 0xf5 : 0xf4]);
    case "null": return Buffer.from([0xf6]);
    case "array": return Buffer.concat([head(4, x.v.length), ...x.v.map(cbor)]);
    case "map": return Buffer.concat([head(5, x.v.length), ...x.v.flatMap(([k, v]) => [head(0, k), cbor(v)])]);
  }
  throw new Error(x.t);
}

// ---------- BIP-39 ----------
const FR = fs.readFileSync(WORDS, "utf8").match(/"([^"]+)"/g).map((s) => s.slice(1, -1)).join("").trim().split(/\s+/);
if (FR.length !== 2048) throw new Error("liste française : " + FR.length);
function indices(entropy) {
  let bits = BigInt("0x" + hex(entropy));
  bits = (bits << 4n) | BigInt(sha256(entropy)[0] >> 4);
  return Array.from({ length: 12 }, (_, i) => Number((bits >> BigInt(11 * (11 - i))) & 0x7ffn));
}

// ---------- jeu de données ----------
const vaultId = fixed("vaultId", 16);
const mk0 = fixed("MK0", 32);
const mk1 = fixed("MK1", 32);
const deviceA = fixed("deviceA", 16);
const deviceB = fixed("deviceB", 16);
const devAScalar = scalar("devA");
const devBScalar = scalar("devB");
const labels = ["content", "meta", "chain", "device-cert", "keyring", "local-index"];
const epochKeys = (mk, e) => Object.fromEntries(labels.map((l) => [l, hkdf(mk, enc(l, vaultId, u64(e)))]));
const k0 = epochKeys(mk0, 0);
const k1 = epochKeys(mk1, 1);
const kCmp = hkdf(mk0, enc("compare", vaultId, u64(0)));

const V = { version: 1, generator: "scripts/backup-vectors.mjs", note: "Hexadécimal partout ; entiers en chaînes décimales.", common: {} };
V.common = { vaultId: hex(vaultId), mk0: hex(mk0), mk1: hex(mk1), deviceA: hex(deviceA), deviceB: hex(deviceB), devAScalar: hex(devAScalar), devAPub: hex(pubOf(devAScalar)), devBScalar: hex(devBScalar), devBPub: hex(pubOf(devBScalar)) };

// encodage à longueurs préfixées
V.enc = [
  { label: "", fields: [] },
  { label: "test", fields: [""] },
  { label: "test", fields: [hex(str("é")), hex(u64(0)), hex(bool(true))] },
  { label: "aé", fields: [hex(str("é"))], note: "chaîne en NFD : encodée en NFC" },
].map((c) => ({ ...c, out: hex(enc(c.label, ...c.fields.map(H))) }));
V.u64 = ["0", "23", "24", "255", "256", "65535", "4294967295", "4294967296", "9007199254740991", "9007199254740993", "9223372036854775807", "18446744073709551615"].map((n) => ({ n, out: hex(u64(BigInt(n))) }));

// CBOR
const ints = ["0", "1", "23", "24", "255", "256", "65535", "65536", "4294967295", "4294967296", "9007199254740991", "9007199254740993", "18446744073709551615"];
V.cbor = [
  ...ints.map((n) => ({ t: "uint", v: n })),
  { t: "nint", v: "-1" }, { t: "nint", v: "-24" }, { t: "nint", v: "-25" }, { t: "nint", v: "-18446744073709551616" },
  { t: "bytes", v: "" }, { t: "bytes", v: hex(fixed("b24", 24)) }, { t: "text", v: "" }, { t: "text", v: "Pièces/Écritures — 日本.pdf" },
  { t: "bool", v: true }, { t: "bool", v: false }, { t: "null" },
  { t: "array", v: [] }, { t: "array", v: [{ t: "uint", v: "1" }, { t: "text", v: "a" }, { t: "null" }] },
  { t: "map", v: [] }, { t: "map", v: [[0, { t: "uint", v: "1" }], [5, { t: "bytes", v: "00ff" }], [23, { t: "map", v: [[1, { t: "bool", v: true }]] }]] },
].map((value) => ({ value, hex: hex(cbor(value)) }));
V.cborNegative = [
  ["entier non minimal (0x17 sur 1 octet)", "1817"],
  ["entier non minimal (255 sur 2 octets)", "1900ff"],
  ["entier non minimal (sur 8 octets)", "1b00000000ffffffff"],
  ["longueur indéfinie (tableau)", "9f01ff"],
  ["longueur indéfinie (chaîne d'octets)", "5f4100ff"],
  ["flottant à la place d'un entier", "f93c00"],
  ["flottant double", "fb3ff0000000000000"],
  ["tag ajouté", "c11a5f5e1000"],
  ["undefined", "f7"],
  ["valeur simple non admise", "f0"],
  ["clés de map dans le désordre", "a202010101"],
  ["clé de map dupliquée", "a201010102"],
  ["clé de map texte", "a1616101"],
  ["clé de map > 23", "a1181801"],
  ["texte non NFC", "63" + hex(Buffer.from("é"))],
  ["UTF-8 invalide", "62c328"],
  ["octets en trop", "0101"],
  ["tronqué", "1a0001"],
  ["info additionnelle réservée", "1c"],
].map(([name, h]) => ({ name, hex: h }));

// HKDF par étiquette
V.epochKeys = [
  { mk: hex(mk0), epoch: "0", keys: Object.fromEntries(Object.entries(k0).map(([k, v]) => [k, hex(v)])) },
  { mk: hex(mk1), epoch: "1", keys: Object.fromEntries(Object.entries(k1).map(([k, v]) => [k, hex(v)])) },
];
V.compareKey = { mk0: hex(mk0), out: hex(kCmp) };
const objectId = fixed("objectId", 16);
const fileId = fixed("fileId", 16);
V.objectKey = { kContent: hex(k0.content), epoch: "0", objectId: hex(objectId), out: hex(hkdf(k0.content, enc("obj", vaultId, u64(0), objectId))) };
V.entryKey = { kMeta: hex(k0.meta), epoch: "0", fileId: hex(fileId), out: hex(hkdf(k0.meta, enc("entry", vaultId, u64(0), fileId))) };
const content = Buffer.from("# Assignation\n\nPièce n° 1 — conclusions.\n", "utf8");
V.contentMac = { kCmp: hex(kCmp), content: hex(content), out: hex(hmac(kCmp, content)) };

// BIP-39 : vecteurs officiels (entropie → index, indépendants de la langue) et mots français
const official = [
  ["00000000000000000000000000000000", "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"],
  ["7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f", "legal winner thank year wave sausage worth useful legal winner thank yellow"],
  ["80808080808080808080808080808080", "letter advice cage absurd amount doctor acoustic avoid letter advice cage above"],
  ["ffffffffffffffffffffffffffffffff", "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong"],
  ["9e885d952ad362caeb4efe34a8e91bd2", "ozone drill grab fiber curtain grace pudding thank cruise elder eight picnic"],
  ["c0ba5a8e914111210f2bd131f3d5e08d", "scheme spot photo card baby mountain device kick cradle pact join borrow"],
];
const EN = fs.existsSync(process.env.BIP39_ENGLISH ?? "") ? fs.readFileSync(process.env.BIP39_ENGLISH, "utf8").trim().split("\n") : null;
V.bip39 = official.map(([e, english]) => {
  const idx = indices(H(e));
  if (EN && english.split(" ").some((w, i) => EN.indexOf(w) !== idx[i])) throw new Error("BIP-39 officiel : " + e);
  return { entropy: e, englishOfficial: english, indices: idx, french: idx.map((i) => FR[i]).join(" ") };
});
const recEntropy = fixed("recovery entropy", 16);
V.bip39.push({ entropy: hex(recEntropy), indices: indices(recEntropy), french: indices(recEntropy).map((i) => FR[i]).join(" ") });
const recWords = indices(recEntropy).map((i) => FR[i]);
const fold = (w) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
V.bip39Input = [
  { typed: recWords.map((w) => fold(w).slice(0, 4).toUpperCase()).join("  "), entropy: hex(recEntropy), note: "préfixes de 4 lettres, majuscules, sans accents" },
  { typed: recWords.map(fold).join(", "), entropy: hex(recEntropy), note: "mots complets sans accents" },
  { typed: recWords.map((w) => w.normalize("NFD")).join("\n"), entropy: hex(recEntropy), note: "NFD, un mot par ligne" },
];
const badChecksum = [...indices(recEntropy)];
badChecksum[11] ^= 1;
V.bip39Negative = [
  { name: "somme de contrôle fausse", typed: badChecksum.map((i) => FR[i]).join(" ") },
  { name: "mot hors de la liste", typed: [...recWords.slice(0, 11), "zzzzz"].join(" ") },
  { name: "préfixe trop court", typed: [...recWords.slice(0, 11), fold(recWords[11]).slice(0, 3)].join(" ") },
  { name: "11 mots", typed: recWords.slice(0, 11).join(" ") },
  { name: "suite du mot qui ne correspond pas", typed: [...recWords.slice(0, 11), fold(recWords[11]).slice(0, 4) + "qqq"].join(" ") },
];

// clé de secours
function recovery(entropy) {
  for (let c = 0; ; c++) {
    const d = hkdf(entropy, enc("recovery-key", vaultId, u64(c)));
    const v = BigInt("0x" + hex(d));
    if (v >= 1n && v < N) return { counter: c, d };
  }
}
const rec = recovery(recEntropy);
const recPub = pubOf(rec.d);
V.recovery = { entropy: hex(recEntropy), vaultId: hex(vaultId), counter: rec.counter, d: hex(rec.d), pub: hex(recPub) };
const nHex = N.toString(16).padStart(64, "0");
V.pickScalar = [
  { candidates: [nHex, hex(rec.d)], counter: 1, note: "d = n refusé" },
  { candidates: ["00".repeat(32), "ff".repeat(32), hex(rec.d)], counter: 2, note: "d = 0 et d > n refusés" },
  { candidates: [(N - 1n).toString(16), hex(rec.d)].map((h) => h.padStart(64, "0")), counter: 0, note: "d = n − 1 accepté" },
];

// ECIES
function ecies(recipientPub, message, ctx, ephScalar, nonce) {
  const eph = ecKey(ephScalar);
  const ephPub = eph.getPublicKey();
  const z = eph.computeSecret(recipientPub);
  const k = hkdf(z, enc("ecies", ctx, ephPub, recipientPub));
  return Buffer.concat([Buffer.from([1, 1]), ephPub, nonce, gcm(k, nonce, message, enc("ecies", ctx))]);
}
const recCtx = enc("wrap-rec", vaultId, u64(0));
const devCtx = enc("wrap-dev", vaultId, u64(0), deviceA);
V.ecies = [
  { name: "enveloppe de secours", ctx: hex(recCtx), recipientScalar: hex(rec.d), recipientPub: hex(recPub), ephScalar: hex(scalar("eph rec")), nonce: hex(fixed("nonce rec", 12)), message: hex(mk0) },
  { name: "enveloppe d'appareil", ctx: hex(devCtx), recipientScalar: hex(devAScalar), recipientPub: hex(pubOf(devAScalar)), ephScalar: hex(scalar("eph dev")), nonce: hex(fixed("nonce dev", 12)), message: hex(mk0) },
].map((c) => ({ ...c, env: hex(ecies(H(c.recipientPub), H(c.message), H(c.ctx), H(c.ephScalar), H(c.nonce))) }));

// trousseau
function header(e, devices) {
  const sorted = [...devices].sort((a, b) => Buffer.compare(a.id, b.id));
  return enc("keyring", vaultId, u64(e), sha256(recPub), u64(sorted.length), ...sorted.flatMap((d) => [d.id, sha256(d.pub)]));
}
const devs = [{ id: deviceB, pub: pubOf(devBScalar) }, { id: deviceA, pub: pubOf(devAScalar) }];
const h0 = header(0, devs);
const h1 = header(1, [devs[1]]);
const prevNonce = fixed("prev nonce", 12);
V.keyring = [
  { epoch: "0", recPub: hex(recPub), devices: devs.map((d) => ({ deviceId: hex(d.id), pub: hex(d.pub) })), header: hex(h0), kCert: hex(k0["device-cert"]), tag: hex(hmac(k0["device-cert"], h0)) },
  { epoch: "1", recPub: hex(recPub), devices: [devs[1]].map((d) => ({ deviceId: hex(d.id), pub: hex(d.pub) })), header: hex(h1), kCert: hex(k1["device-cert"]), tag: hex(hmac(k1["device-cert"], h1)), note: "après révocation de B" },
];
V.prev = { epoch: "1", kRing: hex(k1.keyring), previousMk: hex(mk0), nonce: hex(prevNonce), out: hex(Buffer.concat([Buffer.from([1, 1]), prevNonce, gcm(k1.keyring, prevNonce, mk0, enc("prev", vaultId, u64(1)))])) };

// objet : clair = codec (0x00 brut, 0x01 Brotli) ‖ données (BACKUP-CRYPTO.md §5.3)
const brotli = (b) => zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: b.length } });
function seal(id, nonce, clear) {
  const k = hkdf(k0.content, enc("obj", vaultId, u64(0), id));
  return Buffer.concat([Buffer.from([1, 1]), u64(0), id, nonce, gcm(k, nonce, clear, enc("object", vaultId, u64(0), id))]);
}
function objectVector(id, nonce, data, codec, note) {
  const clear = Buffer.concat([Buffer.from([codec]), codec === 1 ? brotli(data) : data]);
  const blob = seal(id, nonce, clear);
  return { kContent: hex(k0.content), epoch: "0", objectId: hex(id), nonce: hex(nonce), content: hex(data), size: String(data.length), contentMac: hex(hmac(kCmp, data)), codec, clear: hex(clear), blob: hex(blob), blobSha256: hex(sha256(blob)), note };
}
const markdown = Buffer.from(Array.from({ length: 40 }, (_, i) => `- Pièce n° ${i + 1} — conclusions récapitulatives, signifiées le ${String((i % 28) + 1).padStart(2, "0")}/03/2026.\n`).join(""), "utf8");
const emptyId = fixed("empty objectId", 16);
V.objects = [
  objectVector(objectId, fixed("object nonce", 12), content, 0, "brut (codec 0x00)"),
  objectVector(emptyId, fixed("empty nonce", 12), Buffer.alloc(0), 0, "fichier vide"),
  objectVector(fixed("markdown objectId", 16), fixed("markdown nonce", 12), markdown, 1, "compressé (codec 0x01, Brotli qualité 5) ; seule la décompression est normative"),
];
const blob = H(V.objects[0].blob);
// contenus refusés après déchiffrement (le clair est donné directement)
const mdStream = brotli(markdown);
const clearOf = (codec, data) => hex(Buffer.concat([Buffer.from([codec]), data]));
V.contentNegative = [
  { name: "codec inconnu", clear: clearOf(2, content), size: String(content.length), contentMac: hex(hmac(kCmp, content)), code: "UNKNOWN_CODEC" },
  { name: "flux qui dépasse size", clear: clearOf(1, mdStream), size: String(markdown.length - 1), contentMac: hex(hmac(kCmp, markdown)), code: "CONTENT_TOO_LARGE" },
  { name: "flux qui n'atteint pas size", clear: clearOf(1, mdStream), size: String(markdown.length + 1), contentMac: hex(hmac(kCmp, markdown)), code: "CONTENT_SIZE" },
  { name: "flux Brotli tronqué", clear: clearOf(1, mdStream.subarray(0, mdStream.length - 4)), size: String(markdown.length), contentMac: hex(hmac(kCmp, markdown)), code: null },
  { name: "contentMac différent", clear: clearOf(0, content), size: String(content.length), contentMac: hex(hmac(kCmp, markdown)), code: "CONTENT_MAC" },
  { name: "taille brute différente", clear: clearOf(0, content), size: String(content.length + 1), contentMac: hex(hmac(kCmp, content)), code: "CONTENT_SIZE" },
  { name: "clair vide (sans codec)", clear: "", size: "0", contentMac: hex(hmac(kCmp, Buffer.alloc(0))), code: "BAD_CONTENT" },
];

// métadonnées
const B = (b) => ({ t: "bytes", v: hex(b) });
const U = (n) => ({ t: "uint", v: String(n) });
const NUL = { t: "null" };
function metaMap(m) {
  return { t: "map", v: [[0, U(1)], [1, B(vaultId)], [2, U(m.epoch)], [3, B(m.fileId)], [4, U(m.revision)], [5, U(m.commit)], [6, { t: "bool", v: m.deleted }], [7, m.objectId ? B(m.objectId) : NUL], [8, m.objectEpoch === null ? NUL : U(m.objectEpoch)], [9, m.blobSha256 ? B(m.blobSha256) : NUL], [10, { t: "text", v: m.path }], [11, m.size === null ? NUL : U(m.size)], [12, m.mtime === null ? NUL : U(m.mtime)], [13, m.contentMac ? B(m.contentMac) : NUL]] };
}
function metaVector(m, kMeta, nonceLabel) {
  const plain = cbor(metaMap(m));
  const kEnt = hkdf(kMeta, enc("entry", vaultId, u64(m.epoch), m.fileId));
  const nonce = fixed(nonceLabel, 12);
  const aad = enc("meta", vaultId, u64(m.epoch), m.fileId, u64(m.revision), u64(m.commit));
  const out = Buffer.concat([Buffer.from([1, 1]), nonce, gcm(kEnt, nonce, plain, aad)]);
  const j = (b) => (b ? hex(b) : null);
  return { plain: { vaultId: hex(vaultId), epoch: String(m.epoch), fileId: hex(m.fileId), revision: String(m.revision), commit: String(m.commit), deleted: m.deleted, objectId: j(m.objectId), objectEpoch: m.objectEpoch === null ? null : String(m.objectEpoch), blobSha256: j(m.blobSha256), path: m.path, size: m.size === null ? null : String(m.size), mtime: m.mtime === null ? null : String(m.mtime), contentMac: j(m.contentMac) }, cbor: hex(plain), kMeta: hex(kMeta), nonce: hex(nonce), out: hex(out) };
}
const fileId2 = fixed("fileId2", 16);
const metaFile = { epoch: 0, fileId, revision: 1, commit: 1, deleted: false, objectId, objectEpoch: 0, blobSha256: sha256(blob), path: "10 Dossiers/Dupont c. Société Générale/Pièces/Pièce n° 1 — conclusions.md", size: content.length, mtime: 1766400000000, contentMac: hmac(kCmp, content) };
const metaDeleted = { epoch: 0, fileId: fileId2, revision: 3, commit: 2, deleted: true, objectId: null, objectEpoch: null, blobSha256: null, path: "15 Bac à sable/brouillon.md", size: null, mtime: null, contentMac: null };
const metaBig = { ...metaFile, revision: BigInt("9007199254740993"), commit: BigInt("4294967296"), size: BigInt("4294967296"), path: "日本/Ünïcödé.pdf" };
V.meta = [metaVector(metaFile, k0.meta, "meta nonce 1"), metaVector(metaDeleted, k0.meta, "meta nonce 2"), { ...metaVector(metaBig, k0.meta, "meta nonce 3"), note: "entiers au-delà de 2^53 et de 2^32" }];
V.metaNfd = { pathNfd: "15 Bac à sable/brouillon.md", note: "un chemin en NFD est refusé à l'encodage (le plugin normalise avant)" };

// chaîne
function body(e, n, prevToken, device, entries) {
  const sorted = [...entries].sort((a, b) => Buffer.compare(a.fileId, b.fileId));
  return enc("commit", vaultId, u64(e), u64(n), prevToken, device, u64(sorted.length), ...sorted.flatMap((x) => [x.fileId, u64(x.revision), bool(x.deleted), x.objectId ?? Buffer.alloc(0), sha256(x.meta)]));
}
const m1 = H(V.meta[0].out);
const m2 = H(V.meta[1].out);
const c1Entries = [{ fileId, revision: 1, deleted: false, objectId, meta: m1 }];
const b1 = body(0, 1, Buffer.alloc(0), deviceA, c1Entries);
const t1 = hmac(k0.chain, b1);
const c2Entries = [{ fileId: fileId2, revision: 3, deleted: true, objectId: null, meta: m2 }, { fileId, revision: 2, deleted: false, objectId, meta: m1 }];
const b2 = body(0, 2, t1, deviceB, c2Entries);
const t2 = hmac(k0.chain, b2);
const b3 = body(1, 3, t2, deviceA, []);
const t3 = hmac(k1.chain, b3);
const E = (x) => ({ fileId: hex(x.fileId), revision: String(x.revision), deleted: x.deleted, objectId: x.objectId ? hex(x.objectId) : null, meta: hex(x.meta) });
V.chain = [
  { epoch: "0", n: "1", prevToken: "", deviceId: hex(deviceA), entries: c1Entries.map(E), body: hex(b1), token: hex(t1) },
  { epoch: "0", n: "2", prevToken: hex(t1), deviceId: hex(deviceB), entries: c2Entries.map(E), body: hex(b2), token: hex(t2), note: "entrées données dans le désordre ; corps trié par fileId" },
  { epoch: "1", n: "3", prevToken: hex(t2), deviceId: hex(deviceA), entries: [], body: hex(b3), token: hex(t3), note: "changement d'époque, chaîné sur le dernier jeton de l'époque 0" },
];
V.chainKeys = { "0": hex(k0.chain), "1": hex(k1.chain) };

// appairage
const ALPHA = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const codeRandom = fixed("pairing code", 10);
const code = [...codeRandom].map((b) => ALPHA[b & 31]).join("");
const requestId = fixed("requestId", 16);
const kPair = hkdf(Buffer.from(code, "ascii"), enc("pair", vaultId, requestId));
const devBPub = pubOf(devBScalar);
V.pairing = {
  random: hex(codeRandom), code: `${code.slice(0, 5)}-${code.slice(5)}`, vaultId: hex(vaultId), requestId: hex(requestId), deviceId: hex(deviceB), devPub: hex(devBPub),
  kPair: hex(kPair), tag: hex(hmac(kPair, enc("pair-key", vaultId, requestId, deviceB, devBPub))),
  typed: [code.toLowerCase(), `${code.slice(0, 5)} ${code.slice(5)}`, code.replace(/0/g, "O").replace(/1/g, "l")],
};
const wrongCode = code.slice(0, 9) + ALPHA[(ALPHA.indexOf(code[9]) + 1) % 32];
V.pairingNegative = [
  { name: "code faux", code: wrongCode },
  { name: "code trop court", code: code.slice(0, 9) },
  { name: "caractère hors alphabet", code: code.slice(0, 9) + "U" },
];

// négatifs de chiffrés
const flip = (h, i) => { const b = H(h); b[i] ^= 1; return hex(b); };
V.negatives = {
  objectVersion: flip(V.objects[0].blob, 0),
  objectSuite: flip(V.objects[0].blob, 1),
  objectCiphertext: flip(V.objects[0].blob, 40),
  objectWrongId: { blob: V.objects[0].blob, expectedObjectId: hex(emptyId) },
  objectWrongEpoch: { blob: V.objects[0].blob, expectedEpoch: "1" },
  metaRevisionTampered: { meta: V.meta[0].out, visibleRevision: "2", note: "AAD modifiée : révision visible différente" },
  metaDeletedFlipped: { meta: V.meta[0].out, visibleDeleted: true },
  metaObjectSwapped: { meta: V.meta[0].out, visibleObjectId: hex(emptyId) },
  eciesCtx: { ...V.ecies[0], ctx: hex(enc("wrap-rec", vaultId, u64(1))), note: "enveloppe d'une autre époque" },
  keyringTagSubstitutedRecPub: { header: hex(header(0, devs)).replace(hex(sha256(recPub)), hex(sha256(devBPub))), tag: V.keyring[0].tag, kCert: V.keyring[0].kCert },
  chainWrongPrevToken: { ...V.chain[1], prevToken: flip(V.chain[1].prevToken, 0) },
  chainGap: { from: { n: "1", token: V.chain[0].token }, commit: V.chain[2] },
  chainForgedToken: { ...V.chain[1], token: flip(V.chain[1].token, 31) },
};

const json = JSON.stringify(V, null, 1) + "\n";
if (process.argv.includes("--check")) {
  if (!fs.existsSync(OUT) || fs.readFileSync(OUT, "utf8") !== json) {
    console.error(`${path.relative(root, OUT)} n'est pas à jour : node scripts/backup-vectors.mjs`);
    process.exit(1);
  }
  console.log("Vecteurs de sauvegarde à jour.");
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, json);
  console.log(`${path.relative(root, OUT)} écrit.`);
}

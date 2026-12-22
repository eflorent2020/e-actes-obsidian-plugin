import { test } from "node:test";
import * as assert from "node:assert/strict";
import { createHash } from "crypto";
import V from "./fixtures/backup-vectors-v1.json";
import {
  Bytes,
  CborValue,
  ProtocolError,
  commitBody,
  commitToken,
  contentMac,
  decodeCbor,
  decodeMeta,
  decryptMeta,
  decryptObject,
  deriveCompareKey,
  deriveEntryKey,
  deriveEpochKeys,
  deriveObjectKey,
  enc,
  encodeCbor,
  encodeMeta,
  encryptMeta,
  encryptObject,
  entropyToIndices,
  entropyToWords,
  fromHex,
  generatePairingCode,
  importScalar,
  keyringHeader,
  keyringTag,
  MetaPlain,
  normalizePairingCode,
  openPrevious,
  pairingKey,
  pairingTag,
  pickScalar,
  recoveryKeyPair,
  recoveryScalar,
  sealPrevious,
  toHex,
  u64,
  unwrap,
  verifyChain,
  verifyKeyringTag,
  verifyPairingTag,
  wordsToEntropy,
  wrap,
  CODEC_BROTLI,
  CODEC_RAW,
  neverCompressed,
  packContent,
  unpackContent,
} from "../src/backup/crypto";
import { FRENCH_WORDS } from "../src/backup/crypto/wordlist-fr";

// Vecteurs croisés du protocole de sauvegarde (BACKUP-CRYPTO.md §11.1), produits par une implémentation indépendante
// (scripts/backup-vectors.mjs, node:crypto) : le plugin doit reproduire chaque octet et refuser chaque vecteur négatif.

const h = fromHex;
const hx = toHex;
const vaultId = h(V.common.vaultId);
const big = (s: string) => BigInt(s);
const nul = <T>(v: T | null, f: (x: T) => unknown) => (v === null ? null : f(v));

async function rejects(p: Promise<unknown> | (() => unknown), code?: string): Promise<void> {
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    assert.ok(e instanceof ProtocolError, `ProtocolError attendue, reçu ${String(e)}`);
    if (code) assert.equal((e as ProtocolError).code, code);
    return;
  }
  assert.fail("refus attendu");
}

type Typed = { t: string; v?: unknown };
function typed(x: Typed): CborValue {
  switch (x.t) {
    case "uint":
    case "nint":
      return big(x.v as string);
    case "bytes":
      return h(x.v as string);
    case "text":
      return x.v as string;
    case "bool":
      return x.v as boolean;
    case "null":
      return null;
    case "array":
      return (x.v as Typed[]).map(typed);
    default:
      return new Map((x.v as [number, Typed][]).map(([k, v]) => [k, typed(v)]));
  }
}

test("liste française BIP-39 : 2 048 mots, empreinte officielle, préfixes de 4 lettres uniques", () => {
  assert.equal(FRENCH_WORDS.length, 2048);
  const nfd = FRENCH_WORDS.map((w) => w.normalize("NFD")).join("\n") + "\n";
  assert.equal(createHash("sha256").update(nfd, "utf8").digest("hex"), "ebc3959ab7801a1df6bac4fa7d970652f1df76b683cd2f4003c941c63d517e59");
  const fold = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  assert.equal(new Set(FRENCH_WORDS.map((w) => fold(w).slice(0, 4))).size, 2048);
});

test("encodage à longueurs préfixées et uint64", () => {
  for (const c of V.enc) assert.equal(hx(enc(c.label, ...c.fields.map(h))), c.out, c.label);
  for (const c of V.u64) assert.equal(hx(u64(big(c.n))), c.out, c.n);
  assert.throws(() => u64(2 ** 53), ProtocolError);
  assert.throws(() => u64(big("18446744073709551616")), ProtocolError);
  assert.throws(() => u64(-1), ProtocolError);
});

test("CBOR du profil : encodage, décodage strict, aller-retour", () => {
  for (const c of V.cbor) {
    const v = typed(c.value as Typed);
    assert.equal(hx(encodeCbor(v)), c.hex, JSON.stringify(c.value));
    assert.equal(hx(encodeCbor(decodeCbor(h(c.hex)))), c.hex);
  }
});

test("CBOR du profil : vecteurs négatifs refusés", async () => {
  for (const c of V.cborNegative) await rejects(() => decodeCbor(h(c.hex)));
  assert.throws(() => encodeCbor(1.5), ProtocolError);
  assert.throws(() => encodeCbor("é"), ProtocolError);
  assert.throws(() => encodeCbor(new Map([[24, 1]])), ProtocolError);
});

test("dérivations HKDF par étiquette, K_cmp, K_obj, K_ent, contentMac", async () => {
  const names = { content: "content", meta: "meta", chain: "chain", cert: "device-cert", ring: "keyring", local: "local-index" } as const;
  for (const c of V.epochKeys) {
    const k = await deriveEpochKeys(h(c.mk), vaultId, big(c.epoch));
    for (const [prop, label] of Object.entries(names)) assert.equal(hx(k[prop as keyof typeof k]), (c.keys as Record<string, string>)[label], label);
  }
  assert.equal(hx(await deriveCompareKey(h(V.compareKey.mk0), vaultId)), V.compareKey.out);
  assert.equal(hx(await deriveObjectKey(h(V.objectKey.kContent), vaultId, big(V.objectKey.epoch), h(V.objectKey.objectId))), V.objectKey.out);
  assert.equal(hx(await deriveEntryKey(h(V.entryKey.kMeta), vaultId, big(V.entryKey.epoch), h(V.entryKey.fileId))), V.entryKey.out);
  assert.equal(hx(await contentMac(h(V.contentMac.kCmp), h(V.contentMac.content))), V.contentMac.out);
});

test("BIP-39 : vecteurs officiels (index) et mots français, aller-retour", async () => {
  for (const c of V.bip39) {
    assert.deepEqual(await entropyToIndices(h(c.entropy)), c.indices, c.entropy);
    assert.equal((await entropyToWords(h(c.entropy))).join(" "), c.french);
    assert.equal(hx(await wordsToEntropy(c.french)), c.entropy);
  }
});

test("BIP-39 : saisie tolérante (préfixes, majuscules, sans accents, NFD)", async () => {
  for (const c of V.bip39Input) assert.equal(hx(await wordsToEntropy(c.typed)), c.entropy, c.note);
});

test("BIP-39 : somme de contrôle fausse, mot inconnu, préfixe court, nombre de mots : refusés", async () => {
  for (const c of V.bip39Negative) await rejects(wordsToEntropy(c.typed));
});

test("clé de secours : scalaire, compteur, clé publique ; candidats invalides rejetés", async () => {
  const r = await recoveryScalar(h(V.recovery.entropy), vaultId);
  assert.equal(r.counter, V.recovery.counter);
  assert.equal(hx(r.d), V.recovery.d);
  assert.equal(hx((await recoveryKeyPair(h(V.recovery.entropy), vaultId)).publicKey), V.recovery.pub);
  for (const c of V.pickScalar) assert.equal(pickScalar(c.candidates.map(h)).counter, c.counter, c.note);
  assert.throws(() => pickScalar([h("00".repeat(32))]), ProtocolError);
});

test("clés publiques des scalaires fixés (arithmétique P-256 du plugin = OpenSSL)", async () => {
  assert.equal(hx((await importScalar(h(V.common.devAScalar))).publicKey), V.common.devAPub);
  assert.equal(hx((await importScalar(h(V.common.devBScalar))).publicKey), V.common.devBPub);
});

test("ECIES : enveloppes de secours et d'appareil identiques à l'octet, puis ouvertes", async () => {
  for (const c of V.ecies) {
    const env = await wrap(h(c.recipientPub), h(c.message), h(c.ctx), { ephScalar: h(c.ephScalar), nonce: h(c.nonce) });
    assert.equal(hx(env), c.env, c.name);
    const me = await importScalar(h(c.recipientScalar));
    assert.equal(hx(await unwrap(me.privateKey, me.publicKey, h(c.env), h(c.ctx))), c.message);
  }
  const n = V.negatives.eciesCtx;
  const me = await importScalar(h(n.recipientScalar));
  await rejects(unwrap(me.privateKey, me.publicKey, h(n.env), h(n.ctx)), "DECRYPT_FAILED");
  const bad = h(V.ecies[0].env);
  bad[0] = 2;
  await rejects(unwrap(me.privateKey, me.publicKey, bad, h(V.ecies[0].ctx)), "UNKNOWN_VERSION");
});

test("ECIES : aller-retour avec aléa réel", async () => {
  const me = await importScalar(h(V.common.devAScalar));
  const ctx = h(V.ecies[1].ctx);
  const env = await wrap(me.publicKey, h(V.common.mk1), ctx);
  assert.equal(hx(await unwrap(me.privateKey, me.publicKey, env, ctx)), V.common.mk1);
});

test("trousseau : en-tête trié, tag, clé précédente ; substitution refusée", async () => {
  for (const c of V.keyring) {
    const devices = c.devices.map((d) => ({ deviceId: h(d.deviceId), publicKey: h(d.pub) }));
    const header = await keyringHeader(vaultId, big(c.epoch), h(c.recPub), devices);
    assert.equal(hx(header), c.header);
    assert.equal(hx(await keyringTag(h(c.kCert), header)), c.tag);
    await verifyKeyringTag(h(c.kCert), header, h(c.tag));
  }
  const n = V.negatives.keyringTagSubstitutedRecPub;
  await rejects(verifyKeyringTag(h(n.kCert), h(n.header), h(n.tag)), "KEYRING_TAG");
  const p = V.prev;
  assert.equal(hx(await sealPrevious(h(p.kRing), vaultId, big(p.epoch), h(p.previousMk), h(p.nonce))), p.out);
  assert.equal(hx(await openPrevious(h(p.kRing), vaultId, big(p.epoch), h(p.out))), p.previousMk);
  await rejects(openPrevious(h(p.kRing), vaultId, BigInt(2), h(p.out)), "DECRYPT_FAILED");
  const dup = { deviceId: h(V.common.deviceA), publicKey: h(V.common.devAPub) };
  await rejects(keyringHeader(vaultId, 0, h(V.recovery.pub), [dup, dup]), "DUPLICATE_DEVICE");
});

test("objets : chiffrement à l'octet, déchiffrement, refus des altérations", async () => {
  const kCmp = h(V.compareKey.out);
  for (const c of V.objects) {
    const blob = await encryptObject(h(c.kContent), vaultId, big(c.epoch), h(c.objectId), h(c.clear), h(c.nonce));
    assert.equal(hx(blob), c.blob);
    const clear = await decryptObject(h(c.kContent), vaultId, { objectId: h(c.objectId), epoch: big(c.epoch) }, blob);
    assert.equal(clear[0], c.codec, c.note);
    assert.equal(hx(await unpackContent(clear, big(c.size), kCmp, h(c.contentMac))), c.content);
  }
  const o = V.objects[0];
  const k = h(o.kContent);
  const expected = { objectId: h(o.objectId), epoch: big(o.epoch) };
  await rejects(decryptObject(k, vaultId, expected, h(V.negatives.objectVersion)), "UNKNOWN_VERSION");
  await rejects(decryptObject(k, vaultId, expected, h(V.negatives.objectSuite)), "UNKNOWN_VERSION");
  await rejects(decryptObject(k, vaultId, expected, h(V.negatives.objectCiphertext)), "DECRYPT_FAILED");
  await rejects(decryptObject(k, vaultId, { ...expected, objectId: h(V.negatives.objectWrongId.expectedObjectId) }, h(o.blob)), "OBJECT_MISMATCH");
  await rejects(decryptObject(k, vaultId, { ...expected, epoch: BigInt(1) }, h(o.blob)), "OBJECT_MISMATCH");
});

const metaOf = (p: (typeof V.meta)[number]["plain"]): MetaPlain => ({
  vaultId: h(p.vaultId),
  epoch: big(p.epoch),
  fileId: h(p.fileId),
  revision: big(p.revision),
  commit: big(p.commit),
  deleted: p.deleted,
  objectId: nul(p.objectId, h) as Bytes | null,
  objectEpoch: nul(p.objectEpoch, big) as bigint | null,
  blobSha256: nul(p.blobSha256, h) as Bytes | null,
  path: p.path,
  size: nul(p.size, big) as bigint | null,
  mtime: nul(p.mtime, big) as bigint | null,
  contentMac: nul(p.contentMac, h) as Bytes | null,
});

test("métadonnées : CBOR, chiffrement à l'octet, champs visibles vérifiés", async () => {
  for (const c of V.meta) {
    const m = metaOf(c.plain);
    assert.equal(hx(encodeMeta(m)), c.cbor);
    assert.deepEqual(decodeMeta(h(c.cbor)), m);
    assert.equal(hx(await encryptMeta(h(c.kMeta), m, h(c.nonce))), c.out);
    const visible = { vaultId, epoch: m.epoch, fileId: m.fileId, revision: m.revision, commit: m.commit, deleted: m.deleted, objectId: m.objectId };
    assert.deepEqual(await decryptMeta(h(c.kMeta), visible, h(c.out)), m);
  }
});

test("métadonnées : révision, suppression ou objet visibles altérés : refusés ; chemin NFD refusé", async () => {
  const c = V.meta[0];
  const m = metaOf(c.plain);
  const visible = { vaultId, epoch: m.epoch, fileId: m.fileId, revision: m.revision, commit: m.commit, deleted: m.deleted, objectId: m.objectId };
  const k = h(c.kMeta);
  await rejects(decryptMeta(k, { ...visible, revision: big(V.negatives.metaRevisionTampered.visibleRevision) }, h(c.out)), "DECRYPT_FAILED");
  await rejects(decryptMeta(k, { ...visible, deleted: true, objectId: null }, h(c.out)), "META_MISMATCH");
  await rejects(decryptMeta(k, { ...visible, objectId: h(V.negatives.metaObjectSwapped.visibleObjectId) }, h(c.out)), "META_MISMATCH");
  assert.throws(() => encodeMeta({ ...m, path: V.metaNfd.pathNfd }), ProtocolError);
  assert.throws(() => encodeMeta({ ...m, deleted: true }), ProtocolError);
});

type ChainVector = (typeof V.chain)[number];
const commitOf = (c: ChainVector) => ({
  vaultId,
  epoch: big(c.epoch),
  n: big(c.n),
  prevToken: h(c.prevToken),
  deviceId: h(c.deviceId),
  entries: c.entries.map((e) => ({ fileId: h(e.fileId), revision: big(e.revision), deleted: e.deleted, objectId: nul(e.objectId, h) as Bytes | null, meta: h(e.meta) })),
  token: h(c.token),
});
const chainKey = async (e: bigint) => h((V.chainKeys as Record<string, string>)[String(e)]);

test("chaîne des commits : corps et jetons à l'octet, vérification de bout en bout", async () => {
  for (const c of V.chain) {
    const body = await commitBody(commitOf(c));
    assert.equal(hx(body), c.body, `commit ${c.n}`);
    assert.equal(hx(await commitToken(await chainKey(big(c.epoch)), body)), c.token);
  }
  const head = await verifyChain({ n: BigInt(0), token: new Uint8Array(0) }, V.chain.map(commitOf), chainKey);
  assert.equal(head.n, BigInt(3));
  assert.equal(hx(head.token), V.chain[2].token);
});

test("chaîne des commits : jeton précédent faux, trou, jeton forgé : refusés", async () => {
  const start = { n: BigInt(1), token: h(V.chain[0].token) };
  await rejects(verifyChain(start, [commitOf(V.negatives.chainWrongPrevToken)], chainKey), "CHAIN_PREV_TOKEN");
  await rejects(verifyChain({ n: big(V.negatives.chainGap.from.n), token: h(V.negatives.chainGap.from.token) }, [commitOf(V.negatives.chainGap.commit)], chainKey), "CHAIN_GAP");
  await rejects(verifyChain(start, [commitOf(V.negatives.chainForgedToken)], chainKey), "CHAIN_TOKEN");
  await rejects(verifyChain({ n: BigInt(2), token: h(V.chain[1].token) }, [commitOf(V.chain[1])], chainKey), "CHAIN_GAP");
});

test("appairage : code, saisie tolérante, K_pair, tag ; code faux refusé", async () => {
  const p = V.pairing;
  assert.equal(generatePairingCode(h(p.random)), p.code);
  for (const t of p.typed) assert.equal(normalizePairingCode(t), p.code.replace("-", ""), t);
  const [vid, rid, did, pub] = [h(p.vaultId), h(p.requestId), h(p.deviceId), h(p.devPub)];
  assert.equal(hx(await pairingKey(p.code, vid, rid)), p.kPair);
  assert.equal(hx(await pairingTag(p.code, vid, rid, did, pub)), p.tag);
  await verifyPairingTag(p.typed[0], vid, rid, did, pub, h(p.tag));
  await rejects(verifyPairingTag(V.pairingNegative[0].code, vid, rid, did, pub, h(p.tag)), "PAIRING_TAG");
  for (const n of V.pairingNegative.slice(1)) assert.throws(() => normalizePairingCode(n.code), ProtocolError);
  await rejects(verifyPairingTag(p.code, vid, rid, did, h(V.common.devAPub), h(p.tag)), "PAIRING_TAG");
});

test("compression : contenus refusés après déchiffrement (codec inconnu, taille, flux, contentMac)", async () => {
  const kCmp = h(V.compareKey.out);
  for (const c of V.contentNegative) await rejects(unpackContent(h(c.clear), big(c.size), kCmp, h(c.contentMac)), c.code ?? undefined);
});

test("compression : règle par type, gain de 10 %, aller-retour à l'octet près", async () => {
  const kCmp = h(V.compareKey.out);
  const mac = (b: Uint8Array) => contentMac(kCmp, b);
  const md = new TextEncoder().encode("- Conclusions récapitulatives, signifiées le 12/03/2026.\n".repeat(200));
  const packed = await packContent("10 Dossiers/Dupont/Notes.md", md);
  assert.equal(packed[0], CODEC_BROTLI);
  assert.ok(packed.length < md.length / 5);
  assert.deepEqual(await unpackContent(packed, md.length, kCmp, await mac(md)), md);

  // format déjà compressé : jamais essayé, même compressible
  assert.ok(neverCompressed("Pièces/photo.JPG") && neverCompressed("a/b.docx") && !neverCompressed("a/b.pdf") && !neverCompressed("a/sans-extension"));
  assert.equal((await packContent("Pièces/scan.jpg", md))[0], CODEC_RAW);
  // incompressible : brut ; vide : brut
  const noise = new Uint8Array(64 * 1024);
  for (let i = 0; i < noise.length; i += 65536) crypto.getRandomValues(noise.subarray(i, i + 65536));
  const raw = await packContent("Pièces/chiffré.pdf", noise);
  assert.equal(raw[0], CODEC_RAW);
  assert.deepEqual(await unpackContent(raw, noise.length, kCmp, await mac(noise)), noise);
  assert.deepEqual(await packContent("vide.md", new Uint8Array(0)), Uint8Array.of(CODEC_RAW));
});

test("compression : au-delà de 4 Mio, un premier Mio incompressible fait partir le fichier brut", async () => {
  const big5 = new Uint8Array(5 * 1024 * 1024);
  for (let i = 0; i < 1024 * 1024; i += 65536) crypto.getRandomValues(big5.subarray(i, i + 65536));
  // le reste (4 Mio de zéros) se compresserait très bien, mais l'échantillon décide
  assert.equal((await packContent("gros.pdf", big5))[0], CODEC_RAW);
  const big5b = new Uint8Array(5 * 1024 * 1024).fill(65);
  assert.equal((await packContent("gros.txt", big5b))[0], CODEC_BROTLI);
});

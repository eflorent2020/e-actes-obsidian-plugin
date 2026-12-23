/**
 * Le miroir du compte vu par cet appareil (BACKUP-CRYPTO.md §3, §4, §8) : création (clé maîtresse, phrase de
 * récupération, trousseau de l'époque 0, enveloppes) et ouverture (enveloppe de l'appareil ouverte par sa clé non
 * exportable, trousseau vérifié AVANT toute utilisation). La clé maîtresse ne quitte jamais la mémoire.
 */
import { BackupApi, Confirmation, KeyringInfo, uuidBytes } from "./api";
import {
  Bytes,
  EpochKeys,
  ProtocolError,
  deriveCompareKey,
  deriveEpochKeys,
  deviceContext,
  entropyToWords,
  equal,
  keyringHeader,
  keyringTag,
  openPrevious,
  randomBytes,
  recoveryContext,
  recoveryKeyPair,
  sha256,
  unwrap,
  verifyKeyringTag,
  wrap,
} from "./crypto";

/** Clé d'appareil : paire P-256, privée non exportable (gardée dans IndexedDB). */
export interface DeviceKey {
  privateKey: CryptoKey;
  publicKey: Bytes;
}

/** Ce qu'un appareil ouvert détient en mémoire. */
export interface OpenMirror {
  vaultId: string;
  epoch: number;
  mk: Bytes;
  keys: EpochKeys;
  /** K_cmp (contentMac), dérivée de la clé de l'époque 0. */
  kCmp: Bytes;
  /** Clés de contenu des époques précédentes (objets pas encore rechiffrés). */
  contentKeys: Map<number, Bytes>;
  /** Clé maîtresse de chaque époque connue (chaîne et métadonnées d'un commit d'une époque précédente). */
  mks: Map<number, Bytes>;
}

const keyCache = new WeakMap<OpenMirror, Map<number, Promise<EpochKeys>>>();

/** Clés d'une époque du miroir (dérivées une fois). */
export function keysOf(m: OpenMirror, epoch: number): Promise<EpochKeys> {
  const mk = m.mks.get(epoch);
  if (!mk) return Promise.reject(new ProtocolError("UNKNOWN_EPOCH", String(epoch)));
  let cache = keyCache.get(m);
  if (!cache) keyCache.set(m, (cache = new Map()));
  let k = cache.get(epoch);
  if (!k) cache.set(epoch, (k = deriveEpochKeys(mk, uuidBytes(m.vaultId), epoch)));
  return k;
}

const uuid = (): string => {
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

/**
 * Crée le miroir du compte depuis cet appareil. `entropy` : celle de la phrase de récupération, déjà montrée à
 * l'avocat et vérifiée (rien n'est créé s'il abandonne avant) ; elle n'est gardée nulle part. Renvoie aussi les mots.
 */
export async function createMirror(
  api: BackupApi,
  device: DeviceKey,
  grantId: string,
  entropy: Bytes = randomBytes(16),
  /** Remplacer le miroir existant : demande à confirmer sur le site, le nouveau miroir n'existe qu'ensuite. */
  replace = false
): Promise<{ words: string[]; mirror: OpenMirror; confirmation: Confirmation | null }> {
  const vaultId = uuid();
  const vid = uuidBytes(vaultId);
  const mk = randomBytes(32);
  const rec = await recoveryKeyPair(entropy, vid);
  const keys = await deriveEpochKeys(mk, vid, 0);
  const header = await keyringHeader(vid, 0, rec.publicKey, [{ deviceId: uuidBytes(grantId), publicKey: device.publicKey }]);
  const v = {
    vaultId,
    recoveryPub: rec.publicKey,
    header,
    tag: await keyringTag(keys.cert, header),
    envRec: await wrap(rec.publicKey, mk, recoveryContext(vid, 0)),
    devicePub: device.publicKey,
    envDev: await wrap(device.publicKey, mk, deviceContext(vid, 0, uuidBytes(grantId))),
  };
  const confirmation = replace ? await api.replaceVault(v) : (await api.createVault(v), null);
  return { words: await entropyToWords(entropy), confirmation, mirror: { vaultId, epoch: 0, mk, keys, kCmp: await deriveCompareKey(mk, vid), contentKeys: new Map([[0, keys.content]]), mks: new Map([[0, mk]]) } };
}

/**
 * Vérifie un trousseau avant de s'en servir : l'en-tête doit décrire exactement ce coffre, cette époque, la clé de
 * secours du miroir et les clés d'appareils servies, cet appareil compris ; puis son tag (K_cert) doit être bon.
 */
async function checkKeyring(k: KeyringInfo, vid: Bytes, recoveryPub: Bytes, keys: EpochKeys, device: DeviceKey, grantId: string): Promise<void> {
  const rebuilt = await keyringHeader(vid, k.epoch, recoveryPub, k.devices.map((d) => ({ deviceId: uuidBytes(d.grantId), publicKey: d.devicePub })));
  if (!equal(rebuilt, k.header)) throw new ProtocolError("KEYRING_HEADER");
  await verifyKeyringTag(keys.cert, k.header, k.tag);
  if (!k.devices.some((d) => d.grantId === grantId && equal(d.devicePub, device.publicKey))) throw new ProtocolError("DEVICE_NOT_CERTIFIED");
}

/** Ouvre le miroir avec la clé de cet appareil : enveloppe, trousseau vérifié, clés des époques précédentes. */
export async function openMirror(api: BackupApi, device: DeviceKey, grantId: string): Promise<OpenMirror> {
  const v = await api.vault();
  const vid = uuidBytes(v.vaultId);
  const k = await api.keyring();
  if (!k.envDev) throw new ProtocolError("NO_ENVELOPE", "cet appareil n'est pas encore appairé");
  const mk = await unwrap(device.privateKey, device.publicKey, k.envDev, deviceContext(vid, k.epoch, uuidBytes(grantId)));
  const keys = await deriveEpochKeys(mk, vid, k.epoch);
  await checkKeyring(k, vid, v.recoveryPub, keys, device, grantId);
  const contentKeys = new Map([[k.epoch, keys.content]]);
  const mks = new Map([[k.epoch, mk]]);
  let current = { epoch: k.epoch, mk, ring: keys.ring, prevKey: k.prevKey };
  while (current.epoch > 0) {
    if (!current.prevKey) throw new ProtocolError("NO_PREVIOUS_KEY");
    const prev = await openPrevious(current.ring, vid, current.epoch, current.prevKey);
    const e = current.epoch - 1;
    const prevKeys = await deriveEpochKeys(prev, vid, e);
    contentKeys.set(e, prevKeys.content);
    mks.set(e, prev);
    const older = e > 0 ? (await api.keyring(e)).prevKey : null;
    current = { epoch: e, mk: prev, ring: prevKeys.ring, prevKey: older };
  }
  return { vaultId: v.vaultId, epoch: k.epoch, mk, keys, kCmp: await deriveCompareKey(current.mk, vid), contentKeys, mks };
}

/** Empreinte courte de la tête (affichée pour comparer avec le site) : 8 premiers caractères hexadécimaux du SHA-256. */
export async function headFingerprint(token: Bytes | null): Promise<string> {
  if (!token || !token.length) return "—";
  return Array.from((await sha256(token)).subarray(0, 4), (x) => x.toString(16).padStart(2, "0")).join("");
}

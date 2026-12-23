/**
 * Rejoindre le miroir du compte depuis un nouvel appareil (BACKUP-CRYPTO.md §8.2) :
 * - **par la phrase de récupération** : la clé de secours ouvre l'enveloppe de secours ; l'appareil s'ajoute au
 *   trousseau (en-tête et tag recalculés avec la clé de l'époque) ;
 * - **par appairage**, depuis un appareil déjà autorisé : demande (nouvel appareil), acceptation et code affiché
 *   (appareil autorisé), tag calculé avec le code saisi (nouvel appareil), vérification et certification (appareil
 *   autorisé). Le code ne passe jamais par le serveur.
 * Dans tous les cas, le trousseau est vérifié avant d'être utilisé ou étendu.
 */
import { BackupApi, KeyringInfo, Pairing, uuidBytes } from "./api";
import {
  Bytes,
  ProtocolError,
  deriveEpochKeys,
  deviceContext,
  equal,
  generatePairingCode,
  keyringHeader,
  keyringTag,
  recoveryContext,
  recoveryKeyPair,
  unwrap,
  verifyKeyringTag,
  verifyPairingTag,
  pairingTag,
  wordsToEntropy,
  wrap,
} from "./crypto";
import { DeviceKey, OpenMirror, openMirror } from "./mirror";

/** Le trousseau servi décrit-il exactement ce coffre, cette clé de secours et ces appareils, et son tag est-il bon ? */
export async function checkKeyring(k: KeyringInfo, vid: Bytes, recoveryPub: Bytes, kCert: Bytes): Promise<void> {
  const rebuilt = await keyringHeader(vid, k.epoch, recoveryPub, k.devices.map((d) => ({ deviceId: uuidBytes(d.grantId), publicKey: d.devicePub })));
  if (!equal(rebuilt, k.header)) throw new ProtocolError("KEYRING_HEADER");
  await verifyKeyringTag(kCert, k.header, k.tag);
}

/** En-tête et tag du trousseau avec un appareil de plus. */
async function withDevice(k: KeyringInfo, vid: Bytes, recoveryPub: Bytes, kCert: Bytes, grantId: string, devicePub: Bytes): Promise<{ header: Bytes; tag: Bytes }> {
  const devices = [...k.devices.filter((d) => d.grantId !== grantId), { grantId, devicePub }].map((d) => ({ deviceId: uuidBytes(d.grantId), publicKey: d.devicePub }));
  const header = await keyringHeader(vid, k.epoch, recoveryPub, devices);
  return { header, tag: await keyringTag(kCert, header) };
}

/**
 * Rejoindre par la phrase de récupération (aucun appareil autorisé disponible). Une phrase d'un autre coffre, ou
 * mal saisie, est refusée avant tout envoi.
 */
export async function joinWithRecovery(api: BackupApi, device: DeviceKey, grantId: string, phrase: string): Promise<OpenMirror> {
  const v = await api.vault();
  const vid = uuidBytes(v.vaultId);
  const rec = await recoveryKeyPair(await wordsToEntropy(phrase), vid);
  if (!equal(rec.publicKey, v.recoveryPub)) throw new ProtocolError("WRONG_RECOVERY_PHRASE", "cette phrase n'est pas celle de la sauvegarde de ce compte");
  const k = await api.keyring();
  const mk = await unwrap(rec.privateKey, rec.publicKey, k.envRec, recoveryContext(vid, k.epoch));
  const keys = await deriveEpochKeys(mk, vid, k.epoch);
  await checkKeyring(k, vid, v.recoveryPub, keys.cert);
  const { header, tag } = await withDevice(k, vid, v.recoveryPub, keys.cert, grantId, device.publicKey);
  const envDev = await wrap(device.publicKey, mk, deviceContext(vid, k.epoch, uuidBytes(grantId)));
  await api.putDeviceKey(k.epoch, grantId, { header, tag, devicePub: device.publicKey, envDev });
  return openMirror(api, device, grantId);
}

// ---------------------------------------------------------------- appairage, côté nouvel appareil

/** Demande d'appairage ; renvoie son identifiant (à suivre jusqu'à l'acceptation). */
export async function requestPairing(api: BackupApi, device: DeviceKey): Promise<string> {
  const requestId = crypto.randomUUID();
  await api.requestPairing(requestId, device.publicKey);
  return requestId;
}

/** Le code affiché sur l'appareil autorisé, saisi ici : le tag qui prouve que la clé de cet appareil est bien la sienne. */
export async function sendPairingCode(api: BackupApi, device: DeviceKey, grantId: string, requestId: string, code: string): Promise<void> {
  const v = await api.vault();
  const tag = await pairingTag(code, uuidBytes(v.vaultId), uuidBytes(requestId), uuidBytes(grantId), device.publicKey);
  await api.sendPairingTag(requestId, tag);
}

/** Une fois la demande approuvée : le miroir ouvert avec la clé de cet appareil. */
export async function finishPairing(api: BackupApi, device: DeviceKey, grantId: string, requestId: string): Promise<OpenMirror | null> {
  const p = await api.pairing(requestId);
  if (p.status === "REFUSED" || p.status === "EXPIRED") throw new ProtocolError(`PAIRING_${p.status}`, p.status === "REFUSED" ? "demande refusée (code faux ?)" : "demande expirée");
  return p.status === "APPROVED" ? openMirror(api, device, grantId) : null;
}

// ---------------------------------------------------------------- appairage, côté appareil autorisé

/** Accepte une demande et renvoie le code à afficher (10 caractères, valable 10 minutes, jamais envoyé au serveur). */
export async function acceptPairing(api: BackupApi, requestId: string): Promise<string> {
  await api.acceptPairing(requestId);
  return generatePairingCode();
}

/**
 * Le nouvel appareil a envoyé son tag : vérifié avec le code affiché ; bon → sa clé est certifiée et reçoit la clé de
 * l'époque ; faux → la demande est refusée. Renvoie true si l'appareil a été approuvé.
 */
export async function approvePairing(api: BackupApi, mirror: OpenMirror, p: Pairing, code: string): Promise<boolean> {
  const vid = uuidBytes(mirror.vaultId);
  try {
    if (!p.tag) throw new ProtocolError("PAIRING_TAG");
    await verifyPairingTag(code, vid, uuidBytes(p.requestId), uuidBytes(p.grantId), p.devicePub, p.tag);
  } catch {
    await api.refusePairing(p.requestId);
    return false;
  }
  const v = await api.vault();
  const k = await api.keyring();
  await checkKeyring(k, vid, v.recoveryPub, mirror.keys.cert);
  const { header, tag } = await withDevice(k, vid, v.recoveryPub, mirror.keys.cert, p.grantId, p.devicePub);
  const envDev = await wrap(p.devicePub, mirror.mk, deviceContext(vid, k.epoch, uuidBytes(p.grantId)));
  await api.approvePairing(p.requestId, { header, tag, envDev });
  return true;
}

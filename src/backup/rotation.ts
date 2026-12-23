/**
 * Rotation d'époque après une révocation (BACKUP-CRYPTO.md §8.3, BACKUP-SPEC.md §7.7) : automatique, sans saisie, par
 * le premier appareil autorisé en ligne (ou par le poste neuf rejoint par la phrase de récupération si l'appareil
 * révoqué était le seul). Une nouvelle clé maîtresse est tirée et enveloppée pour la clé de secours et pour les
 * appareils restants ; la clé précédente est scellée sous la nouvelle (lecture des objets pas encore rechiffrés).
 * Le trousseau courant est vérifié avant d'en reprendre les clés d'appareils.
 */
import { BackupApi, uuidBytes } from "./api";
import { ProtocolError, deriveEpochKeys, deviceContext, keyringHeader, keyringTag, randomBytes, recoveryContext, sealPrevious, wrap } from "./crypto";
import { checkKeyring } from "./join";
import { DeviceKey, OpenMirror, openMirror } from "./mirror";

/** Les appareils qui gardent la clé : ceux du trousseau courant encore reliés au compte. (fonction pure, testée) */
export function remainingDevices<T extends { grantId: string }>(keyring: T[], live: { grantId: string }[]): T[] {
  const alive = new Set(live.map((d) => d.grantId));
  return keyring.filter((d) => alive.has(d.grantId));
}

/** Fait la rotation et renvoie le miroir rouvert à la nouvelle époque. */
export async function rotateMirror(api: BackupApi, mirror: OpenMirror, device: DeviceKey, grantId: string): Promise<OpenMirror> {
  const v = await api.vault();
  const vid = uuidBytes(v.vaultId);
  const k = await api.keyring();
  if (k.epoch !== mirror.epoch) return openMirror(api, device, grantId); // un autre appareil l'a déjà faite
  await checkKeyring(k, vid, v.recoveryPub, mirror.keys.cert);
  const remaining = remainingDevices(k.devices, await api.devices());
  if (!remaining.some((d) => d.grantId === grantId)) throw new ProtocolError("DEVICE_NOT_CERTIFIED", "cet appareil n'est plus dans le trousseau");
  const e = k.epoch + 1;
  const mk = randomBytes(32);
  const keys = await deriveEpochKeys(mk, vid, e);
  const header = await keyringHeader(vid, e, v.recoveryPub, remaining.map((d) => ({ deviceId: uuidBytes(d.grantId), publicKey: d.devicePub })));
  await api.rotate(e, {
    header,
    tag: await keyringTag(keys.cert, header),
    envRec: await wrap(v.recoveryPub, mk, recoveryContext(vid, e)),
    prevKey: await sealPrevious(keys.ring, vid, e, mirror.mk),
    devices: await Promise.all(remaining.map(async (d) => ({ grantId: d.grantId, envDev: await wrap(d.devicePub, mk, deviceContext(vid, e, uuidBytes(d.grantId))) }))),
  });
  return openMirror(api, device, grantId);
}

/**
 * Rechiffrement progressif : les fichiers dont l'objet est d'une époque antérieure, au plus `limit` par passage (la
 * tâche de fond reste légère). (fonction pure, testée)
 */
export function reencryptBatch<T extends { dirty: boolean; synced: { deleted: boolean; objectEpoch: number | null } | null }>(records: T[], epoch: number, limit: number): T[] {
  return records.filter((r) => !r.dirty && r.synced && !r.synced.deleted && r.synced.objectEpoch !== null && r.synced.objectEpoch < epoch).slice(0, limit);
}

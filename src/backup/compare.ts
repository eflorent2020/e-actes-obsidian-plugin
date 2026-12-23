/**
 * Comparaison du coffre local avec le miroir, par contenu (BACKUP-SPEC.md §7.3), entièrement sur le poste : le
 * serveur n'apprend rien. Aide l'avocat à décider (rejoindre, ne pas synchroniser) quand ce coffre n'est pas vide.
 * Fonctions pures, testées.
 */
import { Bytes, equal } from "./crypto";

export interface Comparison {
  /** Même chemin, même contenu. */
  same: number;
  /** Même chemin, contenu différent : la version reçue sera enregistrée à côté. */
  differ: number;
  /** Seulement ici : sera envoyé. */
  onlyLocal: number;
  /** Seulement dans la sauvegarde : sera téléchargé. */
  onlyRemote: number;
}

export function compare(local: Map<string, Bytes>, remote: Map<string, Bytes | null>): Comparison {
  const c: Comparison = { same: 0, differ: 0, onlyLocal: 0, onlyRemote: 0 };
  for (const [path, mac] of local) {
    if (!remote.has(path)) c.onlyLocal++;
    else if (remote.get(path) && equal(remote.get(path) as Bytes, mac)) c.same++;
    else c.differ++;
  }
  for (const path of remote.keys()) if (!local.has(path)) c.onlyRemote++;
  return c;
}

/** Résumé pour l'avocat. */
export function describe(c: Comparison): string {
  const total = c.same + c.differ + c.onlyLocal;
  const parts = [`${c.same} fichier(s) sur ${total} sont déjà dans la sauvegarde`];
  if (c.onlyLocal) parts.push(`${c.onlyLocal} n'y sont pas (ils seront envoyés)`);
  if (c.differ) parts.push(`${c.differ} y ont un autre contenu (la version de la sauvegarde sera enregistrée à côté)`);
  if (c.onlyRemote) parts.push(`${c.onlyRemote} fichier(s) de la sauvegarde manquent ici (ils seront téléchargés)`);
  return parts.join(" ; ") + ".";
}

/** Proche de 100 % : une copie du même coffre ; proche de 0 % : probablement un autre coffre. */
export const overlap = (c: Comparison): number => {
  const total = c.same + c.differ + c.onlyLocal;
  return total ? c.same / total : 0;
};

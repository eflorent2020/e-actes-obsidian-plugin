/**
 * Fichiers synchronisés (BACKUP-SPEC.md §8) : tout le coffre, sauf les fichiers et dossiers propres au poste.
 * Fonction pure, testée.
 */
import { normalizePath } from "obsidian";

export interface ExclusionSettings {
  /** `.obsidian` ou le dossier de configuration choisi (`app.vault.configDir`). */
  configDir: string;
  /** Fichier agenda régénéré par chaque poste (réglage `icsPath`). */
  icsPath: string;
  /** Boîte d'arrivée propre au poste (réglage `inboxFolder`). */
  inboxFolder: string;
  /** Exclusions réglables (chemins de dossiers ou de fichiers). */
  extra: string[];
}

const TEMPORARY = [/^~\$/, /\.tmp$/i, /^\.DS_Store$/, /^Thumbs\.db$/i, /^desktop\.ini$/i, /\.crdownload$/i, /\.part$/i];

const within = (path: string, folder: string) => !!folder && (path === folder || path.startsWith(`${folder}/`));

/** Le fichier `path` (relatif au coffre) est-il sauvegardé ? */
export function isSynced(path: string, s: ExclusionSettings): boolean {
  const p = normalizePath(path);
  const name = p.slice(p.lastIndexOf("/") + 1);
  if (within(p, normalizePath(s.configDir)) || within(p, ".trash") || within(p, ".git")) return false;
  if (TEMPORARY.some((re) => re.test(name))) return false;
  if (s.icsPath && p === normalizePath(s.icsPath)) return false;
  if (within(p, normalizePath(s.inboxFolder))) return false;
  return !s.extra.some((x) => x.trim() && within(p, normalizePath(x.trim())));
}

/**
 * Garde-fous avant d'activer la sauvegarde (BACKUP-SPEC.md §7.7 et §7.10) :
 * - chiffrement du disque du coffre (BitLocker, FileVault, LUKS), détecté sans droits d'administrateur ;
 * - autre service qui synchronise déjà le coffre (Obsidian Sync, plugins de synchronisation, dossiers OneDrive,
 *   Dropbox, iCloud, Google Drive, Nextcloud, Syncthing…).
 * Les lectures du système sont injectées : les décisions sont des fonctions pures, testées.
 */

export type DiskEncryption = "ON" | "OFF" | "UNKNOWN";

/**
 * Windows : propriété `System.Volume.BitLockerProtection` du volume (Shell) : 1 activé, 3 chiffrement en cours,
 * 6 activé et verrouillé ; 2 désactivé, 4 déchiffrement en cours, 5 suspendu (clé en clair sur le disque).
 */
export function parseBitLocker(stdout: string): DiskEncryption {
  const v = stdout.trim();
  if (["1", "3", "6"].includes(v)) return "ON";
  if (["2", "4", "5"].includes(v)) return "OFF";
  return "UNKNOWN";
}

/** macOS : `fdesetup status` (« FileVault is On. », « FileVault is Off. », chiffrement en cours = activé). */
export function parseFileVault(stdout: string): DiskEncryption {
  if (/FileVault is On/i.test(stdout)) return "ON";
  if (/FileVault is Off/i.test(stdout)) return "OFF";
  return "UNKNOWN";
}

/** Linux : `lsblk -s -n -o TYPE <périphérique>` : le volume et ses parents ; un `crypt` (dm-crypt / LUKS) = chiffré. */
export function parseLsblk(stdout: string): DiskEncryption {
  const types = stdout.split(/\s+/).filter(Boolean);
  if (!types.length) return "UNKNOWN";
  return types.includes("crypt") ? "ON" : "OFF";
}

/** Commande lancée sans shell ; renvoie la sortie standard, ou null si elle échoue. */
export type Run = (cmd: string, args: string[]) => Promise<string | null>;

/** Chiffrement du disque qui porte `vaultPath`. */
export async function diskEncryption(platform: string, vaultPath: string, run: Run): Promise<DiskEncryption> {
  if (platform === "win32") {
    const drive = /^[A-Za-z]:/.exec(vaultPath)?.[0];
    if (!drive) return "UNKNOWN";
    const ps = `(New-Object -ComObject Shell.Application).NameSpace('${drive}\\').Self.ExtendedProperty('System.Volume.BitLockerProtection')`;
    const out = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps]);
    return out === null ? "UNKNOWN" : parseBitLocker(out);
  }
  if (platform === "darwin") {
    const out = await run("/usr/bin/fdesetup", ["status"]);
    return out === null ? "UNKNOWN" : parseFileVault(out);
  }
  const source = (await run("findmnt", ["-n", "-o", "SOURCE", "-T", vaultPath]))?.trim().replace(/\[.*\]$/, "");
  if (!source || !source.startsWith("/dev/")) return "UNKNOWN";
  const out = await run("lsblk", ["-s", "-n", "-o", "TYPE", source]);
  return out === null ? "UNKNOWN" : parseLsblk(out);
}

/** Ce qui synchronise déjà le coffre. */
export interface OtherSync {
  /** Services qui répliquent le coffre entre appareils : la sauvegarde refuse de s'activer à côté. */
  blocking: string[];
  /** Dossier synchronisé par un service de fichiers : avertissement, « Je comprends le risque ». */
  cloud: string | null;
  /** Dépôt git (information seulement). */
  git: boolean;
}

const SYNC_PLUGINS: Record<string, string> = {
  "remotely-save": "Remotely Save",
  "obsidian-livesync": "Self-hosted LiveSync",
  "obsidian-git": "Obsidian Git",
};

/** Marqueurs posés par un service de synchronisation à la racine de ce qu'il synchronise. */
const MARKERS: [RegExp, string][] = [
  [/^\.dropbox(\.cache)?$/, "Dropbox"],
  [/^\.stfolder$/, "Syncthing"],
  [/^\.sync$/, "Resilio Sync"],
  [/^\.owncloudsync\.log$/, "ownCloud"],
  [/^\.sync_[0-9a-f]+\.db$/, "Nextcloud"],
];

export interface Environment {
  /** Chemin absolu du coffre. */
  vaultPath: string;
  home: string;
  env: Record<string, string | undefined>;
  /** Noms contenus dans un dossier (vide s'il est illisible). */
  list: (dir: string) => string[];
}

const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const inside = (path: string, root: string | undefined) => !!root && (norm(path) === norm(root) || norm(path).startsWith(`${norm(root)}/`));

/** Service de fichiers qui synchronise le dossier du coffre, d'après son emplacement et les marqueurs de ses parents. */
export function cloudFolder(e: Environment): string | null {
  const known: [string | undefined, string][] = [
    [e.env.OneDrive, "OneDrive"],
    [e.env.OneDriveCommercial, "OneDrive"],
    [e.env.OneDriveConsumer, "OneDrive"],
    [`${e.home}/iCloudDrive`, "iCloud Drive"],
    [`${e.home}/Library/Mobile Documents/com~apple~CloudDocs`, "iCloud Drive"],
    [`${e.home}/Dropbox`, "Dropbox"],
    [`${e.home}/Google Drive`, "Google Drive"],
  ];
  for (const [root, name] of known) if (inside(e.vaultPath, root)) return name;
  const cloudStorage = /\/Library\/CloudStorage\/(OneDrive|Dropbox|GoogleDrive|Box|iCloud)[^/]*/i.exec(e.vaultPath.replace(/\\/g, "/"));
  if (cloudStorage) return cloudStorage[1] === "GoogleDrive" ? "Google Drive" : cloudStorage[1];
  const parts = e.vaultPath.replace(/\\/g, "/").split("/");
  for (let i = parts.length; i > 1; i--) {
    const dir = parts.slice(0, i).join("/");
    for (const name of e.list(dir)) for (const [re, service] of MARKERS) if (re.test(name)) return service;
  }
  return null;
}

/** Autres synchronisations du coffre. */
export function otherSync(obsidianSync: boolean, enabledPlugins: (id: string) => boolean, e: Environment): OtherSync {
  const blocking = Object.entries(SYNC_PLUGINS).filter(([id]) => id !== "obsidian-git" && enabledPlugins(id)).map(([, n]) => n);
  if (obsidianSync) blocking.unshift("Obsidian Sync");
  const git = enabledPlugins("obsidian-git") || e.list(e.vaultPath).includes(".git");
  return { blocking, cloud: cloudFolder(e), git };
}

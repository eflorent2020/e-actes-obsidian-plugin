/**
 * Linux, Obsidian en AppImage : rien n'associe les adresses `obsidian://` à Obsidian (l'installateur Windows et les
 * paquets .deb / Flatpak / Snap le font ; l'AppImage non). Sans cette association, `xdg-open obsidian://alex?…` (les
 * demandes de l'assistant, src/anonymisation/demandes.ts) n'aboutit pas. Au démarrage, si aucune application n'est
 * associée — ou si c'est la nôtre —, le plugin écrit `~/.local/share/applications/alex-obsidian-url.desktop`
 * (`Exec="<AppImage>" %u`) et l'associe (`xdg-mime default`). Le chemin de l'AppImage porte souvent sa version
 * (`Obsidian-1.16.2.AppImage`) : réécrit au démarrage s'il a changé. Une autre application associée n'est jamais
 * remplacée.
 */
import { runProcess } from "../core/process";

export const DESKTOP_NAME = "alex-obsidian-url.desktop";
const MIME = "x-scheme-handler/obsidian";

/** Entrée .desktop qui transmet l'adresse à l'AppImage (donc à la fenêtre ouverte). (fonction pure, testée) */
export function desktopEntry(appImage: string): string {
  const exec = `"${appImage.replace(/(["`$\\])/g, "\\$1")}" %u`;
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Obsidian (adresses obsidian://)",
    "Comment=Écrit par le plugin alex-app.fr : transmet les adresses obsidian:// à Obsidian (AppImage)",
    `Exec=${exec}`,
    "NoDisplay=true",
    "Terminal=false",
    `MimeType=${MIME};`,
    "",
  ].join("\n");
}

/** À faire : rien si une autre application gère déjà les adresses, sinon (ré)écrire notre entrée. (fonction pure, testée) */
export function handlerAction(current: string, ours: string | null, wanted: string): "rien" | "ecrire" {
  const handler = current.trim();
  if (handler && handler !== DESKTOP_NAME) return "rien";
  return handler === DESKTOP_NAME && ours === wanted ? "rien" : "ecrire";
}

/**
 * Nom du fichier AppImage monté sur ce dossier, d'après /proc/self/mountinfo (ligne « … <point de montage> … -
 * fuse.<nom>.AppImage <nom>.AppImage … »), ou null. (fonction pure, testée)
 */
export function mountedAppImage(mountinfo: string, dir: string): string | null {
  for (const line of mountinfo.split("\n")) {
    const [left, right] = line.split(" - ");
    if (!right || left.split(" ")[4] !== dir) continue;
    const m = /^fuse\.(\S+\.AppImage) /i.exec(right);
    return m ? m[1] : null;
  }
  return null;
}

/**
 * Chemin de l'AppImage : variable APPIMAGE, sinon le processus qui sert le montage d'Obsidian (`/tmp/.mount_…`,
 * exécutable `…/<nom>.AppImage`). Ce processus n'est pas un ancêtre d'Obsidian : recherché dans /proc.
 */
export function appImagePath(): string | null {
  if (process.env.APPIMAGE) return process.env.APPIMAGE;
  const fs = require("fs") as typeof import("fs");
  const path = require("path") as typeof import("path");
  try {
    const name = mountedAppImage(fs.readFileSync("/proc/self/mountinfo", "utf8"), path.dirname(process.execPath));
    return name ? processExe(fs, (exe) => path.basename(exe) === name) : null;
  } catch {
    return null; // pas de /proc lisible : pas d'association
  }
}

/** Exécutable du premier processus (de cet utilisateur) qui convient. */
function processExe(fs: typeof import("fs"), ok: (exe: string) => boolean): string | null {
  const pids = fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d));
  return pids.map((pid) => exeOf(fs, pid)).find((exe): exe is string => !!exe && ok(exe)) ?? null;
}

function exeOf(fs: typeof import("fs"), pid: string): string | null {
  try {
    return fs.readlinkSync(`/proc/${pid}/exe`);
  } catch {
    return null; // processus d'un autre utilisateur, ou terminé
  }
}

/** Associe les adresses obsidian:// à l'AppImage si besoin. Rend ce qui a été fait (journal), null sinon. Jamais d'exception. */
export async function ensureLinuxHandler(): Promise<string | null> {
  // .deb, Flatpak, Snap : association faite par le paquet ; sans xdg-utils : rien à faire
  const appImage = process.platform === "linux" ? appImagePath() : null;
  const current = appImage ? await currentHandler() : null;
  if (!appImage || current === null) return null;
  const fs = require("fs") as typeof import("fs");
  const { dir, file } = desktopFile();
  const wanted = desktopEntry(appImage);
  if (handlerAction(current, readOr(fs, file), wanted) === "rien") return null;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, wanted);
  return associate(dir, appImage);
}

function readOr(fs: typeof import("fs"), file: string): string | null {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

/** Application associée aux adresses obsidian:// (vide : aucune), ou null sans xdg-mime. */
async function currentHandler(): Promise<string | null> {
  const q = await runProcess("xdg-mime", ["query", "default", MIME], { stdout: true, timeoutMs: 10000 });
  return q.error || q.code !== 0 ? null : (q.stdout ?? "");
}

/** `~/.local/share/applications/alex-obsidian-url.desktop` (ou sous XDG_DATA_HOME). */
function desktopFile(): { dir: string; file: string } {
  const path = require("path") as typeof import("path");
  const os = require("os") as typeof import("os");
  const dir = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "applications");
  return { dir, file: path.join(dir, DESKTOP_NAME) };
}

async function associate(dir: string, appImage: string): Promise<string> {
  const set = await runProcess("xdg-mime", ["default", DESKTOP_NAME, MIME], { timeoutMs: 10000 });
  await runProcess("update-desktop-database", [dir], { timeoutMs: 10000 }); // facultatif (absent : sans effet)
  return set.code === 0 ? `adresses obsidian:// associées à ${appImage}` : `association des adresses obsidian:// impossible (${set.stderr || set.error?.message})`;
}

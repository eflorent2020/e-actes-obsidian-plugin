import { Platform } from "obsidian";
import { electronRemote, printHtmlToPdf } from "./pdf-electron";

/**
 * PDF d'un acte : premier convertisseur disponible, dans cet ordre (voir NOTE_EXPORT_DESIGN.md §2.5) :
 *  1. Microsoft Word (Windows, PowerShell + COM, scripts/windows/word-pdf.ps1) — rendu identique au fichier Word ;
 *     présence vérifiée dans le registre (`HKCR\Word.Application`), pas par un essai (qui peut bloquer longtemps) ;
 *  2. LibreOffice sans interface (`soffice --headless --convert-to pdf`, profil isolé) — tous systèmes ;
 *  3. rendu simplifié par Electron (pdf-html.ts + pdf-electron.ts), sans programme externe : mise en page proche
 *     du Word, pas identique — l'utilisateur confirme avant l'export.
 * Un convertisseur qui échoue passe la main au suivant (signalé dans la notice). Le .docx intermédiaire des
 * convertisseurs 1 et 2 est écrit dans un dossier temporaire privé, supprimé à la fin (et les restes de plus d'une
 * heure au passage suivant). Application de bureau seulement.
 */

export type PdfConverter = "word" | "libreoffice" | "electron";

export const CONVERTER_LABEL: Record<PdfConverter, string> = { word: "Microsoft Word", libreoffice: "LibreOffice", electron: "rendu simplifié" };

/** Ordre de préférence, limité aux convertisseurs disponibles. (fonction pure, testée) */
export function converterChain(available: Record<PdfConverter, boolean>): PdfConverter[] {
  return (["word", "libreoffice", "electron"] as PdfConverter[]).filter((c) => available[c]);
}

export const WORD_PDF_SCRIPT = "scripts/windows/word-pdf.ps1";
const TIMEOUT_MS = 120_000;
const TMP_PREFIX = "fk-pdf-";

type Node = {
  cp: typeof import("child_process");
  fs: typeof import("fs");
  os: typeof import("os");
  path: typeof import("path");
};

function node(): Node {
  return { cp: require("child_process"), fs: require("fs"), os: require("os"), path: require("path") };
}

/** Emplacements usuels de LibreOffice, après le réglage `sofficePath` et le PATH. (fonction pure, testée) */
export function sofficeCandidates(setting: string, platform: "win" | "mac" | "linux", pathEnv: string, sep: string): string[] {
  const exe = platform === "win" ? "soffice.exe" : "soffice";
  const fromPath = pathEnv.split(sep).filter(Boolean).map((d) => `${d.replace(/[\\/]$/, "")}/${exe}`);
  const usual: Record<typeof platform, string[]> = {
    win: ["C:/Program Files/LibreOffice/program/soffice.exe", "C:/Program Files (x86)/LibreOffice/program/soffice.exe"],
    mac: ["/Applications/LibreOffice.app/Contents/MacOS/soffice"],
    linux: ["/usr/bin/soffice", "/usr/local/bin/soffice", "/snap/bin/libreoffice", "/opt/libreoffice/program/soffice"],
  };
  return [setting.trim(), ...fromPath, ...usual[platform]].filter(Boolean);
}

const platformName = (): "win" | "mac" | "linux" => (Platform.isWin ? "win" : Platform.isMacOS ? "mac" : "linux");

let sofficeCache: { key: string; path: string | null } | null = null;

/** Chemin de LibreOffice, ou null. Résultat mémorisé (par valeur du réglage). */
export function findSoffice(setting: string): string | null {
  if (!Platform.isDesktopApp) return null;
  if (sofficeCache?.key === setting) return sofficeCache.path;
  const { fs, path } = node();
  const found = sofficeCandidates(setting, platformName(), process.env.PATH ?? "", path.delimiter).find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  sofficeCache = { key: setting, path: found ?? null };
  return sofficeCache.path;
}

/** Export PDF possible ? (réponse immédiate, pour l'icône : Windows, LibreOffice trouvé, ou impression Electron.) */
export function pdfAvailable(sofficeSetting: string): boolean {
  return Platform.isDesktopApp && (Platform.isWin || !!findSoffice(sofficeSetting) || !!electronRemote());
}

let wordCache: Promise<boolean> | null = null;

/** Microsoft Word installé (Windows) : classe COM Word.Application dans le registre. Résultat mémorisé. */
export function wordAvailable(): Promise<boolean> {
  if (!Platform.isDesktopApp || !Platform.isWin) return Promise.resolve(false);
  wordCache ??= run("reg.exe", ["query", "HKCR\\Word.Application\\CurVer"], 5_000).then(
    () => true,
    () => false
  );
  return wordCache;
}

/** Convertisseurs disponibles sur ce poste, dans l'ordre de préférence. */
export async function availableConverters(sofficeSetting: string): Promise<PdfConverter[]> {
  return converterChain({ word: await wordAvailable(), libreoffice: !!findSoffice(sofficeSetting), electron: !!electronRemote() });
}

function run(cmd: string, args: string[], timeoutMs = TIMEOUT_MS): Promise<void> {
  const { cp } = node();
  return new Promise((resolve, reject) => {
    const child = cp.spawn(cmd, args, { windowsHide: true, shell: false });
    let stderr = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stderr?.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `${cmd} : code ${code ?? "interrompu"}`));
    });
  });
}

/** Restes d'anciennes conversions (plantage) : supprimés après une heure. */
function cleanupOld(n: Node): void {
  const tmp = n.os.tmpdir();
  try {
    for (const d of n.fs.readdirSync(tmp)) {
      if (!d.startsWith(TMP_PREFIX)) continue;
      const full = n.path.join(tmp, d);
      if (Date.now() - n.fs.statSync(full).mtimeMs > 3_600_000) n.fs.rmSync(full, { recursive: true, force: true });
    }
  } catch {
    // dossier temporaire illisible : sans conséquence
  }
}

async function viaWord(script: string, input: string, output: string): Promise<void> {
  await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-In", input, "-Out", output]);
}

async function viaSoffice(soffice: string, input: string, dir: string, n: Node): Promise<void> {
  const profile = "file:///" + n.path.join(dir, "profile").replace(/\\/g, "/").replace(/^\/+/, "");
  await run(soffice, [`-env:UserInstallation=${profile}`, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", dir, input]);
}

/** Conversion d'un .docx par un programme externe (Word ou LibreOffice), dans un dossier temporaire privé. */
async function viaExternal(converter: "word" | "libreoffice", docx: Uint8Array, pluginDir: string, sofficeSetting: string): Promise<Uint8Array> {
  const n = node();
  cleanupOld(n);
  const dir = n.fs.mkdtempSync(n.path.join(n.os.tmpdir(), TMP_PREFIX));
  try {
    const input = n.path.join(dir, "acte.docx");
    const output = n.path.join(dir, "acte.pdf");
    n.fs.writeFileSync(input, docx);
    if (converter === "word") await viaWord(n.path.join(pluginDir, WORD_PDF_SCRIPT), input, output);
    else await viaSoffice(findSoffice(sofficeSetting) ?? "soffice", input, dir, n);
    if (!n.fs.existsSync(output)) throw new Error("le convertisseur n'a pas produit de PDF.");
    return new Uint8Array(n.fs.readFileSync(output));
  } finally {
    n.fs.rmSync(dir, { recursive: true, force: true });
  }
}

export interface PdfSource {
  /** Le .docx exporté (Word, LibreOffice). */
  docx: Uint8Array;
  /** HTML imprimable de l'acte (rendu simplifié), construit seulement si on en arrive là. */
  html: () => Promise<string>;
}

export interface PdfResult {
  bytes: Uint8Array;
  via: PdfConverter;
  /** Convertisseurs qui ont échoué avant celui-ci (« Word : message »). */
  failures: string[];
}

/** Essaie les convertisseurs de `chain` dans l'ordre ; le premier qui réussit donne le PDF. */
export async function convertPdf(src: PdfSource, chain: PdfConverter[], pluginDir: string, sofficeSetting: string): Promise<PdfResult> {
  const failures: string[] = [];
  for (const via of chain) {
    try {
      const bytes = via === "electron" ? await printHtmlToPdf(await src.html()) : await viaExternal(via, src.docx, pluginDir, sofficeSetting);
      return { bytes, via, failures };
    } catch (e) {
      failures.push(`${CONVERTER_LABEL[via]} : ${(e as Error).message}`);
    }
  }
  throw new Error(failures.length ? failures.join(" ; ") : "aucun convertisseur PDF disponible (Word, LibreOffice ou impression Electron).");
}

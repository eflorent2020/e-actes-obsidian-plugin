import { Platform } from "obsidian";
import { bundledScript } from "../core/bundled-scripts";
import { runOrThrow } from "../core/process";
import { electronRemote } from "../core/obsidian-internals";
import { printHtmlToPdf } from "./pdf-electron";

/**
 * PDF d'un acte : premier convertisseur disponible, dans cet ordre (DESIGN.md, « Export des actes ») :
 *  1. Microsoft Word — rendu identique au fichier Word :
 *     - Windows : PowerShell + COM (scripts/windows/word-pdf.ps1) ; présence lue dans le registre
 *       (`HKCR\Word.Application`), pas par un essai (qui peut bloquer longtemps) ;
 *     - macOS : AppleScript (scripts/macos/word-pdf.applescript, `osascript`) ; présence = « Microsoft Word.app »
 *       dans Applications ; fichiers temporaires dans le conteneur de Word (bac à sable : pas de demande d'accès) ;
 *       la première fois, macOS demande d'autoriser Obsidian à piloter Word (refus → message explicite, repli) ;
 *  2. LibreOffice sans interface (`soffice --headless --convert-to pdf`, profil isolé) — tous systèmes ;
 *  3. rendu simplifié par Electron (pdf-html.ts + pdf-electron.ts), sans programme externe : mise en page proche
 *     du Word, pas identique — l'utilisateur confirme avant l'export.
 * Un convertisseur qui échoue passe la main au suivant (signalé dans la notice). Le .docx intermédiaire des
 * convertisseurs 1 et 2 est écrit dans un dossier temporaire privé (conteneur de Word sous macOS), supprimé à la fin (et les restes de plus d'une
 * heure au passage suivant). Application de bureau seulement.
 */

export type PdfConverter = "word" | "libreoffice" | "electron";

export const CONVERTER_LABEL: Record<PdfConverter, string> = { word: "Microsoft Word", libreoffice: "LibreOffice", electron: "rendu simplifié" };

/** Ordre de préférence, limité aux convertisseurs disponibles. (fonction pure, testée) */
export function converterChain(available: Record<PdfConverter, boolean>): PdfConverter[] {
  return (["word", "libreoffice", "electron"] as PdfConverter[]).filter((c) => available[c]);
}

export const WORD_PDF_SCRIPT = "scripts/windows/word-pdf.ps1";
export const WORD_PDF_APPLESCRIPT = "scripts/macos/word-pdf.applescript";
const TIMEOUT_MS = 120_000;
/** Word pour Mac peut mettre longtemps à démarrer (le script AppleScript attend lui-même 180 s). */
const MAC_WORD_TIMEOUT_MS = 200_000;
const TMP_PREFIX = "fk-pdf-";

type Node = {
  fs: typeof import("fs");
  os: typeof import("os");
  path: typeof import("path");
};

function node(): Node {
  return { fs: require("fs"), os: require("os"), path: require("path") };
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

/** Emplacements de Word pour Mac. (fonction pure, testée) */
export function macWordCandidates(home: string): string[] {
  return ["/Applications/Microsoft Word.app", `${home}/Applications/Microsoft Word.app`];
}

/** Conteneur de Word pour Mac (bac à sable) : dossier où Word lit et écrit sans demander d'accès. (fonction pure, testée) */
export function macWordContainer(home: string): string {
  return `${home}/Library/Containers/com.microsoft.Word/Data`;
}

/**
 * Dossier de base des fichiers temporaires : conteneur de Word pour Word sous macOS (s'il existe : Word déjà lancé
 * une fois), dossier temporaire du système sinon. (fonction pure, testée)
 */
export function workBase(converter: "word" | "libreoffice", platform: "win" | "mac" | "linux", home: string, tmpdir: string, exists: (p: string) => boolean): string {
  const container = macWordContainer(home);
  return converter === "word" && platform === "mac" && exists(container) ? container : tmpdir;
}

/** Message d'erreur d'AppleScript rendu lisible (autorisation refusée, Word absent…). (fonction pure, testée) */
export function macWordError(stderr: string): string {
  if (/-1743\b/.test(stderr)) return "Obsidian n'est pas autorisé à piloter Microsoft Word (Réglages Système → Confidentialité et sécurité → Automatisation → Obsidian → Microsoft Word).";
  if (/-1728\b|-600\b|-10814\b/.test(stderr)) return "Microsoft Word introuvable ou n'a pas répondu.";
  if (/-1712\b/.test(stderr)) return "Microsoft Word n'a pas répondu à temps (délai dépassé).";
  return stderr.replace(/^.*execution error:\s*/s, "").trim() || "échec d'AppleScript.";
}

/** Export PDF possible ? (réponse immédiate, pour l'icône : Windows, LibreOffice trouvé, ou impression Electron ;
 * Word pour Mac est couvert par l'impression Electron, toujours présente sur ordinateur.) */
export function pdfAvailable(sofficeSetting: string): boolean {
  return Platform.isDesktopApp && (Platform.isWin || !!findSoffice(sofficeSetting) || !!electronRemote());
}

let wordCache: Promise<boolean> | null = null;

/** Microsoft Word installé : registre (Windows) ou application dans Applications (macOS). Résultat mémorisé. */
export function wordAvailable(): Promise<boolean> {
  if (!Platform.isDesktopApp) return Promise.resolve(false);
  if (Platform.isMacOS) {
    const { fs, os } = node();
    wordCache ??= Promise.resolve(macWordCandidates(os.homedir()).some((p) => fs.existsSync(p)));
    return wordCache;
  }
  if (!Platform.isWin) return Promise.resolve(false);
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

const run = (cmd: string, args: string[], timeoutMs = TIMEOUT_MS) => runOrThrow(cmd, args, timeoutMs);

/** Restes d'anciennes conversions (plantage) : supprimés après une heure. */
function cleanupOld(n: Node, tmp: string): void {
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

async function viaWord(pluginDir: string, input: string, output: string, n: Node, pdfa = false): Promise<void> {
  if (Platform.isMacOS) {
    try {
      await run("osascript", [bundledScript(pluginDir, WORD_PDF_APPLESCRIPT), input, output], MAC_WORD_TIMEOUT_MS);
    } catch (e) {
      throw new Error(macWordError((e as Error).message));
    }
    return;
  }
  const script = bundledScript(pluginDir, WORD_PDF_SCRIPT);
  await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "-In", input, "-Out", output, ...(pdfa ? ["-PdfA"] : [])]);
}

async function viaSoffice(soffice: string, input: string, dir: string, n: Node, pdfa = false): Promise<void> {
  const profile = "file:///" + n.path.join(dir, "profile").replace(/\\/g, "/").replace(/^\/+/, "");
  await run(soffice, [`-env:UserInstallation=${profile}`, "--headless", "--norestore", "--convert-to", pdfa ? 'pdf:writer_pdf_Export:{"SelectPdfVersion":{"type":"long","value":"3"}}' : "pdf", "--outdir", dir, input]);
}

/** Conversion d'un .docx par un programme externe (Word ou LibreOffice), dans un dossier temporaire privé. */
async function viaExternal(converter: "word" | "libreoffice", docx: Uint8Array, pluginDir: string, sofficeSetting: string, pdfa = false): Promise<Uint8Array> {
  const n = node();
  const base = workBase(converter, platformName(), n.os.homedir(), n.os.tmpdir(), (p) => n.fs.existsSync(p));
  cleanupOld(n, base);
  const dir = n.fs.mkdtempSync(n.path.join(base, TMP_PREFIX));
  try {
    const input = n.path.join(dir, "acte.docx");
    const output = n.path.join(dir, "acte.pdf");
    n.fs.writeFileSync(input, docx);
    if (converter === "word") await viaWord(pluginDir, input, output, n, pdfa);
    else await viaSoffice(findSoffice(sofficeSetting) ?? "soffice", input, dir, n, pdfa);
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
  /** PDF/A demandé ET produit par le convertisseur (Word sous Windows, LibreOffice) ; pas par Word pour Mac ni Electron. */
  pdfa: boolean;
  /** Convertisseurs qui ont échoué avant celui-ci (« Word : message »). */
  failures: string[];
}

/** Essaie les convertisseurs de `chain` dans l'ordre ; le premier qui réussit donne le PDF. */
export async function convertPdf(src: PdfSource, chain: PdfConverter[], pluginDir: string, sofficeSetting: string, opts: { pdfa?: boolean } = {}): Promise<PdfResult> {
  const failures: string[] = [];
  for (const via of chain) {
    try {
      const bytes = via === "electron" ? await printHtmlToPdf(await src.html()) : await viaExternal(via, src.docx, pluginDir, sofficeSetting, !!opts.pdfa);
      const pdfa = !!opts.pdfa && (via === "libreoffice" || (via === "word" && Platform.isWin));
      return { bytes, via, failures, pdfa };
    } catch (e) {
      failures.push(`${CONVERTER_LABEL[via]} : ${(e as Error).message}`);
    }
  }
  throw new Error(failures.length ? failures.join(" ; ") : "aucun convertisseur PDF disponible (Word, LibreOffice ou impression Electron).");
}

/**
 * Impression HTML → PDF par Electron, sans programme externe (dernier recours de l'export PDF, voir pdf.ts).
 * Fenêtre cachée, page chargée depuis une URL data: (aucun fichier sur le disque), JavaScript désactivé,
 * `printToPDF` avec le format et les marges de la règle CSS `@page` (preferCSSPageSize).
 *
 * API INTERNE : Obsidian expose Electron (avec `remote`, @electron/remote) sur `window.electron`. Vérifiée par
 * ui/diagnostic.ts (probe « electron.remote ») et scripts/obsidian-internals.json.
 */

interface PdfWebContents {
  printToPDF(options: Record<string, unknown>): Promise<Uint8Array>;
}
interface PdfWindow {
  loadURL(url: string): Promise<void>;
  webContents: PdfWebContents;
  destroy(): void;
}
interface Remote {
  BrowserWindow: new (options: Record<string, unknown>) => PdfWindow;
}

/** `remote` d'Electron tel qu'exposé par Obsidian, ou null (mobile, version qui ne l'expose plus). */
export function electronRemote(): Remote | null {
  const e = (window as unknown as { electron?: { remote?: Partial<Remote> } }).electron;
  return typeof e?.remote?.BrowserWindow === "function" ? (e.remote as Remote) : null;
}

const TIMEOUT_MS = 60_000;

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(`${what} : délai dépassé`)), TIMEOUT_MS);
    p.then(
      (v) => (window.clearTimeout(t), resolve(v)),
      (e) => (window.clearTimeout(t), reject(e))
    );
  });
}

/** HTML complet (avec sa règle @page) → octets PDF. */
export async function printHtmlToPdf(html: string): Promise<Uint8Array> {
  const remote = electronRemote();
  if (!remote) throw new Error("impression Electron indisponible dans cette version d'Obsidian.");
  const win = new remote.BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await withTimeout(win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html)), "chargement de la page");
    const pdf = await withTimeout(win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false }), "impression PDF");
    return new Uint8Array(pdf);
  } finally {
    win.destroy();
  }
}

/**
 * Impression HTML → PDF par Electron, sans programme externe (dernier recours de l'export PDF, voir pdf.ts).
 * Fenêtre cachée, page chargée depuis une URL data: (aucun fichier sur le disque), JavaScript désactivé,
 * `printToPDF` avec le format et les marges de la règle CSS `@page` (preferCSSPageSize).
 *
 * API INTERNE : Obsidian expose Electron (avec `remote`, @electron/remote) sur `window.electron` ; accès par
 * src/core/obsidian-internals.ts (electronRemote).
 */
import { electronRemote } from "../core/obsidian-internals";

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

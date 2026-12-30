import outlookEnvoi from "../../scripts/windows/outlook-envoi.ps1";
import wordPdfPs1 from "../../scripts/windows/word-pdf.ps1";
import wordPdfApplescript from "../../scripts/macos/word-pdf.applescript";

/**
 * Scripts externes du plugin (PowerShell pour Outlook et Word, AppleScript pour Word sur macOS), INTÉGRÉS à main.js
 * (esbuild : loader « binary », octets exacts). Une installation ne reçoit que main.js, manifest.json et styles.css
 * (boutique d'Obsidian, coffre de départ, zip de release) : un script laissé à côté n'existait sur aucun poste
 * (« Script introuvable » à l'import Outlook). Écrit dans le dossier du plugin au premier usage, et réécrit s'il
 * diffère (mise à jour du plugin).
 */
export const BUNDLED_SCRIPTS: Readonly<Record<string, Uint8Array>> = {
  "scripts/windows/outlook-envoi.ps1": outlookEnvoi,
  "scripts/windows/word-pdf.ps1": wordPdfPs1,
  "scripts/macos/word-pdf.applescript": wordPdfApplescript,
};

/**
 * Chemin absolu d'un script intégré dans le dossier du plugin `pluginDir` (absolu), écrit s'il manque ou diffère de
 * la version intégrée. Un script inconnu : son chemin, sans rien écrire. (testée)
 */
export function bundledScript(pluginDir: string, rel: string): string {
  const fs = require("fs") as typeof import("fs");
  const path = require("path") as typeof import("path");
  const target = path.join(pluginDir, ...rel.split("/"));
  const content = BUNDLED_SCRIPTS[rel];
  if (!content) return target;
  try {
    if (Buffer.from(content).equals(fs.readFileSync(target))) return target;
  } catch {
    /* absent : écrit ci-dessous */
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  return target;
}

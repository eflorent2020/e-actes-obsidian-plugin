#!/usr/bin/env node
/**
 * Essai de bout en bout de l'export des actes, hors Obsidian :
 *   npm run smoke-export                  modèle du coffre (dossier des modèles Word des réglages)
 *   npm run smoke-export -- chemin.docx   ce modèle-là
 *   npm run smoke-export -- --builtin     modèle intégré (« Sans modèle »)
 *
 * Un acte d'exemple (texte fictif, aucune donnée client) traverse la vraie chaîne : DOM → représentation
 * intermédiaire (walk.ts) → remplissage du modèle Word (docx-fill.ts) ; puis
 *  - le .docx est relu et chacune de ses parties XML doit être bien formée (sinon Word refuse de l'ouvrir) ;
 *  - si LibreOffice est installé, il le convertit en PDF (même convertisseur que l'export PDF) ;
 *  - le HTML du rendu simplifié (pdf-html.ts) est écrit à côté, pour l'ouvrir dans un navigateur.
 * Modèle : argument, sinon celui du dossier `presentationsFolder` du coffre (réglages du plugin), sinon le modèle
 * intégré. Les fichiers produits restent dans un dossier temporaire dont le chemin est affiché.
 * Code de sortie ≠ 0 si une étape échoue. Pas lancé par `npm run build` (LibreOffice n'est pas partout).
 */
import esbuild from "esbuild";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const vaultRoot = path.resolve(root, "../../..");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "fk-smoke-"));

/** Modèle Word : argument, sinon premier .docx du dossier des modèles du coffre, sinon null (modèle intégré). */
function templatePath() {
  const arg = process.argv[2];
  if (arg === "--builtin") return null;
  if (arg) {
    const p = path.resolve(arg);
    if (!fs.existsSync(p)) {
      console.error(`✖ modèle introuvable : ${p}`);
      process.exit(1);
    }
    return p;
  }
  let folder = "60 Documentation/Modèles/Présentations";
  try {
    folder = JSON.parse(fs.readFileSync(path.join(root, "data.json"), "utf8")).settings?.presentationsFolder || folder;
  } catch {
    /* pas de data.json (clone neuf) : dossier par défaut */
  }
  const dir = path.join(vaultRoot, folder);
  const docx = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(docx|dotx)$/i.test(f) && !f.startsWith("~$")).sort() : [];
  return docx.length ? path.join(dir, docx[0]) : null;
}

// point d'entrée empaqueté par esbuild : la vraie chaîne d'export, sur un DOM construit à la main
const ENTRY = `
import * as fs from "fs";
import JSZip from "jszip";
import { walkActe } from "./src/export/walk";
import { fillTemplate } from "./src/export/docx-fill";
import { defaultTemplate } from "./src/export/default-template";
import { acteHtml, templateLayout } from "./src/export/pdf-html";

const el = (n, a, ...k) => {
  const c = k.map((x) => (typeof x === "string" ? { nodeType: 3, nodeName: "#text", textContent: x, childNodes: [] } : x));
  return { nodeType: 1, nodeName: n.toUpperCase(), get textContent() { return c.map((x) => x.textContent ?? "").join(""); }, childNodes: c, getAttribute: (q) => (a && q in a ? a[q] : null) };
};
const b = (s) => el("strong", null, s);
const p = (...k) => el("p", null, ...k);
const root = el("div", null,
  el("center", null, el("h2", null, "ASSIGNATION EN DIVORCE DEVANT LE JUGE AUX AFFAIRES FAMILIALES (EXEMPLE)")),
  p(b("(Avec demande de mesures provisoires)")),
  p(b("A LA DEMANDE DE :")),
  p("Monsieur Jean EXEMPLE, né le 1er janvier 1970 à LYON (RHÔNE), de nationalité française, demeurant 1 rue de l'Exemple à 69000 LYON."),
  p(b("J'AI,")), p("\\u00a0"), p(b("HUISSIER DE JUSTICE soussigné,")), p("\\u00a0"),
  el("h2", null, "Sur la compétence"),
  el("ol", { start: "2" }, el("li", null, "premier point"), el("li", null, "second point", el("ul", null, el("li", null, "sous-point")))),
  el("table", null, el("tr", null, el("th", null, "N°"), el("th", null, "Pièce")), el("tr", null, el("td", null, "01"), el("td", null, "Livret de famille"))),
  p("Voir ", el("a", { class: "external-link", href: "https://www.legifrance.gouv.fr" }, "Légifrance"), " & <balises>."),
  ...Array.from({ length: 30 }, (_, i) => p("Paragraphe " + (i + 1) + " : texte de remplissage pour passer à la page suivante et vérifier en-têtes et pieds de page.")),
  p(b("Le "), el("em", null, b("[date] à [heures]")))
);

export async function run(templateFile, outDir) {
  const template = templateFile ? new Uint8Array(fs.readFileSync(templateFile)) : await defaultTemplate();
  const doc = walkActe(root, { title: "Acte d'exemple (projet)", subject: "Essai de l'export" });
  const filled = await fillTemplate(template, doc);
  fs.writeFileSync(outDir + "/acte.docx", filled.bytes);
  fs.writeFileSync(outDir + "/acte.html", acteHtml(doc, await templateLayout(template)));
  const zip = await JSZip.loadAsync(filled.bytes);
  const parts = {};
  for (const name of Object.keys(zip.files)) if (/\\.(xml|rels)$/.test(name)) parts[name] = await zip.file(name).async("string");
  return { warnings: filled.warnings, ignored: doc.ignored, blocks: doc.blocks.length, parts };
}
`;

/** Contrôle de bonne formation XML minimal (balises appariées, & et < échappés). */
export function xmlProblem(xml) {
  const body = xml.replace(/<\?[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  const stack = [];
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g;
  for (let m = re.exec(body); m; m = re.exec(body)) {
    if (!m[2]) return `caractère non échappé « ${m[0]} » vers ${m.index}`;
    if (m[4]) continue;
    if (!m[1]) stack.push(m[2]);
    else if (stack.pop() !== m[2]) return `balise </${m[2]}> mal appariée vers ${m.index}`;
  }
  return stack.length ? `balise <${stack.pop()}> non fermée` : null;
}

function findSoffice() {
  const names = process.platform === "win32" ? ["soffice.exe"] : ["soffice"];
  const dirs = (process.env.PATH ?? "").split(path.delimiter);
  const usual = ["/usr/bin/soffice", "/Applications/LibreOffice.app/Contents/MacOS/soffice", "C:/Program Files/LibreOffice/program/soffice.exe"];
  return [...dirs.flatMap((d) => names.map((n) => path.join(d, n))), ...usual].find((p) => fs.existsSync(p)) ?? null;
}

let failed = false;
const step = (ok, label, detail = "") => {
  console.log(`${ok ? "✔" : "✖"} ${label}${detail ? " — " + detail : ""}`);
  if (!ok) failed = true;
};

const bundle = path.join(out, "smoke.cjs");
await esbuild.build({
  stdin: { contents: ENTRY, resolveDir: root, loader: "ts" },
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: bundle,
  alias: { obsidian: path.join(root, "test/obsidian-stub.ts") },
  logLevel: "error",
});
const { run } = await import(bundle);
const template = templatePath();
console.log(`Modèle : ${template ?? "modèle intégré (Sans modèle)"}`);
const r = await run(template, out);
step(r.blocks > 0, "acte → représentation intermédiaire", `${r.blocks} blocs`);
step(true, "modèle rempli", r.warnings.length ? `styles de repli : ${r.warnings.join(", ")}` : "tous les styles trouvés");
const bad = Object.entries(r.parts).map(([n, x]) => [n, xmlProblem(x)]).filter(([, e]) => e);
step(!bad.length, "parties XML du .docx bien formées", bad.length ? bad.map(([n, e]) => `${n} : ${e}`).join(" ; ") : `${Object.keys(r.parts).length} parties`);

const soffice = findSoffice();
if (!soffice) {
  console.log("– LibreOffice introuvable : conversion PDF non essayée");
} else {
  const profile = "file:///" + path.join(out, "lo-profile").replace(/\\/g, "/").replace(/^\/+/, "");
  const c = spawnSync(soffice, [`-env:UserInstallation=${profile}`, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", out, path.join(out, "acte.docx")], { encoding: "utf8", timeout: 120000 });
  const pdf = path.join(out, "acte.pdf");
  const ok = c.status === 0 && fs.existsSync(pdf) && fs.readFileSync(pdf).subarray(0, 5).toString() === "%PDF-";
  const pages = ok ? (fs.readFileSync(pdf, "latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length : 0;
  step(ok && pages > 0, "conversion PDF par LibreOffice", ok ? `${pages} page(s)` : (c.stderr || c.error?.message || "pas de PDF").trim());
}
console.log(`Fichiers produits : ${out}  (acte.docx, acte.html${soffice ? ", acte.pdf" : ""})`);
process.exit(failed ? 1 : 0);

#!/usr/bin/env node
/**
 * Essai réel des API PISTE du serveur MCP (src/mcp/) : jeton OAuth, Judilibre, et Légifrance sur demande.
 * Hors Obsidian : identifiants lus dans data.json (réglages « API PISTE ») ou PISTE_CLIENT_ID / PISTE_CLIENT_SECRET.
 *
 *   node scripts/smoke-piste.mjs                 Judilibre : recherche, décision, taxonomie (affiche le texte mis en forme)
 *   node scripts/smoke-piste.mjs --legifrance    + Légifrance : recherche, article (quota limité : à utiliser avec parcimonie)
 *   node scripts/smoke-piste.mjs --record        + enregistre les réponses brutes dans test/fixtures/piste/ (jeux de
 *                                                 test de test/mcp.test.ts ; textes longs raccourcis à 3000 caractères)
 *
 * Seules des requêtes juridiques génériques sont envoyées (aucune donnée du coffre). Code de sortie 1 si un appel échoue.
 */
import esbuild from "esbuild";
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const fixtures = path.join(root, "test", "fixtures", "piste");

// modules du serveur MCP, empaquetés pour Node (TypeScript → CommonJS)
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "smoke-piste-")), "mcp.cjs");
await esbuild.build({
  stdin: {
    contents: 'export * from "./src/mcp/piste"; export * as lf from "./src/mcp/legifrance"; export * as jl from "./src/mcp/judilibre";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  outfile: out,
  logLevel: "error",
});
const { PisteClient, lf, jl } = createRequire(import.meta.url)(out);

function credentials() {
  let s = {};
  try {
    const d = JSON.parse(fs.readFileSync(path.join(root, "data.json"), "utf8"));
    s = d.settings ?? d;
  } catch {
    /* data.json absent : variables d'environnement seulement */
  }
  return {
    clientId: (process.env.PISTE_CLIENT_ID ?? s.pisteClientId ?? "").trim(),
    clientSecret: (process.env.PISTE_CLIENT_SECRET ?? s.pisteClientSecret ?? "").trim(),
  };
}

/** Textes longs raccourcis (jeux de test lisibles, dépôt léger). */
function trimmed(v) {
  if (typeof v === "string") return v.length > 3000 ? `${v.slice(0, 3000)}…` : v;
  if (Array.isArray(v)) return v.map(trimmed);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trimmed(x)]));
  return v;
}

const client = new PisteClient(credentials);
let failed = 0;

/** Un appel : réponse brute (enregistrée si --record) puis texte mis en forme. */
async function step(name, api, method, apiPath, opts, format) {
  process.stdout.write(`\n===== ${name}\n`);
  try {
    const raw = await client.call(api, method, apiPath, opts);
    if (args.has("--record")) {
      fs.mkdirSync(fixtures, { recursive: true });
      fs.writeFileSync(path.join(fixtures, `${name}.json`), `${JSON.stringify(trimmed(raw), null, 1)}\n`);
    }
    const text = format(raw);
    console.log(text.length > 1500 ? `${text.slice(0, 1500)}\n[… ${text.length} caractères]` : text);
    return raw;
  } catch (e) {
    failed++;
    console.log(`ÉCHEC : ${e.message}`);
    return null;
  }
}

const search = await step("judilibre-search", "Judilibre", "GET", `${jl.JUDILIBRE_PATH}/search`, { query: jl.searchQuery({ recherche: "faute inexcusable", chambre: ["civ2"], publication: ["b"], taille: 2 }) }, jl.formatSearch);
// décision FIXE (Cass. 2e civ., 23 janv. 2020, n° 18-19.080 : visa avec liens HTML) : jeux de test stables, quels
// que soient les résultats de la recherche ci-dessus
const id = "5fca5db8be79ae407b0af0ae";
await step("judilibre-decision", "Judilibre", "GET", `${jl.JUDILIBRE_PATH}/decision`, { query: { id, resolve_references: true } }, jl.formatDecision);
// références non résolues (codes) : format des fiches de jurisprudence (src/jurisprudence/fiche.ts)
await step("judilibre-decision-codes", "Judilibre", "GET", `${jl.JUDILIBRE_PATH}/decision`, { query: { id, resolve_references: false } }, jl.formatDecision);
await step("judilibre-citant-article", "Judilibre", "GET", `${jl.JUDILIBRE_PATH}/search`, { query: jl.searchQuery({ recherche: jl.articlePhrase("L452-1", "Code de la sécurité sociale"), zone: ["visa"], operateur: "exact", tri: "date", publication: ["b"], taille: 2 }) }, jl.formatSearch);
await step("judilibre-taxonomy-chamber", "Judilibre", "GET", `${jl.JUDILIBRE_PATH}/taxonomy`, { query: { id: "chamber" } }, (r) => jl.formatTaxonomy("chamber", r));

if (args.has("--legifrance")) {
  const { body, warnings } = lf.searchBody({ recherche: "1240", fond: "CODE_ETAT", code: "Code civil", champ: "NUM_ARTICLE", taille: 2 });
  await step("legifrance-search", "Légifrance", "POST", `${lf.LEGIFRANCE_PATH}/search`, { json: body }, (r) => lf.formatSearch(r, warnings));
  const route = lf.consultRoute("LEGIARTI000032041571", new Date().toISOString().slice(0, 10));
  await step("legifrance-article", "Légifrance", "POST", `${lf.LEGIFRANCE_PATH}${route.path}`, { json: route.body }, lf.formatConsult);
}

fs.rmSync(path.dirname(out), { recursive: true, force: true });
console.log(failed ? `\n${failed} appel(s) en échec.` : "\nTous les appels ont réussi.");
process.exit(failed ? 1 : 0);

/**
 * Scripts du relais BODACC du bac à sable (src/relais/), embarqués dans main.js comme texte : `import x from
 * "relais:claude"` (hook de Claude Code, CommonJS, lancé par l'exécutable d'Obsidian en mode Node) et
 * `import x from "relais:opencode"` (plugin d'OpenCode, module ES). Construits à la demande par esbuild, sans fichier
 * intermédiaire ; le plugin les écrit dans le coffre (src/vault-init/relais-bodacc.ts).
 */
import esbuild from "esbuild";
import builtins from "builtin-modules";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const external = [...builtins, ...builtins.map((m) => `node:${m}`)];

const SOURCES = {
  claude: { entry: "src/relais/claude-main.ts", format: "cjs", banner: "" },
  // module ES : require() de core.ts (crypto) fourni par createRequire
  opencode: { entry: "src/relais/opencode-plugin.ts", format: "esm", banner: 'import { createRequire as __cr } from "module"; const require = __cr(import.meta.url);' },
};

/** Texte d'un script du relais (construit). */
export async function relaisSource(name) {
  const s = SOURCES[name];
  const r = await esbuild.build({
    entryPoints: [path.join(root, s.entry)],
    bundle: true,
    platform: "node",
    format: s.format,
    target: "node18",
    external,
    write: false,
    banner: { js: `// alex-app.fr : relais BODACC du bac à sable (généré, ne pas modifier)\n${s.banner}` },
    logLevel: "error",
  });
  return r.outputFiles[0].text;
}

export const relais = {
  name: "relais",
  setup(build) {
    build.onResolve({ filter: /^relais:(claude|opencode)$/ }, (a) => ({ path: a.path.slice("relais:".length), namespace: "relais" }));
    build.onLoad({ filter: /.*/, namespace: "relais" }, async (a) => ({ contents: await relaisSource(a.path), loader: "text" }));
  },
};

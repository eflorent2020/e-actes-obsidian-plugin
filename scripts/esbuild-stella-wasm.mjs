/**
 * Plugin esbuild : moteur d'anonymisation @stll/anonymize-wasm INTÉGRÉ à main.js (ni téléchargement ni fichier à
 * côté : la boutique d'Obsidian n'installe que main.js, manifest.json, styles.css, et un plugin ne doit pas installer
 * ses dépendances). Le paquet charge son moteur par une URL relative à son propre fichier (`import.meta.url`), qui
 * n'existe pas dans main.js : on remplace UNIQUEMENT ce chargement par le module « glue » importé statiquement et le
 * .wasm intégré (loader « binary »), instancié de façon ASYNCHRONE (Chromium interdit la compilation synchrone d'un
 * WebAssembly de plus de 4 Ko dans la fenêtre). Version figée (package.json) : si le code d'origine change, le build
 * échoue ici plutôt que de produire un moteur cassé.
 */
import fs from "fs";

const ORIGINAL = `const loadWasmBinding = async () => {
	const loaded = await import(
		/* @vite-ignore */
		assetUrl(GLUE_MODULE).href
);
	if (!isRawWasmModule(loaded)) throw new Error("wasm module does not expose the expected binding surface");
	const moduleInput = isNodeRuntime() ? await readFileUrlBytes(assetUrl(WASM_MODULE).href) : assetUrl(WASM_MODULE);
	await loaded.default({ module_or_path: moduleInput });
	return createWasmBinding(loaded);`;

const EMBEDDED = `const loadWasmBinding = async () => {
	const loaded = __eActesGlue;
	if (!isRawWasmModule(loaded)) throw new Error("wasm module does not expose the expected binding surface");
	await loaded.default({ module_or_path: __eActesWasmBytes });
	return createWasmBinding(loaded);`;

/** Base des fichiers à côté du paquet (paquets prêts à l'emploi .stlanonpkg) : adresse fixe inexistante, la recherche
 * échoue proprement (PreparedPackageUnavailableError) et le moteur se construit depuis les dictionnaires intégrés. */
const ORIGINAL_BASE = "const assetBaseUrl = () => assetDirOverrideUrl() ?? new URL(`./${NATIVE_ASSET_DIR}/`, import.meta.url);";
const EMBEDDED_BASE = 'const assetBaseUrl = () => new URL("file:///e-actes-moteur-integre/native/");';

/** Lecture d'un fichier voisin (paquet prêt à l'emploi) : import() dynamique de « node:fs/promises », impossible dans
 * la fenêtre d'Obsidian. En mode intégré il n'y a jamais de fichier voisin : réponse « absent » (ENOENT) immédiate, la
 * bibliothèque construit alors le moteur depuis les dictionnaires intégrés. */
const ORIGINAL_READ = `const readFileUrlBytes = async (fileUrl) => {
\tconst module = await import(
\t\t/* @vite-ignore */
\t\tNODE_FS_MODULE
);`;
const EMBEDDED_READ = `const readFileUrlBytes = async (fileUrl) => {
\tthrow Object.assign(new Error(\`moteur intégré : pas de fichier \${fileUrl}\`), { code: "ENOENT" });
\tconst module = await import(
\t\t/* @vite-ignore */
\t\tNODE_FS_MODULE
);`;

const IMPORTS = `import * as __eActesGlue from "./native/index.js";\nimport __eActesWasmBytes from "./native/index_bg.wasm";\n`;

/** Source de dist/wasm.mjs adaptée au moteur intégré ; erreur si un des passages remplacés a changé. (testée) */
export function patchStellaWasm(src) {
  for (const part of [ORIGINAL, ORIGINAL_BASE, ORIGINAL_READ])
    if (!src.includes(part)) throw new Error("@stll/anonymize-wasm : code inattendu (version changée ?) — adapter scripts/esbuild-stella-wasm.mjs");
  return IMPORTS + src.replace(ORIGINAL, EMBEDDED).replace(ORIGINAL_BASE, EMBEDDED_BASE).replace(ORIGINAL_READ, EMBEDDED_READ);
}

export const stellaWasm = {
  name: "e-actes-stella-wasm",
  setup(build) {
    build.onLoad({ filter: /@stll[\\/]anonymize-wasm[\\/]dist[\\/]wasm\.mjs$/ }, async (args) => ({
      contents: patchStellaWasm(await fs.promises.readFile(args.path, "utf8")),
      loader: "js",
    }));
  },
};

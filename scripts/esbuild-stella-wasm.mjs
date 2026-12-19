/**
 * Plugin esbuild : moteur d'anonymisation @stll/anonymize-wasm INTÉGRÉ à main.js (ni téléchargement ni fichier à
 * côté : la boutique d'Obsidian n'installe que main.js, manifest.json, styles.css, et un plugin ne doit pas installer
 * ses dépendances). Le paquet charge son moteur par une URL relative à son propre fichier (`import.meta.url`), qui
 * n'existe pas dans main.js : on remplace UNIQUEMENT ce chargement par le module « glue » importé statiquement et le
 * .wasm intégré (loader « binary »), instancié de façon ASYNCHRONE (Chromium interdit la compilation synchrone d'un
 * WebAssembly de plus de 4 Ko dans la fenêtre). Version figée (package.json) : si le code d'origine change, le build
 * échoue ici plutôt que de produire un moteur cassé.
 *
 * Temps de démarrage : Obsidian lit et compile TOUT main.js à chaque lancement, même ce qui ne s'exécute qu'au premier
 * usage. Le .wasm (8 Mo, 10,7 Mo en base64) et les dictionnaires de noms et de villes (330 modules, 11 Mo de tableaux
 * JavaScript, coûteux à analyser) sont donc intégrés COMPRESSÉS (brotli, en base64 : une seule chaîne par module,
 * rapide à analyser) et décompressés au premier usage par le zlib d'Electron (plugin desktop seulement) :
 * main.js passe de 28 à ~12 Mo. Un dictionnaire qui n'est pas un simple tableau JSON reste tel quel.
 */
import fs from "fs";
import zlib from "zlib";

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
	await loaded.default({ module_or_path: __eActesWasmBytes() });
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

/** Module partagé de décompression (espace de noms virtuel), appelé au premier usage seulement. */
const UNPACK_NS = "e-actes-unpack";
const UNPACK_MODULE = `const zlib = require("zlib");
const { Buffer } = require("buffer");
const unpack = (b64) => zlib.brotliDecompressSync(Buffer.from(b64, "base64"));
export const unpackBytes = (b64) => new Uint8Array(unpack(b64));
export const unpackJson = (b64) => JSON.parse(unpack(b64).toString("utf8"));
`;

const pack = (bytes) =>
  zlib.brotliCompressSync(bytes, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } }).toString("base64");

/** Module du .wasm : fonction qui rend les octets décompressés (appelée au chargement du moteur). (testée) */
export function packedWasmModule(bytes) {
  return `import { unpackBytes } from "${UNPACK_NS}";\nconst packed = ${JSON.stringify(pack(bytes))};\nexport default () => unpackBytes(packed);\n`;
}

const DICTIONARY = /^\/\/#region dictionaries\/[^\n]*\.json\nvar (\w+) = ([\s\S]*?);\n\/\/#endregion\nexport \{ \1 as default \};\n/;

/**
 * Valeur d'un module de dictionnaire (`var x_default = [ … ]; export { x_default as default };`), ou undefined s'il
 * n'a pas cette forme exacte ou n'est pas du JSON. (testée)
 */
export function dictionaryValue(src) {
  const m = DICTIONARY.exec(src);
  if (!m) return undefined;
  try {
    return JSON.parse(m[2]);
  } catch {
    return undefined;
  }
}

/** Module de dictionnaire compressé (même valeur exportée, décompressée à l'import), ou null : laissé tel quel. (testée) */
export function packedDictionaryModule(src) {
  const value = dictionaryValue(src);
  if (value === undefined) return null;
  return `import { unpackJson } from "${UNPACK_NS}";\nexport default unpackJson(${JSON.stringify(pack(Buffer.from(JSON.stringify(value), "utf8")))});\n`;
}

/** Résultat d'onLoad gardé par fichier et date de modification (reconstructions du mode « watch »). */
const cache = new Map();
async function cached(file, make) {
  const { mtimeMs } = await fs.promises.stat(file);
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === mtimeMs) return hit.result;
  const result = await make();
  cache.set(file, { mtimeMs, result });
  return result;
}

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
    build.onResolve({ filter: new RegExp(`^${UNPACK_NS}$`) }, (args) => ({ path: args.path, namespace: UNPACK_NS }));
    build.onLoad({ filter: /.*/, namespace: UNPACK_NS }, () => ({ contents: UNPACK_MODULE, loader: "js" }));
    build.onLoad({ filter: /@stll[\\/]anonymize-wasm[\\/]dist[\\/]native[\\/]index_bg\.wasm$/ }, (args) =>
      cached(args.path, async () => ({ contents: packedWasmModule(await fs.promises.readFile(args.path)), loader: "js" }))
    );
    build.onLoad({ filter: /@stll[\\/]anonymize-data[\\/]dist[\\/].*\.mjs$/ }, (args) =>
      cached(args.path, async () => {
        const contents = packedDictionaryModule(await fs.promises.readFile(args.path, "utf8"));
        return contents === null ? undefined : { contents, loader: "js" };
      })
    );
  },
};

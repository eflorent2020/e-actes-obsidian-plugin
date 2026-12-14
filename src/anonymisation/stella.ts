import type { CallerDetection } from "./core";

/**
 * Chargement de la bibliothèque d'anonymisation @stll/anonymize (stella, https://github.com/stella/anonymize).
 *
 * Elle n'est PAS empaquetée dans main.js : elle lit ses dictionnaires et son moteur natif (Rust, N-API) à côté de
 * ses propres fichiers. Elle est chargée à l'exécution depuis `node_modules/` du dossier du plugin (`npm install`),
 * par le `require` de Node d'Obsidian (application de bureau seulement ; Node 22+ charge ce module ESM).
 * Seules les méthodes utilisées sont décrites ici.
 */

export interface StellaReplacement {
  start: number;
  end: number;
  replacement: string;
}

/** Opérateur par étiquette (`person`, `date`…) : `replace` (défaut) ou `keep`. */
export interface StellaOperators {
  operators: Record<string, "replace" | "keep">;
}

export interface StellaSession {
  restoreText(text: string): string;
  toEncryptedArchive(key: Uint8Array): Uint8Array;
  toPlaintextJson(): string;
  planTextBatchWithCallerDetections(o: { inputs: { fullText: string; detections: CallerDetection[] }[]; operators?: StellaOperators }): {
    blocks: readonly { replacements: readonly StellaReplacement[]; entityCount: number; callerEntityCount: number }[];
    commit(): void;
  };
}

export interface StellaPipeline {
  redactText(text: string): { resolvedEntities: { start: number; end: number; label: string; text: string }[] };
  createRedactionSession(id: string): StellaSession;
  restoreEncryptedRedactionSession(o: { archive: Uint8Array; key: Uint8Array; expectedSessionId: string }): StellaSession;
}

interface StellaModule {
  createPipeline(o: { language: string }): Promise<StellaPipeline>;
  deanonymise(text: string, map: Map<string, string>): string;
  ENTITY_LABELS: readonly string[];
}

export const STELLA_PACKAGE = "@stll/anonymize";

let mod: StellaModule | null = null;
const pipelines = new Map<string, Promise<StellaPipeline>>();
let version = "";

/** Dossier de la bibliothèque, ou erreur explicite si elle n'est pas installée. */
function packageDir(pluginDirAbs: string): string {
  const path = require("path") as typeof import("path");
  const fs = require("fs") as typeof import("fs");
  const dir = path.join(pluginDirAbs, "node_modules", ...STELLA_PACKAGE.split("/"));
  if (!fs.existsSync(path.join(dir, "package.json")))
    throw new Error(`Bibliothèque ${STELLA_PACKAGE} absente : lancer « npm install » dans le dossier du plugin (${pluginDirAbs}).`);
  return dir;
}

function load(pluginDirAbs: string): StellaModule {
  if (mod) return mod;
  const path = require("path") as typeof import("path");
  const fs = require("fs") as typeof import("fs");
  const dir = packageDir(pluginDirAbs);
  version = String((JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as { version?: string }).version ?? "");
  // require de Node (pas celui des modules d'Obsidian) : chemin absolu d'un module ESM
  const nodeRequire = ((globalThis as unknown as { require?: NodeRequire }).require ?? require) as NodeRequire;
  mod = nodeRequire(path.join(dir, "dist", "index.mjs")) as StellaModule;
  return mod;
}

/** Moteur d'anonymisation pour une langue (chargé une fois, ~1 s). */
export function stellaPipeline(pluginDirAbs: string, language: string): Promise<StellaPipeline> {
  let p = pipelines.get(language);
  if (!p) {
    p = Promise.resolve().then(() => load(pluginDirAbs).createPipeline({ language }));
    p.catch(() => pipelines.delete(language));
    pipelines.set(language, p);
  }
  return p;
}

/**
 * Seules les personnes sont anonymisées : toutes les autres étiquettes de stella (organisation, date, adresse,
 * courriel, téléphone, IBAN…) sont conservées telles quelles (`keep`). Liste lue dans la bibliothèque (après chargement).
 */
export function personsOnly(): StellaOperators {
  const labels = (mod as StellaModule).ENTITY_LABELS ?? [];
  return { operators: Object.fromEntries(labels.filter((l) => l !== "person").map((l) => [l, "keep" as const])) };
}

/** « @stll/anonymize 4.0.0 » (après chargement). */
export function stellaLabel(): string {
  return `${STELLA_PACKAGE} ${version}`.trim();
}

/**
 * Restaure le texte d'une copie anonymisée. `restoreText` de la session refuse un texte contenant un jeton inconnu
 * (écrit à la main ou par un assistant) : on passe alors par `deanonymise` de stella avec le dictionnaire de la
 * session, qui laisse les jetons inconnus tels quels.
 */
export function restoreWithSession(session: StellaSession, text: string): string {
  try {
    return session.restoreText(text);
  } catch {
    const map = new Map<string, string>();
    for (const m of (JSON.parse(session.toPlaintextJson()) as { mappings?: { placeholder: string; original: string }[] }).mappings ?? [])
      map.set(m.placeholder, m.original);
    return (mod as StellaModule).deanonymise(text, map);
  }
}

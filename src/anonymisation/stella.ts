import { type CallerDetection, REPLACED_LABELS } from "./core";

import appPackage from "../../package.json";

/**
 * Moteur d'anonymisation : @stll/anonymize-wasm (stella, https://github.com/stella/anonymize), variante WebAssembly,
 * INTÉGRÉE à main.js avec ses dictionnaires (scripts/esbuild-stella-wasm.mjs) : un seul moteur pour Windows, macOS
 * et Linux, rien à installer ni à télécharger (règles de la boutique d'Obsidian). Mêmes détections et mêmes archives
 * chiffrées que l'ancien moteur natif (@stll/anonymize, N-API) : les copies anonymisées existantes restent
 * dé-anonymisables. Chargé au premier usage seulement (require paresseux : le WebAssembly n'est pas décodé au
 * démarrage d'Obsidian). Seules les méthodes utilisées sont décrites ici.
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

export const STELLA_PACKAGE = "@stll/anonymize-wasm";

let mod: StellaModule | null = null;
const pipelines = new Map<string, Promise<StellaPipeline>>();
const version = String((appPackage as { dependencies?: Record<string, string> }).dependencies?.[STELLA_PACKAGE] ?? "");

async function load(): Promise<StellaModule> {
  // import() dans la fonction : module (et décodage du WebAssembly) initialisé au premier usage seulement ; le paquet
  // est un module ES sans entrée « require »
  mod ??= (await import("@stll/anonymize-wasm")) as unknown as StellaModule;
  return mod;
}

/** Moteur d'anonymisation pour une langue (chargé une fois, ~1 s). */
export function stellaPipeline(language: string): Promise<StellaPipeline> {
  let p = pipelines.get(language);
  if (!p) {
    p = load().then((m) => m.createPipeline({ language }));
    p.catch(() => pipelines.delete(language));
    pipelines.set(language, p);
  }
  return p;
}

/** Moteur déjà chargé (ou en cours) pour cette langue : un préchargement est inutile. */
export function stellaRequested(language: string): boolean {
  return pipelines.has(language);
}

/**
 * Sont anonymisés les personnes, les adresses de courriel et les numéros de téléphone (REPLACED_LABELS) : toutes les
 * autres étiquettes de stella (organisation, date, adresse postale, IBAN…) sont conservées telles quelles (`keep`).
 * Liste lue dans la bibliothèque (après chargement).
 */
export function anonymisedLabels(): StellaOperators {
  const labels = (mod as StellaModule).ENTITY_LABELS ?? [];
  const replaced = new Set<string>(REPLACED_LABELS);
  return { operators: Object.fromEntries(labels.filter((l) => !replaced.has(l)).map((l) => [l, "keep" as const])) };
}

/** « @stll/anonymize-wasm 4.0.0 » : moteur noté dans le dictionnaire de chaque copie. */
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

import { DEFAULT_SETTINGS, type LcmSettings } from "./settings";

/**
 * Réglages du cabinet partagés entre les postes par la sauvegarde chiffrée. `.obsidian/` n'est pas sauvegardé (propre
 * au poste, BACKUP-SPEC.md §8) : la sauvegarde y ajoute une ENTRÉE VIRTUELLE (SHARED_SETTINGS_PATH, aucun fichier dans
 * le coffre), dont le contenu est une copie filtrée de data.json (src/backup/controller.ts) :
 * - à l'envoi : sharedSettingsJson, seulement les réglages de SHARED_KEYS (liste fermée) ; jamais la section `state`
 *   (identité du poste, clés de la sauvegarde) ni les réglages propres au poste (messagerie Outlook / IMAP choisie,
 *   chemins locaux, affichage) ; mots de passe compris (chiffrés de bout en bout comme le reste) ;
 * - à la réception : mergeSharedSettings, réglage par réglage dans data.json ; le reste du poste n'est pas touché ;
 *   à la jonction d'une sauvegarde, la version reçue l'emporte.
 * Fonctions pures, testées.
 */

/** Chemin de l'entrée virtuelle dans la sauvegarde (dossier caché : jamais un fichier du coffre). */
export const SHARED_SETTINGS_PATH = ".alex/reglages.json";

/** Réglages du cabinet partagés entre les postes (liste fermée : un nouveau réglage reste propre au poste). */
export const SHARED_KEYS = [
  "avocatParDefaut",
  "rappelsFatale",
  "rappelsImportante",
  "rappelsInterne",
  "rappelsAudience",
  "alsaceMoselle",
  "modesHonoraires",
  "mentionTvaZero",
  "dernierNumeroExterne",
  "imapHost",
  "imapPort",
  "imapSecurity",
  "smtpHost",
  "smtpPort",
  "smtpSecurity",
  "mailUser",
  "mailPassword",
  "mailFrom",
  "mailMaxMb",
  "mailWaitMinutes",
  "importDoneSubfolder",
  "sentFolder",
  "toSendFolder",
  "anonymisationPassword",
  "ocrAuto",
  "ocrLanguage",
  "claudianSandboxOnly",
  "claudianCaseNotes",
  "assistantMcp",
  "relaisBodacc",
  "demandesAssistant",
  "assistantAgent",
  "assistantByo",
  "skillsRemoved",
  "modelesRemoved",
  "plaudMcp",
] as const satisfies readonly (keyof LcmSettings)[];

/** Contenu du fichier partagé (clés dans l'ordre de SHARED_KEYS, stable). (fonction pure, testée) */
export function sharedSettingsJson(s: LcmSettings): string {
  const settings = Object.fromEntries(SHARED_KEYS.map((k) => [k, s[k]]));
  return JSON.stringify({ version: 1, settings }, null, 2) + "\n";
}

/** Tableaux de textes (les autres tableaux sont des nombres : rappels). */
const STRING_ARRAYS = new Set<string>(["skillsRemoved", "modelesRemoved"]);

/** Même type que la valeur par défaut (tableau de nombres pour les rappels, de textes pour STRING_ARRAYS). */
function sameType(key: (typeof SHARED_KEYS)[number], v: unknown): boolean {
  const d = DEFAULT_SETTINGS[key];
  if (Array.isArray(d)) return Array.isArray(v) && v.every((x) => typeof x === (STRING_ARRAYS.has(key) ? "string" : "number"));
  return typeof v === typeof d;
}

/**
 * Reprend dans `s` les réglages partagés du fichier reçu (clés connues, bon type) ; renvoie les clés changées.
 * Fichier illisible ou inconnu : rien n'est changé. (fonction pure, testée)
 */
export function mergeSharedSettings(s: LcmSettings, text: string): string[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const incoming = (raw as { settings?: unknown })?.settings;
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return [];
  const changed: string[] = [];
  const target = s as unknown as Record<string, unknown>;
  for (const k of SHARED_KEYS) {
    const v = (incoming as Record<string, unknown>)[k];
    if (v === undefined || !sameType(k, v)) continue;
    if (JSON.stringify(target[k]) === JSON.stringify(v)) continue;
    target[k] = Array.isArray(v) ? [...v] : v;
    changed.push(k);
  }
  return changed;
}

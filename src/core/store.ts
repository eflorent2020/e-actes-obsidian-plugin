import { Notice, Plugin, normalizePath } from "obsidian";
import { DEFAULT_SETTINGS, LcmSettings, knownSettings, persistedSettings } from "../settings";
import type { Journal } from "./journal";

/**
 * État mémorisé par le plugin lui-même (pas des réglages : jamais affiché dans l'onglet des réglages).
 */
export interface PluginState {
  /** Dernier résultat signalé du diagnostic de l'interface (version d'Obsidian + éléments absents ; ui/diagnostic.ts). */
  diagnosticSignature: string;
  /** Dernier modèle Word utilisé à l'export (proposé en premier ; src/export/). */
  lastExportTemplate: string;
  /** Dernier modèle Word utilisé pour une facture (src/facturation-emission.ts). */
  lastInvoiceTemplate: string;
  /** Réglages d'Obsidian déjà appliqués une fois au démarrage (vault-init VAULT_CONFIG) : pas réimposés ensuite. */
  vaultConfigApplied: string[];
  /** Configuration des dossiers de la messagerie déjà vérifiée avec succès (src/mail-folders.ts) : pas revérifiée au démarrage. */
  mailFoldersSignature: string;
  /**
   * Identifiant d'appareil du compte e-actes.app pour ce coffre (aléatoire, créé à la première connexion) : nomme la
   * clé DPoP (IndexedDB) et le jeton de rafraîchissement (secrets d'Obsidian) de ce coffre (src/auth/storage.ts).
   */
  authDeviceId: string;
  /** Règles deny posées par le plugin dans .claude/settings.json (restriction au bac à sable), pour les retirer. */
  claudeRules: string[];
}

export const DEFAULT_STATE: PluginState = { diagnosticSignature: "", lastExportTemplate: "", lastInvoiceTemplate: "", vaultConfigApplied: [], mailFoldersSignature: "", authDeviceId: "", claudeRules: [] };

/** Contenu de data.json. */
interface PluginData {
  /** Sans les emplacements du coffre (src/arborescence.ts). */
  settings: Partial<LcmSettings>;
  /** Rappels déjà affichés : clé → date d'affichage (AAAA-MM-JJ). */
  notified: Record<string, string>;
  state: PluginState;
}

/**
 * État à partir de data.json : section `state`, sinon les mêmes clés rangées dans `settings` par une version
 * antérieure (avant la séparation réglages / état) ; clés inconnues ignorées. (fonction pure, testée)
 */
export function loadState(rawState: unknown, rawSettings: unknown): PluginState {
  const st = (rawState && typeof rawState === "object" ? rawState : {}) as Record<string, unknown>;
  const old = (rawSettings && typeof rawSettings === "object" ? rawSettings : {}) as Record<string, unknown>;
  const pick = (k: keyof PluginState) => (k in st ? st[k] : old[k]);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const list = pick("vaultConfigApplied");
  return {
    diagnosticSignature: str(pick("diagnosticSignature")),
    lastExportTemplate: str(pick("lastExportTemplate")),
    lastInvoiceTemplate: str(st.lastInvoiceTemplate),
    vaultConfigApplied: Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [],
    mailFoldersSignature: str(st.mailFoldersSignature),
    authDeviceId: /^[0-9a-f]{32}$/.test(str(st.authDeviceId)) ? str(st.authDeviceId) : "",
    claudeRules: Array.isArray(st.claudeRules) ? st.claudeRules.filter((x): x is string => typeof x === "string") : [],
  };
}

/**
 * Clés retirées de data.json (réglages et état) : identifiants PISTE (secret enregistré en clair), ancien serveur
 * MCP local du plugin, clé d'API de l'OCR (remplacée par le compte e-actes.app), sauvegarde git (retirée).
 */
export const OBSOLETE_KEYS = [
  "pisteClientId",
  "pisteClientSecret",
  "mcpEnabled",
  "mcpPort",
  "mcpToken",
  "ocrApiKey",
  // sauvegarde git du coffre (retirée) : backupToken était un secret enregistré en clair
  "backupEnabled",
  "backupRemote",
  "backupUser",
  "backupToken",
  "backupBranch",
  "backupAuthorName",
  "backupAuthorEmail",
];

/** data.json contient-il encore des clés retirées (section `settings` ou `state`) ? (fonction pure, testée) */
export function hasObsoleteKeys(rawSettings: unknown, rawState: unknown): boolean {
  const keys = [rawSettings, rawState].flatMap((o) => (o && typeof o === "object" ? Object.keys(o) : []));
  return keys.some((k) => OBSOLETE_KEYS.includes(k));
}

/** Anciens noms par défaut du calendrier Outlook (plugin renommé « Gestion de dossiers » → « Fallkasten » → « e-actes.app »). */
const OLD_CALENDAR_NAMES = ["Gestion de dossiers", "Fallkasten"];

/** Mises à jour des réglages enregistrés par une version antérieure (modifie `s` sur place). (fonction pure, testée) */
export function migrateSettings(s: LcmSettings): void {
  if (OLD_CALENDAR_NAMES.includes(s.outlookCalendarName)) s.outlookCalendarName = DEFAULT_SETTINGS.outlookCalendarName;
}

/**
 * Données enregistrées du plugin (data.json) : réglages, rappels déjà affichés, état mémorisé.
 * `settings` et `state` sont des objets uniques, partagés par tout le plugin (modifiés sur place puis enregistrés
 * par `save()`).
 */
export class Store {
  settings: LcmSettings = { ...DEFAULT_SETTINGS };
  notified: Record<string, string> = {};
  state: PluginState = { ...DEFAULT_STATE, vaultConfigApplied: [] };

  constructor(private plugin: Plugin, private journal: Journal) {}

  async load(): Promise<void> {
    const raw = ((await this.plugin.loadData()) ?? {}) as Partial<PluginData>;
    this.settings = knownSettings({ ...DEFAULT_SETTINGS, ...(raw.settings ?? {}) });
    this.notified = raw.notified ?? {};
    this.state = loadState(raw.state, raw.settings);
    migrateSettings(this.settings);
    // clés retirées : réécriture immédiate de data.json (seules les clés connues sont enregistrées)
    if (hasObsoleteKeys(raw.settings, raw.state)) {
      await this.save();
      await this.journal.log("info", "store", "data.json : identifiants PISTE, réglages de l'ancien serveur MCP, clé d'API de l'OCR et réglages de la sauvegarde git retirés");
    }
  }

  /** Enregistre réglages (clés connues, sans les emplacements du coffre), rappels déjà affichés et état. */
  async save(): Promise<void> {
    const data = { settings: persistedSettings(this.settings), notified: this.notified, state: this.state };
    await this.plugin.saveData(data);
  }

}

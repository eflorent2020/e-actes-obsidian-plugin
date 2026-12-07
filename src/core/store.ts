import { Notice, Plugin, normalizePath } from "obsidian";
import { DEFAULT_SETTINGS, LcmSettings, healPaths, knownSettings, retargetPaths } from "../settings";
import type { Journal } from "./journal";

/**
 * État mémorisé par le plugin lui-même (pas des réglages : jamais affiché dans l'onglet des réglages).
 */
export interface PluginState {
  /** Dernier résultat signalé du diagnostic de l'interface (version d'Obsidian + éléments absents ; ui/diagnostic.ts). */
  diagnosticSignature: string;
  /** Dernier modèle Word utilisé à l'export (proposé en premier ; src/export/). */
  lastExportTemplate: string;
  /** Réglages d'Obsidian déjà appliqués une fois au démarrage (vault-init VAULT_CONFIG) : pas réimposés ensuite. */
  vaultConfigApplied: string[];
}

export const DEFAULT_STATE: PluginState = { diagnosticSignature: "", lastExportTemplate: "", vaultConfigApplied: [] };

/** Contenu de data.json. */
interface PluginData {
  settings: LcmSettings;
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
    vaultConfigApplied: Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [],
  };
}

/** Ancien nom par défaut du calendrier Outlook (plugin renommé « Gestion de dossiers » → « Fallkasten »). */
const OLD_CALENDAR_NAME = "Gestion de dossiers";

/** Mises à jour des réglages enregistrés par une version antérieure (modifie `s` sur place). (fonction pure, testée) */
export function migrateSettings(s: LcmSettings): void {
  if (s.outlookCalendarName === OLD_CALENDAR_NAME) s.outlookCalendarName = DEFAULT_SETTINGS.outlookCalendarName;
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
  }

  /** Enregistre réglages (seulement les clés connues), rappels déjà affichés et état. */
  async save(): Promise<void> {
    const data: PluginData = { settings: knownSettings(this.settings as unknown as Record<string, unknown>), notified: this.notified, state: this.state };
    await this.plugin.saveData(data);
  }

  /** Répare les réglages de chemin qui ne mènent plus nulle part (dossier renommé, anciens réglages réécrits). */
  async healPaths(): Promise<void> {
    const vault = this.plugin.app.vault;
    const changes = healPaths(this.settings, (p) => vault.getAbstractFileByPath(normalizePath(p)) !== null);
    if (!changes.length) return;
    await this.save();
    await this.journal.log("warn", "réglages", `chemins réparés : ${changes.join(" ; ")}`);
    new Notice(`Fallkasten : réglages réparés (dossier ou fichier introuvable) :\n${changes.join("\n")}`, 12000);
  }

  /** Un dossier / fichier cité par un réglage est renommé dans Obsidian : le réglage suit. Renvoie true si modifié. */
  retarget(oldPath: string, newPath: string): boolean {
    const keys = retargetPaths(this.settings, oldPath, newPath);
    if (!keys.length) return false;
    void this.save();
    new Notice(`Fallkasten : réglage(s) mis à jour après renommage (${keys.join(", ")}) : ${oldPath} → ${newPath}`, 8000);
    return true;
  }
}

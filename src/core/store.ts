import { Notice, Plugin, normalizePath } from "obsidian";
import { DEFAULT_SETTINGS, LcmSettings, healPaths, knownSettings, retargetPaths } from "../settings";
import type { Journal } from "./journal";

/** Contenu de data.json. */
interface PluginData {
  settings: LcmSettings;
  /** Rappels déjà affichés : clé → date d'affichage (AAAA-MM-JJ). */
  notified: Record<string, string>;
}

/** Ancien nom par défaut du calendrier Outlook (plugin renommé « Gestion de dossiers » → « Fallkasten »). */
const OLD_CALENDAR_NAME = "Gestion de dossiers";

/** Mises à jour des réglages enregistrés par une version antérieure (modifie `s` sur place). (fonction pure, testée) */
export function migrateSettings(s: LcmSettings): void {
  if (s.outlookCalendarName === OLD_CALENDAR_NAME) s.outlookCalendarName = DEFAULT_SETTINGS.outlookCalendarName;
}

/**
 * Données enregistrées du plugin (data.json) : réglages et rappels déjà affichés.
 * `settings` est un objet unique, partagé par tout le plugin (modifié sur place puis enregistré par `save()`).
 */
export class Store {
  settings: LcmSettings = { ...DEFAULT_SETTINGS };
  notified: Record<string, string> = {};

  constructor(private plugin: Plugin, private journal: Journal) {}

  async load(): Promise<void> {
    const raw = ((await this.plugin.loadData()) ?? {}) as Partial<PluginData>;
    this.settings = knownSettings({ ...DEFAULT_SETTINGS, ...(raw.settings ?? {}) });
    this.notified = raw.notified ?? {};
    migrateSettings(this.settings);
  }

  /** Enregistre réglages + rappels déjà affichés (seulement les clés connues). */
  async save(): Promise<void> {
    await this.plugin.saveData({ settings: knownSettings(this.settings as unknown as Record<string, unknown>), notified: this.notified } as PluginData);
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

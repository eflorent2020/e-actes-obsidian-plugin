import { Notice, normalizePath } from "obsidian";
import { AgendaItem, ensureFolder } from "../agenda";
import { buildIcs } from "../ics";
import { CALENDAR_DEFAULTS } from "../calendar-events";
import type AlexPlugin from "../main";
import { DEFAULT_SETTINGS } from "../settings";
import { OLD_ICS_PATH } from "../core/store";

/** Chemin absolu (hors du coffre) : « C:\… », « /… » ou « \\serveur\… ». (fonction pure, testée) */
export const isAbsolutePath = (p: string): boolean => /^([A-Za-z]:[\\/]|\/|\\\\)/.test(p);

/** Export de l'agenda en .ics (réglage `icsPath`), réécrit seulement si le contenu a changé (hors horodatage). */
export class IcsExport {
  private last = "";

  constructor(private plugin: AlexPlugin) {}

  async run(items: AgendaItem[], manual: boolean): Promise<void> {
    const s = this.plugin.settings;
    const content = buildIcs(items, {
      ...CALENDAR_DEFAULTS,
      vaultName: this.plugin.app.vault.getName(),
    });
    const comparable = content.replace(/^DTSTAMP:.*$/gm, "");
    if (!manual && comparable === this.last) return;
    const target = s.icsPath.trim();
    if (!target) return;
    try {
      if (isAbsolutePath(target)) {
        // chemin absolu hors du coffre (ordinateur seulement)
        const fs = require("fs") as typeof import("fs");
        const path = require("path") as typeof import("path");
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        await fs.promises.writeFile(target, content, "utf8");
      } else {
        const p = normalizePath(target);
        if (p.includes("/")) await ensureFolder(this.plugin.app, p.slice(0, p.lastIndexOf("/")));
        const vault = this.plugin.app.vault;
        if (p.split("/").some((part) => part.startsWith("."))) {
          // fichier caché (« .agenda.ics », défaut) : hors de l'index d'Obsidian, écrit par l'adaptateur
          await vault.adapter.write(p, content);
          await this.retireOldDefault(p);
        } else {
          const f = vault.getFileByPath(p);
          if (f) await vault.modify(f, content); // fichier .ics, jamais ouvert dans l'éditeur
          else await vault.create(p, content);
        }
      }
      this.last = comparable;
      if (manual) new Notice(`Agenda exporté : ${target}`);
    } catch (e) {
      await this.plugin.log("error", "export ics", target, e);
      new Notice(`Export .ics impossible : ${(e as Error).message}`);
    }
  }

  /**
   * L'ancien agenda visible (« agenda.ics » à la racine, défaut des versions précédentes) part dans la corbeille
   * d'Obsidian une fois le fichier caché écrit : un seul agenda, hors de l'explorateur. Seulement s'il a bien été produit
   * par le plugin (en-tête de calendrier).
   */
  private async retireOldDefault(written: string): Promise<void> {
    if (written !== normalizePath(DEFAULT_SETTINGS.icsPath)) return;
    const old = this.plugin.app.vault.getFileByPath(OLD_ICS_PATH);
    if (!old || !(await this.plugin.app.vault.read(old)).startsWith("BEGIN:VCALENDAR")) return;
    await this.plugin.app.fileManager.trashFile(old);
    await this.plugin.log("info", "export ics", `${OLD_ICS_PATH} remplacé par ${written} (caché), ancien fichier à la corbeille`);
  }
}

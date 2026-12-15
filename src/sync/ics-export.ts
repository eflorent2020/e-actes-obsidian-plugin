import { Notice, normalizePath } from "obsidian";
import { AgendaItem, ensureFolder } from "../agenda";
import { buildIcs } from "../ics";
import type EActesPlugin from "../main";

/** Chemin absolu (hors du coffre) : « C:\… », « /… » ou « \\serveur\… ». (fonction pure, testée) */
export const isAbsolutePath = (p: string): boolean => /^([A-Za-z]:[\\/]|\/|\\\\)/.test(p);

/** Export de l'agenda en .ics (réglage `icsPath`), réécrit seulement si le contenu a changé (hors horodatage). */
export class IcsExport {
  private last = "";

  constructor(private plugin: EActesPlugin) {}

  async run(items: AgendaItem[], manual: boolean): Promise<void> {
    const s = this.plugin.settings;
    const content = buildIcs(items, {
      anonymize: s.icsAnonymize,
      hearingDurationMinutes: s.hearingDurationMinutes,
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
        const f = vault.getFileByPath(p);
        if (f) await vault.modify(f, content); // fichier .ics, jamais ouvert dans l'éditeur
        else await vault.create(p, content);
      }
      this.last = comparable;
      if (manual) new Notice(`Agenda exporté : ${target}`);
    } catch (e) {
      await this.plugin.log("error", "export ics", target, e);
      new Notice(`Export .ics impossible : ${(e as Error).message}`);
    }
  }
}

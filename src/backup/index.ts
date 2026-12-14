import { Notice, Platform } from "obsidian";
import type EActesPlugin from "../main";
import { vaultBasePath } from "../core/paths";
import { todayISO } from "../dates";
import { NodeFs, SaveProgress, ensureRepo, save } from "./git";

/**
 * Sauvegarde git du coffre (réglages « Sauvegarde ») : git init au premier démarrage, puis à chaque OUVERTURE et à
 * chaque FERMETURE d'Obsidian un commit de tous les changements, poussé vers le dépôt distant s'il est configuré.
 * Rien à installer (isomorphic-git, src/backup/git.ts). Application de bureau seulement.
 *
 * La fermeture n'attend pas : Obsidian peut se fermer avant la fin du commit ou du push ; rien n'est perdu, la
 * sauvegarde suivante (ouverture) reprend ce qui manque. Une seule sauvegarde à la fois.
 */
export class Backup {
  private running: Promise<void> | null = null;
  private notice: Notice | null = null;

  constructor(private plugin: EActesPlugin) {}

  register(): void {
    if (!Platform.isDesktopApp) return;
    this.plugin.app.workspace.onLayoutReady(() => void this.run("Ouverture"));
    this.plugin.register(() => void this.run("Fermeture"));
  }

  /** Lance une sauvegarde (sauf si une est en cours) ; `manual` : notices de fin même sans changement. */
  run(reason: string, manual = false): Promise<void> {
    if (this.running) {
      if (manual) new Notice("Sauvegarde déjà en cours.");
      return this.running;
    }
    this.running = this.doRun(reason, manual).finally(() => (this.running = null));
    return this.running;
  }

  private progress(p: SaveProgress): void {
    if (p.total < 200 && p.batches === 1) return; // petite sauvegarde : silencieuse
    const text = `Sauvegarde git : ${p.phase === "push" ? "envoi" : p.phase} — lot ${p.batch}/${p.batches}, ${p.done}/${p.total} fichier(s)`;
    if (!this.notice) this.notice = new Notice(text, 0);
    else this.notice.setMessage(text);
  }

  private async doRun(reason: string, manual: boolean): Promise<void> {
    const p = this.plugin;
    const s = p.settings;
    if (!s.backupEnabled) return;
    const dir = vaultBasePath(p.app);
    if (!dir) return;
    const fs = require("fs") as NodeFs;
    const http = require("isomorphic-git/http/node");
    try {
      if (await ensureRepo(fs, dir, s.backupBranch || "main")) await p.log("info", "sauvegarde", "dépôt git créé dans le coffre (git init) et .gitignore");
      const now = new Date();
      const stamp = `${todayISO()} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const remote = s.backupRemote.trim() ? { url: s.backupRemote.trim(), username: s.backupUser.trim(), token: s.backupToken } : null;
      const r = await save(fs, http, dir, {
        branch: s.backupBranch || "main",
        author: { name: s.backupAuthorName || "e-actes.app", email: s.backupAuthorEmail || "sauvegarde@e-actes.app" },
        message: `${reason} ${stamp}`,
        remote,
        onProgress: (prog) => this.progress(prog),
      });
      this.notice?.hide();
      this.notice = null;
      if (r.commits) await p.log("info", "sauvegarde", `${reason} : ${r.changes} fichier(s), ${r.commits} commit(s)${r.pushed ? ", poussé(s)" : remote ? "" : " (pas de dépôt distant)"}`);
      if (manual) new Notice(r.commits ? `Sauvegarde faite : ${r.changes} fichier(s)${r.pushed ? ", envoyée au dépôt distant" : ""}.` : r.pushed ? "Rien de nouveau ; dépôt distant à jour." : "Rien de nouveau à sauvegarder.");
    } catch (e) {
      this.notice?.hide();
      this.notice = null;
      await p.log("error", "sauvegarde", `${reason} : ${(e as Error).message}`, e);
      new Notice(`Sauvegarde git : ${(e as Error).message}`, manual ? 0 : 15000);
    }
  }
}

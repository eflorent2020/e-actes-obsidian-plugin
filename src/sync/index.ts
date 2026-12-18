import { syncOutgoing } from "../outgoing";
import { Debouncer, Notice, debounce } from "obsidian";
import { AgendaItem, caseAgendaDates, caseOfPath, collectItems, inFolder, isActive, listCases } from "../agenda";
import { normalizeDate, todayISO } from "../dates";
import { Anomaly, checkLinks, removeBanners, renderBanners } from "../checks";
import { syncPieceFiles } from "../pieces";
import { syncPieceActes } from "../bordereau";
import { syncFacturation } from "../facturation";
import { invoiceAnomalies } from "../facturation-emission";
import { paymentAnomalies, syncPayments } from "../facturation-reglements";
import { syncOutlookCalendar } from "../outlook-calendar";
import type EActesPlugin from "../main";
import { mailBackendOf } from "../settings";
import { dueReminders, showReminders } from "./reminders";
import { StatusBar } from "./status-bar";
import { IcsExport } from "./ics-export";
import { systemPathMoved } from "../arborescence";

/**
 * Synchronisation : le coffre est la source de vérité, le plugin en recalcule les dérivés.
 *
 * Déclenchée par les événements du coffre (notes des dossiers, de l'agenda cabinet, de l'annuaire), avec un délai
 * de 1,5 s, et par un intervalle (`checkIntervalMinutes`). Une passe :
 *   1. lit l'agenda (`collectItems`) et contrôle les propriétés (`checkLinks`) ;
 *   2. écrit les propriétés calculées : debut_alerte / prochain_rappel (notes d'agenda), prochaine_audience /
 *      prochaine_echeance / echeance_en_retard (_Dossier.md) ; retire les anciennes propriétés des pièces ;
 *      totaux des factures en brouillon et temps non facturé (src/facturation.ts) ;
 *   3. affiche les rappels dus, met à jour la barre d'état et les bandeaux ;
 *   4. exporte agenda.ics et synchronise le calendrier Outlook.
 * En pause : rien, sauf l'indicateur de la barre d'état.
 */
export class SyncEngine {
  /** Agenda lu à la dernière synchronisation. */
  items: AgendaItem[] = [];
  /** Propriétés incohérentes trouvées à la dernière synchronisation (bandeaux, commande « Corriger »). */
  anomalies: Anomaly[] = [];
  private status!: StatusBar;
  private readonly ics: IcsExport;
  private running = false;
  private again = false;
  private intervalId: number | null = null;
  private readonly debounced: Debouncer<[], void>;

  constructor(private plugin: EActesPlugin) {
    this.ics = new IcsExport(plugin);
    this.debounced = debounce(() => void this.run(), 1500, true);
  }

  /** Barre d'état et événements du coffre (à appeler dans onload). */
  register(): void {
    const p = this.plugin;
    this.status = new StatusBar(p);
    const relevant = (path: string) =>
      caseOfPath(path, p.settings) !== null || [p.settings.officeFolder, p.settings.peopleFolder, p.settings.courtsFolder].some((f) => inFolder(path, f));
    p.registerEvent(p.app.metadataCache.on("changed", (f) => relevant(f.path) && this.schedule()));
    p.registerEvent(p.app.vault.on("delete", (f) => relevant(f.path) && this.schedule()));
    // fichier déposé dans un dossier d'affaire (pièce, correspondance…) : nouvelle passe (contrôles)
    p.app.workspace.onLayoutReady(() => p.registerEvent(p.app.vault.on("create", (f) => relevant(f.path) && this.schedule())));
    p.registerEvent(
      p.app.vault.on("rename", (f, old) => {
        // emplacements du coffre fixes (src/arborescence.ts) : un dossier système renommé n'est pas suivi
        const moved = systemPathMoved(old);
        if (moved) {
          new Notice(`⚠ e-actes.app : « ${old} » a été renommé ou déplacé en « ${f.path} ». Le plugin attend « ${moved} » (emplacement fixe) : remets-le en place.`, 0);
          void p.log("warn", "arborescence", `${old} → ${f.path} (attendu : ${moved})`);
        }
        if (relevant(f.path) || relevant(old)) this.schedule();
      })
    );
    // bandeau de correction affiché dans la note ouverte
    p.registerEvent(p.app.workspace.on("file-open", () => !p.ui.paused && renderBanners(p)));
    p.registerEvent(p.app.workspace.on("layout-change", () => !p.ui.paused && renderBanners(p)));
    p.register(() => removeBanners(p)); // les bandeaux sont du DOM simple
  }

  schedule(): void {
    this.debounced();
  }

  /** (Re)lance l'intervalle de vérification (réglage `checkIntervalMinutes`, 5 min au minimum). */
  resetInterval(): void {
    if (this.intervalId !== null) window.clearInterval(this.intervalId);
    this.intervalId = window.setInterval(() => void this.run(), Math.max(5, this.plugin.settings.checkIntervalMinutes) * 60000);
    this.plugin.registerInterval(this.intervalId);
  }

  async run(manual = false): Promise<void> {
    if (this.running) {
      this.again = true;
      return;
    }
    const p = this.plugin;
    if (p.ui.paused) {
      this.updateStatus();
      return;
    }
    this.running = true;
    try {
      this.items = collectItems(p.app, p.settings);
      this.anomalies = [...checkLinks(p.app, p.settings), ...(await syncOutgoing(p)), ...(await invoiceAnomalies(p)), ...paymentAnomalies(p)].sort((a, b) => a.file.path.localeCompare(b.file.path));
      await this.writeAgendaDerived();
      await this.writeCaseDates();
      await syncPieceFiles(p);
      await syncPieceActes(p);
      await syncFacturation(p);
      await syncPayments(p);
      await this.reminders(manual);
      this.updateStatus();
      renderBanners(p);
      if (p.settings.icsEnabled) await this.ics.run(this.items, false);
      // agenda → calendrier Outlook (messagerie Outlook local, Outlook ouvert, agenda changé ; sans bloquer)
      if (p.settings.outlookCalendarSync && mailBackendOf(p.settings) === "outlook") void syncOutlookCalendar(p, false);
    } catch (e) {
      await p.log("error", "synchronisation agenda", "erreur", e);
    } finally {
      this.running = false;
      if (this.again) {
        this.again = false;
        this.schedule();
      }
    }
  }

  exportIcs(manual: boolean): Promise<void> {
    return this.ics.run(this.items, manual);
  }

  updateStatus(): void {
    this.status?.update(this.items);
  }

  /** Pause : retire bandeaux et anomalies ; reprise : nouvelle synchronisation. */
  onPauseChanged(): void {
    if (this.plugin.ui.paused) {
      this.anomalies = [];
      removeBanners(this.plugin);
      this.updateStatus();
    } else {
      this.schedule();
    }
  }

  /** debut_alerte / prochain_rappel des notes d'agenda actives (réécrits seulement s'ils changent). */
  private async writeAgendaDerived(): Promise<void> {
    const { app } = this.plugin;
    for (const it of this.items) {
      if (!it.date || !isActive(it)) continue;
      const fm = app.metadataCache.getFileCache(it.file)?.frontmatter ?? {};
      if (normalizeDate(fm.debut_alerte) === it.debutAlerte && normalizeDate(fm.prochain_rappel) === it.prochainRappel) continue;
      await app.fileManager.processFrontMatter(it.file, (f: Record<string, unknown>) => {
        f.debut_alerte = it.debutAlerte;
        f.prochain_rappel = it.prochainRappel;
      });
    }
  }

  /** Prochaine audience / échéance et retard recopiés dans chaque _Dossier.md (vidés s'il n'y a plus d'agenda daté). */
  private async writeCaseDates(): Promise<void> {
    const { app, settings } = this.plugin;
    const today = todayISO();
    for (const c of listCases(app, settings)) {
      if (!c.caseNote) continue;
      const want = caseAgendaDates(this.items, c.folder, today);
      const fm = app.metadataCache.getFileCache(c.caseNote)?.frontmatter ?? {};
      const keys = Object.keys(want) as (keyof typeof want)[];
      if (keys.every((k) => normalizeDate(fm[k]) === want[k] && k in fm)) continue;
      await app.fileManager.processFrontMatter(c.caseNote, (f: Record<string, unknown>) => Object.assign(f, want));
    }
  }

  private async reminders(manual: boolean): Promise<void> {
    const store = this.plugin.store;
    const r = dueReminders(this.items, store.notified, todayISO(), manual);
    showReminders(this.plugin, r.messages, manual);
    store.notified = r.notified;
    if (r.changed) await store.save();
  }
}

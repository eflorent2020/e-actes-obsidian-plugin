import { syncOutgoing } from "../outgoing";
import { compareText } from "../locale";
import { Debouncer, Notice, debounce } from "obsidian";
import { AgendaItem, caseAgendaDates, caseOfPath, collectItems, inFolder, isActive, listCases } from "../agenda";
import { normalizeDate, todayISO } from "../dates";
import { Anomaly, CheckCache, removeBanners, renderBanners } from "../checks";
import { syncPieceFiles } from "../pieces";
import { syncPieceActes } from "../bordereau";
import { syncFacturation } from "../facturation";
import { invoiceAnomalies } from "../facturation-emission";
import { paymentAnomalies, syncPayments } from "../facturation-reglements";
import { syncOutlookCalendar } from "../outlook-calendar";
import type AlexPlugin from "../main";
import { mailBackendOf } from "../settings";
import { dueReminders, showReminders } from "./reminders";
import { StatusBar } from "./status-bar";
import { IcsExport } from "./ics-export";
import { systemPathMoved } from "../arborescence";
import { count, record, timed } from "../core/perf";

/**
 * Synchronisation : le coffre est la source de vérité, le plugin en recalcule les dérivés.
 *
 * Déclenchée par les événements du coffre (notes des dossiers, de l'agenda cabinet, de l'annuaire), avec un délai
 * de 1,5 s, et par un intervalle (`checkIntervalMinutes`). Une passe :
 *   1. lit l'agenda (`collectItems`) et contrôle les propriétés (`CheckCache` : seulement les affaires modifiées
 *      depuis la passe précédente ; tout le coffre au démarrage, à l'intervalle, en manuel ou si une note hors
 *      affaire a changé) ;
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
  /** Jour (AAAA-MM-JJ) des derniers contrôles de tout le coffre : l'intervalle ne les refait qu'une fois par jour. */
  private checkedDay = "";
  private again = false;
  private intervalId: number | null = null;
  private readonly debounced: Debouncer<[], void>;
  /** Contrôles des propriétés gardés en mémoire par affaire. */
  private readonly checks = new CheckCache();
  /** Affaires à recontrôler à la prochaine passe. */
  private readonly dirty = new DirtyCases();

  constructor(private plugin: AlexPlugin) {
    this.ics = new IcsExport(plugin);
    this.debounced = debounce(() => void this.run(), 1500, true);
  }

  /** Barre d'état et événements du coffre (à appeler dans onload). */
  register(): void {
    const p = this.plugin;
    this.status = new StatusBar(p);
    // un fichier reçu de la sauvegarde ne relance pas la synchronisation de l'agenda (elle le relira à son passage)
    const relevant = (path: string) =>
      !p.backup.received(path) &&
      (caseOfPath(path, p.settings) !== null || [p.settings.officeFolder, p.settings.peopleFolder, p.settings.courtsFolder].some((f) => inFolder(path, f)));
    // notes changées, par lot (src/core/change-batch.ts) : rien pendant l'indexation, puis une passe complète
    p.changes.on((b) => {
      if (b.initial) return this.schedule("fin d'indexation");
      const paths = b.files.map((f) => f.path).filter(relevant);
      if (paths.length) this.schedule("changed", paths);
    });
    p.registerEvent(p.app.vault.on("delete", (f) => relevant(f.path) && this.schedule("delete", [f.path])));
    // fichier déposé dans un dossier d'affaire (pièce, correspondance…) : nouvelle passe (contrôles)
    p.app.workspace.onLayoutReady(() => p.registerEvent(p.app.vault.on("create", (f) => relevant(f.path) && this.schedule("create", [f.path]))));
    p.registerEvent(
      p.app.vault.on("rename", (f, old) => {
        // emplacements du coffre fixes (src/arborescence.ts) : un dossier système renommé n'est pas suivi
        const moved = systemPathMoved(old);
        if (moved) {
          new Notice(`⚠ alex-app.fr : « ${old} » a été renommé ou déplacé en « ${f.path} ». Le plugin attend « ${moved} » (emplacement fixe) : remets-le en place.`, 0);
          void p.log("warn", "arborescence", `${old} → ${f.path} (attendu : ${moved})`);
        }
        if (relevant(f.path) || relevant(old)) this.schedule("rename", [old, f.path]);
      })
    );
    // bandeau de correction affiché dans la note ouverte
    p.registerEvent(p.app.workspace.on("file-open", () => !p.ui.paused && timed("bandeaux · file-open", () => renderBanners(p))));
    p.registerEvent(p.app.workspace.on("layout-change", () => !p.ui.paused && timed("bandeaux · layout-change", () => renderBanners(p))));
    p.register(() => removeBanners(p)); // les bandeaux sont du DOM simple
  }

  /**
   * Demande une passe (groupée, 1,5 s). `paths` : fichiers changés (leurs affaires seront recontrôlées) ; sans
   * `paths`, ou un fichier hors affaire : contrôle de tout le coffre. `trigger` : compté dans les mesures de performance.
   */
  schedule(trigger = "autre", paths?: string[]): void {
    count(`sync · demande (${trigger})`);
    this.dirty.mark(paths?.map((path) => caseOfPath(path, this.plugin.settings)) ?? null);
    this.debounced();
  }

  /** (Re)lance l'intervalle de vérification (réglage `checkIntervalMinutes`, 5 min au minimum). */
  resetInterval(): void {
    if (this.intervalId !== null) window.clearInterval(this.intervalId);
    this.intervalId = window.setInterval(() => void this.run(false, "intervalle"), Math.max(5, this.plugin.settings.checkIntervalMinutes) * 60000);
    this.plugin.registerInterval(this.intervalId);
  }

  async run(manual = false, trigger = manual ? "manuelle" : "événement"): Promise<void> {
    if (this.running) {
      count("sync · passe repoussée (une autre tourne)");
      this.again = true;
      return;
    }
    const p = this.plugin;
    if (p.ui.paused) {
      this.updateStatus();
      return;
    }
    // pendant l'indexation, les propriétés ne sont pas encore lues : une passe écrirait des notes « vides » ; les
    // affaires restent notées, la fin d'indexation relance une passe complète
    if (!manual && p.changes.indexing) {
      count("sync · passe repoussée (indexation)");
      return;
    }
    this.running = true;
    const dirty = this.dirty.take(false);
    // dates (échéances, retards, rappels) : tout le coffre à l'intervalle (changement de jour) et en manuel
    const cases = manual || trigger === "intervalle" ? null : dirty;
    // contrôles : ne dépendent pas de la date ; à l'intervalle, tout le coffre une fois par jour seulement
    const checkCases = checksScope(manual, trigger, dirty, this.checkedDay, todayISO());
    const t0 = performance.now();
    try {
      const steps: [string, number][] = [];
      const step = async <T>(name: string, fn: () => T | Promise<T>): Promise<T> => {
        // la main rendue au navigateur entre deux étapes : une passe n'est plus un seul bloc (gel ressenti)
        await new Promise<void>((r) => window.setTimeout(r, 0));
        const s0 = performance.now();
        const r = await timed(`sync · ${name}`, fn);
        steps.push([name, performance.now() - s0]);
        return r;
      };
      this.items = await step("collectItems (agenda)", () => collectItems(p.app, p.settings));
      const links = await step(checkCases ? "contrôles (affaires modifiées)" : "contrôles (tout le coffre)", () => this.checks.run(p.app, p.settings, checkCases));
      if (!checkCases) this.checkedDay = todayISO();
      const outgoing = await step("syncOutgoing", () => syncOutgoing(p));
      const invoices = await step("invoiceAnomalies", () => invoiceAnomalies(p));
      const payments = await step("paymentAnomalies", () => paymentAnomalies(p));
      this.anomalies = await step("tri des anomalies", () => [...links, ...outgoing, ...invoices, ...payments].sort((a, b) => compareText(a.file.path, b.file.path)));
      await step("writeAgendaDerived", () => this.writeAgendaDerived());
      await step("writeCaseDates", () => this.writeCaseDates(cases));
      await step("syncPieceFiles", () => syncPieceFiles(p));
      await step("syncPieceActes", () => syncPieceActes(p));
      await step("syncFacturation", () => syncFacturation(p));
      await step("syncPayments", () => syncPayments(p));
      await step("rappels", () => this.reminders(manual));
      this.updateStatus();
      await step("bandeaux", () => renderBanners(p));
      if (p.settings.icsEnabled) await step("export ics", () => this.ics.run(this.items, false));
      // agenda → calendrier Outlook (messagerie Outlook local, Outlook ouvert, agenda changé ; sans bloquer)
      if (p.settings.outlookCalendarSync && mailBackendOf(p.settings) === "outlook") void syncOutlookCalendar(p, false);
      const total = performance.now() - t0;
      perfRecordPass(`${cases ? `${cases.size} affaire(s)` : "tout le coffre"}, ${trigger}`, total, steps, this.anomalies.length);
    } catch (e) {
      this.dirty.mark(null); // passe interrompue : contrôles à refaire en entier
      this.checkedDay = "";
      this.checks.invalidate();
      await p.log("error", "synchronisation agenda", "erreur", e);
    } finally {
      this.running = false;
      if (this.again) {
        this.again = false;
        this.debounced(); // affaires notées pendant la passe : déjà dans `dirty`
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
      this.schedule("reprise"); // changements pendant la pause non suivis : tout le coffre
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

  /**
   * Prochaine audience / échéance et retard recopiés dans chaque _Dossier.md (vidés s'il n'y a plus d'agenda daté).
   * `cases` : affaires modifiées depuis la passe précédente (null : toutes, au démarrage, à l'intervalle — le
   * changement de jour — ou en manuel). Une note pas encore lue par Obsidian (indexation) n'est jamais écrite.
   */
  private async writeCaseDates(cases: Set<string> | null): Promise<void> {
    const { app, settings } = this.plugin;
    const today = todayISO();
    for (const c of listCases(app, settings)) {
      if (!c.caseNote || (cases && !cases.has(c.folder))) continue;
      const want = caseAgendaDates(this.items, c.folder, today);
      const cache = app.metadataCache.getFileCache(c.caseNote);
      if (!cache) continue;
      const fm = cache.frontmatter ?? {};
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

/**
 * Affaires modifiées depuis la dernière passe. `mark` reçoit les affaires des fichiers changés (null pour un fichier
 * hors affaire) ou null (demande sans fichier : tout le coffre). (logique pure, testée)
 */
export class DirtyCases {
  private cases = new Set<string>();
  private all = true; // première passe : tout le coffre

  mark(cases: (string | null)[] | null): void {
    if (cases === null || cases.includes(null)) this.all = true;
    else for (const c of cases) this.cases.add(c as string);
  }

  /** Affaires à recontrôler (null : tout le coffre), puis remise à zéro. `forceAll` : intervalle, commande manuelle. */
  take(forceAll: boolean): Set<string> | null {
    const out = this.all || forceAll ? null : this.cases;
    this.all = false;
    this.cases = new Set();
    return out;
  }
}

/**
 * Affaires à recontrôler : toutes (null) en manuel, quand toutes sont à refaire, et à l'intervalle une fois par jour ;
 * sinon les affaires modifiées. (fonction pure, testée)
 */
export function checksScope(manual: boolean, trigger: string, dirty: Set<string> | null, checkedDay: string, today: string): Set<string> | null {
  if (manual || dirty === null) return null;
  return trigger === "intervalle" && checkedDay !== today ? null : dirty;
}

/** Passe de synchronisation : durée totale mémorisée ; détail dans la console si elle dépasse 100 ms. */
function perfRecordPass(trigger: string, total: number, steps: [string, number][], anomalies: number): void {
  record(`sync · passe (${trigger.startsWith("tout") ? "tout le coffre" : "affaires modifiées"})`, total);
  if (total < 100) return;
  const detail = steps.filter(([, d]) => d >= 1).sort((a, b) => b[1] - a[1]).map(([n, d]) => `${n} ${Math.round(d)}`).join(" · ");
  console.log(`[Alex perf] synchronisation (${trigger}) ${Math.round(total)} ms, ${anomalies} anomalies : ${detail}`);
}

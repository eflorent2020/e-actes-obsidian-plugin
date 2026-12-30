import { TFile } from "obsidian";
import type AlexPlugin from "../main";
import { count } from "./perf";

/**
 * Changements du coffre regroupés, pour tout ce qui recalcule à partir des propriétés (retri de l'explorateur,
 * décorations, synchronisation) : un seul écouteur, et un seul passage par rafale au lieu d'un par note.
 *
 * - **Indexation** (démarrage, nouveau poste, reconstruction du cache) : Obsidian émet « changed » pour chaque note
 *   lue ; rien n'est retenu ni transmis tant qu'elle dure (jusqu'à « resolved »), puis UN lot `initial`, sans liste
 *   (tout peut avoir changé : recalcul complet). Sur un autre poste, retris et décorations à chaque note ralentissaient
 *   fortement l'indexation.
 * - **Ensuite** : un lot après QUIET_MS sans nouvel événement (au plus MAX_WAIT_MS après le premier), avec les notes
 *   changées ; chacun ne recalcule que si une valeur qui le concerne a changé.
 */

/** Un lot de changements. `initial` : fin d'indexation (`files` vide : tout peut avoir changé) ; `structural` : renommage, suppression. */
export interface ChangeBatchEvent {
  files: TFile[];
  initial: boolean;
  structural: boolean;
}

export const QUIET_MS = 400;
export const MAX_WAIT_MS = 3000;
/** Sans « resolved » (déjà émis avant l'abonnement) : fin d'indexation supposée après ce silence. */
export const INDEX_SILENCE_MS = 3000;

/** État d'un regroupement (sans minuterie ni Obsidian). (logique pure, testée) */
export class BatchState {
  indexing = true;
  private files = new Map<string, TFile>();
  private structural = false;
  private initialPending = false;
  private first = 0;
  private last = 0;

  /** Note changée à `now` (ms). Pendant l'indexation, seule l'heure compte (le lot initial n'a pas de liste). */
  changed(file: TFile, now: number): void {
    this.last = now;
    if (this.indexing) return;
    if (!this.files.size && !this.structural) this.first = now;
    this.files.set(file.path, file);
  }

  /** Renommage, suppression (pendant l'indexation : couverts par le lot initial). */
  moved(now: number): void {
    this.last = now;
    if (this.indexing) return;
    if (!this.files.size && !this.structural) this.first = now;
    this.structural = true;
  }

  /** Fin d'indexation : un lot `initial` part au prochain flush. */
  indexed(): void {
    if (!this.indexing) return;
    this.indexing = false;
    this.initialPending = true;
    this.files.clear();
  }

  /** Un lot est-il à transmettre à `now` ? Jamais pendant l'indexation. */
  due(now: number): boolean {
    if (this.indexing) return false;
    if (this.initialPending) return true;
    if (!this.files.size && !this.structural) return false;
    return now - this.last >= QUIET_MS || now - this.first >= MAX_WAIT_MS;
  }

  /** Le lot, puis remise à zéro. */
  take(): ChangeBatchEvent {
    const out = { files: [...this.files.values()], initial: this.initialPending, structural: this.structural };
    this.files = new Map();
    this.structural = false;
    this.initialPending = false;
    return out;
  }

  /** Quelque chose attend d'être transmis. */
  get pending(): boolean {
    return this.initialPending || this.structural || this.files.size > 0;
  }

  /** Dernier événement (ms), pour supposer la fin d'indexation après un silence. */
  get lastEvent(): number {
    return this.last;
  }
}

type Listener = (batch: ChangeBatchEvent) => void;

export class ChangeBatch {
  private readonly state = new BatchState();
  private readonly listeners = new Set<Listener>();
  private timer: number | null = null;

  constructor(private plugin: AlexPlugin) {}

  /** Indexation en cours (lecture des notes par Obsidian) : passes coûteuses à éviter. */
  get indexing(): boolean {
    return this.state.indexing;
  }

  /** Propriétés d'une note (cache d'Obsidian : une lecture de table, rien à garder à part). */
  frontmatter(file: TFile): Record<string, unknown> | undefined {
    return this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
  }

  register(): void {
    const { app } = this.plugin;
    const p = this.plugin;
    p.registerEvent(
      app.metadataCache.on("changed", (file) => {
        count("lots · changed");
        this.state.changed(file, Date.now());
        this.arm();
      })
    );
    p.registerEvent(app.metadataCache.on("resolved", () => this.endIndexing("resolved")));
    const moved = () => (this.state.moved(Date.now()), this.arm());
    p.registerEvent(app.vault.on("rename", moved));
    p.registerEvent(app.vault.on("delete", moved));
    // « resolved » déjà émis avant l'abonnement : fin d'indexation supposée après un silence
    app.workspace.onLayoutReady(() => {
      const check = () => {
        if (!this.state.indexing) return;
        if (Date.now() - this.state.lastEvent >= INDEX_SILENCE_MS) this.endIndexing("silence");
        else window.setTimeout(check, INDEX_SILENCE_MS);
      };
      window.setTimeout(check, INDEX_SILENCE_MS);
    });
    p.register(() => this.timer !== null && window.clearTimeout(this.timer));
  }

  /** Abonnement : appelé à chaque lot. */
  on(listener: Listener): void {
    this.listeners.add(listener);
  }

  private endIndexing(why: string): void {
    if (!this.state.indexing) return;
    count(`lots · fin d'indexation (${why})`);
    this.state.indexed();
    this.arm();
  }

  /** Minuterie du prochain lot ; aucune pendant l'indexation (sa fin la relance). */
  private arm(): void {
    if (this.timer !== null || this.state.indexing) return;
    this.timer = window.setTimeout(() => this.tick(), QUIET_MS);
  }

  private tick(): void {
    this.timer = null;
    if (this.state.due(Date.now())) this.dispatch(this.state.take());
    else if (this.state.pending) this.arm(); // changements récents : on attend le silence
  }

  /** Le lot à chaque abonné (une erreur n'empêche pas les suivants). */
  private dispatch(batch: ChangeBatchEvent): void {
    count(batch.initial ? "lots · lot initial" : "lots · lot");
    for (const l of this.listeners) {
      try {
        l(batch);
      } catch (e) {
        void this.plugin.log("error", "lots", "abonné en erreur", e);
      }
    }
  }
}

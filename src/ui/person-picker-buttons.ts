import { MarkdownView, TFile, setIcon } from "obsidian";
import { noteTypeOf, openPropertySuggest, suggestFields } from "../person-picker";
import type { NoteType } from "../schema";
import type AlexPlugin from "../main";
import type { UiContext, UiFeature } from "./feature";

/**
 * Bouton d'autocomplétion sur chaque ligne du panneau Propriétés dont la propriété renvoie à des fiches ou à une liste
 * de valeurs (src/person-picker.ts, suggestFields : déduit du schéma), sur toute note dont le `type` est connu du
 * schéma (dossier, procédure, acte, personne, juridiction, échéance, audience, facture, règlement…).
 *
 * Repère : attribut interne `data-property-key` de `.metadata-property` (déjà utilisé et vérifié par diagnostic.ts,
 * scripts/obsidian-internals.json ; absent → pas de bouton, la commande « Choisir une valeur… » reste).
 * Obsidian redessine le panneau à chaque modification : un observateur limité au bloc Propriétés remet les boutons.
 * Retirés en pause.
 */

const BTN = "fk-person-pick";

export class PersonPickerButtons implements UiFeature {
  private observers = new Map<HTMLElement, MutationObserver>();

  constructor(private ctx: UiContext) {}

  register(): void {
    const p = this.ctx.plugin;
    const later = () => window.setTimeout(() => this.apply(), 50);
    p.registerEvent(p.app.workspace.on("file-open", later));
    p.registerEvent(p.app.workspace.on("layout-change", later));
    // un passage par lot de changements (src/core/change-batch.ts), pas un par note pendant l'indexation
    p.changes.on((b) => (b.initial || b.files.some((f) => this.kindOf(f) !== null)) && later());
  }

  apply(): void {
    const p = this.ctx.plugin;
    const seen = new Set<HTMLElement>();
    p.app.workspace.iterateAllLeaves((leaf) => {
      if (!(leaf.view instanceof MarkdownView)) return;
      const view = leaf.view;
      const file = view.file;
      const box = view.containerEl.querySelector<HTMLElement>(".metadata-container");
      const eligible = this.ctx.active && !!file && this.kindOf(file) !== null;
      if (!box || !eligible) {
        view.containerEl.querySelectorAll(`.${BTN}`).forEach((b) => b.remove());
        return;
      }
      seen.add(box);
      this.decorate(view, box);
      if (!this.observers.has(box)) {
        const obs = new MutationObserver(() => this.decorate(view, box));
        obs.observe(box, { childList: true, subtree: true });
        this.observers.set(box, obs);
      }
    });
    // blocs Propriétés qui ne sont plus affichés (onglet fermé, autre note) : observateur arrêté
    for (const [box, obs] of this.observers) {
      if (!seen.has(box)) {
        obs.disconnect();
        this.observers.delete(box);
      }
    }
  }

  /** Type de la note décorée (`type` connu du schéma, avec des champs à suggérer), sinon null. */
  private kindOf(file: TFile): NoteType | null {
    const type = noteTypeOf(this.ctx.plugin.app, file);
    return type && suggestFields(type).length ? type : null;
  }

  /** Pose les boutons manquants (idempotent : l'ajout d'un bouton ne relance rien). */
  private decorate(view: MarkdownView, box: HTMLElement): void {
    const file = view.file;
    const kind = file && this.ctx.active ? this.kindOf(file) : null;
    if (!file || !kind) return;
    const p = this.ctx.plugin;
    const buttons = suggestFields(kind).map((f) => ({ key: f.key, label: f.label, icon: f.source === "values" ? "list" : f.multiple ? "users" : "user", open: (pl: AlexPlugin, note: TFile) => openPropertySuggest(pl, note, f) }));
    for (const b of buttons) {
      const row = box.querySelector<HTMLElement>(`.metadata-property[data-property-key="${b.key}"]`);
      if (!row || row.querySelector(`.${BTN}`)) continue;
      const btn = row.createDiv({ cls: `${BTN} clickable-icon`, attr: { "aria-label": `Choisir : ${b.label}` } });
      setIcon(btn, b.icon);
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (view.file) b.open(p, view.file);
      });
    }
  }

  dispose(): void {
    for (const obs of this.observers.values()) obs.disconnect();
    this.observers.clear();
    document.querySelectorAll(`.${BTN}`).forEach((b) => b.remove());
  }
}

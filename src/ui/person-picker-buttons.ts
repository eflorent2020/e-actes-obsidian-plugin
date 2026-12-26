import { MarkdownView, TFile, setIcon } from "obsidian";
import { DOSSIER_PERSON_PICKERS, DOSSIER_VALUE_PICKERS, isActeNote, openCommissairePicker, openPersonPicker, openRolePicker, openValuePicker } from "../person-picker";
import { caseOfPath } from "../agenda";
import { annuaireCardKind } from "../annuaire";
import type AlexPlugin from "../main";
import type { UiContext, UiFeature } from "./feature";

/**
 * Bouton de choix sur les lignes des personnes (client, partie_adverse, avocat_adverse, clients_associes,
 * autres_adverses, tiers, avocat_charge : DOSSIER_PERSON_PICKERS) du panneau Propriétés d'un `_Dossier.md` : ouvre
 * la fenêtre de choix dans la rubrique de l'annuaire (src/person-picker.ts) ; même bouton pour les propriétés choisies
 * dans une liste des réglages (mode_honoraires : DOSSIER_VALUE_PICKERS). Sur une fiche personne (40 Personnes) :
 * bouton de la ligne `role`, liste des rôles du schéma (openRolePicker). Sur une note d'acte (`_Acte.md`) : bouton de
 * la ligne `commissaire_justice`, autocomplétion parmi les commissaires de justice (openCommissairePicker).
 *
 * Repère : attribut interne `data-property-key` de `.metadata-property` (déjà utilisé et vérifié par diagnostic.ts,
 * scripts/obsidian-internals.json ; absent → pas de bouton, les commandes « Dossier : choisir … » restent).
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
    p.registerEvent(p.app.metadataCache.on("changed", (f) => this.kindOf(f) !== null && later()));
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

  /** Note décorée : `_Dossier.md` d'une affaire, note d'acte, ou fiche personne de 40 Personnes ; sinon null. */
  private kindOf(file: TFile): "dossier" | "acte" | "personne" | null {
    const p = this.ctx.plugin;
    if (file.name === "_Dossier.md") return caseOfPath(file.path, p.settings) !== null ? "dossier" : null;
    if (isActeNote(p.app, file)) return "acte";
    return file.extension === "md" && annuaireCardKind(p.app, p.settings, file) === "personne" ? "personne" : null;
  }

  /** Pose les boutons manquants (idempotent : l'ajout d'un bouton ne relance rien). */
  private decorate(view: MarkdownView, box: HTMLElement): void {
    const file = view.file;
    const kind = file && this.ctx.active ? this.kindOf(file) : null;
    if (!file || !kind) return;
    const p = this.ctx.plugin;
    const buttons: { key: string; label: string; icon: string; open: (p: AlexPlugin, f: TFile, key: string) => void }[] =
      kind === "personne"
        ? [{ key: "role", label: "Rôle", icon: "list", open: (pl, f) => openRolePicker(pl, f) }]
        : kind === "acte"
          ? [{ key: "commissaire_justice", label: "Commissaire de justice", icon: "user", open: (pl, f) => openCommissairePicker(pl, f) }]
          : [
            ...DOSSIER_PERSON_PICKERS.map((pk) => ({ key: pk.key, label: pk.label, icon: pk.multiple ? "users" : "user", open: openPersonPicker })),
            ...DOSSIER_VALUE_PICKERS.map((vp) => ({ key: vp.key, label: vp.label, icon: "list", open: openValuePicker })),
          ];
    for (const b of buttons) {
      const row = box.querySelector<HTMLElement>(`.metadata-property[data-property-key="${b.key}"]`);
      if (!row || row.querySelector(`.${BTN}`)) continue;
      const btn = row.createDiv({ cls: `${BTN} clickable-icon`, attr: { "aria-label": `Choisir : ${b.label}` } });
      setIcon(btn, b.icon);
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (view.file) b.open(p, view.file, b.key);
      });
    }
  }

  dispose(): void {
    for (const obs of this.observers.values()) obs.disconnect();
    this.observers.clear();
    document.querySelectorAll(`.${BTN}`).forEach((b) => b.remove());
  }
}

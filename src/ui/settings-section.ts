import { Setting } from "obsidian";
import type { UiControl } from "./index";

/** Section « Interface » des réglages du plugin (appelée par settings.ts via UiControl.settingsSection). */
export function renderUiSettings(ui: UiControl, el: HTMLElement, save: () => Promise<void>): void {
  const s = ui.plugin.settings;
  /** Interrupteur qui enregistre puis réapplique l'interface. */
  const toggle = (name: string, desc: string, get: () => boolean, set: (v: boolean) => void, after: () => void | Promise<void> = () => ui.applyAll()) =>
    new Setting(el)
      .setName(name)
      .setDesc(desc)
      .addToggle((t) =>
        t.setValue(get()).onChange(async (v) => {
          set(v);
          await save();
          await after();
        })
      );

  new Setting(el).setName("Interface").setHeading();
  toggle(
    "Plugin en pause",
    "Suspend la section du clic droit, les bandeaux, la synchronisation, les rappels et l'export .ics. Aussi par la commande « Mettre en pause / reprendre le plugin » (Ctrl+P, raccourci possible).",
    () => s.paused,
    (v) => (s.paused = v),
    () => ui.onPauseChanged()
  );
  toggle(
    "Masquer les boutons de l'explorateur",
    "Retire « Nouvelle note », « Nouveau dossier » et « Modifier l'ordre de tri » au-dessus du panneau de gauche (Ctrl+N et les commandes restent disponibles). Masquage par CSS : après une mise à jour d'Obsidian, un bouton peut réapparaître.",
    () => s.hideNavButtons,
    (v) => (s.hideNavButtons = v)
  );
  toggle(
    "Icônes à la place des numéros",
    "Dans l'explorateur, « 00 A classer » s'affiche avec une icône au lieu du numéro (affichage seulement : le nom réel et l'ordre de tri ne changent pas).",
    () => s.folderIcons,
    (v) => (s.folderIcons = v)
  );
  toggle(
    "Dossiers en ordre alphabétique inversé",
    "Dans l'explorateur, le contenu de « 10 Dossiers » est trié de Z à A (le dossier le plus récent en haut) ; le reste de l'explorateur garde l'ordre choisi dans Obsidian. Utilise une API interne : après une mise à jour d'Obsidian, l'ordre normal peut revenir (rien ne plante).",
    () => s.casesReverseSort,
    (v) => (s.casesReverseSort = v)
  );
  toggle(
    "Propriétés repliées",
    "Le bloc « Propriétés » en haut des notes est replié dans toutes les notes. Aussi par la commande « Replier / déplier les propriétés » (raccourci à attribuer dans Paramètres → Raccourcis clavier, par exemple Alt+P). Un clic sur le titre « Propriétés » déplie une note sans changer ce réglage.",
    () => s.propertiesCollapsed,
    (v) => (s.propertiesCollapsed = v),
    () => ui.propertiesFold.apply(true)
  );
  new Setting(el)
    .setName("Fichiers masqués dans l'explorateur")
    .setDesc("Un chemin par ligne depuis la racine du coffre (fichier ou dossier). Masquage visuel seulement : le fichier reste sur le disque et lisible par les assistants. CLAUDE.md et AGENTS.md (instructions des assistants) et le dossier copilot/ (dossier de travail de Copilot) sont toujours masqués ; ajoute ici d'autres chemins.")
    .addTextArea((t) => {
      t.inputEl.rows = 3;
      t.setPlaceholder("autre/chemin.md").setValue(s.hiddenFiles).onChange(async (v) => {
        s.hiddenFiles = v;
        await save();
        ui.applyAll();
      });
    });
}

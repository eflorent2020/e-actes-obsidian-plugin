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
    "Le bloc « Propriétés » en haut des notes est replié dans toutes les notes. Aussi par la commande « Replier / déplier les propriétés » (Alt+P par défaut, modifiable dans Raccourcis clavier). Un clic sur le titre « Propriétés » déplie une note sans changer ce réglage.",
    () => s.propertiesCollapsed,
    (v) => (s.propertiesCollapsed = v),
    () => ui.propertiesFold.apply(true)
  );
  new Setting(el)
    .setName("Fichiers masqués dans l'explorateur")
    .setDesc("Un chemin par ligne depuis la racine du coffre (fichier ou dossier). Masquage visuel seulement : le fichier reste sur le disque et lisible par les assistants. CLAUDE.md et AGENTS.md (instructions des assistants) sont toujours masqués ; ajoute ici d'autres chemins.")
    .addTextArea((t) => {
      t.inputEl.rows = 3;
      t.setPlaceholder("autre/chemin.md").setValue(s.hiddenFiles).onChange(async (v) => {
        s.hiddenFiles = v;
        await save();
        ui.applyAll();
      });
    });
  new Setting(el)
    .setName("Entrées du clic droit à masquer")
    .setDesc(
      "Une par ligne : le libellé exact (ex. « Supprimer », « Créer une copie »), « section:nom » (ex. section:danger), ou « * » pour masquer toutes les entrées qui ne sont pas du plugin dans les menus des fichiers et dossiers (le menu de l'éditeur garde couper / copier / coller). Alt + clic droit affiche toujours le menu complet. Exceptions : « * » ne masque jamais Nouvelle note, Nouveau dossier, Rechercher dans un dossier, Copier le chemin, Afficher dans l'explorateur de fichiers et Afficher dans le dossier (à nommer ici pour les masquer) ; l'entrée native « Supprimer » est toujours gardée dans « 10 Dossiers » et son contenu (Actes, Agenda, Correspondance, Facturation, Notes, Pièces, Procédures…), même avec « * ». Utilise une API interne d'Obsidian : après une mise à jour, les entrées peuvent réapparaître (rien ne plante). La section « Fallkasten » n'est jamais masquée."
    )
    .addTextArea((t) => {
      t.inputEl.rows = 5;
      t.setPlaceholder("*\n— ou —\nCréer une copie\nsection:danger").setValue(s.menuHidden).onChange(async (v) => {
        s.menuHidden = v;
        await save();
      });
    });
}

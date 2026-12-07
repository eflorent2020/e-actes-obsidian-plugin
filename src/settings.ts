import { AbstractInputSuggest, App, PluginSettingTab, Setting, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { ARBORESCENCE, ARBORESCENCE_KEYS, Arborescence } from "./arborescence";

/**
 * Réglages du plugin (onglet des réglages, data.json). Les emplacements du coffre (dossiers système) n'en sont pas :
 * ils sont fixes, dans src/arborescence.ts ; LcmSettings les inclut (toujours égaux à ARBORESCENCE) pour que le code
 * les lise au même endroit (`settings.casesFolder`…).
 */
export interface LcmSettings extends Arborescence {
  /** Chemin de LibreOffice pour l'export PDF hors Windows (vide = détection). */
  sofficePath: string;
  rappelsFatale: number[];
  rappelsImportante: number[];
  rappelsInterne: number[];
  rappelsAudience: number[];
  checkIntervalMinutes: number;
  icsEnabled: boolean;
  icsPath: string;
  icsAnonymize: boolean;
  hearingDurationMinutes: number;
  alsaceMoselle: boolean;
  outlookScript: string;
  mailMaxMb: number;
  mailWaitMinutes: number;
  importFolder: string;
  importDoneSubfolder: string;
  /** Fiche de 40 Personnes/Avocats proposée comme `avocat_charge` des nouveaux dossiers (nom de la fiche ; vide = aucune). */
  avocatParDefaut: string;
  /** Valeurs proposées pour `mode_honoraires` des dossiers, une par ligne. */
  modesHonoraires: string;
  /** Plugin en pause (voir ui/index.ts ; ignoré si UI_CONTROL_ENABLED = false). */
  paused: boolean;
  /** Masquer Nouvelle note / Nouveau dossier / Modifier l'ordre de tri au-dessus de l'explorateur (voir ui/explorer-css.ts). */
  hideNavButtons: boolean;
  /** Fichiers ou dossiers masqués dans l'explorateur, un chemin par ligne (voir ui/explorer-css.ts). */
  hiddenFiles: string;
  /** Icône à la place du numéro des dossiers racine dans l'explorateur (voir ui/folder-icons.ts). */
  folderIcons: boolean;
  /** Dossiers de « 10 Dossiers » en ordre alphabétique inversé dans l'explorateur (voir ui/case-view.ts). */
  casesReverseSort: boolean;
  /** Bouton « œil » de l'explorateur : true = tous les dossiers de « 10 Dossiers », false = seulement le dossier ouvert (ui/case-view.ts). */
  showAllCases: boolean;
  /** Propriétés repliées dans toutes les notes (commande « Replier / déplier les propriétés », Alt+P ; ui/properties-fold.ts). */
  propertiesCollapsed: boolean;
  /** Synchroniser l'agenda dans un calendrier Outlook classique (voir outlook-calendar.ts). */
  outlookCalendarSync: boolean;
  /** Nom du sous-calendrier Outlook (sous le calendrier par défaut). */
  outlookCalendarName: string;
}

export const DEFAULT_SETTINGS: LcmSettings = {
  ...ARBORESCENCE,
  sofficePath: "",
  rappelsFatale: [1, 0],
  rappelsImportante: [1, 0],
  rappelsInterne: [1, 0],
  rappelsAudience: [1],
  checkIntervalMinutes: 60,
  icsEnabled: true,
  icsPath: "agenda.ics", // racine du coffre
  icsAnonymize: false,
  hearingDurationMinutes: 60,
  alsaceMoselle: false,
  outlookScript: "", // vide = script fourni avec le plugin (scripts/windows/outlook-envoi.ps1)
  mailMaxMb: 20,
  mailWaitMinutes: 30,
  importFolder: "EXPORT",
  importDoneSubfolder: "Importés",
  avocatParDefaut: "",
  modesHonoraires: "Horaire\nForfait\nAide Juridictionnelle",
  paused: false,
  hideNavButtons: false,
  hiddenFiles: "", // en plus de CLAUDE.md et AGENTS.md, toujours masqués (ALWAYS_HIDDEN, ui/explorer-css.ts)
  folderIcons: true,
  casesReverseSort: true,
  showAllCases: true,
  propertiesCollapsed: true,
  outlookCalendarSync: true,
  outlookCalendarName: "Fallkasten",
};

/** Lignes non vides d'un réglage « une valeur par ligne », sans doublon. (fonction pure, testée) */
export function settingLines(text: string): string[] {
  return [...new Set(text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))];
}

/**
 * Réglages lus dans data.json : clés connues seulement (les anciennes disparaissent), valeurs par défaut pour les
 * clés absentes ; emplacements du coffre toujours ceux d'ARBORESCENCE, même si data.json en contient d'autres
 * (version antérieure, où c'étaient des réglages). (fonction pure, testée)
 */
export function knownSettings(s: Record<string, unknown>): LcmSettings {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = k in s ? s[k] : (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[k];
  return { ...(out as unknown as LcmSettings), ...ARBORESCENCE };
}

/** Réglages à enregistrer dans data.json : sans les emplacements du coffre (fixes). (fonction pure, testée) */
export function persistedSettings(s: LcmSettings): Record<string, unknown> {
  const out: Record<string, unknown> = { ...knownSettings(s as unknown as Record<string, unknown>) };
  for (const k of ARBORESCENCE_KEYS) delete out[k];
  return out;
}

export function parseNumberList(s: string): number[] {
  return s
    .split(/[,; ]+/)
    .map((x) => parseInt(x, 10))
    .filter((x) => isFinite(x) && x >= 0)
    .sort((a, b) => b - a);
}

/** Fiches de 40 Personnes/Avocats (noms), triées. */
function avocatNames(app: App, s: LcmSettings): string[] {
  const dir = normalizePath(`${s.peopleFolder}/Avocats`) + "/";
  return app.vault
    .getMarkdownFiles()
    .filter((f) => f.path.startsWith(dir))
    .map((f) => f.basename)
    .sort((a, b) => a.localeCompare(b));
}

/** Recherche dans les fiches d'avocats (champ « Avocat par défaut »). */
class AvocatSuggest extends AbstractInputSuggest<string> {
  constructor(app: App, input: HTMLInputElement, private names: () => string[], private onPick: (name: string) => void) {
    super(app, input);
  }
  getSuggestions(query: string): string[] {
    const q = query.toLowerCase().trim();
    return this.names().filter((n) => !q || n.toLowerCase().includes(q)).slice(0, 50);
  }
  renderSuggestion(name: string, el: HTMLElement): void {
    el.setText(name);
  }
  selectSuggestion(name: string): void {
    this.onPick(name);
    this.close();
  }
}

export class LcmSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: FallkastenPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;
    const save = async () => {
      await this.plugin.saveSettings();
      this.plugin.scheduleSync();
    };

    new Setting(containerEl).setName("Dossiers").setHeading();
    new Setting(containerEl)
      .setName("Avocat par défaut")
      .setDesc("Avocat du cabinet en charge (« avocat_charge ») des nouveaux dossiers.")
      .addText((t) => {
        t.setPlaceholder("Rechercher un avocat…").setValue(s.avocatParDefaut);
        const pick = async (v: string) => {
          s.avocatParDefaut = v.trim();
          await save();
        };
        new AvocatSuggest(this.app, t.inputEl, () => avocatNames(this.app, s), (n) => {
          t.setValue(n);
          void pick(n);
        });
        t.onChange((v) => void pick(v));
      });
    new Setting(containerEl)
      .setName("Modes d'honoraires")
      .setDesc("Valeurs proposées pour « mode_honoraires » des dossiers, une par ligne.")
      .addTextArea((t) => {
        t.inputEl.rows = 4;
        t.setValue(s.modesHonoraires).onChange(async (v) => {
          s.modesHonoraires = v;
          await save();
        });
      });

    new Setting(containerEl).setName("Export des actes").setHeading();
    this.text("LibreOffice (export PDF)", "Utilisé pour le PDF quand Microsoft Word n'est pas disponible. Vide = détection automatique ; sinon le chemin complet de « soffice ».", s.sofficePath, (v) => (s.sofficePath = v), save);

    new Setting(containerEl).setName("Rappels par défaut (jours avant)").setHeading();
    this.list("Échéance fatale", s.rappelsFatale, (v) => (s.rappelsFatale = v), save);
    this.list("Échéance importante", s.rappelsImportante, (v) => (s.rappelsImportante = v), save);
    this.list("Échéance interne", s.rappelsInterne, (v) => (s.rappelsInterne = v), save);
    this.list("Audience", s.rappelsAudience, (v) => (s.rappelsAudience = v), save);
    new Setting(containerEl)
      .setName("Fréquence de vérification (minutes)")
      .setDesc("Les rappels sont aussi vérifiés au démarrage et à chaque modification d'une note d'agenda.")
      .addText((t) =>
        t.setValue(String(s.checkIntervalMinutes)).onChange(async (v) => {
          const n = parseInt(v, 10);
          if (isFinite(n) && n >= 5) {
            s.checkIntervalMinutes = n;
            await save();
          }
        })
      );

    new Setting(containerEl).setName("Calcul des délais").setHeading();
    new Setting(containerEl)
      .setName("Jours fériés d'Alsace-Moselle")
      .setDesc("Ajoute le Vendredi saint et le 26 décembre aux jours fériés.")
      .addToggle((t) =>
        t.setValue(s.alsaceMoselle).onChange(async (v) => {
          s.alsaceMoselle = v;
          await save();
        })
      );

    new Setting(containerEl).setName("Export calendrier (.ics)").setHeading();
    new Setting(containerEl)
      .setName("Activer l'export .ics")
      .setDesc("Régénère le fichier à chaque modification de l'agenda.")
      .addToggle((t) =>
        t.setValue(s.icsEnabled).onChange(async (v) => {
          s.icsEnabled = v;
          await save();
        })
      );
    this.text(
      "Chemin du fichier .ics",
      "Chemin dans le coffre (ex. agenda.ics à la racine) ou chemin absolu (ex. C:\\Users\\moi\\OneDrive\\agenda.ics) pour un abonnement depuis Outlook ou Google.",
      s.icsPath,
      (v) => (s.icsPath = v),
      save
    );
    new Setting(containerEl)
      .setName("Anonymiser l'export")
      .setDesc("N'écrit que le numéro de dossier et la nature de l'échéance, sans noms ni détails. Recommandé si le fichier est stocké dans un cloud.")
      .addToggle((t) =>
        t.setValue(s.icsAnonymize).onChange(async (v) => {
          s.icsAnonymize = v;
          await save();
        })
      );
    new Setting(containerEl).setName("Durée d'une audience (minutes)").addText((t) =>
      t.setValue(String(s.hearingDurationMinutes)).onChange(async (v) => {
        const n = parseInt(v, 10);
        if (isFinite(n) && n > 0) {
          s.hearingDurationMinutes = n;
          await save();
        }
      })
    );

    new Setting(containerEl).setName("Courriels (Outlook)").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Le plugin prépare le message dans Outlook classique (compte par défaut). L'envoi se fait toujours en cliquant sur Envoyer dans Outlook.",
    });
    this.text(
      "Script Outlook",
      "Script PowerShell qui pilote Outlook. Laisser vide pour celui fourni avec le plugin (scripts/windows/outlook-envoi.ps1) ; sinon, chemin dans le coffre.",
      s.outlookScript,
      (v) => (s.outlookScript = v),
      save
    );
    this.num("Taille max. des pièces jointes (Mo)", "Au-delà, une confirmation est demandée.", s.mailMaxMb, (n) => (s.mailMaxMb = n), save);
    this.num("Attente de l'envoi (minutes)", "Durée pendant laquelle le plugin guette l'envoi après avoir ouvert le message.", s.mailWaitMinutes, (n) => (s.mailWaitMinutes = n), save);
    this.importSettings(save);

    new Setting(containerEl).setName("Agenda dans Outlook").setHeading();
    new Setting(containerEl)
      .setName("Synchroniser l'agenda avec Outlook")
      .setDesc(
        "Échéances et audiences actives copiées dans un calendrier Outlook dédié (Outlook classique, Windows), mises à jour à chaque changement quand Outlook est ouvert. Un seul rappel Outlook par rendez-vous : le prochain rappel de la note. Le réglage « Anonymiser l'export » s'applique aussi."
      )
      .addToggle((t) =>
        t.setValue(s.outlookCalendarSync).onChange(async (v) => {
          s.outlookCalendarSync = v;
          await save();
        })
      );
    this.text("Nom du calendrier Outlook", "Sous-calendrier créé sous le calendrier par défaut. Seuls les rendez-vous créés par le plugin y sont modifiés ou retirés.", s.outlookCalendarName, (v) => (s.outlookCalendarName = v || "Fallkasten"), save);
    this.plugin.ui.settingsSection(containerEl, save); // pause + masquage du clic droit (si actif dans le code)
  }

  private importSettings(save: () => Promise<void>): void {
    const s = this.plugin.settings;
    new Setting(this.containerEl).setName("Import depuis Outlook").setHeading();
    this.text("Dossier Outlook à importer", "Nom du dossier Outlook dont le contenu est importé (cherché dans tous les comptes).", s.importFolder, (v) => (s.importFolder = v), save);
    this.text("Sous-dossier « importés »", "Les messages importés y sont déplacés, à l'intérieur du dossier ci-dessus. Rien n'est supprimé.", s.importDoneSubfolder, (v) => (s.importDoneSubfolder = v), save);
  }

  private num(name: string, desc: string, value: number, set: (n: number) => void, save: () => Promise<void>): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(desc)
      .addText((t) =>
        t.setValue(String(value)).onChange(async (v) => {
          const n = parseFloat(v);
          if (isFinite(n) && n > 0) {
            set(n);
            await save();
          }
        })
      );
  }

  private text(name: string, desc: string, value: string, set: (v: string) => void, save: () => Promise<void>): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(desc)
      .addText((t) =>
        t.setValue(value).onChange(async (v) => {
          set(v.trim());
          await save();
        })
      );
  }

  private list(name: string, value: number[], set: (v: number[]) => void, save: () => Promise<void>): void {
    new Setting(this.containerEl).setName(name).addText((t) =>
      t
        .setPlaceholder("ex. 14, 7, 2")
        .setValue(value.join(", "))
        .onChange(async (v) => {
          set(parseNumberList(v));
          await save();
        })
    );
  }
}

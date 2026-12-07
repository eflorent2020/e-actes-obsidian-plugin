import { App, PluginSettingTab, Setting } from "obsidian";
import type FallkastenPlugin from "./main";

export interface LcmSettings {
  casesFolder: string;
  officeFolder: string;
  agendaSubfolder: string;
  /** Dossier du catalogue des délais : une note par délai (calcul des échéances). */
  delaisFolder: string;
  /** Dossier du catalogue des matières (une note par matière). */
  matieresFolder: string;
  /** Dossier du catalogue des actes types (une note par acte, liée à ses matières). */
  actesFolder: string;
  /** Dossier du catalogue des actions : une note par action (valeurs proposées pour la propriété `action` des échéances). */
  actionsFolder: string;
  /** Dossier des modèles d'actes : notes appliquées au corps d'un acte (assistant « baguette », src/modeles.ts). */
  modelesFolder: string;
  /** Dossier des modèles Word du cabinet (papier à en-tête, pied de page), proposés à l'export des actes (src/export/). */
  presentationsFolder: string;
  /** Dernier modèle Word utilisé à l'export (proposé en premier). */
  lastExportTemplate: string;
  /** Chemin de LibreOffice pour l'export PDF hors Windows (vide = détection). */
  sofficePath: string;
  /** Réglages d'Obsidian déjà appliqués une fois au démarrage (vault-init VAULT_CONFIG) : pas réimposés ensuite. */
  vaultConfigApplied: string[];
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
  peopleFolder: string;
  outlookScript: string;
  mailMaxMb: number;
  mailWaitMinutes: number;
  chronologieAuto: boolean;
  inboxFolder: string;
  /** Tableau de bord d'agenda (.base) ouvert dans un onglet par l'icône du ruban, la barre d'état, la commande et les rappels. */
  sidebarDashboard: string;
  importFolder: string;
  importDoneSubfolder: string;
  courtsFolder: string;
  archivesFolder: string;
  /** « AAAA-NNN » séparés par des virgules : numéros 1..NNN de l'année considérés comme pris. */
  numerosReserves: string;
  /** Écrire aussi les propriétés « proposées » du schéma (non encore validées dans AGENTS.md). */
  proprietesProposees: boolean;
  /** Plugin en pause (voir ui/index.ts ; ignoré si UI_CONTROL_ENABLED = false). */
  paused: boolean;
  /** Entrées du clic droit à masquer, une par ligne : libellé exact ou « section:nom » (voir ui/menu-hiding.ts). */
  menuHidden: string;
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
  /** Dernier résultat signalé du diagnostic de l'interface (version d'Obsidian + éléments absents ; ui/diagnostic.ts). */
  diagnosticSignature: string;
  /** Synchroniser l'agenda dans un calendrier Outlook classique (voir outlook-calendar.ts). */
  outlookCalendarSync: boolean;
  /** Nom du sous-calendrier Outlook (sous le calendrier par défaut). */
  outlookCalendarName: string;
}

export const DEFAULT_SETTINGS: LcmSettings = {
  casesFolder: "10 Dossiers",
  officeFolder: "30 Agenda Cabinet",
  agendaSubfolder: "Agenda",
  delaisFolder: "60 Documentation/Délais",
  matieresFolder: "60 Documentation/Matières",
  actesFolder: "60 Documentation/Actes",
  actionsFolder: "60 Documentation/Actions",
  modelesFolder: "60 Documentation/Modèles/Actes",
  presentationsFolder: "60 Documentation/Modèles/Présentations",
  lastExportTemplate: "",
  sofficePath: "",
  vaultConfigApplied: [],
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
  peopleFolder: "40 Personnes",
  outlookScript: "", // vide = script fourni avec le plugin (scripts/windows/outlook-envoi.ps1)
  mailMaxMb: 20,
  mailWaitMinutes: 30,
  chronologieAuto: true,
  inboxFolder: "00 A classer",
  sidebarDashboard: "20 Tableaux de bord/Agenda.base",
  importFolder: "EXPORT",
  importDoneSubfolder: "Importés",
  courtsFolder: "50 Juridictions",
  archivesFolder: "70 Archives",
  numerosReserves: "",
  proprietesProposees: false,
  paused: false,
  menuHidden: "",
  hideNavButtons: false,
  hiddenFiles: "", // en plus de CLAUDE.md et AGENTS.md, toujours masqués (ALWAYS_HIDDEN, ui/explorer-css.ts)
  folderIcons: true,
  casesReverseSort: true,
  showAllCases: true,
  propertiesCollapsed: true,
  diagnosticSignature: "",
  outlookCalendarSync: true,
  outlookCalendarName: "Fallkasten",
};

/** Réglages qui désignent un dossier ou un fichier du coffre (réparés / suivis lors des renommages). */
export const PATH_KEYS = ["casesFolder", "officeFolder", "peopleFolder", "courtsFolder", "archivesFolder", "inboxFolder", "delaisFolder", "actionsFolder", "matieresFolder", "actesFolder", "modelesFolder", "presentationsFolder", "sidebarDashboard"] as const;

/** Ne garde que les clés connues (les anciennes clés disparaissent du fichier de réglages). */
export function knownSettings(s: Record<string, unknown>): LcmSettings {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = k in s ? s[k] : (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[k];
  return out as unknown as LcmSettings;
}

/**
 * Répare les réglages de chemin qui ne mènent plus nulle part alors que l'emplacement par défaut existe
 * (ex. dossier renommé hors d'Obsidian, ou anciens réglages réécrits par une version non rechargée).
 * Renvoie la liste des changements « clé : ancien → nouveau ». (fonction pure vis-à-vis du coffre : `exists` injecté)
 */
export function healPaths(s: LcmSettings, exists: (path: string) => boolean): string[] {
  const changes: string[] = [];
  for (const k of PATH_KEYS) {
    const cur = String(s[k] ?? "").trim();
    const def = DEFAULT_SETTINGS[k];
    if (cur && cur !== def && !exists(cur) && exists(def)) {
      changes.push(`${k} : ${cur} → ${def}`);
      (s as unknown as Record<string, string>)[k] = def;
    }
  }
  return changes;
}

/** Fait suivre aux réglages de chemin le renommage d'un dossier ou d'un fichier. Renvoie les clés modifiées. */
export function retargetPaths(s: LcmSettings, oldPath: string, newPath: string): string[] {
  const changed: string[] = [];
  for (const k of PATH_KEYS) {
    const cur = String(s[k] ?? "");
    if (cur === oldPath || cur.startsWith(oldPath + "/")) {
      (s as unknown as Record<string, string>)[k] = newPath + cur.slice(oldPath.length);
      changed.push(k);
    }
  }
  return changed;
}

export function parseNumberList(s: string): number[] {
  return s
    .split(/[,; ]+/)
    .map((x) => parseInt(x, 10))
    .filter((x) => isFinite(x) && x >= 0)
    .sort((a, b) => b - a);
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
    this.text("Dossier des affaires", "Un sous-dossier par affaire, contenant _Dossier.md.", s.casesFolder, (v) => (s.casesFolder = v), save);
    this.text("Agenda du cabinet", "Échéances non liées à un dossier (cotisations, formation, TVA...).", s.officeFolder, (v) => (s.officeFolder = v), save);
    this.text("Sous-dossier agenda", "Nom du sous-dossier d'agenda dans chaque affaire.", s.agendaSubfolder, (v) => (s.agendaSubfolder = v), save);
    this.text("Catalogue des délais", "Dossier des délais de procédure (une note par délai : code, libellé, durée, unité, point de départ, criticité, fondement). Vue : le fichier .base du même nom à côté.", s.delaisFolder, (v) => (s.delaisFolder = v), save);
    this.text("Catalogue des matières", "Dossier des matières (une note par matière : code, libellé, famille), avec les actes liés à chacune.", s.matieresFolder, (v) => (s.matieresFolder = v), save);
    this.text("Catalogue des actes", "Dossier des actes types (une note par acte : nom, description, matières liées).", s.actesFolder, (v) => (s.actesFolder = v), save);
    this.text("Modèles d'actes", "Dossier des modèles appliqués au corps d'un acte par l'outil « baguette » (en-tête de _Acte.md) ou la commande « Appliquer un modèle à l'acte ».", s.modelesFolder, (v) => (s.modelesFolder = v), save);
    this.text("Modèles Word (export)", "Dossier des modèles Word du cabinet (.docx / .dotx : papier à en-tête, pied de page, styles), proposés à l'export d'un acte en Word ou en PDF (icônes de l'en-tête de _Acte.md).", s.presentationsFolder, (v) => (s.presentationsFolder = v), save);
    this.text("LibreOffice (export PDF)", "Hors Windows, le PDF est produit par LibreOffice. Vide = détection automatique ; sinon le chemin complet de « soffice ».", s.sofficePath, (v) => (s.sofficePath = v), save);
    this.text("Catalogue des actions", "Dossier des actions (une note par action : code, libellé, agenda), proposées pour la propriété « action » des échéances. Vue : le fichier .base du même nom à côté.", s.actionsFolder, (v) => (s.actionsFolder = v), save);
    this.text(
      "Tableau de bord de l'agenda",
      "Fichier .base ouvert dans un onglet par l'icône Agenda du ruban, la barre d'état, la commande « Ouvrir l'agenda » et les rappels.",
      s.sidebarDashboard,
      (v) => (s.sidebarDashboard = v),
      save
    );
    this.text("Juridictions", "Notes de juridiction proposées dans « Nouveau dossier ».", s.courtsFolder, (v) => (s.courtsFolder = v), save);
    this.text("Archives", "Lu (jamais modifié) pour ne pas réutiliser un numéro de dossier archivé.", s.archivesFolder, (v) => (s.archivesFolder = v), save);
    this.text(
      "Numéros réservés",
      "Ex. « 2026-045 » : les numéros 2026-001 à 2026-045 sont considérés comme pris (numérotation REDACTES non reprise). Plusieurs années séparées par des virgules.",
      s.numerosReserves,
      (v) => (s.numerosReserves = v),
      save
    );
    new Setting(containerEl)
      .setName("Propriétés proposées")
      .setDesc("Ajoute aux nouvelles notes les propriétés du schéma non encore validées dans AGENTS.md (numdos_legacy, clients_associes, honoraires…).")
      .addToggle((t) =>
        t.setValue(s.proprietesProposees).onChange(async (v) => {
          s.proprietesProposees = v;
          await save();
        })
      );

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
    this.text("Dossier des fiches personnes", "Les adresses email sont lues dans la propriété « email » des fiches.", s.peopleFolder, (v) => (s.peopleFolder = v), save);
    this.text(
      "Script Outlook",
      "Script PowerShell qui pilote Outlook. Laisser vide pour celui fourni avec le plugin (scripts/windows/outlook-envoi.ps1) ; sinon, chemin dans le coffre.",
      s.outlookScript,
      (v) => (s.outlookScript = v),
      save
    );
    this.num("Taille max. des pièces jointes (Mo)", "Au-delà, une confirmation est demandée.", s.mailMaxMb, (n) => (s.mailMaxMb = n), save);
    this.num("Attente de l'envoi (minutes)", "Durée pendant laquelle le plugin guette l'envoi après avoir ouvert le message.", s.mailWaitMinutes, (n) => (s.mailWaitMinutes = n), save);
    new Setting(containerEl)
      .setName("Ajouter l'envoi à la chronologie")
      .setDesc("Ajoute une ligne datée dans Chronologie.md après chaque envoi, si le dossier en a une (dossiers importés de REDACTES).")
      .addToggle((t) =>
        t.setValue(s.chronologieAuto).onChange(async (v) => {
          s.chronologieAuto = v;
          await save();
        })
      );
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
    this.text("Dossier « À classer »", "Dossier où sont créés les courriels importés et où l'on dépose ce qui reste à classer.", s.inboxFolder, (v) => (s.inboxFolder = v), save);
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

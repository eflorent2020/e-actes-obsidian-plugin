import { backupSection } from "./backup/ui";
import { billingBody, billingKey, publishMessage } from "./billing-sync";
import { NewPersonModal } from "./annuaire";
import { DESKTOP_INBOX_NAME, ensureDesktopInbox, watchedDir } from "./desktop-inbox-path";
import { AbstractInputSuggest, App, ButtonComponent, PluginSettingTab, Setting, TFile, normalizePath } from "obsidian";
import type EActesPlugin from "./main";
import { ARBORESCENCE, ARBORESCENCE_KEYS, Arborescence } from "./arborescence";
import { OCR_LANGUAGES, ocrLanguageOf } from "./ocr-languages";
import { STATUS_LABELS } from "./claudian-mcp";

/**
 * Réglages du plugin (onglet des réglages, data.json). Les emplacements du coffre (dossiers système) n'en sont pas :
 * ils sont fixes, dans src/arborescence.ts ; LcmSettings les inclut (toujours égaux à ARBORESCENCE) pour que le code
 * les lise au même endroit (`settings.casesFolder`…).
 */
/** Moyen d'envoi et de réception des courriels : Outlook classique piloté sous Windows, ou serveur IMAP/SMTP. */
export type MailBackend = "outlook" | "imap";
export const MAIL_BACKENDS: { value: MailBackend; label: string }[] = [
  { value: "outlook", label: "Microsoft Outlook local" },
  { value: "imap", label: "IMAP / SMTP" },
];

/** Moyen de messagerie des réglages ; valeur inconnue (data.json modifié à la main) → Outlook. (fonction pure, testée) */
export function mailBackendOf(s: Pick<LcmSettings, "mailBackend">): MailBackend {
  return MAIL_BACKENDS.some((b) => b.value === s.mailBackend) ? s.mailBackend : "outlook";
}

/** Sécurité de la connexion à un serveur de messagerie : TLS dès la connexion, STARTTLS, ou aucune (en clair). */
export type MailSecurity = "tls" | "starttls" | "none";
export type MailServer = "imap" | "smtp";
export const MAIL_SECURITIES: { value: MailSecurity; label: string; ports: Record<MailServer, number> }[] = [
  { value: "tls", label: "SSL/TLS", ports: { imap: 993, smtp: 465 } },
  { value: "starttls", label: "STARTTLS", ports: { imap: 143, smtp: 587 } },
  { value: "none", label: "Aucune (non chiffré)", ports: { imap: 143, smtp: 25 } },
];

/** Sécurité lue dans les réglages ; valeur inconnue → SSL/TLS. (fonction pure, testée) */
export function mailSecurityOf(v: unknown): MailSecurity {
  return MAIL_SECURITIES.some((x) => x.value === v) ? (v as MailSecurity) : "tls";
}

/** Port usuel d'un serveur pour une sécurité donnée. (fonction pure, testée) */
export function defaultPort(server: MailServer, security: MailSecurity): number {
  return (MAIL_SECURITIES.find((x) => x.value === security) ?? MAIL_SECURITIES[0]).ports[server];
}

/**
 * Port après un changement de sécurité : si le port était le port usuel de l'ancienne sécurité, il devient celui de
 * la nouvelle ; un port personnalisé est conservé. (fonction pure, testée)
 */
export function portAfterSecurityChange(server: MailServer, port: number, from: MailSecurity, to: MailSecurity): number {
  return port === defaultPort(server, from) ? defaultPort(server, to) : port;
}

/** Dossier à importer par défaut : sous la boîte de réception en IMAP, à la racine des dossiers Outlook. (fonction pure, testée) */
export function defaultImportFolder(backend: MailBackend): string {
  return backend === "imap" ? "INBOX/a_classer" : "A classer";
}

/**
 * Dossier à importer après un changement de messagerie : la valeur par défaut de la nouvelle messagerie si l'ancienne
 * valeur était la valeur par défaut de l'autre (ou vide) ; une valeur personnalisée est conservée. (fonction pure, testée)
 */
export function importFolderAfterSwitch(current: string, from: MailBackend, to: MailBackend): string {
  return !current.trim() || current === defaultImportFolder(from) ? defaultImportFolder(to) : current;
}

/** Port TCP saisi dans les réglages (1 à 65535), sinon null. (fonction pure, testée) */
export function parsePort(v: string): number | null {
  if (!/^\s*\d+\s*$/.test(v)) return null;
  const n = parseInt(v, 10);
  return n >= 1 && n <= 65535 ? n : null;
}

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
  /** Moyen de messagerie utilisé par les commandes de courriel (envoi, vérification, import). */
  mailBackend: MailBackend;
  /** Serveur IMAP (réception, import). */
  imapHost: string;
  imapPort: number;
  imapSecurity: MailSecurity;
  /** Serveur SMTP (envoi). */
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: MailSecurity;
  /** Identifiant commun IMAP et SMTP. */
  mailUser: string;
  /** Mot de passe, ENREGISTRÉ EN CLAIR dans data.json (provisoire). */
  mailPassword: string;
  /** Adresse d'expédition SMTP (« Me Dupont <dupont@cabinet.fr> ») ; vide = l'identifiant s'il est une adresse. */
  mailFrom: string;
  outlookScript: string;
  mailMaxMb: number;
  mailWaitMinutes: number;
  /** Dossier de messagerie (Outlook ou IMAP) dont les courriels sont importés dans « 00 A classer ». */
  importFolder: string;
  /** Sous-dossier de `importFolder` où les courriels importés sont déplacés. */
  importDoneSubfolder: string;
  /** Dossier de messagerie (Outlook ou IMAP) où les courriels préparés attendent l'envoi par l'utilisateur (vide = aucun). */
  toSendFolder: string;
  /** IMAP : dossier où une copie de chaque courriel envoyé par SMTP est déposée ; vide = pas de copie. */
  sentFolder: string;
  /** Fiche de 40 Personnes/Avocats proposée comme `avocat_charge` des nouveaux dossiers (nom de la fiche ; vide = aucune). */
  avocatParDefaut: string;
  /** Valeurs proposées pour `mode_honoraires` des dossiers, une par ligne. */
  modesHonoraires: string;
  /** Facturation (src/facturation-emission.ts) : identité du cabinet portée par chaque facture émise. */
  cabinetRaisonSociale: string;
  /** Adresse du cabinet : rue, sur une ou plusieurs lignes (sans code postal ni ville). */
  cabinetAdresse: string;
  cabinetCodePostal: string;
  cabinetVille: string;
  /** SIRET (14 chiffres) ; ses 9 premiers chiffres (SIREN) identifient le cabinet dans la facture électronique. */
  cabinetSiret: string;
  /** N° de TVA intracommunautaire (obligatoire pour émettre une facture avec TVA). */
  cabinetTva: string;
  cabinetBarreau: string;
  /** Coordonnées bancaires imprimées sur la facture (facultatif). */
  cabinetIban: string;
  cabinetBic: string;
  /** Dernier n° de facture émis hors du coffre (REDACTES pendant la transition, AAAA-NNNN) : la numérotation continue après. */
  dernierNumeroExterne: string;
  /** Délai de paiement : date_echeance = date d'émission + N jours. */
  delaiPaiementJours: number;
  /** Mentions de bas de facture (conditions de paiement, pénalités de retard…). */
  mentionsFacture: string;
  /** Message du courriel de relance d'une facture impayée ; variables {numero} {date} {ttc} {echeance} {reste}. */
  modeleRelance: string;
  /** Mention ajoutée quand le taux de TVA de la facture est 0 (franchise, exonération). */
  mentionTvaZero: string;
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
  /** Propriétés repliées dans toutes les notes (commande « Replier / déplier les propriétés » ; ui/properties-fold.ts). */
  propertiesCollapsed: boolean;
  /** Synchroniser l'agenda dans un calendrier Outlook classique (voir outlook-calendar.ts). */
  outlookCalendarSync: boolean;
  /** Nom du sous-calendrier Outlook (sous le calendrier par défaut). */
  outlookCalendarName: string;
  /**
   * Compte e-actes.app : « production » ou « local » (pile docker compose des dépôts e-actes.app / mcp.e-actes.app ;
   * développement). Pas dans l'onglet des réglages : data.json (DEVELOPER.md).
   */
  authEnvironment: "production" | "local";
  /**
   * OCR automatique des nouvelles pièces (src/ocr.ts registerAutoOcr) : avec le compte e-actes.app connecté, le
   * fichier principal de chaque nouvelle pièce est envoyé au service. Les courriels sont toujours convertis sur le poste.
   */
  ocrAuto: boolean;
  /** Langue des documents envoyés à l'OCR (code de OCR_LANGUAGES, `fr` par défaut) ; modifiable à chaque envoi manuel. */
  ocrLanguage: string;
  /** Dossier « A classer e-actes » du Bureau importé dans « 00 A classer » (src/desktop-inbox.ts). */
  desktopInboxEnabled: boolean;
  /** Dossier surveillé, chemin absolu ; vide : « <Bureau>/A classer e-actes ». */
  desktopInboxPath: string;
  /** Restreint Claudian (Claude Code) au bac à sable : règles deny de .claude/settings.json (src/vault-init/claude-permissions.ts). */
  claudianSandboxOnly: boolean;
  /**
   * Outils juridiques (mcp.e-actes.app) pour Claudian : serveur « e-actes » déclaré dans .mcp.json du coffre, sans
   * secret ; Claudian s'y connecte avec le compte e-actes.app (src/vault-init/mcp-config.ts).
   */
  assistantMcp: boolean;
  /** Restriction au bac à sable : Notes/ de chaque dossier de 10 Dossiers lisible et modifiable par Claudian. */
  claudianCaseNotes: boolean;
  /** Mot de passe du dictionnaire des copies anonymisées (bac à sable), ENREGISTRÉ EN CLAIR dans data.json. */
  anonymisationPassword: string;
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
  mailBackend: "outlook",
  imapHost: "",
  imapPort: 993, // IMAP sur TLS
  imapSecurity: "tls",
  smtpHost: "",
  smtpPort: 465, // SMTP sur TLS (587 = STARTTLS)
  smtpSecurity: "tls",
  mailUser: "",
  mailPassword: "",
  mailFrom: "",
  outlookScript: "", // vide = script fourni avec le plugin (scripts/windows/outlook-envoi.ps1)
  mailMaxMb: 20,
  mailWaitMinutes: 30,
  importFolder: "A classer",
  importDoneSubfolder: "Importés",
  toSendFolder: "A envoyer",
  sentFolder: "INBOX/envoyés",
  avocatParDefaut: "",
  modesHonoraires: "Horaire\nForfait\nAide Juridictionnelle",
  cabinetRaisonSociale: "",
  cabinetAdresse: "",
  cabinetCodePostal: "",
  cabinetVille: "",
  cabinetSiret: "",
  cabinetTva: "",
  cabinetBarreau: "",
  cabinetIban: "",
  cabinetBic: "",
  delaiPaiementJours: 30,
  dernierNumeroExterne: "",
  // texte par défaut À FAIRE VÉRIFIER par le cabinet (expert-comptable) : C. com., art. L. 441-10 (pénalités) et
  // D. 441-5 (indemnité forfaitaire de 40 €) ; CGI, art. 293 B (franchise en base de TVA)
  mentionsFacture:
    "Pas d'escompte pour paiement anticipé. En cas de retard de paiement, pénalités au taux d'intérêt appliqué par la Banque centrale européenne à son opération de refinancement la plus récente, majoré de 10 points, et, pour un client professionnel, indemnité forfaitaire pour frais de recouvrement de 40 € (C. com., art. L. 441-10 et D. 441-5).",
  mentionTvaZero: "TVA non applicable, art. 293 B du CGI.",
  modeleRelance:
    "Sauf erreur de notre part, notre facture n° {numero} du {date}, d'un montant de {ttc} TTC, échue le {echeance}, reste impayée à hauteur de {reste}.\n\nNous vous remercions de bien vouloir procéder à son règlement dans les meilleurs délais. Vous la trouverez en pièce jointe. Si votre règlement a été effectué entre-temps, nous vous prions de ne pas tenir compte de ce message.",
  paused: false,
  hideNavButtons: false,
  hiddenFiles: "", // en plus de CLAUDE.md et AGENTS.md, toujours masqués (ALWAYS_HIDDEN, ui/explorer-css.ts)
  folderIcons: true,
  casesReverseSort: true,
  showAllCases: true,
  propertiesCollapsed: true,
  outlookCalendarSync: true,
  outlookCalendarName: "e-actes.app",
  authEnvironment: "production",
  ocrAuto: true,
  ocrLanguage: "fr",
  desktopInboxEnabled: true,
  desktopInboxPath: "",
  claudianSandboxOnly: true, // par défaut : Claudian limité aux copies anonymisées (secret professionnel)
  assistantMcp: true,
  claudianCaseNotes: true, // … et aux Notes des dossiers (demande du cabinet, 2026-12-15)
  anonymisationPassword: "1234",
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

/** La fiche d'avocat de ce nom (40 Personnes/Avocats), s'il y en a une. */
function avocatFile(app: App, s: LcmSettings, name: string): TFile | null {
  if (!name) return null;
  const dir = normalizePath(`${s.peopleFolder}/Avocats`) + "/";
  return app.vault.getMarkdownFiles().find((f) => f.path.startsWith(dir) && f.basename === name) ?? null;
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
  private offAccount?: () => void;
  constructor(app: App, private plugin: EActesPlugin) {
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

    // compte e-actes.app en premier : il donne accès aux services (OCR, outils juridiques)
    this.accountSection(containerEl, save);
    // sauvegarde chiffrée du coffre (src/backup/ui.ts) : selon l'offre du compte et l'autorisation de ce poste
    backupSection(containerEl, this.plugin, () => this.display());

    new Setting(containerEl).setName("Dossiers").setHeading();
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

    this.facturationSettings(save);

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
      .setName("Anonymiser l'export du calendrier")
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

    this.mailSettings(save);

    if (mailBackendOf(s) === "outlook") this.outlookCalendarSettings(save); // agenda Outlook : seulement avec Outlook local

    new Setting(containerEl).setName("OCR (ocr.e-actes.app)").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Reconnaissance de texte des documents (PDF, Word, images) par le service ocr.e-actes.app, avec le compte e-actes.app (section ci-dessus). Les courriels (.eml, .reml, .msg) sont convertis sur ce poste, sans compte.",
    });
    new Setting(containerEl)
      .setName("OCR automatique des nouvelles pièces")
      .setDesc("Compte connecté : le fichier principal de chaque nouvelle pièce est envoyé au service et le texte reconnu écrit dans sa note. Désactivé : seulement sur demande (clic droit → « Reconnaissance optique de caractères … »). ⚠ Le document quitte le poste (secret professionnel).")
      .addToggle((t) =>
        t.setValue(s.ocrAuto).onChange(async (v) => {
          s.ocrAuto = v;
          await save();
        })
      );
    new Setting(containerEl)
      .setName("Langue des documents")
      .setDesc("Langue envoyée au service avec chaque document (OCR automatique des nouvelles pièces, et choix par défaut de la fenêtre d'OCR). Les langues latines partagent le même modèle : un document mixte français / anglais passe en « Français ».")
      .addDropdown((d) => {
        for (const l of OCR_LANGUAGES) d.addOption(l.code, l.label);
        d.setValue(ocrLanguageOf(s.ocrLanguage)).onChange(async (v) => {
          s.ocrLanguage = ocrLanguageOf(v);
          await save();
        });
      });

    new Setting(containerEl).setName("Claudian").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Assistant Claudian (Claude Code dans le coffre) : ce à quoi il a accès.",
    });
    new Setting(containerEl)
      .setName("Configuration initiale terminée")
      .setDesc(
        "Tant qu'elle ne l'est pas, l'assistant guide la configuration du cabinet (identité, messagerie, compte e-actes.app…) : il s'ouvre comme une note au démarrage, peut modifier ces réglages, et la restriction au bac à sable est suspendue. Coché par l'assistant à la fin ; décocher pour relancer la configuration."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.state.onboardingDone).onChange(async (v) => {
          this.plugin.state.onboardingDone = v;
          await save();
          await this.plugin.onboarding.changed();
        })
      );
    new Setting(containerEl)
      .setName("Restreindre Claudian au bac à sable")
      .setDesc(
        "Claudian ne peut plus lire ni modifier que 15 Bac à sable (copies anonymisées) et 60 Documentation (Bash et la recherche web restent permis ; AGENTS.md lui interdit Bash pour lire ailleurs). Règles écrites dans .claude/settings.json du coffre (vos propres règles sont conservées). Ouvrir une nouvelle conversation Claudian après un changement."
      )
      .addToggle((t) =>
        t.setValue(s.claudianSandboxOnly).onChange(async (v) => {
          s.claudianSandboxOnly = v;
          await save();
          await this.plugin.vaultInit.applyClaudeRestriction();
        })
      );
    new Setting(containerEl)
      .setName("Autoriser les Notes des dossiers")
      .setDesc(
        "Avec la restriction : Claudian peut aussi lire et écrire dans 10 Dossiers/<dossier>/Notes/ (notes NON anonymisées). Le reste des dossiers (_Dossier.md, actes, pièces, correspondance, agenda) reste refusé. Ouvrir une nouvelle conversation Claudian après un changement."
      )
      .addToggle((t) =>
        t.setValue(s.claudianCaseNotes).onChange(async (v) => {
          s.claudianCaseNotes = v;
          await save();
          await this.plugin.vaultInit.applyClaudeRestriction();
        })
      );
    new Setting(containerEl)
      .setName("Outils juridiques pour Claudian (Légifrance, Judilibre)")
      .setDesc(
        "Donne à Claudian le serveur « e-actes » (mcp.e-actes.app), déclaré à Claude Code pour ce coffre, sans mot de passe ni jeton dans le coffre. Seules des références et des questions de droit y sont envoyées (AGENTS.md, règle 6). Ouvrir une nouvelle conversation Claudian après un changement."
      )
      .addToggle((t) =>
        t.setValue(s.assistantMcp).onChange(async (v) => {
          s.assistantMcp = v;
          await save();
          await this.plugin.claudianMcp.apply();
          void renderMcp();
        })
      );
    const mcpRow = new Setting(containerEl).setName("Connexion de Claudian").setDesc("…");
    const renderMcp = async () => {
      const m = this.plugin.claudianMcp;
      mcpRow.controlEl.empty();
      if (!m.available) return void mcpRow.setDesc("Application de bureau seulement.");
      if (!s.assistantMcp) return void mcpRow.setDesc("Outils juridiques désactivés.");
      if (m.busy) return void mcpRow.setDesc("Connexion en cours dans le navigateur…");
      mcpRow.setDesc("Vérification…");
      const st = await m.status();
      mcpRow.setDesc(`${STATUS_LABELS[st]} Claudian a sa propre connexion au compte e-actes.app (un appareil « Assistant IA »), limitée aux outils juridiques.`);
      if (st === "connected") mcpRow.addButton((b) => b.setButtonText("Déconnecter Claudian").onClick(async () => { await m.logout(); void renderMcp(); }));
      else if (st !== "no_cli")
        mcpRow.addButton((b) =>
          b.setButtonText("Connecter Claudian").setCta().onClick(async () => {
            const p = m.login();
            void renderMcp();
            await p;
            void renderMcp();
          })
        );
    };
    void renderMcp();

    new Setting(containerEl).setName("Anonymisation (bac à sable)").setHeading();
    this.secret(
      "Mot de passe du dictionnaire",
      `Chiffre le dictionnaire de dé-anonymisation (« _Anonymisation.md ») des copies anonymisées de « ${s.sandboxFolder} ». Le même mot de passe est demandé pour dé-anonymiser : le changer rend illisibles les copies déjà faites avec l'ancien. ⚠ ne pas partager.`,
      s.anonymisationPassword,
      (v) => (s.anonymisationPassword = v),
      save
    );

    this.plugin.ui.settingsSection(containerEl, save); // pause + masquage du clic droit (si actif dans le code)
  }

  /** Section « Courriels » : choix Outlook / IMAP, puis les réglages du moyen choisi (l'écran est redessiné au changement). */
  private mailSettings(save: () => Promise<void>): void {
    const { containerEl } = this;
    const s = this.plugin.settings;
    const backend = mailBackendOf(s);
    new Setting(containerEl).setName("Fichiers à classer (dossier du Bureau)").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: `Les fichiers déposés dans ce dossier (scans, PDF, photos…) deviennent des pièces à classer dans « ${s.inboxFolder} », numérisées, au clic sur « ${s.inboxFolder} » (comme l'import des courriels) ou par la commande « Importer les fichiers du dossier du Bureau ». Les originaux sont déplacés dans son sous-dossier « Importés ».`,
    });
    new Setting(containerEl)
      .setName("Importer les fichiers du Bureau")
      .addToggle((t) =>
        t.setValue(s.desktopInboxEnabled).onChange(async (v) => {
          s.desktopInboxEnabled = v;
          await save();
          await ensureDesktopInbox(this.plugin);
        })
      );
    new Setting(containerEl)
      .setName("Dossier surveillé")
      .setDesc(`Chemin complet ; vide : ${watchedDir({ settings: { ...s, desktopInboxPath: "" } } as EActesPlugin)}`)
      .addText((t) =>
        t
          .setPlaceholder(DESKTOP_INBOX_NAME)
          .setValue(s.desktopInboxPath)
          .onChange(async (v) => {
            s.desktopInboxPath = v.trim();
            await save();
          })
      );

    new Setting(containerEl).setName("Courriels").setHeading();
    const choice = new Setting(containerEl)
      .setName("Messagerie")
      .setDesc("Utilisée par les commandes de courriel : préparation de l'envoi, vérification des envois, import dans la boîte de réception.");
    const group = choice.controlEl.createDiv({ cls: "lcm-radio-group", attr: { role: "radiogroup" } });
    for (const b of MAIL_BACKENDS) {
      const label = group.createEl("label", { cls: "lcm-radio" });
      const input = label.createEl("input", { attr: { type: "radio", name: "lcm-mail-backend", value: b.value } });
      input.checked = b.value === backend;
      label.appendText(b.label);
      input.addEventListener("change", async () => {
        if (!input.checked) return;
        s.importFolder = importFolderAfterSwitch(s.importFolder, backend, b.value);
        s.mailBackend = b.value;
        await save();
        this.display(); // affiche les réglages du moyen choisi
        this.plugin.scheduleMailFolders(); // dossiers de la nouvelle messagerie
      });
    }

    if (backend === "imap") this.imapSettings(save);
    else this.outlookMailSettings(save);
    this.mailFolderSettings(save);
    this.num("Taille max. des pièces jointes (Mo)", "Au-delà, une confirmation est demandée.", s.mailMaxMb, (n) => (s.mailMaxMb = n), save);
  }

  private outlookCalendarSettings(save: () => Promise<void>): void {
    const s = this.plugin.settings;
    new Setting(this.containerEl).setName("Agenda dans Outlook").setHeading();
    new Setting(this.containerEl)
      .setName("Synchroniser l'agenda avec Outlook")
      .setDesc(
        "Échéances et audiences actives copiées dans un calendrier Outlook dédié (Outlook classique, Windows), mises à jour à chaque changement quand Outlook est ouvert. Un seul rappel Outlook par rendez-vous : le prochain rappel de la note. Le réglage « Anonymiser l'export du calendrier » s'applique aussi."
      )
      .addToggle((t) =>
        t.setValue(s.outlookCalendarSync).onChange(async (v) => {
          s.outlookCalendarSync = v;
          await save();
        })
      );
    this.text("Nom du calendrier Outlook", "Sous-calendrier créé sous le calendrier par défaut. Seuls les rendez-vous créés par le plugin y sont modifiés ou retirés.", s.outlookCalendarName, (v) => (s.outlookCalendarName = v || "e-actes.app"), save);
  }

  private outlookMailSettings(save: () => Promise<void>): void {
    const s = this.plugin.settings;
    this.containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Le plugin prépare le message dans Outlook classique (compte par défaut, Windows). L'envoi se fait toujours en cliquant sur Envoyer dans Outlook.",
    });
    this.text(
      "Script Outlook",
      "Script PowerShell qui pilote Outlook. Laisser vide pour celui fourni avec le plugin (scripts/windows/outlook-envoi.ps1) ; sinon, chemin dans le coffre.",
      s.outlookScript,
      (v) => (s.outlookScript = v),
      save
    );
    this.num("Attente de l'envoi (minutes)", "Durée pendant laquelle le plugin guette l'envoi après avoir ouvert le message.", s.mailWaitMinutes, (n) => (s.mailWaitMinutes = n), save);
  }

  private imapSettings(save: () => Promise<void>): void {
    const s = this.plugin.settings;
    this.containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Envoi et réception par IMAP / SMTP. Les commandes de courriel et la synchronisation de l'agenda ne passent plus par Outlook.",
    });
    this.text("Serveur IMAP", "Réception et import, ex. imap.exemple.fr.", s.imapHost, (v) => (s.imapHost = v), save);
    this.security("Sécurité IMAP", "imap", save);
    this.port("Port IMAP", "Usuel : 993 en SSL/TLS, 143 en STARTTLS ou sans chiffrement.", s.imapPort, (n) => (s.imapPort = n), save);
    this.text("Serveur SMTP", "Envoi, ex. smtp.exemple.fr.", s.smtpHost, (v) => (s.smtpHost = v), save);
    this.security("Sécurité SMTP", "smtp", save);
    this.port("Port SMTP", "Usuel : 465 en SSL/TLS, 587 en STARTTLS, 25 sans chiffrement.", s.smtpPort, (n) => (s.smtpPort = n), save);
    this.text("Identifiant", "Nom d'utilisateur, souvent l'adresse électronique ; commun à IMAP et SMTP.", s.mailUser, (v) => (s.mailUser = v), save);
    new Setting(this.containerEl)
      .setName("Mot de passe")
      .setDesc("⚠ ne pas partager!")
      .addText((t) => {
        t.inputEl.type = "password";
        t.inputEl.autocomplete = "off";
        t.setValue(s.mailPassword).onChange(async (v) => {
          s.mailPassword = v; // pas de trim : un mot de passe peut commencer ou finir par une espace
          await save();
        });
      });
    this.text(
      "Adresse d'expédition",
      "Expéditeur des courriels envoyés, ex. « Me Dupont <dupont@cabinet.fr> ». Vide : l'identifiant, s'il est une adresse électronique.",
      s.mailFrom,
      (v) => (s.mailFrom = v),
      save
    );
  }

  /** Choix de la sécurité d'un serveur ; le port usuel suit (port personnalisé conservé), écran redessiné. */
  private security(name: string, server: MailServer, save: () => Promise<void>): void {
    const s = this.plugin.settings;
    const key = server === "imap" ? "imapSecurity" : "smtpSecurity";
    const portKey = server === "imap" ? "imapPort" : "smtpPort";
    const current = mailSecurityOf(s[key]);
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(current === "none" ? "⚠ Identifiant, mot de passe et messages circulent en clair sur le réseau." : "")
      .addDropdown((d) => {
        for (const x of MAIL_SECURITIES) d.addOption(x.value, x.label);
        d.setValue(current).onChange(async (v) => {
          const next = mailSecurityOf(v);
          s[portKey] = portAfterSecurityChange(server, s[portKey], current, next);
          s[key] = next;
          await save();
          this.display(); // port et avertissement mis à jour
        });
      });
  }

  private port(name: string, desc: string, value: number, set: (n: number) => void, save: () => Promise<void>): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(desc)
      .addText((t) => {
        t.inputEl.type = "number";
        t.setValue(String(value)).onChange(async (v) => {
          const n = parsePort(v);
          if (n !== null) {
            set(n);
            await save();
          }
        });
      });
  }

  /** Dossiers de la messagerie, communs à Outlook et IMAP : import vers « 00 A classer », courriels à envoyer. */
  private mailFolderSettings(save: () => Promise<void>): void {
    const s = this.plugin.settings;
    const where = mailBackendOf(s) === "imap" ? `Dossier IMAP, chemin complet avec « / » (par défaut ${defaultImportFolder("imap")})` : `Dossier Outlook, cherché dans tous les comptes (par défaut ${defaultImportFolder("outlook")})`;
    new Setting(this.containerEl).setName("Dossiers de la messagerie").setHeading();
    this.containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Créés dans la messagerie s'ils manquent : à la modification d'un nom ci-dessous, au démarrage (une fois par configuration) et à l'import. Rien n'est jamais renommé ni supprimé.",
    });
    this.folderText("Dossier à importer", `${where}. Ses courriels sont copiés dans « ${s.inboxFolder} ».`, s.importFolder, (v) => (s.importFolder = v), save);
    this.folderText("Sous-dossier « importés »", "Les courriels importés y sont déplacés, à l'intérieur du dossier ci-dessus. Rien n'est supprimé.", s.importDoneSubfolder, (v) => (s.importDoneSubfolder = v), save);
    this.folderText(
      "Dossier des courriels à envoyer",
      "Les courriels préparés depuis Obsidian y sont enregistrés comme brouillons et y restent tant que tu ne les as pas envoyés. Vide = aucun dossier (Outlook : simple fenêtre de rédaction).",
      s.toSendFolder,
      (v) => (s.toSendFolder = v),
      save
    );
    if (mailBackendOf(s) === "imap")
      this.folderText(
        "Dossier des courriels envoyés",
        "Dossier IMAP où une copie de chaque courriel envoyé depuis Obsidian est déposée (marquée lue), pour la retrouver dans ta messagerie. Vide = pas de copie.",
        s.sentFolder,
        (v) => (s.sentFolder = v),
        save
      );
    new Setting(this.containerEl)
      .setName("Vérifier les dossiers")
      .setDesc(mailBackendOf(s) === "imap" ? "Se connecte au serveur IMAP (teste aussi l'identifiant et le mot de passe) et crée les dossiers manquants." : "Ouvre Outlook au besoin et crée les dossiers manquants.")
      .addButton((b) =>
        b.setButtonText("Créer les dossiers manquants").onClick(async () => {
          b.setDisabled(true);
          try {
            await this.plugin.ensureMailFolders("manual");
          } finally {
            b.setDisabled(false);
          }
        })
      );
  }

  /** Nom de dossier de la messagerie : enregistré à la frappe, dossiers vérifiés quand on quitte le champ. */
  private folderText(name: string, desc: string, value: string, set: (v: string) => void, save: () => Promise<void>): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(desc)
      .addText((t) => {
        t.setValue(value).onChange(async (v) => {
          set(v.trim());
          await save();
        });
        t.inputEl.addEventListener("change", () => this.plugin.scheduleMailFolders());
      });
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

  /** Compte e-actes.app (src/auth/) : état, connexion dans le navigateur, déconnexion. */
  private accountSection(containerEl: HTMLElement, save: () => Promise<void>): void {
    const account = this.plugin.account;
    new Setting(containerEl).setName("Compte e-actes.app").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Donne accès aux services e-actes.app (OCR, puis outils juridiques). La connexion se fait dans votre navigateur : ce poste y est enregistré comme un appareil du compte (un appareil par coffre), sans mot de passe enregistré dans Obsidian.",
    });
    this.defaultLawyer(containerEl, save);
    const row = new Setting(containerEl).setName("État").setDesc("…");
    const render = async () => {
      row.controlEl.empty();
      if (!account.available) return void row.setDesc("Application de bureau seulement.");
      if (account.inProgress) {
        row.setDesc("Connexion en cours dans le navigateur…");
        row.addButton((b) => b.setButtonText("Annuler").onClick(() => account.cancelSignIn()));
        return;
      }
      const on = await account.isSignedIn();
      row.setDesc(on ? `Connecté${this.plugin.settings.authEnvironment === "local" ? " (pile locale)" : ""}. ` : "Non connecté. ");
      row.descEl.createEl("a", { text: "Mon compte sur le site", href: account.endpoints.accountPage });
      if (on) row.addButton((b) => b.setButtonText("Se déconnecter").onClick(() => void account.signOut()));
      else row.addButton((b) => b.setButtonText("Se connecter").setCta().onClick(() => {
        void account.signIn();
        void render();
      }));
    };
    this.offAccount?.();
    this.offAccount = account.onChange(() => void render());
    void render();
  }

  /**
   * « Avocat par défaut » (avocat_charge des nouveaux dossiers), choisi parmi les fiches de 40 Personnes/Avocats, ou
   * fiche à créer. Une fois choisi, l'identité de facturation du compte est publiée (src/billing-sync.ts) : à
   * défaut (hors connexion, refus), le bouton « Publier » relance l'envoi.
   */
  private defaultLawyer(containerEl: HTMLElement, save: () => Promise<void>): void {
    const s = this.plugin.settings;
    const row = new Setting(containerEl).setName("Avocat par défaut");
    const status = row.descEl.createDiv();
    const show = (text: string, publish: boolean) => {
      status.empty();
      status.appendText("Avocat du cabinet en charge des nouveaux dossiers ; son cabinet sert d'identité de facturation du compte. ");
      const name = s.avocatParDefaut.replace(/^\[\[|\]\]$/g, "").trim();
      if (name && !avocatFile(this.app, s, name)) {
        status.appendText(`Pas de fiche « ${name} » : `);
        status.createEl("a", { text: "créer la fiche", href: "#" }).addEventListener("click", (ev) => {
          ev.preventDefault();
          new NewPersonModal(this.plugin, "Avocats", () => void this.publishBilling(show), name).open();
        });
        status.appendText(". ");
      }
      if (text) status.createEl("div", { text });
      publishButton.buttonEl.toggle(publish);
    };
    let publishButton!: ButtonComponent;
    row.addText((t) => {
      t.setPlaceholder("Rechercher un avocat…").setValue(s.avocatParDefaut);
      const pick = async (v: string) => {
        if (v.trim() === s.avocatParDefaut) return;
        s.avocatParDefaut = v.trim();
        await save();
        await this.publishBilling(show);
      };
      new AvocatSuggest(this.app, t.inputEl, () => avocatNames(this.app, s), (n) => {
        t.setValue(n);
        void pick(n);
      });
      // à la sortie du champ, pas à chaque frappe
      t.inputEl.addEventListener("blur", () => void pick(t.getValue()));
    });
    row.addButton((b) => {
      publishButton = b;
      b.setButtonText("Publier").setTooltip("Envoyer l'identité de facturation au compte e-actes.app").onClick(() => void this.publishBilling(show));
    });
    const st = this.plugin.state;
    show(st.billingPublishedAt ? `Publiée sur le compte le ${st.billingPublishedAt}.` : "", !st.billingPublishedAt);
  }

  /** Publie l'identité de facturation ; `show(texte, bouton Publier affiché)`. */
  private async publishBilling(show: (text: string, publish: boolean) => void): Promise<void> {
    const s = this.plugin.settings;
    const file = avocatFile(this.app, s, s.avocatParDefaut.replace(/^\[\[|\]\]$/g, "").trim());
    const fiche = (file && this.app.metadataCache.getFileCache(file)?.frontmatter) || {};
    const { body, missing } = billingBody(s, fiche);
    if (!body) return show(`Non publiée : à compléter, ${missing.join(", ")}.`, true);
    show("Publication sur le compte…", false);
    const r = await this.plugin.account.publishBilling(body);
    if (r === "done") {
      const st = this.plugin.state;
      st.billingPublishedKey = billingKey(body);
      st.billingPublishedAt = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
      await this.plugin.saveSettings();
      await this.plugin.log("info", "compte", "identité de facturation publiée sur le compte");
      return show(`Publiée sur le compte le ${st.billingPublishedAt}.`, false);
    }
    const m = publishMessage(r);
    await this.plugin.log("warn", "compte", `identité de facturation : ${m.text}`);
    return show(m.text, m.retry);
  }

  hide(): void {
    this.offAccount?.();
    this.offAccount = undefined;
  }

  /** Facturation : identité du cabinet, délai et mentions imprimés sur les factures (src/facturation-emission.ts). */
  private facturationSettings(save: () => Promise<void>): void {
    const s = this.plugin.settings;
    new Setting(this.containerEl)
      .setName("Facturation")
      .setHeading()
      .setDesc("Identité du cabinet imprimée sur chaque facture émise et reprise dans la facture électronique (Factur-X). Raison sociale, adresse, code postal, ville et SIRET sont exigés pour émettre ; le n° de TVA aussi pour une facture avec TVA.");
    this.text("Raison sociale", "Nom du cabinet ou de l'avocat, tel qu'il doit figurer sur la facture.", s.cabinetRaisonSociale, (v) => (s.cabinetRaisonSociale = v), save);
    new Setting(this.containerEl)
      .setName("Adresse")
      .setDesc("Numéro et rue (complément sur une 2e ligne) ; code postal et ville dans les champs suivants.")
      .addTextArea((t) => {
        t.inputEl.rows = 3;
        t.setValue(s.cabinetAdresse).onChange(async (v) => {
          s.cabinetAdresse = v.trim();
          await save();
        });
      });
    this.text("Code postal", "Ex. 69003.", s.cabinetCodePostal, (v) => (s.cabinetCodePostal = v.trim()), save);
    this.text("Ville", "Ex. Lyon.", s.cabinetVille, (v) => (s.cabinetVille = v.trim()), save);
    this.text("SIRET", "14 chiffres (les 9 premiers, le SIREN, identifient le cabinet dans la facture électronique).", s.cabinetSiret, (v) => (s.cabinetSiret = v.replace(/\s+/g, "")), save);
    this.text("N° de TVA intracommunautaire", "Ex. FR12345678901.", s.cabinetTva, (v) => (s.cabinetTva = v), save);
    this.text("Barreau", "Ex. Lyon.", s.cabinetBarreau, (v) => (s.cabinetBarreau = v), save);
    this.text("IBAN", "Imprimé sur la facture pour le règlement par virement (facultatif).", s.cabinetIban, (v) => (s.cabinetIban = v), save);
    this.text("BIC", "Facultatif.", s.cabinetBic, (v) => (s.cabinetBic = v), save);
    this.text("Dernier n° émis hors du coffre", "Ex. 2026-0439 : dernière facture émise par un autre logiciel (REDACTES) pendant la transition. La numérotation du coffre continue après ce numéro (et après toutes les factures du coffre).", s.dernierNumeroExterne, (v) => (s.dernierNumeroExterne = v), save);
    this.num("Délai de paiement (jours)", "Date d'échéance = date d'émission + ce délai, sauf date d'échéance plus tardive saisie dans le brouillon.", s.delaiPaiementJours, (n) => (s.delaiPaiementJours = n), save);
    new Setting(this.containerEl)
      .setName("Mentions de la facture")
      .setDesc("Conditions de paiement, pénalités de retard, indemnité forfaitaire… Texte par défaut à faire vérifier par votre expert-comptable.")
      .addTextArea((t) => {
        t.inputEl.rows = 5;
        t.setValue(s.mentionsFacture).onChange(async (v) => {
          s.mentionsFacture = v.trim();
          await save();
        });
      });
    new Setting(this.containerEl)
      .setName("Message de relance")
      .setDesc("Courriel de « Relancer le client » (facture impayée), placé entre la formule d'appel et la formule finale. Variables : {numero} {date} {ttc} {echeance} {reste}.")
      .addTextArea((t) => {
        t.inputEl.rows = 5;
        t.setValue(s.modeleRelance).onChange(async (v) => {
          s.modeleRelance = v.trim();
          await save();
        });
      });
    this.text("Mention si TVA à 0 %", "Ajoutée quand le taux de TVA de la facture est 0 (franchise en base, exonération).", s.mentionTvaZero, (v) => (s.mentionTvaZero = v), save);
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

  /** Champ masqué (clé d'API, secret) : pas d'autocomplétion, espaces de début et de fin retirées. */
  private secret(name: string, desc: string, value: string, set: (v: string) => void, save: () => Promise<void>): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(desc)
      .addText((t) => {
        t.inputEl.type = "password";
        t.inputEl.autocomplete = "off";
        t.setValue(value).onChange(async (v) => {
          set(v.trim());
          await save();
        });
      });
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

import { backupSection } from "./backup/ui";
import { billingBody, billingKey, publishMessage } from "./billing-sync";
import { cabinetFromFiche } from "./cabinet";
import { NewPersonModal, avocatFile, avocatNames, defaultLawyerName } from "./annuaire";
import { ListSuggest } from "./suggest";
import { DESKTOP_INBOX_NAME, ensureDesktopInbox, watchedDir } from "./desktop-inbox-path";
import { App, ButtonComponent, Modal, Notice, PluginSettingTab, Setting, TFile, normalizePath } from "obsidian";
import { ROUTER_ACCOUNT_PAGE, routerStateText } from "./llm-router";
import { OPENCODE_BACKEND } from "./copilot";
import type AlexPlugin from "./main";
import { ARBORESCENCE, ARBORESCENCE_KEYS, Arborescence } from "./arborescence";
import { OCR_LANGUAGES, ocrLanguageOf } from "./ocr-languages";
import { mcpOf, renderAssistantCheck } from "./ui/assistant-panel";

/**
 * Réglages du plugin (onglet des réglages, data.json). Les emplacements du coffre (dossiers système) n'en sont pas :
 * ils sont fixes, dans src/arborescence.ts ; LcmSettings les inclut (toujours égaux à ARBORESCENCE) pour que le code
 * les lise au même endroit (`settings.casesFolder`…).
 */
/** Moyen d'envoi et de réception des courriels : Outlook classique piloté sous Windows, ou serveur IMAP/SMTP. */
export type MailBackend = "outlook" | "imap";
export const MAIL_BACKENDS: { value: MailBackend; label: string }[] = [
  { value: "outlook", label: "Outlook local" },
  { value: "imap", label: "IMAP / SMTP" },
];

/** Moyen de messagerie des réglages ; valeur inconnue (data.json modifié à la main) → Outlook. (fonction pure, testée) */
/**
 * Agent de l'assistant dans Copilot : Claude Code (compte Claude), ou OpenCode avec un modèle compatible OpenAI
 * (Mistral Large, ou tout fournisseur au format OpenAI) configuré dans Copilot.
 */
export type AssistantAgent = "claude" | "opencode";
/** Agent réglé ; OpenCode (agent par défaut du coffre de départ) si la valeur est inconnue. (fonction pure) */
export const assistantAgentOf = (s: Pick<LcmSettings, "assistantAgent">): AssistantAgent => (s.assistantAgent === "claude" ? "claude" : "opencode");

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
  /** Facturation (src/facturation-emission.ts). L'identité du cabinet est dans la fiche de l'avocat par défaut (src/cabinet.ts). */
  /** Dernier n° de facture émis hors du coffre (REDACTES pendant la transition, AAAA-NNNN) : la numérotation continue après. */
  dernierNumeroExterne: string;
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
   * Compte alex-app.fr : « production » ou « local » (pile docker compose des dépôts alex-app.fr / mcp.alex-app.fr ;
   * développement). Pas dans l'onglet des réglages : data.json (DEVELOPER.md).
   */
  authEnvironment: "production" | "local";
  /**
   * OCR automatique des nouvelles pièces (src/ocr.ts registerAutoOcr) : avec le compte alex-app.fr connecté, le
   * fichier principal de chaque nouvelle pièce est envoyé au service. Les courriels sont toujours convertis sur le poste.
   */
  ocrAuto: boolean;
  /** Langue des documents envoyés à l'OCR (code de OCR_LANGUAGES, `fr` par défaut) ; modifiable à chaque envoi manuel. */
  ocrLanguage: string;
  /** Dossier « A classer Alex » du Bureau importé dans « 00 A classer » (src/desktop-inbox.ts). */
  desktopInboxEnabled: boolean;
  /** Dossier surveillé, chemin absolu ; vide : « <Bureau>/A classer Alex ». */
  desktopInboxPath: string;
  /**
   * Restreint l'assistant (Claude Code, lancé par Copilot) au bac à sable : règles deny de .claude/settings.json
   * (src/vault-init/claude-permissions.ts). Nom de clé d'origine (assistant Claudian) gardé : data.json, sauvegarde.
   */
  claudianSandboxOnly: boolean;
  /**
   * Outils juridiques (mcp.alex-app.fr) pour l'assistant : serveur « Alex » déclaré à Claude Code pour ce coffre, sans
   * secret ; Claude Code s'y connecte avec le compte alex-app.fr (src/assistant-mcp.ts, src/vault-init/mcp-config.ts).
   */
  assistantMcp: boolean;
  /**
   * Recherches BODACC depuis le bac à sable (src/anonymisation/relais-bodacc.ts) : le relais remplace les jetons des
   * copies par les vrais noms avant l'appel des outils bodacc_* et ré-anonymise la réponse. Effectif avec la restriction
   * au bac à sable et les outils juridiques. Actif par défaut (choix du cabinet) : les clés des copies sont écrites
   * dans le dossier du plugin, lisibles par un assistant qui a Bash.
   */
  relaisBodacc: boolean;
  /**
   * Avec la restriction au bac à sable : l'assistant peut demander l'anonymisation d'un dossier (accès refusé) et la
   * dé-anonymisation d'une copie par une adresse obsidian://alex (src/anonymisation/demandes.ts). Chaque demande est
   * confirmée par l'utilisateur dans Obsidian ; la dé-anonymisation garde sa fenêtre de validation.
   */
  demandesAssistant: boolean;
  /** Agent de l'assistant dans Copilot (src/assistant-check.ts) : guide la liste de vérification. */
  assistantAgent: AssistantAgent;
  /**
   * Agent apporté par le cabinet (« Amenez votre propre agent » : Claude Code, ou OpenCode avec sa clé API) plutôt
   * que le modèle proposé par alex-app.fr (OpenCode avec le fournisseur « alex-app.fr », src/llm-router.ts).
   */
  assistantByo: boolean;
  /**
   * Enregistreur Plaud (plaud.ai) pour l'assistant : serveur MCP « plaud » déclaré à Claude Code et OpenCode. Désactivé
   * par défaut : les enregistrements sont des données des dossiers, NON anonymisées, hébergées par Plaud.
   */
  plaudMcp: boolean;
  /** Skills du plugin supprimées par le cabinet : jamais recréées (src/vault-init/skills.ts ; partagé entre les postes). */
  skillsRemoved: string[];
  /** Modèles du CNB supprimés par le cabinet (chemins relatifs) : jamais recréés (src/vault-init/modeles-cnb.ts ; partagé). */
  modelesRemoved: string[];
  /** Restriction au bac à sable : Notes/ de chaque dossier de 10 Dossiers lisible et modifiable par l'assistant. */
  claudianCaseNotes: boolean;
  /**
   * Mot de passe du dictionnaire des copies anonymisées (bac à sable), ENREGISTRÉ EN CLAIR dans data.json : tiré au
   * hasard et jamais affiché (Onboarding.ensureAnonymisationPassword), partagé entre les postes par la sauvegarde.
   */
  anonymisationPassword: string;
}

export const DEFAULT_SETTINGS: LcmSettings = {
  ...ARBORESCENCE,
  sofficePath: "",
  rappelsFatale: [0],
  rappelsImportante: [0],
  rappelsInterne: [0],
  rappelsAudience: [1],
  checkIntervalMinutes: 60,
  icsEnabled: true,
  icsPath: ".agenda.ics", // racine du coffre, fichier caché (absent de l'explorateur)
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
  dernierNumeroExterne: "",
  // texte par défaut À FAIRE VÉRIFIER par le cabinet (expert-comptable) : CGI, art. 293 B (franchise en base de TVA)
  mentionTvaZero: "TVA non applicable, art. 293 B du CGI.",
  paused: false,
  hideNavButtons: false,
  hiddenFiles: "", // en plus de CLAUDE.md, AGENTS.md et copilot/, toujours masqués (ALWAYS_HIDDEN, ui/explorer-css.ts)
  folderIcons: true,
  casesReverseSort: true,
  showAllCases: true,
  propertiesCollapsed: true,
  outlookCalendarSync: true,
  outlookCalendarName: "alex-app.fr",
  authEnvironment: "production",
  ocrAuto: true,
  ocrLanguage: "fr",
  desktopInboxEnabled: true,
  desktopInboxPath: "",
  claudianSandboxOnly: true, // par défaut : l'assistant limité aux copies anonymisées (secret professionnel)
  assistantMcp: true,
  relaisBodacc: true,
  demandesAssistant: true,
  assistantAgent: "opencode", // coffre de départ : Copilot réglé sur OpenCode (starter-vault.json)
  assistantByo: false, // modèle proposé par alex-app.fr
  skillsRemoved: [],
  modelesRemoved: [],
  plaudMcp: false,
  claudianCaseNotes: true, // … et aux Notes des dossiers (demande du cabinet, 2026-12-15)
  anonymisationPassword: "",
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

/** Fenêtre de confirmation du changement : « Annuler » ou « Changer ». */
function confirmLawyerChange(app: App, text: string): Promise<boolean> {
  return new Promise((resolve) => {
    const m = new Modal(app);
    let ok = false;
    m.titleEl.setText("Avocat par défaut");
    m.contentEl.createEl("p", { text });
    new Setting(m.contentEl)
      .addButton((b) => b.setButtonText("Annuler").onClick(() => m.close()))
      .addButton((b) =>
        b
          .setButtonText("Changer")
          .setWarning()
          .onClick(() => {
            ok = true;
            m.close();
          })
      );
    m.onClose = () => resolve(ok);
    m.open();
  });
}

/** Question posée avant de changer l'avocat par défaut (sa fiche porte l'identité du cabinet). (fonction pure, testée) */
export function lawyerChangeText(current: string, next: string, nextHasFiche: boolean): string {
  const effect = "Sa fiche porte l'identité du cabinet : factures et facturation du compte.";
  if (!next) return `Retirer « ${current} » comme avocat par défaut ? ${effect} Sans avocat par défaut, les factures ne peuvent plus être émises.`;
  return `Remplacer « ${current} » par « ${next} » comme avocat par défaut ? ${effect}${nextHasFiche ? "" : ` Il n'y a pas encore de fiche « ${next} » : il faudra la créer.`}`;
}

export class LcmSettingTab extends PluginSettingTab {
  private offAccount?: () => void;
  private offRouter?: () => void;
  private offBackup?: () => void;
  constructor(app: App, private plugin: AlexPlugin) {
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

    // compte alex-app.fr en premier : il donne accès aux services (OCR, outils juridiques)
    this.accountSection(containerEl, save);
    // sauvegarde chiffrée du coffre (src/backup/ui.ts) : selon l'offre du compte et l'autorisation de ce poste
    this.offBackup?.();
    this.offBackup = backupSection(containerEl, this.plugin, () => this.display());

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
      "Chemin dans le coffre (par défaut .agenda.ics à la racine, caché dans l'explorateur) ou chemin absolu (ex. C:\\Users\\moi\\OneDrive\\agenda.ics) pour un abonnement depuis Outlook ou Google.",
      s.icsPath,
      (v) => (s.icsPath = v),
      save
    );

    this.mailSettings(save);

    if (mailBackendOf(s) === "outlook") this.outlookCalendarSettings(save); // agenda Outlook : seulement avec Outlook local

    new Setting(containerEl).setName("OCR (ocr.alex-app.fr)").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Reconnaissance de texte des documents (PDF, Word, images) par le service ocr.alex-app.fr, avec le compte alex-app.fr (section ci-dessus). Les courriels (.eml, .reml, .msg) sont convertis sur ce poste, sans compte.",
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

    new Setting(containerEl).setName("Assistant").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Assistant IA : plugin Copilot, avec l'agent Claude Code (compte Claude) ou OpenCode (modèle compatible OpenAI : Mistral…). Les protections ci-dessous sont écrites pour ces deux agents (.claude/settings.json, .opencode/opencode.json) ; avec un autre agent de Copilot (Codex), elles ne s'appliquent pas.",
    });
    const check = containerEl.createDiv({ cls: "lcm-assistant-check" });
    void renderAssistantCheck(this.plugin, check);
    new Setting(containerEl)
      .setName("Configuration initiale terminée")
      .setDesc(
        "Tant qu'elle ne l'est pas, l'assistant de configuration s'ouvre au démarrage. Décocher pour la relancer."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.state.onboardingDone).onChange(async (v) => {
          this.plugin.state.onboardingDone = v;
          await save();
          await this.plugin.onboarding.changed();
        })
      );
    new Setting(containerEl)
      .setName("Restreindre l'assistant au bac à sable")
      .setDesc(
        "L'assistant ne peut plus lire ni modifier que 15 Bac à sable (copies anonymisées) et 60 Documentation (Bash et la recherche web restent permis ; AGENTS.md lui interdit Bash pour lire ailleurs). Règles écrites dans .claude/settings.json (Claude Code) et .opencode/opencode.json (OpenCode : lecture refusée, écriture au moins demandée) ; vos propres règles sont conservées. Ouvrir une nouvelle conversation dans Copilot après un changement."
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
        "Avec la restriction : l'assistant peut aussi lire et écrire dans 10 Dossiers/<dossier>/Notes/ (notes NON anonymisées). Le reste des dossiers (_Dossier.md, actes, pièces, correspondance, agenda) reste refusé. Ouvrir une nouvelle conversation dans Copilot après un changement."
      )
      .addToggle((t) =>
        t.setValue(s.claudianCaseNotes).onChange(async (v) => {
          s.claudianCaseNotes = v;
          await save();
          await this.plugin.vaultInit.applyClaudeRestriction();
        })
      );
    new Setting(containerEl)
      .setName("Outils juridiques pour l'assistant (Légifrance, Judilibre)")
      .setDesc(
        "Donne à l'assistant le serveur « Alex » (mcp.alex-app.fr), déclaré pour ce coffre à Claude Code et à OpenCode, sans mot de passe ni jeton dans le coffre. Seules des références et des questions de droit y sont envoyées (AGENTS.md, règle 6). L'assistant a sa propre connexion au compte alex-app.fr (un appareil « Assistant IA »), limitée aux outils juridiques."
      )
      .addToggle((t) =>
        t.setValue(s.assistantMcp).onChange(async (v) => {
          s.assistantMcp = v;
          await save();
          await this.plugin.assistantMcp.apply();
          await this.plugin.vaultInit.applyOpencodeMcp();
          void renderAssistantCheck(this.plugin, check);
        })
      );
    new Setting(containerEl)
      .setName("Recherches BODACC depuis le bac à sable")
      .setDesc(
        "Avec la restriction au bac à sable et les outils juridiques : l'assistant interroge le BODACC avec les jetons de la copie anonymisée (EFL_7). Le plugin remplace les jetons par les vrais noms juste avant l'appel, demande au serveur de masquer les personnes physiques et remplace les noms de la réponse par des jetons : le vrai nom ne passe jamais par le modèle (Claude Code et OpenCode). Les clés des copies sont écrites dans le dossier du plugin (.obsidian) : un assistant qui utilise Bash pourrait les lire. Ouvrir une nouvelle conversation après un changement."
      )
      .addToggle((t) =>
        t.setValue(s.relaisBodacc).onChange(async (v) => {
          s.relaisBodacc = v;
          await save();
          await this.plugin.vaultInit.applyClaudeRestriction(false);
          new Notice(v ? "Recherches BODACC depuis le bac à sable activées : ouvrir une nouvelle conversation." : "Recherches BODACC depuis le bac à sable désactivées.");
        })
      );
    new Setting(containerEl)
      .setName("Anonymisation à la demande de l'assistant")
      .setDesc(
        "Avec la restriction au bac à sable : quand l'accès à un dossier lui est refusé, l'assistant demande sa copie anonymisée (par son numéro, 2025-022) et reprend le travail dedans ; à votre demande, il lance la dé-anonymisation d'une copie. Chaque demande s'affiche ici pour confirmation ; la dé-anonymisation garde sa fenêtre de validation. Ouvrir une nouvelle conversation après un changement."
      )
      .addToggle((t) =>
        t.setValue(s.demandesAssistant).onChange(async (v) => {
          s.demandesAssistant = v;
          await save();
          await this.plugin.vaultInit.applyClaudeRestriction(false);
        })
      );
    new Setting(containerEl)
      .setName("Enregistreur Plaud (plaud.ai)")
      .setDesc(
        "Donne à l'assistant vos enregistrements et transcriptions Plaud (serveur MCP officiel mcp.plaud.ai, connexion à votre compte Plaud). Attention : ce sont des conversations du cabinet, NON anonymisées, hébergées par Plaud ; l'assistant y accède même avec la restriction au bac à sable, et ce qu'il lit part chez le fournisseur du modèle. Ouvrir une nouvelle conversation après un changement."
      )
      .addToggle((t) =>
        t.setValue(s.plaudMcp).onChange(async (v) => {
          s.plaudMcp = v;
          await save();
          await this.plugin.assistantMcp.apply();
          await this.plugin.vaultInit.run(false); // dossier des dictées, règles d'accès (Claude Code, OpenCode)
          void renderAssistantCheck(this.plugin, check);
        })
      );
    const mcpRow = new Setting(containerEl).setName("Déconnecter l'assistant des outils juridiques");
    mcpRow.addButton((b) =>
      b.setButtonText("Déconnecter").onClick(async () => {
        await mcpOf(this.plugin).logout();
        void renderAssistantCheck(this.plugin, check);
      })
    );

    // mot de passe des copies anonymisées : tiré au hasard, jamais affiché (Onboarding.ensureAnonymisationPassword)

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
      .setDesc(`Chemin complet ; vide : ${watchedDir({ settings: { ...s, desktopInboxPath: "" } } as AlexPlugin)}`)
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
        "Échéances et audiences actives copiées dans un calendrier Outlook dédié (Outlook classique, Windows), mises à jour à chaque changement quand Outlook est ouvert. Un seul rappel Outlook par rendez-vous : le prochain rappel de la note."
      )
      .addToggle((t) =>
        t.setValue(s.outlookCalendarSync).onChange(async (v) => {
          s.outlookCalendarSync = v;
          await save();
        })
      );
    this.text("Nom du calendrier Outlook", "Sous-calendrier créé sous le calendrier par défaut. Seuls les rendez-vous créés par le plugin y sont modifiés ou retirés.", s.outlookCalendarName, (v) => (s.outlookCalendarName = v || "alex-app.fr"), save);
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

  /** Compte alex-app.fr (src/auth/) : état, connexion dans le navigateur, déconnexion. */
  private accountSection(containerEl: HTMLElement, save: () => Promise<void>): void {
    const account = this.plugin.account;
    new Setting(containerEl).setName("Compte alex-app.fr").setHeading();
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Donne accès aux services alex-app.fr (OCR, puis outils juridiques). La connexion se fait dans votre navigateur : ce poste y est enregistré comme un appareil du compte (un appareil par coffre), sans mot de passe enregistré dans Obsidian.",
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
    this.llmRouterRow(containerEl);
  }

  /** Assistant IA de l'abonnement (src/llm-router.ts) : état de la configuration de Copilot, reprise à la demande. */
  private llmRouterRow(containerEl: HTMLElement): void {
    const router = this.plugin.llmRouter;
    const row = new Setting(containerEl).setName("Assistant IA alex-app.fr");
    const render = () => {
      row.controlEl.empty();
      const st = router.last;
      row.setDesc(st ? routerStateText(st) : "Copilot est configuré automatiquement quand ce poste est connecté et que votre offre inclut l'IA.");
      if (st?.kind === "needs-consent")
        row.addButton((b) => b.setButtonText("Autoriser l'assistant IA").setCta().onClick(() => {
          row.setDesc("Autorisation en cours dans le navigateur…");
          void router.authorize();
        }));
      const page = `${this.plugin.account.endpoints.accountPage}${ROUTER_ACCOUNT_PAGE}`;
      if (st?.kind === "not-included") row.descEl.createEl("a", { text: " Voir les offres", href: page });
      if (st?.kind === "too-many-keys") row.addButton((b) => b.setButtonText("Gérer mes clés").setCta().onClick(() => window.open(page)));
      if (st?.kind === "ready" && st.backend !== OPENCODE_BACKEND)
        row.addButton((b) => b.setButtonText("Utiliser OpenCode").onClick(async () => {
          const err = await this.plugin.copilot.setBackend("opencode");
          if (err) new Notice(`Copilot : ${err}`);
          void router.provision();
        }));
      row.addButton((b) => b.setButtonText("Configurer Copilot").onClick(() => {
        row.setDesc("Vérification…");
        void router.provision();
      }));
    };
    this.offRouter?.();
    this.offRouter = router.onChange(render);
    render();
  }

  /**
   * « Avocat par défaut » (avocat_charge des nouveaux dossiers) : champ de recherche parmi les fiches de
   * 40 Personnes/Avocats, ou fiche à créer. Sa fiche porte l'identité du cabinet (factures, src/cabinet.ts) ; une
   * fois choisi, l'identité de facturation du compte est publiée (src/billing-sync.ts) : à défaut (hors connexion,
   * refus, fiche incomplète), le bouton « Publier » relance l'envoi.
   */
  private defaultLawyer(containerEl: HTMLElement, save: () => Promise<void>): void {
    const s = this.plugin.settings;
    const row = new Setting(containerEl).setName("Avocat par défaut");
    row.settingEl.addClass("lcm-default-lawyer");
    // texte et état sur une ligne à part, sous le nom et le champ (pleine largeur)
    const status = row.settingEl.createDiv({ cls: "setting-item-description lcm-default-lawyer-status" });
    const show = (text: string, publish: boolean) => {
      status.empty();
      status.appendText("Avocat du cabinet en charge des nouveaux dossiers. Sa fiche porte l'identité du cabinet : factures et facturation du compte. ");
      const name = defaultLawyerName(s);
      const file = avocatFile(this.app, s);
      if (file) {
        status.createEl("a", { text: "Ouvrir la fiche", href: "#" }).addEventListener("click", (ev) => {
          ev.preventDefault();
          void this.app.workspace.getLeaf(true).openFile(file);
        });
        status.appendText(". ");
      } else if (name) {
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
    row.addSearch((t) => {
      t.setPlaceholder("Rechercher une fiche d'avocat…").setValue(defaultLawyerName(s));
      // un changement (autre fiche, effacement) se confirme ; pendant la question, le champ perd le focus : ignoré
      let asking = false;
      const pick = async (v: string) => {
        const current = defaultLawyerName(s);
        const next = v.trim();
        if (asking || next === current) return;
        if (current) {
          asking = true;
          const ok = await confirmLawyerChange(this.app, lawyerChangeText(current, next, !!next && !!avocatFile(this.app, s, next)));
          asking = false;
          if (!ok) return void t.setValue(current);
        }
        s.avocatParDefaut = next;
        await save();
        await this.publishBilling(show);
      };
      new ListSuggest(this.app, t.inputEl, () => avocatNames(this.app, s), (n) => {
        t.setValue(n);
        void pick(n);
      });
      // à la sortie du champ (pas à chaque frappe), ou effacé par la croix du champ
      t.inputEl.addEventListener("blur", () => void pick(t.getValue()));
      t.clearButtonEl.addEventListener("click", () => void pick(""));
    });
    row.addButton((b) => {
      publishButton = b;
      b.setButtonText("Publier").setTooltip("Envoyer l'identité de facturation au compte alex-app.fr").onClick(() => void this.publishBilling(show));
    });
    const st = this.plugin.state;
    show(st.billingPublishedAt ? `Publiée sur le compte le ${st.billingPublishedAt}.` : "", !st.billingPublishedAt);
  }

  /** Publie l'identité de facturation ; `show(texte, bouton Publier affiché)`. */
  private async publishBilling(show: (text: string, publish: boolean) => void): Promise<void> {
    const file = avocatFile(this.app, this.plugin.settings);
    if (!file) return show("Non publiée : choisissez la fiche de l'avocat par défaut.", true);
    const { body, missing } = billingBody(cabinetFromFiche(this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}));
    if (!body) return show(`Non publiée : à compléter ou corriger dans la fiche, ${missing.join(", ")}.`, true);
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
    this.offRouter?.();
    this.offRouter = undefined;
    this.offBackup?.();
    this.offBackup = undefined;
  }

  /** Facturation : numérotation, délai et mentions imprimés sur les factures (src/facturation-emission.ts). */
  private facturationSettings(save: () => Promise<void>): void {
    const s = this.plugin.settings;
    new Setting(this.containerEl)
      .setName("Facturation")
      .setHeading()
      .setDesc("L'identité du cabinet imprimée sur chaque facture et reprise dans la facture électronique (Factur-X) vient de la fiche de l'avocat par défaut (section « Compte alex-app.fr ») : propriétés cabinet, adresse, code_postal, ville, siret, barreau, et tva_intracommunautaire pour une facture avec TVA ; iban et bic facultatifs. Le délai de paiement, les mentions de la facture et le message de relance sont dans le modèle de facture (60 Documentation/Modèles/Factures/Facture.md), propriétés delai_paiement_jours, mentions_facture et message_relance.");
    this.text("Dernier n° émis hors du coffre", "Ex. 2026-0439 : dernière facture émise par un autre logiciel (REDACTES) pendant la transition. La numérotation du coffre continue après ce numéro (et après toutes les factures du coffre).", s.dernierNumeroExterne, (v) => (s.dernierNumeroExterne = v), save);
    new Setting(this.containerEl)
      .setName("Modes d'honoraires")
      .setDesc("Valeurs proposées pour « mode_honoraires » des dossiers, une par ligne.")
      .addTextArea((t) => {
        t.inputEl.rows = 4;
        t.setValue(s.modesHonoraires).onChange(async (v) => {
          s.modesHonoraires = v;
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

import { Notice, Plugin, normalizePath } from "obsidian";
import { DEFAULT_SETTINGS, LcmSettings, knownSettings, persistedSettings } from "../settings";
import type { Journal } from "./journal";
import { onboardingMissing } from "../onboarding-checklist";
import { hasSecretStorage } from "../auth/storage";

/**
 * Mots de passe gardés dans le trousseau d'Obsidian (`app.secretStorage`, chiffré par le système), jamais en clair
 * dans data.json : mot de passe de la messagerie IMAP / SMTP, mot de passe des copies anonymisées. En mémoire, ils
 * restent dans `settings` (lus au chargement, écrits à l'enregistrement), la sauvegarde chiffrée les partage comme
 * avant. Une valeur encore présente dans data.json (version précédente, ou écrite par l'assistant pendant la
 * configuration initiale) est reprise puis retirée du fichier. Obsidian sans trousseau (avant 1.11.4) : data.json.
 */
export const SECRET_SETTINGS = ["mailPassword", "anonymisationPassword"] as const;

/** Identifiant du secret d'un réglage, propre au coffre (le trousseau est commun à tous les coffres). (fonction pure, testée) */
export const settingSecretId = (key: (typeof SECRET_SETTINGS)[number], vaultId: string): string =>
  `alex-${key === "mailPassword" ? "mail" : "anon"}-${vaultId.toLowerCase().replace(/[^a-z0-9-]/g, "")}`;

const hasKey = (o: unknown, k: string) => !!o && typeof o === "object" && k in o;

/**
 * État mémorisé par le plugin lui-même (pas des réglages : jamais affiché dans l'onglet des réglages).
 */
export interface PluginState {
  /** Dernier résultat signalé du diagnostic de l'interface (version d'Obsidian + éléments absents ; ui/diagnostic.ts). */
  diagnosticSignature: string;
  /** Dernier modèle Word utilisé à l'export (proposé en premier ; src/export/). */
  lastExportTemplate: string;
  /** Dernier modèle Word utilisé pour une facture (src/facturation-emission.ts). */
  lastInvoiceTemplate: string;
  /** Réglages d'Obsidian déjà appliqués une fois au démarrage (vault-init VAULT_CONFIG) : pas réimposés ensuite. */
  vaultConfigApplied: string[];
  /** Configuration des dossiers de la messagerie déjà vérifiée avec succès (src/mail-folders.ts) : pas revérifiée au démarrage. */
  mailFoldersSignature: string;
  /**
   * Identifiant d'appareil du compte alex-app.fr pour ce coffre (aléatoire, créé à la première connexion) : nomme la
   * clé DPoP (IndexedDB) et le jeton de rafraîchissement (secrets d'Obsidian) de ce coffre (src/auth/storage.ts).
   */
  authDeviceId: string;
  /** Connexion au compte perdue (expirée, appareil retiré…) : la raison, jusqu'à la reconnexion (src/auth/reconnect.ts). */
  authLost: string;
  /** Règles deny posées par le plugin dans .claude/settings.json (restriction au bac à sable), pour les retirer. */
  claudeRules: string[];
  /** Règles allow posées par le plugin dans .claude/settings.json pendant la configuration initiale, pour les retirer. */
  claudeAllowRules: string[];
  /** Règles posées par le plugin dans .opencode/opencode.json (JSON de chaque règle), pour les retirer. */
  opencodeRules: string[];
  /**
   * Fichiers fournis par le plugin (skills, modèles du CNB) : chemin → empreinte de ce qu'il a écrit (mis à jour
   * seulement s'ils sont intacts ; src/vault-init/skills.ts, src/vault-init/modeles-cnb.ts).
   */
  skillHashes: Record<string, string>;
  /**
   * Configuration initiale terminée (assistant de configuration, src/onboarding-wizard.ts, ou réglage) : sinon
   * l'assistant de configuration s'ouvre au démarrage. Absent de data.json : calculé au chargement (terminée si tous les
   * éléments de la liste sont renseignés).
   */
  onboardingDone: boolean;
  /**
   * Relais BODACC du bac à sable activé une fois d'office (réglage `relaisBodacc`, actif par défaut depuis 0.18.1 ;
   * désactivé auparavant sans choix du cabinet) : ensuite, le choix du cabinet est respecté.
   */
  relaisBodaccParDefaut: boolean;
  /** Sauvegarde activée sur ce coffre (src/backup/). */
  backupEnabled: boolean;
  /**
   * Identité du coffre sauvegardé (`vaultId` du miroir, BACKUP-SPEC.md §7.1) : dans data.json, donc copiée avec le
   * dossier du coffre ; vide tant que le coffre n'est relié à aucun miroir.
   */
  backupVaultId: string;
  /** Date d'activation de la sauvegarde sur ce coffre (AAAA-MM-JJ) : rythme des rappels du chiffrement du disque. */
  backupActivatedAt: string;
  /** Dernier rappel du chiffrement du disque (AAAA-MM-JJ). */
  backupDiskRemindedAt: string;
  /** Dossier cloud accepté à l'activation (« Je comprends le risque ») ; un autre, détecté ensuite, met en pause. */
  backupCloudAccepted: string;
  /**
   * Identifiant de l'emplacement du coffre à l'activation (`app.appId`) : un dossier de coffre copié garde data.json
   * (et `backupVaultId`) mais pas cet identifiant : la copie est détectée (BACKUP-SPEC.md §7.1).
   */
  backupAppId: string;
  /** Identité de facturation publiée sur le compte (src/billing-sync.ts) : empreinte et date du dernier envoi réussi. */
  billingPublishedKey: string;
  billingPublishedAt: string;
}

export const DEFAULT_STATE: PluginState = {
  diagnosticSignature: "",
  lastExportTemplate: "",
  lastInvoiceTemplate: "",
  vaultConfigApplied: [],
  mailFoldersSignature: "",
  authDeviceId: "",
  authLost: "",
  claudeRules: [],
  claudeAllowRules: [],
  opencodeRules: [],
  skillHashes: {},
  onboardingDone: false,
  relaisBodaccParDefaut: false,
  backupEnabled: false,
  backupVaultId: "",
  backupActivatedAt: "",
  backupDiskRemindedAt: "",
  backupCloudAccepted: "",
  backupAppId: "",
  billingPublishedKey: "",
  billingPublishedAt: "",
};

/** Contenu de data.json. */
interface PluginData {
  /** Sans les emplacements du coffre (src/arborescence.ts). */
  settings: Partial<LcmSettings>;
  /** Rappels déjà affichés : clé → date d'affichage (AAAA-MM-JJ). */
  notified: Record<string, string>;
  state: PluginState;
}

/**
 * État à partir de data.json : section `state`, sinon les mêmes clés rangées dans `settings` par une version
 * antérieure (avant la séparation réglages / état) ; clés inconnues ignorées. (fonction pure, testée)
 */
export function loadState(rawState: unknown, rawSettings: unknown): PluginState {
  const st = (rawState && typeof rawState === "object" ? rawState : {}) as Record<string, unknown>;
  const old = (rawSettings && typeof rawSettings === "object" ? rawSettings : {}) as Record<string, unknown>;
  const pick = (k: keyof PluginState) => (k in st ? st[k] : old[k]);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const list = pick("vaultConfigApplied");
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    diagnosticSignature: str(pick("diagnosticSignature")),
    lastExportTemplate: str(pick("lastExportTemplate")),
    lastInvoiceTemplate: str(st.lastInvoiceTemplate),
    vaultConfigApplied: Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [],
    mailFoldersSignature: str(st.mailFoldersSignature),
    authDeviceId: /^[0-9a-f]{32}$/.test(str(st.authDeviceId)) ? str(st.authDeviceId) : "",
    authLost: str(st.authLost),
    claudeRules: strings(st.claudeRules),
    claudeAllowRules: strings(st.claudeAllowRules),
    opencodeRules: strings(st.opencodeRules),
    skillHashes:
      st.skillHashes && typeof st.skillHashes === "object" && !Array.isArray(st.skillHashes)
        ? Object.fromEntries(Object.entries(st.skillHashes as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"))
        : {},
    onboardingDone: st.onboardingDone === true,
    relaisBodaccParDefaut: st.relaisBodaccParDefaut === true,
    backupEnabled: st.backupEnabled === true,
    backupVaultId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(str(st.backupVaultId)) ? str(st.backupVaultId) : "",
    backupActivatedAt: /^\d{4}-\d{2}-\d{2}$/.test(str(st.backupActivatedAt)) ? str(st.backupActivatedAt) : "",
    backupDiskRemindedAt: /^\d{4}-\d{2}-\d{2}$/.test(str(st.backupDiskRemindedAt)) ? str(st.backupDiskRemindedAt) : "",
    backupCloudAccepted: str(st.backupCloudAccepted),
    backupAppId: str(st.backupAppId),
    billingPublishedKey: str(st.billingPublishedKey),
    billingPublishedAt: str(st.billingPublishedAt),
  };
}

/**
 * Clés retirées de data.json (réglages et état) : identifiants PISTE (secret enregistré en clair), ancien serveur
 * MCP local du plugin, clé d'API de l'OCR (remplacée par le compte alex-app.fr), sauvegarde git (retirée).
 */
export const OBSOLETE_KEYS = [
  "pisteClientId",
  "pisteClientSecret",
  "mcpEnabled",
  "mcpPort",
  "mcpToken",
  "ocrApiKey",
  // sauvegarde git du coffre (retirée) : backupToken était un secret enregistré en clair
  "backupEnabled",
  "backupRemote",
  "backupUser",
  "backupToken",
  "backupBranch",
  "backupAuthorName",
  "backupAuthorEmail",
  // identité du cabinet : dans la fiche de l'avocat par défaut (src/cabinet.ts), réglages retirés sans report
  "cabinetRaisonSociale",
  "cabinetAdresse",
  "cabinetCodePostal",
  "cabinetVille",
  "cabinetSiret",
  "cabinetTva",
  "cabinetBarreau",
  "cabinetIban",
  "cabinetBic",
  // mentions de la facture et message de relance : dans le modèle de facture (src/facturation-modele.ts)
  "mentionsFacture",
  "modeleRelance",
  "delaiPaiementJours",
  // calendrier exporté : valeurs fixes (CALENDAR_DEFAULTS, src/calendar-events.ts)
  "icsAnonymize",
  "hearingDurationMinutes",
];

/** data.json contient-il encore des clés retirées (section `settings` ou `state`) ? (fonction pure, testée) */
export function hasObsoleteKeys(rawSettings: unknown, rawState: unknown): boolean {
  const keys = [rawSettings, rawState].flatMap((o) => (o && typeof o === "object" ? Object.keys(o) : []));
  return keys.some((k) => OBSOLETE_KEYS.includes(k));
}

/** Anciens noms par défaut du calendrier Outlook (plugin renommé « Gestion de dossiers » → « Fallkasten » → « e-actes.app » → « alex-app.fr »). */
const OLD_CALENDAR_NAMES = ["Gestion de dossiers", "Fallkasten", "e-actes.app"];
/** Ancien chemin par défaut de l'agenda .ics, visible dans l'explorateur : devient le fichier caché `.agenda.ics`. */
export const OLD_ICS_PATH = "agenda.ics";

/** Mises à jour des réglages enregistrés par une version antérieure (modifie `s` sur place). (fonction pure, testée) */
export function migrateSettings(s: LcmSettings): void {
  if (OLD_CALENDAR_NAMES.includes(s.outlookCalendarName)) s.outlookCalendarName = DEFAULT_SETTINGS.outlookCalendarName;
  if (s.icsPath === OLD_ICS_PATH) s.icsPath = DEFAULT_SETTINGS.icsPath;
}

/**
 * Relais BODACC activé une fois d'office (coffres d'une version où il était désactivé par défaut) ; vrai si les
 * réglages ont changé (à enregistrer). Ensuite, le choix du cabinet est respecté. (fonction pure, testée)
 */
export function relaisParDefaut(s: LcmSettings, st: PluginState): boolean {
  if (st.relaisBodaccParDefaut) return false;
  st.relaisBodaccParDefaut = true;
  s.relaisBodacc = true;
  return true;
}

/**
 * Données enregistrées du plugin (data.json) : réglages, rappels déjà affichés, état mémorisé.
 * `settings` et `state` sont des objets uniques, partagés par tout le plugin (modifiés sur place puis enregistrés
 * par `save()`).
 */
export class Store {
  settings: LcmSettings = { ...DEFAULT_SETTINGS };
  notified: Record<string, string> = {};
  state: PluginState = { ...DEFAULT_STATE, vaultConfigApplied: [] };

  constructor(private plugin: Plugin, private journal: Journal) {}

  async load(): Promise<void> {
    const raw = ((await this.plugin.loadData()) ?? {}) as Partial<PluginData>;
    this.settings = knownSettings({ ...DEFAULT_SETTINGS, ...(raw.settings ?? {}) });
    this.notified = raw.notified ?? {};
    this.state = loadState(raw.state, raw.settings);
    migrateSettings(this.settings);
    const relais = relaisParDefaut(this.settings, this.state);
    const fromFile = this.readSecrets(this.settings);
    // coffre existant, d'avant la configuration initiale : terminée si tout est déjà renseigné
    if (!hasKey(raw.state, "onboardingDone")) this.state.onboardingDone = onboardingMissing(this.settings).length === 0;
    // clés retirées : réécriture immédiate de data.json (seules les clés connues sont enregistrées)
    if (fromFile) {
      await this.save();
      await this.journal.log("info", "store", "mots de passe déplacés de data.json vers le trousseau d'Obsidian");
    }
    if (relais) {
      await this.save();
      await this.journal.log("info", "store", "relais BODACC du bac à sable activé (actif par défaut)");
    }
    if (hasObsoleteKeys(raw.settings, raw.state)) {
      await this.save();
      await this.journal.log("info", "store", "data.json : réglages retirés (identifiants PISTE, ancien serveur MCP, clé d'API de l'OCR, sauvegarde git, identité du cabinet, désormais dans la fiche de l'avocat)");
    }
  }

  /**
   * data.json modifié hors du plugin (par l'assistant pendant la configuration initiale) : relu, et les objets
   * uniques `settings` / `state` mis à jour sur place (les autres modules en gardent la référence).
   */
  async reload(): Promise<void> {
    const raw = ((await this.plugin.loadData()) ?? {}) as Partial<PluginData>;
    const settings = knownSettings({ ...DEFAULT_SETTINGS, ...(raw.settings ?? {}) });
    migrateSettings(settings);
    const fromFile = this.readSecrets(settings);
    Object.assign(this.settings, settings);
    if (fromFile) await this.save();
    Object.assign(this.state, loadState(raw.state, raw.settings));
    if (!hasKey(raw.state, "onboardingDone")) this.state.onboardingDone = onboardingMissing(this.settings).length === 0;
    this.notified = raw.notified ?? this.notified;
  }

  /** Enregistre réglages (clés connues, sans les emplacements du coffre), rappels déjà affichés et état. */
  async save(): Promise<void> {
    const settings = persistedSettings(this.settings);
    const vault = this.secrets();
    if (vault) {
      for (const k of SECRET_SETTINGS) {
        const id = settingSecretId(k, vault.id);
        if ((vault.store.getSecret(id) ?? "") !== this.settings[k]) vault.store.setSecret(id, this.settings[k]);
        delete settings[k];
      }
    }
    await this.plugin.saveData({ settings, notified: this.notified, state: this.state });
  }

  /** Trousseau d'Obsidian et identifiant du coffre, ou null (Obsidian trop ancien : mots de passe dans data.json). */
  private secrets(): { store: { getSecret(id: string): string | null; setSecret(id: string, v: string): void }; id: string } | null {
    const app = this.plugin.app as typeof this.plugin.app & { appId?: string };
    return hasSecretStorage(app) && app.appId ? { store: app.secretStorage, id: app.appId } : null;
  }

  /**
   * Mots de passe lus dans le trousseau ; une valeur encore dans data.json (déjà dans `s`) l'emporte, à déplacer :
   * renvoie true (enregistrer pour la retirer du fichier).
   */
  private readSecrets(s: LcmSettings): boolean {
    const vault = this.secrets();
    if (!vault) return false;
    let fromFile = false;
    for (const k of SECRET_SETTINGS) {
      if (s[k]) fromFile = true;
      else s[k] = vault.store.getSecret(settingSecretId(k, vault.id)) ?? "";
    }
    return fromFile;
  }

}

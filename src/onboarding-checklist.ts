import type { LcmSettings } from "./settings";

/**
 * Liste de la configuration initiale du cabinet (onboarding) : éléments à renseigner dans les réglages avant que
 * l'assistant rende la main et que la restriction de Claudian au bac à sable soit rétablie (src/onboarding.ts).
 * Sert aussi aux coffres existants : sans drapeau `onboardingDone` dans data.json, la configuration est considérée
 * terminée si rien ne manque. Les instructions de l'assistant (templates/AGENT-onboarding.md) suivent la même liste.
 * Fonctions pures, testées (test/onboarding.test.ts).
 */

/** Instructions de la configuration initiale pour l'assistant : dossier caché (non indexé par Obsidian). */
export const ONBOARDING_PATH = ".claude/AGENT-onboarding.md";

export interface OnboardingItem {
  id: string;
  label: string;
  /** Renseigné dans les réglages. */
  done: (s: LcmSettings) => boolean;
}

const filled = (...v: string[]) => v.every((x) => x.trim() !== "");

export const ONBOARDING_ITEMS: OnboardingItem[] = [
  {
    id: "cabinet",
    label: "Identité du cabinet (raison sociale, adresse, SIRET, barreau)",
    done: (s) => filled(s.cabinetRaisonSociale, s.cabinetAdresse, s.cabinetCodePostal, s.cabinetVille, s.cabinetSiret, s.cabinetBarreau),
  },
  { id: "avocat", label: "Avocat proposé par défaut pour les nouveaux dossiers", done: (s) => filled(s.avocatParDefaut) },
  {
    id: "messagerie",
    label: "Messagerie (Outlook local, ou serveurs IMAP / SMTP)",
    done: (s) => s.mailBackend !== "imap" || filled(s.imapHost, s.smtpHost, s.mailUser, s.mailPassword),
  },
  { id: "ocr", label: "Clé d'API du service d'OCR (ocr.e-actes.app)", done: (s) => filled(s.ocrApiKey) },
  { id: "piste", label: "Identifiants PISTE (Légifrance, Judilibre)", done: (s) => filled(s.pisteClientId, s.pisteClientSecret) },
  { id: "anonymisation", label: "Mot de passe des copies anonymisées (autre que 1234)", done: (s) => filled(s.anonymisationPassword) && s.anonymisationPassword !== "1234" },
];

/** Libellés des éléments non renseignés. (fonction pure, testée) */
export function onboardingMissing(s: LcmSettings): string[] {
  return ONBOARDING_ITEMS.filter((i) => !i.done(s)).map((i) => i.label);
}

/** Réglages de Claudian que l'assistant peut demander (state.claudianReglages de data.json), avec leur type. */
export const CLAUDIAN_REGLAGES: Record<string, "string" | "number" | "boolean"> = {
  userName: "string",
  locale: "string",
  model: "string",
  effortLevel: "string",
  titleGenerationLocale: "string",
  enableAutoTitleGeneration: "boolean",
  chatFontScale: "number",
};

/** Réglages demandés réduits à la liste autorisée et au bon type ; le reste est ignoré. (fonction pure, testée) */
export function claudianReglagesValides(r: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(r).filter(([k, v]) => k in CLAUDIAN_REGLAGES && typeof v === CLAUDIAN_REGLAGES[k]));
}

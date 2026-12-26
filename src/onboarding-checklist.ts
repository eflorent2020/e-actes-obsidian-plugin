import type { LcmSettings } from "./settings";

/**
 * Liste de la configuration initiale du cabinet (onboarding) : éléments à renseigner dans les réglages avant que
 * l'assistant rende la main et que la restriction de l'assistant au bac à sable soit rétablie (src/onboarding.ts).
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
  // l'identité du cabinet (raison sociale, adresse, SIRET, barreau…) est dans la fiche de cet avocat (src/cabinet.ts) :
  // remplie par l'assistant (AGENT-onboarding.md), pas contrôlée ici (la liste ne lit que les réglages)
  { id: "avocat", label: "Avocat par défaut et identité du cabinet (fiche de l'avocat)", done: (s) => filled(s.avocatParDefaut) },
  {
    id: "messagerie",
    label: "Messagerie (Outlook local, ou serveurs IMAP / SMTP)",
    done: (s) => s.mailBackend !== "imap" || filled(s.imapHost, s.smtpHost, s.mailUser, s.mailPassword),
  },
  // compte alex-app.fr (OCR, outils juridiques de l'assistant) : connexion par l'utilisateur dans le navigateur, pas un
  // réglage de data.json ; proposé par l'assistant (AGENT-onboarding.md), pas contrôlé ici
  // mot de passe des copies anonymisées : tiré au hasard par le plugin, rien à demander
];

/** Libellés des éléments non renseignés. (fonction pure, testée) */
export function onboardingMissing(s: LcmSettings): string[] {
  return ONBOARDING_ITEMS.filter((i) => !i.done(s)).map((i) => i.label);
}

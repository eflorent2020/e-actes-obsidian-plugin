/**
 * Valeurs stockées dans les notes (frontmatter) et lues par le code et les tableaux de bord.
 * Le code n'écrit jamais ces chaînes en dur : il passe par ces constantes (internationalisation à venir).
 * Les modèles `.base` les reprennent par `{{STATUT_ECHEANCE.A_FAIRE}}` (voir `vocabTokens` et vault-init).
 *
 * Attention : changer une valeur ne migre pas les notes existantes ni les `.base` déjà créés dans le coffre.
 */

/** `statut` d'un dossier (`_Dossier.md`). */
export const STATUT_DOSSIER = {
  OUVERT: "ouvert",
  EN_ATTENTE: "en attente",
  SURSIS: "sursis",
  CLOS: "clos",
} as const;

/** `statut` d'une procédure (`_Procédure.md`). */
export const STATUT_PROCEDURE = {
  EN_COURS: "en cours",
  SURSIS: "sursis",
  RADIEE: "radiée",
  JUGEE: "jugée",
  DESISTEMENT: "désistement",
  CADUQUE: "caduque",
  CLOSE: "close",
} as const;

/** `statut` d'une échéance (`Agenda/… Échéance - …`). */
export const STATUT_ECHEANCE = {
  A_FAIRE: "à faire",
  FAIT: "fait",
  REPORTE: "reporté",
  CADUC: "caduc",
} as const;

/** `statut` d'une audience (`Agenda/… Audience - …`). */
export const STATUT_AUDIENCE = {
  A_VENIR: "à venir",
  TENUE: "tenue",
  RENVOYEE: "renvoyée",
  RADIEE: "radiée",
} as const;

export type StatutDossier = (typeof STATUT_DOSSIER)[keyof typeof STATUT_DOSSIER];
export type StatutProcedure = (typeof STATUT_PROCEDURE)[keyof typeof STATUT_PROCEDURE];
export type StatutEcheance = (typeof STATUT_ECHEANCE)[keyof typeof STATUT_ECHEANCE];
export type StatutAudience = (typeof STATUT_AUDIENCE)[keyof typeof STATUT_AUDIENCE];

const GROUPS = { STATUT_DOSSIER, STATUT_PROCEDURE, STATUT_ECHEANCE, STATUT_AUDIENCE } as const;

/** Variables des modèles : `{ "STATUT_ECHEANCE.A_FAIRE": "à faire", … }`. (fonction pure) */
export function vocabTokens(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [g, vals] of Object.entries(GROUPS)) for (const [k, v] of Object.entries(vals)) out[`${g}.${k}`] = v;
  return out;
}

/** `type` des notes d'agenda. */
export const TYPE_AGENDA = {
  ECHEANCE: "echeance",
  AUDIENCE: "audience",
} as const;

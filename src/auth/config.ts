/**
 * Adresses du compte e-actes.app et des services (contrat : DESIGN.md du dépôt e-actes.app, « Constants »).
 * Sans « obsidian ». Voir PLAN-auth.md.
 */

/** Ressources (audience `aud` des jetons) et leur scope. */
export const RESOURCES = {
  ocr: "https://ocr.e-actes.app",
  mcp: "https://mcp.e-actes.app",
  /** Sauvegarde (BACKUP-SPEC.md) : identifiant d'audience, servie par l'API elle-même sous /backup/v1. */
  backup: "https://api.e-actes.app/backup",
} as const;

export type ServiceId = keyof typeof RESOURCES;

/**
 * Ressources demandées à la connexion. Pas la sauvegarde : réservée aux comptes de la bêta (rôle BACKUP_BETA), elle
 * ferait refuser tout le consentement d'un autre compte ; elle sera demandée à part, quand le compte y a droit.
 */
export const SIGN_IN_RESOURCES: readonly string[] = [RESOURCES.ocr, RESOURCES.mcp];

/** En-tête de version exigé par la sauvegarde (BACKUP-SPEC.md §5.1) ; formats de données lus et écrits : 1. */
export const BACKUP_FORMATS = { min: 1, max: 1 } as const;
export const backupClientHeader = (pluginVersion: string): string => `obsidian-plugin/${pluginVersion}; formats=${BACKUP_FORMATS.min}-${BACKUP_FORMATS.max}`;

/** Client public de l'application de bureau (pas de secret). */
export const CLIENT_ID = "eactes-desktop";

export interface AuthEndpoints {
  /** Émetteur (`iss` des jetons et du retour d'autorisation). */
  issuer: string;
  /** Point de jeton ; aussi le `htu` exact des preuves DPoP envoyées au point de jeton. */
  tokenEndpoint: string;
  revocationEndpoint: string;
  jwksUri: string;
  /** Page de consentement du site (ouverte dans le navigateur du système). */
  consentPage: string;
  /** Base des services : `htu` = base + chemin. */
  services: Record<ServiceId, string>;
  /** Point MCP (htu exact, sans barre finale). */
  mcpEndpoint: string;
}

export const PRODUCTION: AuthEndpoints = {
  issuer: "https://api.e-actes.app",
  tokenEndpoint: "https://api.e-actes.app/oauth/token",
  revocationEndpoint: "https://api.e-actes.app/oauth/revoke",
  jwksUri: "https://api.e-actes.app/.well-known/jwks.json",
  consentPage: "https://www.e-actes.app/autoriser",
  services: { ocr: "https://ocr.e-actes.app", mcp: "https://mcp.e-actes.app", backup: "https://api.e-actes.app/backup/v1" },
  mcpEndpoint: "https://mcp.e-actes.app/mcp",
};

/** Pile locale (`docker compose up` des dépôts e-actes.app et mcp.e-actes.app ; ocr sur le port 8000). */
export const LOCAL: AuthEndpoints = {
  issuer: "http://localhost:8085/api",
  tokenEndpoint: "http://localhost:8085/api/oauth/token",
  revocationEndpoint: "http://localhost:8085/api/oauth/revoke",
  jwksUri: "http://localhost:8085/api/.well-known/jwks.json",
  consentPage: "http://localhost:8085/autoriser",
  services: { ocr: "http://localhost:8000", mcp: "http://localhost:8090", backup: "http://localhost:8085/api/backup/v1" },
  mcpEndpoint: "http://localhost:8090/mcp",
};

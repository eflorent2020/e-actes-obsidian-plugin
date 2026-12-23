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
  /** Compte : identité de facturation tenue à jour depuis les réglages (src/billing-sync.ts), servie sous /desktop/v1. */
  account: "https://api.e-actes.app/account",
} as const;

export type ServiceId = keyof typeof RESOURCES;

/**
 * Ressources demandées à la connexion, sauvegarde comprise : un service que l'offre du compte n'inclut pas encore est
 * autorisé quand même (signalé sur la page de consentement) et fonctionnera dès qu'elle l'inclura, sans nouvelle
 * autorisation ; aucun jeton n'est émis pour lui d'ici là.
 */
export const SIGN_IN_RESOURCES: readonly string[] = [RESOURCES.ocr, RESOURCES.mcp, RESOURCES.backup, RESOURCES.account];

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
  /** Page « Mon compte » du site (appareils, sauvegarde, facturation), ouverte dans le navigateur du système. */
  accountPage: string;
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
  accountPage: "https://www.e-actes.app/compte",
  services: { ocr: "https://ocr.e-actes.app", mcp: "https://mcp.e-actes.app", backup: "https://api.e-actes.app/backup/v1", account: "https://api.e-actes.app/desktop/v1" },
  mcpEndpoint: "https://mcp.e-actes.app/mcp",
};

/** Pile locale (`docker compose up` des dépôts e-actes.app et mcp.e-actes.app ; ocr sur le port 8000). */
export const LOCAL: AuthEndpoints = {
  issuer: "http://localhost:8085/api",
  tokenEndpoint: "http://localhost:8085/api/oauth/token",
  revocationEndpoint: "http://localhost:8085/api/oauth/revoke",
  jwksUri: "http://localhost:8085/api/.well-known/jwks.json",
  consentPage: "http://localhost:8085/autoriser",
  accountPage: "http://localhost:8085/compte",
  services: { ocr: "http://localhost:8000", mcp: "http://localhost:8090", backup: "http://localhost:8085/api/backup/v1", account: "http://localhost:8085/api/desktop/v1" },
  mcpEndpoint: "http://localhost:8090/mcp",
};

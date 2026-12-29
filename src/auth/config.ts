/**
 * Adresses du compte alex-app.fr et des services (contrat : DESIGN.md du dépôt alex-app.fr, « Constants »).
 * Sans « obsidian ». Voir PLAN-auth.md.
 */

/** Ressources (audience `aud` des jetons) et leur scope. */
export const RESOURCES = {
  ocr: "https://ocr.alex-app.fr",
  mcp: "https://mcp.alex-app.fr",
  /** Sauvegarde (BACKUP-SPEC.md) : identifiant d'audience, servie par l'API elle-même sous /backup/v1. */
  backup: "https://api.alex-app.fr/backup",
  /** Compte : identité de facturation tenue à jour depuis les réglages (src/billing-sync.ts), servie sous /desktop/v1. */
  account: "https://api.alex-app.fr/account",
  /**
   * Routeur de modèles (assistant IA de l'abonnement, rôle LLM_ROUTER) : clé d'appareil et configuration de Copilot,
   * servies sous /desktop/llm/v1 (src/llm-router.ts). Les modèles eux-mêmes sont appelés avec la clé, pas en DPoP.
   */
  llm: "https://api.alex-app.fr/llm",
} as const;

export type ServiceId = keyof typeof RESOURCES;

/**
 * Ressources demandées à la connexion, sauvegarde comprise : un service que l'offre du compte n'inclut pas encore est
 * autorisé quand même (signalé sur la page de consentement) et fonctionnera dès qu'elle l'inclura, sans nouvelle
 * autorisation ; aucun jeton n'est émis pour lui d'ici là.
 */
export const SIGN_IN_RESOURCES: readonly string[] = [RESOURCES.ocr, RESOURCES.mcp, RESOURCES.backup, RESOURCES.account, RESOURCES.llm];

/** En-tête de version exigé par la sauvegarde (BACKUP-SPEC.md §5.1) ; formats de données lus et écrits : 1. */
export const BACKUP_FORMATS = { min: 1, max: 1 } as const;
export const backupClientHeader = (pluginVersion: string): string => `obsidian-plugin/${pluginVersion}; formats=${BACKUP_FORMATS.min}-${BACKUP_FORMATS.max}`;

/** Client public de l'application de bureau (pas de secret). */
export const CLIENT_ID = "alex-desktop";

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
  issuer: "https://api.alex-app.fr",
  tokenEndpoint: "https://api.alex-app.fr/oauth/token",
  revocationEndpoint: "https://api.alex-app.fr/oauth/revoke",
  jwksUri: "https://api.alex-app.fr/.well-known/jwks.json",
  consentPage: "https://www.alex-app.fr/autoriser",
  accountPage: "https://www.alex-app.fr/compte",
  services: { ocr: "https://ocr.alex-app.fr", mcp: "https://mcp.alex-app.fr", backup: "https://api.alex-app.fr/backup/v1", account: "https://api.alex-app.fr/desktop/v1", llm: "https://api.alex-app.fr/desktop/llm/v1" },
  mcpEndpoint: "https://mcp.alex-app.fr/mcp",
};

/** Pile locale (`docker compose up` des dépôts alex-app.fr et mcp.alex-app.fr ; ocr sur le port 8000). */
export const LOCAL: AuthEndpoints = {
  issuer: "http://localhost:8085/api",
  tokenEndpoint: "http://localhost:8085/api/oauth/token",
  revocationEndpoint: "http://localhost:8085/api/oauth/revoke",
  jwksUri: "http://localhost:8085/api/.well-known/jwks.json",
  consentPage: "http://localhost:8085/autoriser",
  accountPage: "http://localhost:8085/compte",
  services: { ocr: "http://localhost:8000", mcp: "http://localhost:8090", backup: "http://localhost:8085/api/backup/v1", account: "http://localhost:8085/api/desktop/v1", llm: "http://localhost:8085/api/desktop/llm/v1" },
  mcpEndpoint: "http://localhost:8090/mcp",
};

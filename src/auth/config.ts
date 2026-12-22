/**
 * Adresses du compte e-actes.app et des services (contrat : DESIGN.md du dépôt e-actes.app, « Constants »).
 * Sans « obsidian ». Voir PLAN-auth.md.
 */

/** Ressources (audience `aud` des jetons) et leur scope. */
export const RESOURCES = {
  ocr: "https://ocr.e-actes.app",
  mcp: "https://mcp.e-actes.app",
} as const;

export type ServiceId = keyof typeof RESOURCES;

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
  services: { ocr: "https://ocr.e-actes.app", mcp: "https://mcp.e-actes.app" },
  mcpEndpoint: "https://mcp.e-actes.app/mcp",
};

/** Pile locale (`docker compose up` des dépôts e-actes.app et mcp.e-actes.app ; ocr sur le port 8000). */
export const LOCAL: AuthEndpoints = {
  issuer: "http://localhost:8085/api",
  tokenEndpoint: "http://localhost:8085/api/oauth/token",
  revocationEndpoint: "http://localhost:8085/api/oauth/revoke",
  jwksUri: "http://localhost:8085/api/.well-known/jwks.json",
  consentPage: "http://localhost:8085/autoriser",
  services: { ocr: "http://localhost:8000", mcp: "http://localhost:8090" },
  mcpEndpoint: "http://localhost:8090/mcp",
};

import { b64url, sha256b64url } from "./jose";
import { AuthEndpoints, CLIENT_ID, SIGN_IN_RESOURCES } from "./config";

/**
 * Autorisation de l'appareil (DESIGN.md du dépôt e-actes.app, §1, étapes 2 à 5) : PKCE, `state`, adresse de la page
 * de consentement, contrôle du retour sur l'adresse de bouclage. Sans « obsidian ».
 */

/** `n` octets aléatoires en base64url (32 octets → 43 caractères). */
export function randomB64url(n = 32): string {
  return b64url(globalThis.crypto.getRandomValues(new Uint8Array(n)));
}

export interface Pkce {
  verifier: string;
  challenge: string;
}

/** PKCE S256 : `challenge` = base64url(sha256(verifier)). `verifier` injectable pour les tests. */
export async function pkcePair(verifier = randomB64url()): Promise<Pkce> {
  return { verifier, challenge: await sha256b64url(verifier) };
}

/** Adresse de bouclage du retour d'autorisation : 127.0.0.1 (jamais localhost), port libre. (fonction pure, testée) */
export const redirectUriFor = (port: number): string => `http://127.0.0.1:${port}/callback`;

export interface AuthorizeParams {
  redirectUri: string;
  challenge: string;
  state: string;
  /** Empreinte de la clé DPoP : lie le code (et les jetons) à cette clé. */
  jkt: string;
  /** Ressources demandées : par défaut ocr et mcp (SIGN_IN_RESOURCES), pour qu’un seul consentement suffise. */
  resources?: string[];
  /** Nom d'appareil proposé par la page (modifiable) ; hors OAuth, l'API ne le voit que s'il est accepté. */
  deviceHint?: string;
}

/** Longueur maximale d'un nom d'appareil (API : deviceName ≤ 64). */
export const DEVICE_NAME_MAX = 64;

/**
 * Nom d'appareil proposé : « <coffre> — <poste> » (un appareil par coffre : le coffre distingue deux coffres d'un
 * même poste, le poste deux copies d'un coffre), tronqué à 64 caractères. (fonction pure, testée)
 */
export function deviceHint(vault: string, host: string): string {
  const v = vault.trim().replace(/\s+/g, " ");
  const h = host.trim().replace(/\.(local|lan|home)$/i, "");
  const name = v && h ? `${v} — ${h}` : v || h || "Obsidian";
  return name.length > DEVICE_NAME_MAX ? `${name.slice(0, DEVICE_NAME_MAX - 1)}…` : name;
}

/** Adresse de la page de consentement, ouverte dans le navigateur du système. (fonction pure, testée) */
export function authorizeUrl(ep: AuthEndpoints, p: AuthorizeParams): string {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: p.redirectUri,
    code_challenge: p.challenge,
    code_challenge_method: "S256",
    state: p.state,
    dpop_jkt: p.jkt,
  });
  for (const r of p.resources ?? SIGN_IN_RESOURCES) q.append("resource", r);
  if (p.deviceHint) q.append("device_hint", p.deviceHint);
  return `${ep.consentPage}?${q.toString()}`;
}

export type CallbackResult = { ok: true; code: string } | { ok: false; reason: "refus" | "invalide" | "erreur"; detail?: string };

/**
 * Contrôle du retour `GET /callback?code=…&state=…&iss=…` : `state` et `iss` doivent être les nôtres, sinon il est
 * écarté ; `error=access_denied` = refus de l'utilisateur. (fonction pure, testée)
 */
export function checkCallback(query: URLSearchParams, expectedState: string, issuer: string): CallbackResult {
  if (query.get("state") !== expectedState) return { ok: false, reason: "invalide", detail: "state" };
  const iss = query.get("iss");
  if (iss !== null && iss !== issuer) return { ok: false, reason: "invalide", detail: "iss" };
  const error = query.get("error");
  if (error === "access_denied") return { ok: false, reason: "refus" };
  if (error) return { ok: false, reason: "erreur", detail: error };
  const code = query.get("code");
  if (!code) return { ok: false, reason: "invalide", detail: "code" };
  if (iss === null) return { ok: false, reason: "invalide", detail: "iss" };
  return { ok: true, code };
}

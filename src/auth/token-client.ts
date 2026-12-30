import { AuthEndpoints, CLIENT_ID } from "./config";
import { DpopKey, dpopProof } from "./jose";

/**
 * Point de jeton du compte alex-app.fr (DESIGN.md du dépôt alex-app.fr, §1, étapes 6 et « Refresh ») : échange du
 * code, rafraîchissement, révocation. Requêtes en formulaire, preuve DPoP (`htu` = point de jeton exact), nonce
 * du serveur repris (`DPoP-Nonce` sur chaque réponse ; `use_dpop_nonce` → un seul nouvel essai).
 * Sans « obsidian » : transport injecté (requestUrl dans le plugin, faux serveur dans les tests).
 */

export interface HttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  text: string;
  header(name: string): string | null;
}

export type HttpFn = (req: HttpRequest) => Promise<HttpResponse>;

export interface Tokens {
  accessToken: string;
  /** Expiration du jeton d'accès (ms, horloge locale). */
  expiresAt: number;
  /** Nouveau jeton de rafraîchissement : l'ancien est mort, à enregistrer aussitôt. */
  refreshToken: string;
  /** Scopes accordés pour la ressource (vide : appareil autorisé sans cette ressource). */
  scope: string;
}

/** Erreur du point de jeton : `code` OAuth (`invalid_grant`…) ou `network` / `http_<statut>` / `bad_response`. */
export class TokenError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    /** Appareil retiré avec demande d'effacement du coffre (sauvegarde, `alex_wipe`). */
    readonly wipe = false,
    /** Pourquoi se reconnecter (`alex_reason`, dit à la seule clé de l'appareil) : expired, revoked, password_changed… */
    readonly reason = ""
  ) {
    super(message);
  }
  /** Appareil révoqué ou jeton expiré : reconnexion nécessaire. */
  get mustSignIn(): boolean {
    return this.code === "invalid_grant";
  }
}

/** Corps d'un formulaire `application/x-www-form-urlencoded`. (fonction pure, testée) */
export const formBody = (fields: Record<string, string>): string => new URLSearchParams(fields).toString();

/** Réponse du point de jeton → jetons, ou TokenError. (fonction pure, testée) */
export function parseTokenResponse(status: number, text: string, now: number): Tokens {
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* corps non JSON */
  }
  if (status !== 200) {
    const code = typeof json?.error === "string" ? json.error : `http_${status}`;
    const desc = typeof json?.error_description === "string" ? json.error_description : "";
    const reason = typeof json?.alex_reason === "string" ? json.alex_reason : "";
    throw new TokenError(code, status, desc ? `${code} : ${desc}` : code, json?.alex_wipe === true, reason);
  }
  const access = json?.access_token;
  const refresh = json?.refresh_token;
  const expiresIn = json?.expires_in;
  if (typeof access !== "string" || typeof refresh !== "string" || typeof expiresIn !== "number" || String(json?.token_type).toLowerCase() !== "dpop") {
    throw new TokenError("bad_response", status, "réponse inattendue du point de jeton");
  }
  return { accessToken: access, refreshToken: refresh, expiresAt: now + expiresIn * 1000, scope: typeof json?.scope === "string" ? json.scope : "" };
}

export class TokenClient {
  /** Dernier `DPoP-Nonce` du point de jeton. */
  private nonce: string | null = null;

  constructor(private ep: AuthEndpoints, private http: HttpFn, private now: () => number = Date.now) {}

  /** Échange du code d'autorisation : jetons pour UNE ressource (`resource`). */
  exchange(key: DpopKey, p: { code: string; verifier: string; redirectUri: string; resource: string }): Promise<Tokens> {
    return this.post(key, { grant_type: "authorization_code", code: p.code, redirect_uri: p.redirectUri, code_verifier: p.verifier, client_id: CLIENT_ID, resource: p.resource });
  }

  /** Rafraîchissement : nouveau jeton d'accès pour `resource` ET nouveau jeton de rafraîchissement (rotation). */
  refresh(key: DpopKey, refreshToken: string, resource: string): Promise<Tokens> {
    return this.post(key, { grant_type: "refresh_token", refresh_token: refreshToken, client_id: CLIENT_ID, resource });
  }

  /** Déconnexion : révocation du jeton de rafraîchissement (et de l'appareil). Échec ignoré (jeton effacé quand même). */
  async revoke(refreshToken: string): Promise<boolean> {
    try {
      const r = await this.http({ url: this.ep.revocationEndpoint, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: formBody({ token: refreshToken, client_id: CLIENT_ID }) });
      return r.status === 200;
    } catch {
      return false;
    }
  }

  private async post(key: DpopKey, form: Record<string, string>): Promise<Tokens> {
    for (let attempt = 0; ; attempt++) {
      const proof = await dpopProof(key, { htm: "POST", url: this.ep.tokenEndpoint, nonce: this.nonce, now: this.now() });
      let res: HttpResponse;
      try {
        res = await this.http({ url: this.ep.tokenEndpoint, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", DPoP: proof }, body: formBody(form) });
      } catch (e) {
        throw new TokenError("network", 0, `compte alex-app.fr injoignable (${e instanceof Error ? e.message : String(e)})`);
      }
      this.nonce = res.header("DPoP-Nonce") ?? this.nonce;
      try {
        return parseTokenResponse(res.status, res.text, this.now());
      } catch (e) {
        if (e instanceof TokenError && e.code === "use_dpop_nonce" && attempt === 0) continue;
        throw e;
      }
    }
  }
}

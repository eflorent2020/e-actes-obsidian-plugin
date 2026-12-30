import { DeviceCredentials } from "./credentials";
import { DpopKey, dpopProof } from "./jose";
import { HttpFn, HttpResponse, TokenClient, TokenError, Tokens } from "./token-client";

/**
 * Jetons d'accès des services et appels authentifiés (PLAN-auth.md, T4 et T5 ; DESIGN.md du dépôt alex-app.fr, §1,
 * « Refresh », « Calling a service », « Calling mcp »). Sans « obsidian » : transport et horloge injectés.
 *
 * - Un jeton d'accès par ressource (ocr, mcp), en mémoire seulement, renouvelé à la demande : 30 s avant son
 *   expiration, ou après un 401 du service.
 * - TOUS les rafraîchissements passent par une seule file : chacun remplace le jeton de rafraîchissement (rotation) ;
 *   deux en parallèle avec le même jeton = rejeu, et le serveur révoque l'appareil. Des appels simultanés pour la
 *   même ressource partagent le rafraîchissement en cours.
 * - `invalid_grant` (appareil révoqué, jeton expiré) : identifiants effacés, reconnexion demandée.
 */

export type AuthErrorCode =
  /** Pas connecté (ou identifiants effacés) : se connecter. */
  | "signed_out"
  /** Appareil révoqué ou connexion expirée : se reconnecter. */
  | "sign_in_required"
  /** Jeton valide mais compte sans accès (abonnement) ou appareil autorisé sans ce service. */
  | "forbidden"
  /** Refusé même avec un jeton neuf : souvent l'horloge du poste. */
  | "rejected"
  /** Compte alex-app.fr injoignable, ou réponse inattendue du point de jeton. */
  | "unavailable";

export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    message: string,
    /** Appareil retiré par l'avocat avec demande d'effacement du coffre (sauvegarde, BACKUP-SPEC.md §7.7). */
    readonly wipe = false
  ) {
    super(message);
  }
}

const MESSAGES: Record<AuthErrorCode, string> = {
  signed_out: "non connecté au compte alex-app.fr (réglages, section « Compte alex-app.fr »)",
  sign_in_required: "connexion au compte alex-app.fr expirée ou appareil retiré",
  forbidden: "le compte alex-app.fr n'a pas accès à ce service (abonnement), ou l'appareil doit être autorisé à nouveau",
  rejected: "accès refusé par le service malgré un jeton neuf : vérifier la date et l'heure de l'ordinateur",
  unavailable: "compte alex-app.fr injoignable",
};

/**
 * Pourquoi se reconnecter, dit à l'avocat d'après la raison donnée par le compte (`alex_reason`). (fonction pure, testée)
 */
export function signInRequiredMessage(reason: string): string {
  switch (reason) {
    case "expired":
      return "connexion au compte alex-app.fr expirée (appareil inutilisé trop longtemps)";
    case "revoked":
      return "cet appareil a été retiré de votre compte alex-app.fr";
    case "password_changed":
      return "le mot de passe du compte alex-app.fr a changé : chaque appareil doit être reconnecté";
    case "signed_out":
      return "cet appareil a été déconnecté du compte alex-app.fr";
    case "security":
      return "connexion interrompue par sécurité (jeton de connexion présenté deux fois ou depuis un autre poste)";
    default:
      return MESSAGES.sign_in_required;
  }
}

export const authError = (code: AuthErrorCode, detail?: string): AuthError => new AuthError(code, detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code]);

/** Renouveler un jeton qui expire dans moins de 30 s. */
const EARLY_MS = 30_000;

interface AccessToken {
  token: string;
  expiresAt: number;
  scope: string;
}

export class ServiceTokens {
  private cache = new Map<string, AccessToken>();
  private inflight = new Map<string, Promise<AccessToken>>();
  /** File unique des rafraîchissements (rotation du jeton de rafraîchissement). */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private creds: DeviceCredentials, private client: Pick<TokenClient, "refresh">, private now: () => number = Date.now) {}

  /** Appareil retiré avec demande d'effacement du coffre, appris au rafraîchissement (quel que soit le service). */
  onWipe: (() => void) | null = null;

  /** Jetons obtenus à la connexion (échange du code) : gardés pour leur ressource. */
  seed(resource: string, t: Tokens): void {
    this.cache.set(resource, { token: t.accessToken, expiresAt: t.expiresAt, scope: t.scope });
  }

  /** Oublie les jetons d'accès (déconnexion). */
  clear(): void {
    this.cache.clear();
  }

  /**
   * Jeton d'accès valide pour `resource` et la clé DPoP qui va avec. `force` : le service a refusé le jeton en
   * mémoire (401), en obtenir un neuf.
   */
  async get(resource: string, force = false): Promise<{ token: string; key: DpopKey }> {
    const key = await this.creds.existingKey();
    if (!key) throw authError("signed_out");
    const cached = this.cache.get(resource);
    if (cached && !force && cached.expiresAt - EARLY_MS > this.now()) return { token: cached.token, key };
    let p = this.inflight.get(resource);
    if (!p) {
      p = this.enqueue(() => this.refresh(resource, key));
      this.inflight.set(resource, p);
      void p.finally(() => this.inflight.delete(resource)).catch(() => undefined);
    }
    return { token: (await p).token, key };
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async refresh(resource: string, key: DpopKey): Promise<AccessToken> {
    const rt = await this.creds.refreshToken();
    if (!rt) throw authError("signed_out");
    let t: Tokens;
    try {
      t = await this.client.refresh(key, rt, resource);
    } catch (e) {
      if (e instanceof TokenError && e.mustSignIn) {
        this.cache.clear();
        await this.creds.clear();
        if (e.wipe) this.onWipe?.();
        throw new AuthError("sign_in_required", signInRequiredMessage(e.reason), e.wipe);
      }
      // service hors de l'offre du compte, ou pas encore autorisé sur cet appareil : le jeton de rafraîchissement reste bon
      if (e instanceof TokenError && e.code === "invalid_target") throw authError("forbidden");
      throw authError("unavailable", e instanceof Error ? e.message : String(e));
    }
    await this.creds.setRefreshToken(t.refreshToken); // l'ancien est mort : enregistré avant tout usage
    const at = { token: t.accessToken, expiresAt: t.expiresAt, scope: t.scope };
    this.cache.set(resource, at);
    return at;
  }
}

/** `WWW-Authenticate` d'un 401/403 : erreur DPoP demandée (`use_dpop_nonce`, `invalid_token`, `insufficient_scope`). (fonction pure, testée) */
export function challengeError(header: string | null): string | null {
  return header?.match(/error="([^"]+)"/)?.[1] ?? null;
}

export interface ServiceRequest {
  url: string;
  method: string;
  headers?: Record<string, string>;
  body?: string;
}

/**
 * Appel d'un service avec un jeton DPoP : `Authorization: DPoP <jeton>` et une preuve neuve (`htm`, `htu`, `ath`,
 * `nonce` si le service en a donné un). 401 → un seul nouvel essai (nonce demandé, sinon jeton neuf) ;
 * second 401 → AuthError « rejected » ; 403 `insufficient_scope` → AuthError « forbidden ». Les autres réponses
 * sont rendues telles quelles (erreurs propres au service).
 */
export class ServiceClient {
  /** Dernier `DPoP-Nonce` de chaque service (origine). */
  private nonces = new Map<string, string>();

  constructor(private tokens: ServiceTokens, private http: HttpFn, private now: () => number = Date.now) {}

  async fetch(resource: string, req: ServiceRequest): Promise<HttpResponse> {
    const origin = new URL(req.url).origin;
    let force = false;
    let nonceRetried = false;
    for (;;) {
      const { token, key } = await this.tokens.get(resource, force);
      const proof = await dpopProof(key, { htm: req.method, url: req.url, accessToken: token, nonce: this.nonces.get(origin), now: this.now() });
      const res = await this.http({ url: req.url, method: req.method, headers: { ...(req.headers ?? {}), Authorization: `DPoP ${token}`, DPoP: proof }, body: req.body });
      const nonce = res.header("DPoP-Nonce");
      const newNonce = !!nonce && nonce !== this.nonces.get(origin);
      if (nonce) this.nonces.set(origin, nonce);
      const error = challengeError(res.header("WWW-Authenticate"));
      if (res.status === 403 && error === "insufficient_scope") throw authError("forbidden");
      if (res.status !== 401) return res;
      if (error === "use_dpop_nonce" && newNonce && !nonceRetried) {
        nonceRetried = true;
        continue;
      }
      if (force) throw authError("rejected");
      force = true;
    }
  }
}

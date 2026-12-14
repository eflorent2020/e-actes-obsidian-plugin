/**
 * Client PISTE (piste.gouv.fr) du serveur MCP : jeton OAuth (client_credentials), appels des API, erreurs lisibles.
 *
 * Sans import du module « obsidian » (testé sous Node). Le transport HTTP est injecté (`HttpFn`) : dans Obsidian,
 * `requestUrl` (src/mcp/index.ts : le `fetch` du navigateur est soumis à CORS) ; sous Node (tests,
 * scripts/smoke-piste.mjs), `fetchHttp`. Les identifiants sont relus à chaque appel : une modification des
 * réglages s'applique sans redémarrer le serveur.
 */

import type { PisteCache } from "./cache";

export const PISTE_OAUTH_URL = "https://oauth.piste.gouv.fr/api/oauth/token";
export const PISTE_API_URL = "https://api.piste.gouv.fr";
/** Délai maximal d'une requête HTTP (ms), appliqué par le transport. */
export const HTTP_TIMEOUT_MS = 30000;

export interface PisteCredentials {
  clientId: string;
  clientSecret: string;
}

export interface HttpRequest {
  url: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  text: string;
  /** En-tête de réponse (nom en minuscules), ou null. */
  header(name: string): string | null;
}

/** Transport HTTP : ne lève une exception que si le serveur est injoignable (jamais sur un code d'erreur). */
export type HttpFn = (req: HttpRequest) => Promise<HttpResponse>;

/** Transport par `fetch` (Node 18+), avec délai maximal. */
export const fetchHttp: HttpFn = async (req) => {
  const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
  return { status: r.status, text: await r.text(), header: (n) => r.headers.get(n) };
};

/** Erreur destinée à l'assistant (message en français, sans le secret). */
export class PisteError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

/** Durée lisible, en français, d'un nombre de secondes (« 4 h 10 min », « 45 s »). (fonction pure, testée) */
export function humanDelay(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Message d'erreur pour une réponse HTTP en échec d'une API PISTE. (fonction pure, testée) */
export function httpErrorMessage(api: string, status: number, retryAfter: string | null, body: string): string {
  const detail = body.trim() ? ` Réponse : ${body.trim().slice(0, 300)}` : "";
  if (status === 401) return `${api} : identifiants PISTE refusés (401). Vérifier le Client ID et le Client secret dans les réglages du plugin (section « API PISTE »).`;
  if (status === 403)
    return `${api} : accès refusé (403). L'application PISTE n'est pas abonnée à cette API, ou ses CGU ne sont pas acceptées : voir le guide utilisateur, « Accès à Légifrance et Judilibre (API PISTE) ».`;
  if (status === 429) return `${api} : quota de l'application PISTE dépassé (429).${retryAfterText(retryAfter)} Ne pas réessayer avant.`;
  if (status === 404) return `${api} : document introuvable (404).${detail}`;
  if (status === 400) return `${api} : requête refusée (400), paramètres invalides.${detail}`;
  if (status >= 500) return `${api} : service indisponible (${status}), réessayer plus tard.`;
  return `${api} : erreur HTTP ${status}.${detail}`;
}

/** « Nouvel essai possible dans … » d'après l'en-tête Retry-After (en secondes), sinon rien. */
function retryAfterText(retryAfter: string | null): string {
  const v = retryAfter?.trim() ?? "";
  return /^\d+$/.test(v) ? ` Nouvel essai possible dans ${humanDelay(Number(v))}.` : "";
}

/** URL d'une API PISTE avec ses paramètres (tableaux répétés, valeurs vides omises). (fonction pure, testée) */
export function apiUrl(path: string, query: Record<string, unknown> = {}): string {
  const url = new URL(PISTE_API_URL + path);
  for (const [k, v] of Object.entries(query)) {
    for (const x of Array.isArray(v) ? v : [v]) if (x !== undefined && x !== null && x !== "") url.searchParams.append(k, String(x));
  }
  return url.toString();
}

const parseJson = (text: string): unknown => {
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

export class PisteClient {
  private token: { value: string; expires: number; key: string } | null = null;
  private pending: Promise<string> | null = null;

  constructor(
    private credentials: () => PisteCredentials,
    private http: HttpFn = fetchHttp,
    private now: () => number = Date.now,
    /** Réponses déjà obtenues (src/mcp/cache.ts) : un appel identique ne coûte rien sur le quota. */
    private cache: PisteCache | null = null
  ) {}

  /** Nombre d'appels réellement envoyés aux API (hors jeton et hors cache) depuis la création. */
  apiCalls = 0;

  /** Change de cache (ex. base SQLite ouverte une fois Obsidian prêt, src/mcp/index.ts). */
  useCache(cache: PisteCache | null): void {
    this.cache = cache;
  }

  /** Envoi d'une requête ; « injoignable » si le transport échoue. */
  private async send(what: string, req: HttpRequest): Promise<HttpResponse> {
    try {
      return await this.http(req);
    } catch (e) {
      throw new PisteError(`${what} injoignable : ${(e as Error).message}`);
    }
  }

  /**
   * Jeton OAuth, gardé jusqu'à une minute avant son expiration ; `force` : nouveau jeton. Une seule demande à la
   * fois : des appels simultanés (lot JSON-RPC, outils lancés en parallèle) attendent la même.
   */
  private accessToken(force: boolean): Promise<string> {
    if (!this.pending) this.pending = this.fetchToken(force).finally(() => (this.pending = null));
    return this.pending;
  }

  private async fetchToken(force: boolean): Promise<string> {
    const c = this.credentials();
    if (!c.clientId || !c.clientSecret)
      throw new PisteError("Identifiants PISTE absents : renseigner le Client ID et le Client secret dans les réglages du plugin e-actes.app (section « API PISTE »).");
    const key = `${c.clientId}:${c.clientSecret}`;
    if (!force && this.token?.key === key && this.token.expires > this.now()) return this.token.value;
    const r = await this.send("PISTE (jeton OAuth)", {
      url: PISTE_OAUTH_URL,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId, client_secret: c.clientSecret, scope: "openid" }).toString(),
    });
    if (r.status === 400 || r.status === 401)
      throw new PisteError("Identifiants PISTE refusés : vérifier le Client ID et le Client secret (application de PRODUCTION, pas « SANDBOX ») dans les réglages du plugin.", r.status);
    if (r.status >= 300) throw new PisteError(httpErrorMessage("PISTE (jeton OAuth)", r.status, r.header("retry-after"), r.text), r.status);
    const d = parseJson(r.text) as { access_token?: string; expires_in?: number } | null;
    if (!d?.access_token) throw new PisteError("PISTE : pas de jeton OAuth dans la réponse.");
    this.token = { value: d.access_token, expires: this.now() + Math.max(60, (d.expires_in ?? 3600) - 60) * 1000, key };
    return d.access_token;
  }

  /**
   * Appel d'une API PISTE. `path` commence par « / » (ex. « /cassation/judilibre/v1.0/search »). GET : `query` en
   * paramètres ; POST : `json` en corps. Sur 401, un seul renouvellement du jeton (expiré côté serveur).
   */
  async call(api: string, method: "GET" | "POST", path: string, opts: { query?: Record<string, unknown>; json?: unknown } = {}): Promise<unknown> {
    const req = (token: string): HttpRequest => ({
      url: apiUrl(path, opts.query),
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(opts.json !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
    });
    const key = `${method} ${apiUrl(path, opts.query)} ${opts.json !== undefined ? JSON.stringify(opts.json) : ""}`;
    const cached = this.cache?.get(key);
    if (cached !== undefined) return cached;
    this.apiCalls++;
    let r = await this.send(api, req(await this.accessToken(false)));
    if (r.status === 401) r = await this.send(api, req(await this.accessToken(true)));
    if (r.status >= 300) throw new PisteError(httpErrorMessage(api, r.status, r.header("retry-after"), r.text), r.status);
    const value = parseJson(r.text);
    if (value !== null) this.cache?.set(key, value);
    return value;
  }
}

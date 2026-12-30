import { Notice, Platform, requestUrl } from "obsidian";
import { PublishResult, problemText, refusalOf } from "../billing-sync";
import type { AccountInfo } from "../billing-sync";
import type AlexPlugin from "../main";
import { AuthEndpoints, LOCAL, PRODUCTION, RESOURCES, ServiceId, backupClientHeader } from "./config";
import { DeviceCredentials } from "./credentials";
import { startLoopback } from "./loopback";
import { authorizeUrl, checkCallback, deviceHint, pkcePair, randomB64url, redirectUriFor } from "./pkce";
import { deviceCredentials } from "./storage";
import { HttpFn, HttpResponse, TokenClient, TokenError } from "./token-client";
import { AuthError, ServiceClient, ServiceRequest, ServiceTokens } from "./session";

/**
 * Compte alex-app.fr de ce coffre (PLAN-auth.md, T3 à T5) : connexion (navigateur du système, retour sur 127.0.0.1,
 * PKCE + clé DPoP), état, déconnexion ; appels des services (`fetch`) avec un jeton DPoP par service, renouvelé
 * à la demande (session.ts). Au démarrage puis toutes les 12 h, un rafraîchissement garde la connexion vivante (elle
 * expire après 30 jours sans usage) ; perdue, reconnect.ts propose de la refaire en un clic.
 * Application de bureau seulement (adresse de bouclage : module http de Node).
 */
export class Account {
  private creds: DeviceCredentials | null = null;
  /** Connexion en cours : son annulation, et sa fin (une nouvelle connexion l'attend après l'avoir annulée). */
  private signingIn: { cancel: () => void; done: Promise<void> } | null = null;
  /** Point de jeton, jetons des services, client des services : un seul jeu par environnement. */
  private wired: { env: AuthEndpoints; client: TokenClient; tokens: ServiceTokens; services: ServiceClient } | null = null;
  /** Appelés après une connexion ou une déconnexion (onglet des réglages). */
  private listeners = new Set<() => void>();

  constructor(private plugin: AlexPlugin) {}

  /** Adresses du compte et des services : production, ou pile locale (réglage `authEnvironment`, data.json). */
  get endpoints(): AuthEndpoints {
    return this.plugin.settings.authEnvironment === "local" ? LOCAL : PRODUCTION;
  }

  get available(): boolean {
    return Platform.isDesktopApp;
  }

  get inProgress(): boolean {
    return this.signingIn !== null;
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private changed(): void {
    for (const cb of this.listeners) cb();
  }

  async credentials(): Promise<DeviceCredentials> {
    return (this.creds ??= await deviceCredentials(this.plugin));
  }

  async isSignedIn(): Promise<boolean> {
    try {
      return await (await this.credentials()).isSignedIn();
    } catch (e) {
      await this.plugin.log("warn", "compte", `état de la connexion illisible (${(e as Error).message})`, e);
      return false;
    }
  }

  private async wire(): Promise<NonNullable<Account["wired"]>> {
    const env = this.endpoints;
    if (this.wired?.env === env) return this.wired;
    const client = new TokenClient(env, obsidianHttp);
    const tokens = new ServiceTokens(await this.credentials(), client);
    tokens.onWipe = () => void this.plugin.backup.remoteWipe();
    return (this.wired = { env, client, tokens, services: new ServiceClient(tokens, obsidianHttp) });
  }

  private async tokenClient(): Promise<TokenClient> {
    return (await this.wire()).client;
  }

  /**
   * Appel authentifié d'un service alex-app.fr : `path` relatif à son adresse (ex. « /v1/convert »). Lève une
   * AuthError (non connecté, reconnexion, accès refusé…) ; les autres réponses sont rendues telles quelles.
   */
  async fetch(service: ServiceId, path: string, req: Omit<ServiceRequest, "url">): Promise<HttpResponse> {
    const { services } = await this.wire();
    try {
      // la sauvegarde, le compte et le routeur de modèles sont servis par l'API, qui exige la version du plugin
      const api = service === "backup" || service === "account" || service === "llm";
      const headers = api ? { ...(req.headers ?? {}), "X-Alex-Client": backupClientHeader(this.plugin.manifest.version) } : req.headers;
      return await services.fetch(RESOURCES[service], { ...req, headers, url: `${this.endpoints.services[service]}${path}` });
    } catch (e) {
      if (e instanceof AuthError && e.code === "sign_in_required") void this.plugin.reconnect.lost(e.message);
      if (e instanceof AuthError && (e.code === "sign_in_required" || e.code === "signed_out")) this.changed();
      throw e;
    }
  }

  /**
   * Transport JSON du service de sauvegarde (src/backup/api.ts) : jeton DPoP et en-tête de version du plugin par
   * `fetch("backup", …)`.
   */
  backupTransport(): (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; text: string }> {
    return async (method, path, body, headers) => {
      const r = await this.fetch("backup", path, {
        method,
        headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(headers ?? {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, text: r.text };
    };
  }

  /**
   * Où en est l'accès à la sauvegarde pour ce coffre :
   * - `signed-out` : pas connecté ;
   * - `not-included` : l'offre du compte ne l'inclut pas (rôle BACKUP_BETA absent des jetons) ;
   * - `needs-consent` : l'offre l'inclut mais cet appareil a été autorisé avant (sans la sauvegarde) : une nouvelle
   *   autorisation la lui ajoute (même appareil, renouvelé) ;
   * - `ready` : un jeton de sauvegarde est obtenu.
   */
  backupAccess(): Promise<BackupAccess> {
    return this.serviceAccess(RESOURCES.backup, "BACKUP_BETA");
  }

  /** Où en est l'accès au routeur de modèles (assistant IA de l'abonnement, rôle LLM_ROUTER) : comme backupAccess. */
  llmAccess(): Promise<ServiceAccess> {
    return this.serviceAccess(RESOURCES.llm, "LLM_ROUTER");
  }

  private async serviceAccess(resource: string, role: string): Promise<ServiceAccess> {
    if (!this.available || !(await this.isSignedIn())) return "signed-out";
    const { tokens } = await this.wire();
    const ready = await tokens.get(resource).then(
      () => true,
      (e) => {
        if (e instanceof AuthError && e.code === "forbidden") return false;
        throw e;
      }
    );
    return serviceAccessFrom(ready, ready ? null : await this.anyRoles(tokens), role);
  }

  /**
   * Publie l'identité de facturation du compte (PUT /desktop/v1/billing). `needs-consent` : ce poste a été autorisé
   * avant que le compte ne soit une ressource ; une nouvelle autorisation (« Se connecter ») la lui ajoute.
   */
  async publishBilling(body: unknown): Promise<PublishResult> {
    if (!(await this.signedInHere())) return "signed-out";
    try {
      const r = await this.fetch("account", "/billing", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return r.status === 200 ? "done" : { error: problemText(r.status, r.text) };
    } catch (e) {
      return refusalOf(e instanceof AuthError ? e.code : null, (e as Error).message);
    }
  }

  /**
   * Le compte (GET /desktop/v1/account) : courriel et identité de facturation, pour provisionner la fiche de l'avocat
   * d'un coffre neuf. null hors connexion, sans autorisation du compte, ou si l'API ne répond pas.
   */
  async readAccount(): Promise<AccountInfo | null> {
    if (!(await this.signedInHere())) return null;
    try {
      const r = await this.fetch("account", "/account", { method: "GET" });
      return r.status === 200 ? (JSON.parse(r.text) as AccountInfo) : null;
    } catch {
      return null;
    }
  }

  private async signedInHere(): Promise<boolean> {
    return this.available && (await this.isSignedIn());
  }

  /**
   * Offre du compte (rôles portés par les jetons) : abonnement, assistant IA, sauvegarde. Hors connexion, ou si aucun
   * jeton n'est émis (aucune offre), tout est faux. Jamais d'exception.
   */
  async offer(): Promise<AccountOffer> {
    if (!(await this.signedInHere())) return offerOf(null);
    try {
      const { tokens } = await this.wire();
      for (const r of [RESOURCES.llm, RESOURCES.backup]) {
        const token = await tokens.get(r).then((t) => t.token, () => null);
        if (token) return offerOf(claimsOf(token).roles);
      }
      return offerOf(await this.anyRoles(tokens));
    } catch {
      return offerOf(null);
    }
  }

  /** Rôles du compte, lus dans le jeton d'un autre service ; null si aucun n'est accessible. */
  private async anyRoles(tokens: ServiceTokens): Promise<unknown> {
    for (const r of [RESOURCES.ocr, RESOURCES.mcp]) {
      const token = await tokens.get(r).then((t) => t.token, () => null);
      if (token) return claimsOf(token).roles;
    }
    return null;
  }

  /**
   * Identifiant de cet appareil côté compte (grant OAuth, claim `sid` du jeton de sauvegarde) : c'est le `deviceId` du
   * protocole de sauvegarde (BACKUP-CRYPTO.md §8.1).
   */
  async backupGrantId(): Promise<string> {
    const { token } = await (await this.wire()).tokens.get(RESOURCES.backup);
    const { sid } = claimsOf(token);
    if (typeof sid !== "string") throw new Error("jeton de sauvegarde sans identifiant d'appareil");
    return sid;
  }

  /**
   * Au démarrage puis toutes les 12 h : un rafraîchissement (jeton OCR, renouvelé de force) garde la connexion vivante ;
   * perdue, avis « Se reconnecter » (reconnect.ts). Un échec réseau ne déconnecte pas : nouvel essai au suivant.
   */
  async keepAlive(when = "au démarrage"): Promise<void> {
    if (!this.available || !(await this.isSignedIn())) return;
    try {
      await (await this.wire()).tokens.get(RESOURCES.ocr, true);
      await this.plugin.log("info", "compte", `connexion renouvelée ${when}`);
    } catch (e) {
      await this.plugin.log("warn", "compte", `connexion non renouvelée ${when} : ${(e as Error).message}`);
      if (e instanceof AuthError && e.code === "sign_in_required") await this.plugin.reconnect.lost(e.message);
      this.changed();
    }
  }

  /**
   * Connexion : page de consentement dans le navigateur du système, retour sur 127.0.0.1, échange du code. Une
   * connexion déjà ouverte (page du navigateur abandonnée, « Retour » puis « Se connecter » dans l'assistant de
   * configuration) est annulée et remplacée par la nouvelle, qui rouvre la page : jamais de refus.
   */
  async signIn(): Promise<void> {
    if (!this.available) return void new Notice("Connexion au compte alex-app.fr : application de bureau seulement.");
    const previous = this.signingIn;
    if (previous) {
      previous.cancel();
      await previous.done;
    }
    let cancelled = false;
    let lb: Awaited<ReturnType<typeof startLoopback>> | null = null;
    let finish!: () => void;
    const current = { cancel: () => ((cancelled = true), lb?.close()), done: new Promise<void>((r) => (finish = r)) };
    this.signingIn = current;
    try {
      await this.runSignIn(() => cancelled, (l) => (lb = l));
    } finally {
      if (this.signingIn === current) this.signingIn = null;
      finish();
      this.changed();
    }
  }

  /** Une connexion (signIn) : `cancelled` lu après chaque attente, `onLoopback` reçoit le serveur de retour. */
  private async runSignIn(cancelled: () => boolean, onLoopback: (lb: Awaited<ReturnType<typeof startLoopback>>) => void): Promise<void> {
    const ep = this.endpoints;
    const notice = new Notice("Compte alex-app.fr : connexion dans le navigateur…", 0);
    try {
      const creds = await this.credentials();
      const key = await creds.ensureKey();
      const jkt = await creds.thumbprint();
      const { verifier, challenge } = await pkcePair();
      const state = randomB64url();
      const lb = await startLoopback(undefined, (q) => checkCallback(q, state, ep.issuer).ok);
      onLoopback(lb);
      if (cancelled()) {
        lb.close();
        throw new Error("connexion remplacée");
      }
      const redirectUri = redirectUriFor(lb.port);
      window.open(authorizeUrl(ep, { redirectUri, challenge, state, jkt, deviceHint: deviceHint(this.plugin.app.vault.getName(), hostName()) }));
      const back = checkCallback(await lb.result, state, ep.issuer);
      if (!back.ok) throw new Error(back.reason === "refus" ? "autorisation refusée dans le navigateur" : `retour invalide (${back.detail ?? back.reason})`);
      notice.setMessage("Compte alex-app.fr : enregistrement de l'appareil…");
      const tokens = await (await this.tokenClient()).exchange(key, { code: back.code, verifier, redirectUri, resource: RESOURCES.ocr });
      await creds.setRefreshToken(tokens.refreshToken);
      (await this.wire()).tokens.seed(RESOURCES.ocr, tokens);
      await this.plugin.reconnect.restored();
      await this.plugin.log("info", "compte", `appareil connecté (${ep === LOCAL ? "pile locale" : "production"}) ; scope : ${tokens.scope || "aucun"}`);
      new Notice(tokens.scope ? "Compte alex-app.fr : connecté." : "Compte alex-app.fr : connecté, mais sans accès à l'OCR (abonnement ?).", 8000);
      // assistant IA de l'abonnement : Copilot configuré avec le routeur de modèles (sans effet hors offre IA)
      void this.plugin.llmRouter.provision();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!cancelled()) new Notice(`Compte alex-app.fr : connexion impossible (${msg}).`, 10000);
      await this.plugin.log(cancelled() ? "info" : "warn", "compte", `connexion ${cancelled() ? "annulée" : `impossible : ${msg}`}`, cancelled() ? undefined : e);
    } finally {
      notice.hide();
    }
  }

  /** Annule une connexion en cours (fenêtre du navigateur abandonnée). */
  cancelSignIn(): void {
    this.signingIn?.cancel();
  }

  /** Déconnexion : jeton révoqué côté compte (appareil retiré), jeton et clé effacés de ce poste. */
  async signOut(): Promise<void> {
    try {
      const creds = await this.credentials();
      // clé du routeur de modèles retirée de Copilot et révoquée (avant le jeton : la révocation l'exige)
      await this.plugin.llmRouter.release();
      const rt = await creds.refreshToken();
      const revoked = rt ? await (await this.tokenClient()).revoke(rt) : true;
      this.wired?.tokens.clear();
      await creds.clear();
      await this.plugin.reconnect.restored(); // déconnexion voulue : rien à rappeler
      await this.plugin.log("info", "compte", `déconnecté${revoked ? "" : " (révocation non confirmée par le serveur)"}`);
      new Notice("Compte alex-app.fr : déconnecté.");
    } catch (e) {
      await this.plugin.log("error", "compte", `déconnexion : ${(e as Error).message}`, e);
      new Notice(`Compte alex-app.fr : déconnexion incomplète (${(e as Error).message}).`);
    } finally {
      this.changed();
    }
  }
}

/** Nom du poste (module os de Node, application de bureau) ; vide s'il est illisible. */
function hostName(): string {
  try {
    return (require("os") as typeof import("os")).hostname();
  } catch {
    return "";
  }
}

export type ServiceAccess = "signed-out" | "not-included" | "needs-consent" | "ready";
export type BackupAccess = ServiceAccess;

/**
 * Accès à un service réservé à un rôle, connecté : jeton du service obtenu → prêt ; sinon, rôle dans les jetons des
 * autres services → autorisation à compléter sur ce poste ; sinon hors offre. (fonction pure, testée)
 */
/** Ce que l'offre du compte comprend (assistant de configuration, src/onboarding-wizard.ts). */
export interface AccountOffer {
  /** Abonnement actif ou accès offert (CUSTOMER, FREEBIE) : reconnaissance de texte, outils juridiques. */
  subscribed: boolean;
  /** Assistant IA d'alex-app.fr (LLM_ROUTER). */
  ia: boolean;
  /** Sauvegarde chiffrée (BACKUP_BETA). */
  backup: boolean;
}

/** Offre d'après les rôles des jetons. (fonction pure, testée) */
export function offerOf(roles: unknown): AccountOffer {
  const r = Array.isArray(roles) ? roles : [];
  return { subscribed: r.includes("CUSTOMER") || r.includes("FREEBIE"), ia: r.includes("LLM_ROUTER"), backup: r.includes("BACKUP_BETA") };
}

export function serviceAccessFrom(token: boolean, roles: unknown, role: string): ServiceAccess {
  if (token) return "ready";
  return Array.isArray(roles) && roles.includes(role) ? "needs-consent" : "not-included";
}

/** Accès à la sauvegarde (rôle BACKUP_BETA). (fonction pure, testée) */
export const backupAccessFrom = (backupToken: boolean, roles: unknown): BackupAccess => serviceAccessFrom(backupToken, roles, "BACKUP_BETA");

/** Charge utile d'un jeton d'accès (lue sans vérification : le plugin ne s'en sert que pour lui-même). (pure, testée) */
export function claimsOf(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const json = decodeURIComponent(
    Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`).join("")
  );
  return JSON.parse(json) as Record<string, unknown>;
}

/** Erreur du point de jeton exigeant une nouvelle connexion ? */
export const mustSignIn = (e: unknown): boolean => e instanceof TokenError && e.mustSignIn;

/** Transport HTTP par `requestUrl` d'Obsidian (pas de CORS depuis app://obsidian.md), en-têtes de réponse lisibles. */
export const obsidianHttp: HttpFn = async (req) => {
  const { "Content-Type": contentType, ...headers0 } = req.headers;
  const r = await requestUrl({ url: req.url, method: req.method, headers: headers0, contentType, body: req.body, throw: false });
  const headers = Object.fromEntries(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return { status: r.status, text: r.text, header: (n) => headers[n.toLowerCase()] ?? null };
};

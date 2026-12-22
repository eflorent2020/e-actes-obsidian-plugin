import { Notice, Platform, requestUrl } from "obsidian";
import type EActesPlugin from "../main";
import { AuthEndpoints, LOCAL, PRODUCTION, RESOURCES } from "./config";
import { DeviceCredentials } from "./credentials";
import { startLoopback } from "./loopback";
import { authorizeUrl, checkCallback, deviceHint, pkcePair, randomB64url, redirectUriFor } from "./pkce";
import { deviceCredentials } from "./storage";
import { HttpFn, TokenClient, TokenError } from "./token-client";

/**
 * Compte e-actes.app de ce coffre (PLAN-auth.md, T3) : connexion (navigateur du système, retour sur 127.0.0.1,
 * PKCE + clé DPoP), état, déconnexion. Les jetons d'accès par service (ocr, mcp) et leur renouvellement : T4.
 * Application de bureau seulement (adresse de bouclage : module http de Node).
 */
export class Account {
  private creds: DeviceCredentials | null = null;
  private signingIn: { cancel: () => void } | null = null;
  /** Appelés après une connexion ou une déconnexion (onglet des réglages). */
  private listeners = new Set<() => void>();

  constructor(private plugin: EActesPlugin) {}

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

  private tokenClient(): TokenClient {
    return new TokenClient(this.endpoints, obsidianHttp);
  }

  /** Connexion : page de consentement dans le navigateur du système, retour sur 127.0.0.1, échange du code. */
  async signIn(): Promise<void> {
    if (!this.available) return void new Notice("Connexion au compte e-actes.app : application de bureau seulement.");
    if (this.signingIn) return void new Notice("Connexion déjà en cours : terminez-la dans le navigateur.");
    const ep = this.endpoints;
    const notice = new Notice("Compte e-actes.app : connexion dans le navigateur…", 0);
    let cancelled = false;
    try {
      const creds = await this.credentials();
      const key = await creds.ensureKey();
      const jkt = await creds.thumbprint();
      const { verifier, challenge } = await pkcePair();
      const state = randomB64url();
      const lb = await startLoopback(undefined, (q) => checkCallback(q, state, ep.issuer).ok);
      this.signingIn = { cancel: () => ((cancelled = true), lb.close()) };
      const redirectUri = redirectUriFor(lb.port);
      window.open(authorizeUrl(ep, { redirectUri, challenge, state, jkt, deviceHint: deviceHint(this.plugin.app.vault.getName(), hostName()) }));
      const back = checkCallback(await lb.result, state, ep.issuer);
      if (!back.ok) throw new Error(back.reason === "refus" ? "autorisation refusée dans le navigateur" : `retour invalide (${back.detail ?? back.reason})`);
      notice.setMessage("Compte e-actes.app : enregistrement de l'appareil…");
      const tokens = await this.tokenClient().exchange(key, { code: back.code, verifier, redirectUri, resource: RESOURCES.ocr });
      await creds.setRefreshToken(tokens.refreshToken);
      await this.plugin.log("info", "compte", `appareil connecté (${ep === LOCAL ? "pile locale" : "production"}) ; scope : ${tokens.scope || "aucun"}`);
      new Notice(tokens.scope ? "Compte e-actes.app : connecté." : "Compte e-actes.app : connecté, mais sans accès à l'OCR (abonnement ?).", 8000);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!cancelled) new Notice(`Compte e-actes.app : connexion impossible (${msg}).`, 10000);
      await this.plugin.log(cancelled ? "info" : "warn", "compte", `connexion ${cancelled ? "annulée" : `impossible : ${msg}`}`, cancelled ? undefined : e);
    } finally {
      this.signingIn = null;
      notice.hide();
      this.changed();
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
      const rt = await creds.refreshToken();
      const revoked = rt ? await this.tokenClient().revoke(rt) : true;
      await creds.clear();
      await this.plugin.log("info", "compte", `déconnecté${revoked ? "" : " (révocation non confirmée par le serveur)"}`);
      new Notice("Compte e-actes.app : déconnecté.");
    } catch (e) {
      await this.plugin.log("error", "compte", `déconnexion : ${(e as Error).message}`, e);
      new Notice(`Compte e-actes.app : déconnexion incomplète (${(e as Error).message}).`);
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

/** Erreur du point de jeton exigeant une nouvelle connexion ? */
export const mustSignIn = (e: unknown): boolean => e instanceof TokenError && e.mustSignIn;

/** Transport HTTP par `requestUrl` d'Obsidian (pas de CORS depuis app://obsidian.md), en-têtes de réponse lisibles. */
export const obsidianHttp: HttpFn = async (req) => {
  const { "Content-Type": contentType, ...headers0 } = req.headers;
  const r = await requestUrl({ url: req.url, method: req.method, headers: headers0, contentType, body: req.body, throw: false });
  const headers = Object.fromEntries(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return { status: r.status, text: r.text, header: (n) => headers[n.toLowerCase()] ?? null };
};

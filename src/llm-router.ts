import { Notice, normalizePath, requestUrl } from "obsidian";
import type AlexPlugin from "./main";
import { OPENCODE_BACKEND, OPENCODE_NO_FREE_MODELS, isCopilotInstalled } from "./copilot";
import { AuthError } from "./auth/session";
import { problemText } from "./billing-sync";

/**
 * Assistant IA de l'abonnement alex-app.fr (routeur de modèles compatible OpenAI, rôle LLM_ROUTER ; conception :
 * « CONCEPTION-model-router » du dépôt alex-app.fr, §19, option B « clé d'appareil »).
 *
 * Quand ce poste est connecté au compte et que l'offre inclut l'IA, Copilot est provisionné sans copier-coller :
 * - une **clé d'appareil** `alx_…` est demandée au compte (POST /desktop/llm/v1/key, jeton DPoP de l'appareil),
 *   jamais affichée, rangée directement dans le **trousseau d'Obsidian** (`app.secretStorage`) sous l'identifiant
 *   où Copilot range ses propres clés de fournisseur (`apiKeyKeychainId`) ; jamais dans un fichier du coffre ;
 * - un fournisseur « alex-app.fr » (compatible OpenAI, adresse donnée par GET /desktop/llm/v1/config) est ajouté aux
 *   réglages de Copilot avec les modèles de l'offre (GET /llm/v1/models, plus « auto » : le modèle par défaut),
 *   activés pour le chat et l'agent OpenCode ; « auto » devient le modèle par défaut d'OpenCode.
 * Rotation de la clé au démarrage quand le serveur la recommande (`rotateAfter`) ; à la déconnexion, la clé est
 * révoquée et le fournisseur retiré de Copilot. Hors offre IA (BYOK) : rien n'est touché, la clé du cabinet reste.
 * Claude Code n'est pas concerné (API Anthropic, pas Chat Completions).
 */

/** Identifiant du fournisseur dans les réglages de Copilot (`providers`, préfixe des `baseModelId`). */
export const ROUTER_PROVIDER_ID = "alex-app-fr";
export const ROUTER_DISPLAY_NAME = "alex-app.fr";
/** Modèle virtuel du routeur : la première route accessible à l'offre, avec bascule. */
export const AUTO_MODEL = "auto";
/** Page du compte (après `accountPage`) : offre IA, clés d'assistant IA des postes. */
export const ROUTER_ACCOUNT_PAGE = "/assistant-ia";

/** Un modèle du routeur tel que Copilot le décrit (`configuredModels[].info`). */
export interface RouterModel {
  id: string;
  displayName: string;
  description?: string;
  limits?: { context?: number; output?: number };
  reasoning?: boolean;
}

/** État de la clé de cet appareil (GET /desktop/llm/v1/key). */
export interface DeviceKeyStatus {
  exists: boolean;
  prefix?: string | null;
  expiresAt?: string | null;
  rotateAfter?: string | null;
}

export type RouterState =
  | { kind: "signed-out" | "not-included" | "needs-consent" | "no-copilot" | "copilot-not-ready" | "no-keychain" | "too-many-keys" }
  | { kind: "ready"; models: number; backend: string }
  | { kind: "error"; detail: string };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);

/**
 * Identifiant du secret de la clé dans le trousseau, au format de Copilot (`copilot-v<vault>-provider-<nom>-api-key`,
 * vault : `_keychainVaultId` de son data.json, 8 caractères hexadécimaux) ; null si Copilot n'a pas encore d'identifiant.
 * (fonction pure, testée)
 */
export function routerKeychainId(vaultId: unknown): string | null {
  return typeof vaultId === "string" && /^[a-f0-9]{8}$/.test(vaultId) ? `copilot-v${vaultId}-provider-${ROUTER_PROVIDER_ID}-api-key` : null;
}

/** Clé à créer ou à faire tourner ? (absente, ou date de rotation recommandée passée) (fonction pure, testée) */
export function needsRotation(status: DeviceKeyStatus, now: number): boolean {
  if (!status.exists) return true;
  const at = status.rotateAfter ? Date.parse(status.rotateAfter) : NaN;
  return Number.isFinite(at) && at <= now;
}

/** Une clé `alx_` en clair dans ce texte (fichier du coffre) ? (fonction pure, testée) */
export const containsRouterKey = (text: string): boolean => /(^|[^A-Za-z0-9])alx_[A-Za-z0-9_-]{20,}/.test(text);

/**
 * Réponse de GET /llm/v1/models → modèles pour Copilot : « auto » d'abord, puis les routes dans l'ordre du routeur
 * (priorité), noms et limites des champs `alex_*`. (fonction pure, testée)
 */
export function routerModels(body: unknown): RouterModel[] {
  const auto: RouterModel = { id: AUTO_MODEL, displayName: "Automatique (alex-app.fr)", description: "Le modèle par défaut de votre offre, avec bascule en cas de panne" };
  const out: RouterModel[] = [auto];
  for (const m of arr(obj(body).data).map(obj)) {
    const id = str(m.id);
    if (!id || id === AUTO_MODEL || out.some((x) => x.id === id)) continue;
    const model: RouterModel = { id, displayName: str(m.alex_display_name) || id };
    const description = str(m.alex_description);
    if (description) model.description = description;
    const context = num(m.alex_context_window);
    const output = num(m.alex_max_output_tokens);
    if (context || output) model.limits = { ...(context ? { context } : {}), ...(output ? { output } : {}) };
    if (arr(obj(m.alex_reasoning).allowed).some((e) => e !== "none")) model.reasoning = true;
    out.push(model);
  }
  return out;
}

export interface RouterProvision {
  /** Adresse compatible OpenAI (`…/llm/v1`). */
  baseUrl: string;
  keychainId: string;
  models: RouterModel[];
  now: number;
  /** Nouvel identifiant de modèle configuré (UUID, comme Copilot). */
  newId: () => string;
}

/** Nouvelle liste des modèles activés : modèles retirés ôtés, nouveaux ajoutés en tête, choix de l'utilisateur gardés. */
function enabledWith(current: unknown, previous: Set<string>, next: string[]): string[] {
  const nextSet = new Set(next);
  const kept = arr(current).filter((id): id is string => typeof id === "string" && (!previous.has(id) || nextSet.has(id)));
  const added = next.filter((id) => !previous.has(id) && !kept.includes(id));
  return [...added, ...kept];
}

/**
 * Réglages de Copilot avec le fournisseur alex-app.fr (clé dans le trousseau, `apiKeyKeychainId`) et ses modèles,
 * activés pour le chat et OpenCode ; null si rien ne change. Le reste est conservé : champs ajoutés par Copilot,
 * identifiants des modèles déjà configurés, modèles désactivés par l'utilisateur, modèle par défaut d'OpenCode s'il
 * est déjà un modèle alex-app.fr, agent choisi (OpenCode seulement si aucun ne l'est). (fonction pure, testée)
 */
export function withRouterProvider(data: Obj, p: RouterProvision): Obj | null {
  const providers = obj(data.providers);
  const old = obj(providers[ROUTER_PROVIDER_ID]);
  const provider = {
    ...old,
    providerType: "openai-compatible",
    displayName: ROUTER_DISPLAY_NAME,
    baseUrl: p.baseUrl,
    enableCors: false,
    requiresApiKey: true,
    origin: { kind: "byok", templateId: "custom-openai-compatible" },
    providerId: ROUTER_PROVIDER_ID,
    addedAt: typeof old.addedAt === "number" ? old.addedAt : p.now,
    apiKeyKeychainId: p.keychainId,
  };
  const all = arr(data.configuredModels).map(obj);
  const mine = all.filter((m) => m.providerId === ROUTER_PROVIDER_ID);
  const models = p.models.map((m) => {
    const prev = mine.find((x) => obj(x.info).id === m.id) ?? {};
    return { ...prev, providerId: ROUTER_PROVIDER_ID, info: { ...obj(prev.info), ...m }, configuredModelId: str(prev.configuredModelId) || p.newId(), configuredAt: typeof prev.configuredAt === "number" ? prev.configuredAt : p.now };
  });
  const previous = new Set(mine.map((m) => str(m.configuredModelId)));
  const ids = models.map((m) => m.configuredModelId);
  const backends = { ...obj(data.backends) };
  for (const b of ["chat", OPENCODE_BACKEND]) backends[b] = { ...obj(backends[b]), enabledModels: enabledWith(obj(backends[b]).enabledModels, previous, ids) };

  const am = { ...obj(data.agentMode) };
  const amBackends = { ...obj(am.backends) };
  const opencode = { ...obj(amBackends.opencode) };
  if (!str(obj(opencode.defaultModel).baseModelId).startsWith(`${ROUTER_PROVIDER_ID}/`)) opencode.defaultModel = { baseModelId: `${ROUTER_PROVIDER_ID}/${AUTO_MODEL}`, effort: null };
  if (!str(am.activeBackend)) {
    am.activeBackend = OPENCODE_BACKEND;
    opencode.envOverrides = { ...obj(opencode.envOverrides), [OPENCODE_NO_FREE_MODELS]: "1" };
  }
  const next: Obj = {
    ...data,
    providers: { ...providers, [ROUTER_PROVIDER_ID]: provider },
    configuredModels: [...all.filter((m) => m.providerId !== ROUTER_PROVIDER_ID), ...models],
    backends,
    agentMode: { ...am, backends: { ...amBackends, opencode } },
  };
  return JSON.stringify(next) === JSON.stringify(data) ? null : next;
}

/** Réglages de Copilot sans le fournisseur alex-app.fr ni ses modèles ; null s'il n'y est pas. (fonction pure, testée) */
export function withoutRouterProvider(data: Obj): Obj | null {
  const providers = { ...obj(data.providers) };
  const all = arr(data.configuredModels).map(obj);
  const mine = new Set(all.filter((m) => m.providerId === ROUTER_PROVIDER_ID).map((m) => str(m.configuredModelId)));
  if (!(ROUTER_PROVIDER_ID in providers) && !mine.size) return null;
  delete providers[ROUTER_PROVIDER_ID];
  const backends = { ...obj(data.backends) };
  for (const [b, v] of Object.entries(backends)) {
    if (Array.isArray(obj(v).enabledModels)) backends[b] = { ...obj(v), enabledModels: arr(obj(v).enabledModels).filter((id) => !mine.has(id as string)) };
  }
  const am = { ...obj(data.agentMode) };
  const amBackends = { ...obj(am.backends) };
  const opencode = { ...obj(amBackends.opencode) };
  if (str(obj(opencode.defaultModel).baseModelId).startsWith(`${ROUTER_PROVIDER_ID}/`)) delete opencode.defaultModel;
  return {
    ...data,
    providers,
    configuredModels: all.filter((m) => m.providerId !== ROUTER_PROVIDER_ID),
    backends,
    agentMode: { ...am, backends: { ...amBackends, opencode } },
  };
}

/** Texte de l'état pour les réglages. (fonction pure, testée) */
export function routerStateText(s: RouterState): string {
  switch (s.kind) {
    case "signed-out":
      return "Non connecté au compte.";
    case "not-included":
      return "Votre offre n'inclut pas l'IA : Copilot garde la clé du cabinet (Mistral ou autre).";
    case "needs-consent":
      return "Votre offre inclut l'IA, mais ce poste a été autorisé avant : autorisez l'assistant dans le navigateur (un clic, sans vous déconnecter).";
    case "no-copilot":
      return "Copilot n'est pas installé.";
    case "copilot-not-ready":
      return "Ouvrez l'assistant (Copilot) une première fois, puis « Configurer Copilot ».";
    case "too-many-keys":
      return "Nombre maximal de clés d'assistant IA atteint : chaque poste ou coffre relié au compte en garde une. Révoquez celles des postes ou coffres que vous n'utilisez plus (Mon compte → Assistant IA), puis réessayez.";
    case "no-keychain":
      return "Trousseau d'Obsidian indisponible (Obsidian 1.11.4 ou plus requis).";
    case "ready":
      return `Copilot configuré : fournisseur « ${ROUTER_DISPLAY_NAME} », ${s.models} modèle${s.models > 1 ? "s" : ""} (dont « auto »)${s.backend === OPENCODE_BACKEND ? "" : " — choisissez l'agent OpenCode pour les utiliser"}.`;
    case "error":
      return `Configuration impossible : ${s.detail}.`;
  }
}

/** Code d'erreur d'une réponse de l'API (RFC 9457 : `code`). */
function codeOf(text: string): string {
  try {
    return str((JSON.parse(text) as { code?: unknown }).code);
  } catch {
    return "";
  }
}

export class LlmRouter {
  /** Dernier état connu (réglages) ; null tant qu'aucune vérification n'a eu lieu. */
  last: RouterState | null = null;
  private running: Promise<RouterState> | null = null;
  /** Autorisation à compléter déjà proposée par un message (une fois par session d'Obsidian). */
  private consentOffered = false;
  private listeners = new Set<() => void>();

  constructor(private plugin: AlexPlugin) {}

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private get secrets(): { getSecret(id: string): string | null; setSecret(id: string, v: string): void } | null {
    const s = (this.plugin.app as { secretStorage?: { getSecret?: unknown; setSecret?: unknown } }).secretStorage;
    return s && typeof s.getSecret === "function" && typeof s.setSecret === "function" ? (s as never) : null;
  }

  /** Provisionne Copilot (voir l'en-tête) ; un seul passage à la fois. Jamais d'exception. */
  provision(): Promise<RouterState> {
    return (this.running ??= this.run().finally(() => (this.running = null)));
  }

  private async run(): Promise<RouterState> {
    let state: RouterState;
    try {
      state = await this.provisionOnce();
    } catch (e) {
      const code = e instanceof AuthError ? e.code : "";
      state = code === "signed_out" || code === "sign_in_required" ? { kind: "signed-out" } : code === "forbidden" ? { kind: "needs-consent" } : { kind: "error", detail: (e as Error).message };
    }
    if (state.kind === "error" || state.kind === "too-many-keys") await this.plugin.log("warn", "assistant-ia", `Copilot non configuré avec alex-app.fr : ${state.kind === "error" ? state.detail : routerStateText(state)}`);
    this.last = state;
    for (const cb of this.listeners) cb();
    if (state.kind === "needs-consent") this.offerConsent();
    return state;
  }

  /**
   * Offre IA incluse mais poste autorisé avant : message avec un bouton qui relance l'autorisation dans le navigateur
   * (même appareil, ressource ajoutée, sans déconnexion) ; le provisionnement suit la connexion. Jamais le navigateur
   * ouvert d'office : le consentement reste un geste de l'utilisateur. Une fois par session.
   */
  private offerConsent(): void {
    if (this.consentOffered || this.plugin.account.inProgress) return;
    this.consentOffered = true;
    const frag = document.createDocumentFragment();
    frag.createSpan({ text: "Votre abonnement alex-app.fr inclut maintenant l'assistant IA. Autorisez ce poste (un clic dans le navigateur) pour que Copilot soit configuré. " });
    const notice = new Notice(frag, 0);
    const btn = notice.messageEl.createEl("button", { text: "Autoriser l'assistant IA", cls: "mod-cta" });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      notice.hide();
      void this.authorize();
    });
  }

  /** Relance l'autorisation de ce poste (navigateur) : la ressource du routeur s'ajoute, puis Copilot est configuré. */
  authorize(): Promise<void> {
    return this.plugin.account.signIn();
  }

  private async provisionOnce(): Promise<RouterState> {
    const { account, copilot } = this.plugin;
    const access = await account.llmAccess();
    if (access !== "ready") return { kind: access };
    if (!isCopilotInstalled(this.plugin.app)) return { kind: "no-copilot" };
    const secrets = this.secrets;
    if (!secrets) return { kind: "no-keychain" };
    const keychainId = routerKeychainId((await copilot.rawData())?._keychainVaultId);
    if (!keychainId) return { kind: "copilot-not-ready" };

    const config = await account.fetch("llm", "/config", { method: "GET" });
    if (config.status !== 200) return { kind: "error", detail: problemText(config.status, config.text) };
    const baseUrl = str(obj(JSON.parse(config.text)).baseUrl).replace(/\/+$/, "");
    if (!baseUrl) return { kind: "error", detail: "adresse du routeur absente" };

    const key = await this.deviceKey(keychainId, secrets);
    if (!("fresh" in key)) return key;
    const models = await this.models(baseUrl, key.key);
    const changed = await copilot.rewrite(
      (d) => withRouterProvider(d, { baseUrl, keychainId, models, now: Date.now(), newId: () => crypto.randomUUID() }),
      `fournisseur ${ROUTER_DISPLAY_NAME} (${models.length} modèles)`
    );
    if (typeof changed === "string") return { kind: "error", detail: changed };
    // nouvelle clé sans autre changement : OpenCode (processus gardé par Copilot) la lit à son lancement
    if (key.fresh && !changed && copilot.loaded) await copilot.reload();
    if (changed || key.fresh) {
      await this.plugin.log("info", "assistant-ia", `Copilot configuré avec alex-app.fr (${models.length} modèles${key.fresh ? ", nouvelle clé d'appareil" : ""})`);
      if (changed) new Notice("Assistant IA alex-app.fr : Copilot est configuré avec les modèles de votre abonnement.", 8000);
    }
    await this.checkLeaks();
    return { kind: "ready", models: models.length, backend: (await copilot.config()).backend };
  }

  /**
   * Clé de cet appareil : celle du trousseau si le serveur en connaît une qui n'est pas à faire tourner ; sinon une
   * nouvelle (création ou rotation, l'ancienne reste valable 24 h), rangée aussitôt dans le trousseau.
   */
  private async deviceKey(keychainId: string, secrets: NonNullable<LlmRouter["secrets"]>): Promise<{ key: string; fresh: boolean } | RouterState> {
    const { account } = this.plugin;
    const stored = secrets.getSecret(keychainId) || "";
    const st = await account.fetch("llm", "/key", { method: "GET" });
    if (st.status !== 200) return { kind: "error", detail: problemText(st.status, st.text) };
    if (stored.startsWith("alx_") && !needsRotation(JSON.parse(st.text) as DeviceKeyStatus, Date.now())) return { key: stored, fresh: false };
    const r = await account.fetch("llm", "/key", { method: "POST" });
    if (r.status === 403 && codeOf(r.text) === "LLM_ACCESS_REQUIRED") return { kind: "not-included" };
    if (r.status === 409 && codeOf(r.text) === "TOO_MANY_KEYS") return { kind: "too-many-keys" };
    if (r.status !== 201 && r.status !== 200) return { kind: "error", detail: problemText(r.status, r.text) };
    const key = str(obj(JSON.parse(r.text)).key);
    if (!key.startsWith("alx_")) return { kind: "error", detail: "clé d'appareil invalide" };
    secrets.setSecret(keychainId, key);
    return { key, fresh: true };
  }

  /** Modèles de l'offre (GET /llm/v1/models, avec la clé) ; « auto » seul si la liste est illisible. */
  private async models(baseUrl: string, key: string): Promise<RouterModel[]> {
    try {
      const r = await requestUrl({ url: `${baseUrl}/models`, method: "GET", headers: { Authorization: `Bearer ${key}` }, throw: false });
      if (r.status === 200) return routerModels(r.json);
      await this.plugin.log("warn", "assistant-ia", `liste des modèles : HTTP ${r.status} ; « auto » seul`);
    } catch (e) {
      await this.plugin.log("warn", "assistant-ia", "liste des modèles illisible ; « auto » seul", e);
    }
    return routerModels(null);
  }

  /** Aucune clé `alx_` ne doit se trouver dans un fichier du coffre (réglages d'OpenCode, du plugin). */
  private async checkLeaks(): Promise<void> {
    const a = this.plugin.app.vault.adapter;
    const files = [".opencode/opencode.json", `${this.plugin.manifest.dir ?? ""}/data.json`].map((p) => normalizePath(p));
    for (const f of files) {
      try {
        if ((await a.exists(f)) && containsRouterKey(await a.read(f))) {
          new Notice(`Attention : une clé alex-app.fr (alx_…) figure en clair dans ${f}. Retirez-la : elle doit rester dans le trousseau d'Obsidian.`, 0);
          await this.plugin.log("warn", "assistant-ia", `clé alx_ en clair dans ${f}`);
        }
      } catch {
        /* fichier illisible : rien à signaler */
      }
    }
  }

  /**
   * Déconnexion : clé de l'appareil révoquée (au mieux : la révocation de l'appareil la révoque aussi côté serveur),
   * effacée du trousseau, fournisseur retiré de Copilot. Jamais d'exception.
   */
  async release(): Promise<void> {
    const { account, copilot } = this.plugin;
    try {
      const keychainId = routerKeychainId((await copilot.rawData())?._keychainVaultId);
      const secrets = this.secrets;
      if (keychainId && secrets?.getSecret(keychainId)) {
        await account.fetch("llm", "/key", { method: "DELETE" }).catch(() => null);
        secrets.setSecret(keychainId, "");
      }
      if (isCopilotInstalled(this.plugin.app)) await copilot.rewrite(withoutRouterProvider, `fournisseur ${ROUTER_DISPLAY_NAME} retiré`);
    } catch (e) {
      await this.plugin.log("warn", "assistant-ia", "retrait de la configuration alex-app.fr de Copilot incomplet", e);
    }
    this.last = { kind: "signed-out" };
    for (const cb of this.listeners) cb();
  }
}

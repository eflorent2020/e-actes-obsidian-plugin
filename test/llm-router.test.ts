import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  ROUTER_PROVIDER_ID,
  containsRouterKey,
  needsRotation,
  routerKeychainId,
  routerModels,
  routerStateText,
  withRouterProvider,
  withoutRouterProvider,
} from "../src/llm-router";
import { serviceAccessFrom } from "../src/auth";

// Assistant IA de l'abonnement : Copilot provisionné avec le routeur de modèles (src/llm-router.ts).

const MODELS = {
  object: "list",
  data: [
    {
      id: "mistral-large-eu",
      alex_default: true,
      alex_display_name: "Mistral Large (UE)",
      alex_description: "Rédaction et analyse courantes",
      alex_reasoning: { recommended: "medium", allowed: ["none", "low", "medium"] },
      alex_context_window: 128000,
      alex_max_output_tokens: 8192,
    },
    { id: "small", alex_reasoning: { recommended: null, allowed: ["none"] } },
    { id: "auto" },
    { id: "" },
  ],
};

/** Réglages de Copilot comme sur un poste (fournisseur Claude, BYOK Mistral, OpenCode). */
function copilotData(): Record<string, unknown> {
  return {
    _keychainVaultId: "39fe312d",
    providers: { mistral: { providerType: "mistral", providerId: "mistral", apiKeyKeychainId: "copilot-v39fe312d-provider-mistral-api-key" } },
    configuredModels: [{ providerId: "mistral", info: { id: "mistral-large" }, configuredModelId: "m1", configuredAt: 1 }],
    backends: { chat: { enabledModels: ["m1"] }, opencode: { enabledModels: ["m1"] } },
    agentMode: { activeBackend: "opencode", backends: { opencode: { defaultModel: { baseModelId: "mistral/mistral-large", effort: null }, defaultMode: "auto" } } },
    otherSetting: 42,
  };
}

let n = 0;
const provision = (models = routerModels(MODELS)) => ({ baseUrl: "https://api.alex-app.fr/llm/v1", keychainId: "copilot-v39fe312d-provider-alex-app-fr-api-key", models, now: 1000, newId: () => `id${++n}` });

test("identifiant du secret au format de Copilot ; refusé sans identifiant de coffre valide", () => {
  assert.equal(routerKeychainId("39fe312d"), "copilot-v39fe312d-provider-alex-app-fr-api-key");
  assert.equal(routerKeychainId("39FE312D"), null);
  assert.equal(routerKeychainId("39fe312"), null);
  assert.equal(routerKeychainId(undefined), null);
  // jamais renommé par la migration de Copilot (/^copilot-v[0-9a-f]{8}-provider-(.+)$/ ≠ id du fournisseur)
  assert.notEqual(/^copilot-v[0-9a-f]{8}-provider-(.+)$/.exec(routerKeychainId("39fe312d")!)?.[1], ROUTER_PROVIDER_ID);
});

test("rotation : clé absente ou date recommandée passée", () => {
  const now = Date.parse("2027-03-01T00:00:00Z");
  assert.equal(needsRotation({ exists: false }, now), true);
  assert.equal(needsRotation({ exists: true, rotateAfter: "2027-02-28T00:00:00Z" }, now), true);
  assert.equal(needsRotation({ exists: true, rotateAfter: "2027-03-02T00:00:00Z" }, now), false);
  assert.equal(needsRotation({ exists: true, rotateAfter: null }, now), false);
  assert.equal(needsRotation({ exists: true, rotateAfter: "n'importe quoi" }, now), false);
});

test("clé alx_ en clair repérée dans un fichier", () => {
  assert.equal(containsRouterKey('{"apiKey": "alx_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcdefg_1a2B3c"}'), true);
  assert.equal(containsRouterKey("alx_AbCdEfGhIjKlMnOpQrStUv"), true);
  assert.equal(containsRouterKey('{"provider": "alx_court"}'), false);
  assert.equal(containsRouterKey("falx_AbCdEfGhIjKlMnOpQrStUvWx"), false);
  assert.equal(containsRouterKey(""), false);
});

test("modèles : « auto » d'abord, routes dans l'ordre, champs alex_*", () => {
  const m = routerModels(MODELS);
  assert.deepEqual(m.map((x) => x.id), ["auto", "mistral-large-eu", "small"]);
  assert.deepEqual(m[1], { id: "mistral-large-eu", displayName: "Mistral Large (UE)", description: "Rédaction et analyse courantes", limits: { context: 128000, output: 8192 }, reasoning: true });
  assert.deepEqual(m[2], { id: "small", displayName: "small" });
  assert.deepEqual(routerModels(null).map((x) => x.id), ["auto"]);
  assert.deepEqual(routerModels({ data: "x" }).map((x) => x.id), ["auto"]);
});

test("provisionnement : fournisseur, modèles activés, « auto » par défaut d'OpenCode, reste conservé", () => {
  const data = copilotData();
  const next = withRouterProvider(data, provision())!;
  const p = (next.providers as Record<string, Record<string, unknown>>)[ROUTER_PROVIDER_ID];
  assert.equal(p.providerType, "openai-compatible");
  assert.equal(p.baseUrl, "https://api.alex-app.fr/llm/v1");
  assert.equal(p.apiKeyKeychainId, "copilot-v39fe312d-provider-alex-app-fr-api-key");
  assert.equal(p.addedAt, 1000);
  assert.ok((next.providers as Record<string, unknown>).mistral, "fournisseur du cabinet gardé");
  const mine = (next.configuredModels as { providerId: string; configuredModelId: string; info: { id: string } }[]).filter((x) => x.providerId === ROUTER_PROVIDER_ID);
  assert.deepEqual(mine.map((x) => x.info.id), ["auto", "mistral-large-eu", "small"]);
  const ids = mine.map((x) => x.configuredModelId);
  const backends = next.backends as Record<string, { enabledModels: string[] }>;
  assert.deepEqual(backends.opencode.enabledModels, [...ids, "m1"]);
  assert.deepEqual(backends.chat.enabledModels, [...ids, "m1"]);
  const am = next.agentMode as { activeBackend: string; backends: { opencode: { defaultModel: unknown; defaultMode: string } } };
  assert.deepEqual(am.backends.opencode.defaultModel, { baseModelId: "alex-app-fr/auto", effort: null });
  assert.equal(am.backends.opencode.defaultMode, "auto");
  assert.equal(am.activeBackend, "opencode");
  assert.equal(next.otherSetting, 42);
  assert.equal(next._keychainVaultId, "39fe312d");
  assert.equal(JSON.stringify(next).includes("alx_"), false, "aucune clé dans data.json");
  assert.deepEqual(data, copilotData(), "entrée non modifiée");
});

test("provisionnement répété : rien ne change ; choix de l'utilisateur gardés", () => {
  const once = withRouterProvider(copilotData(), provision())!;
  assert.equal(withRouterProvider(once, provision()), null, "idempotent");
  // l'utilisateur désactive « small » et choisit mistral-large-eu par défaut ; Copilot ajoute un champ
  const ids = (once.configuredModels as { providerId: string; configuredModelId: string; info: { id: string } }[]).filter((x) => x.providerId === ROUTER_PROVIDER_ID);
  const small = ids.find((x) => x.info.id === "small")!.configuredModelId;
  const edited = JSON.parse(JSON.stringify(once)) as Record<string, any>;
  edited.backends.opencode.enabledModels = edited.backends.opencode.enabledModels.filter((id: string) => id !== small);
  edited.agentMode.backends.opencode.defaultModel = { baseModelId: "alex-app-fr/mistral-large-eu", effort: "high" };
  edited.providers[ROUTER_PROVIDER_ID].extras = { a: 1 };
  assert.equal(withRouterProvider(edited, provision()), null);
  // une route disparaît, une autre arrive : retirée, ajoutée (activée), identifiants des autres gardés
  const models = routerModels({ data: [{ id: "mistral-large-eu" }, { id: "nouveau" }] });
  const next = withRouterProvider(edited, provision(models))!;
  const mine = (next.configuredModels as { providerId: string; configuredModelId: string; info: { id: string } }[]).filter((x) => x.providerId === ROUTER_PROVIDER_ID);
  assert.deepEqual(mine.map((x) => x.info.id), ["auto", "mistral-large-eu", "nouveau"]);
  assert.equal(mine[0].configuredModelId, ids[0].configuredModelId);
  const enabled = (next.backends as Record<string, { enabledModels: string[] }>).opencode.enabledModels;
  assert.equal(enabled[0], mine[2].configuredModelId, "nouveau modèle activé");
  assert.equal(enabled.includes(small), false);
  assert.deepEqual((next.agentMode as any).backends.opencode.defaultModel, { baseModelId: "alex-app-fr/mistral-large-eu", effort: "high" });
});

test("agent : OpenCode choisi seulement si aucun ne l'est ; Claude gardé", () => {
  const claude = { ...copilotData(), agentMode: { activeBackend: "claude" } };
  assert.equal((withRouterProvider(claude, provision())!.agentMode as { activeBackend: string }).activeBackend, "claude");
  const none = withRouterProvider({}, provision())!;
  const am = none.agentMode as { activeBackend: string; backends: { opencode: { envOverrides: Record<string, string> } } };
  assert.equal(am.activeBackend, "opencode");
  assert.equal(am.backends.opencode.envOverrides.OPENCODE_DISABLE_FREE_MODELS, "1");
});

test("retrait : fournisseur, modèles, activations et modèle par défaut ôtés ; le reste gardé", () => {
  const data = copilotData();
  assert.equal(withoutRouterProvider(data), null, "rien à retirer");
  const out = withoutRouterProvider(withRouterProvider(data, provision())!)!;
  assert.deepEqual(Object.keys(out.providers as object), ["mistral"]);
  assert.deepEqual((out.configuredModels as { configuredModelId: string }[]).map((m) => m.configuredModelId), ["m1"]);
  assert.deepEqual((out.backends as Record<string, { enabledModels: string[] }>).opencode.enabledModels, ["m1"]);
  assert.equal((out.agentMode as any).backends.opencode.defaultModel, undefined);
  assert.equal((out.agentMode as any).backends.opencode.defaultMode, "auto");
});

test("accès au routeur : jeton, sinon rôle LLM_ROUTER → autorisation à compléter, sinon hors offre", () => {
  assert.equal(serviceAccessFrom(true, null, "LLM_ROUTER"), "ready");
  assert.equal(serviceAccessFrom(false, ["CUSTOMER", "LLM_ROUTER"], "LLM_ROUTER"), "needs-consent");
  assert.equal(serviceAccessFrom(false, ["CUSTOMER"], "LLM_ROUTER"), "not-included");
  assert.equal(serviceAccessFrom(false, null, "LLM_ROUTER"), "not-included");
});

test("textes d'état", () => {
  assert.match(routerStateText({ kind: "ready", models: 3, backend: "opencode" }), /3 modèles/);
  assert.match(routerStateText({ kind: "ready", models: 1, backend: "claude" }), /OpenCode/);
  assert.match(routerStateText({ kind: "not-included" }), /clé du cabinet/);
  assert.match(routerStateText({ kind: "error", detail: "HTTP 500" }), /HTTP 500/);
  assert.match(routerStateText({ kind: "too-many-keys" }), /Nombre maximal de clés.*Mon compte → Assistant IA/s);
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { PLUS_SHARING, plusSharing } from "../src/copilot";
import { AssistantState, assistantChecklist, assistantReady } from "../src/assistant-check";

test("Copilot Plus : fonctions qui envoient des données à Brevilabs (réglage absent = actif, comme Copilot 4.2.1)", () => {
  assert.deepEqual(plusSharing({}), [], "sans licence Plus : rien");
  assert.deepEqual(plusSharing({ plusLicenseKey: "  " }), []);
  assert.deepEqual(plusSharing({ plusLicenseKey: "k" }), PLUS_SHARING.map(([, l]) => l), "réactivées d'office par 4.2.1");
  assert.deepEqual(plusSharing({ plusLicenseKey: "k", flagChatsWaitingOnYou: false, aiBoostSearch: false, premiumWebSearch: true }), ["recherche web premium (les requêtes)"]);
  assert.deepEqual(plusSharing({ plusLicenseKey: "k", flagChatsWaitingOnYou: false, aiBoostSearch: false, premiumWebSearch: false }), []);
});

test("Copilot Plus : avertissement dans la liste de l'assistant, sans empêcher « prêt »", () => {
  const base: AssistantState = { agent: "claude", copilot: "ready", cli: "/c", claudeSignedIn: true, models: [], backend: "claude", mode: "auto", mcpEnabled: false, mcp: "unknown" };
  assert.ok(!assistantChecklist(base).some((r) => r.id === "plus"));
  const rows = assistantChecklist({ ...base, plusSharing: ["AI chat status (la fin de chaque réponse de l'agent)"] });
  const plus = rows.find((r) => r.id === "plus")!;
  assert.equal(plus.state, "warn");
  assert.equal(plus.action, "copilot-settings");
  assert.match(plus.detail, /AI chat status.*Brevilabs.*onglet « Plus »/);
  assert.ok(assistantReady(rows), "avertissement seulement");
});

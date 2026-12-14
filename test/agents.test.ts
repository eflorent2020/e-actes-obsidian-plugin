import { test } from "node:test";
import * as assert from "node:assert/strict";
import { AGENTS_BEGIN, AGENTS_END, mergeAgents } from "../src/vault-init/agents";

const ED = "# AGENTS.md — Coffre\n\nRègles v2.\n";

test("AGENTS.md : créé, mis à jour entre les marques, texte du cabinet conservé", () => {
  const c = mergeAgents(null, ED);
  assert.equal(c.action, "cree");
  assert.ok(c.content.startsWith(`${AGENTS_BEGIN}\n# AGENTS.md — Coffre`));
  assert.equal(mergeAgents(c.content, ED).action, "inchange");
  const withLocal = `${AGENTS_BEGIN}\n# AGENTS.md — Coffre\n\nRègles v1.\n${AGENTS_END}\n\n## Cabinet\n\nNos usages.\n`;
  const u = mergeAgents(withLocal, ED);
  assert.equal(u.action, "mis-a-jour");
  assert.equal(u.content, `${AGENTS_BEGIN}\n# AGENTS.md — Coffre\n\nRègles v2.\n${AGENTS_END}\n\n## Cabinet\n\nNos usages.\n`);
  assert.equal(mergeAgents(u.content, ED).action, "inchange");
});

test("AGENTS.md sans marques : version antérieure de l'éditeur remplacée (gardée si différente), autre texte conservé dessous", () => {
  const same = mergeAgents(ED, ED);
  assert.equal(same.action, "remplace");
  assert.equal(same.previous, undefined);
  const old = mergeAgents("# AGENTS.md — Coffre\n\nRègles v1.\n", ED);
  assert.equal(old.action, "remplace");
  assert.equal(old.previous, "# AGENTS.md — Coffre\n\nRègles v1.\n");
  const own = mergeAgents("# Mes règles\n\nNe pas…\n", ED);
  assert.equal(own.action, "ajoute");
  assert.ok(own.content.endsWith(`${AGENTS_END}\n\n# Mes règles\n\nNe pas…\n`));
});

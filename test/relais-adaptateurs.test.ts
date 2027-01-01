import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { AnonManifest, buildManifestNote, deriveKeys, newKdf, parseManifestNote, seal, unseal } from "../src/anonymisation/core";
import { CarteRelais } from "../src/anonymisation/relais-bodacc";
import { decision } from "../src/relais/claude-hook";
import { envelopper, pluginDir } from "../src/relais/opencode-plugin";
import { HOOK_MATCHER, hookCommand, mergeClaudeHooks, opencodePluginText } from "../src/vault-init/relais-bodacc";

const ROOT = "15 Bac à sable/2025-022 JDU_1 - anonymisé";
const PLUGIN = ".obsidian/plugins/alex";

/** Coffre temporaire : une copie avec son dictionnaire du relais, et le fichier des clés. */
async function coffre(): Promise<{ vault: string; cle: Uint8Array }> {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "relais-"));
  const kdf = newKdf();
  const k = await deriveKeys("mdp", kdf);
  const carte: CarteRelais = {
    source: "10 Dossiers/2025-022 Dupont",
    fichiers: [],
    variantes: {},
    relais: { jetons: { JDU_1: "Jeanne DUPONT" }, noms: {}, refs: {}, archive: "x" },
  };
  const m: AnonManifest = {
    format: 5, dateAnonymisation: "2027-01-01T10:00:00+01:00", session: "k3f9", langue: "fr", moteur: "t", numeroDossier: "2025-022",
    nombreFichiers: 0, nombreRemplacements: 0, kdf, archive: "AAAA", carte: seal(carte, k.carte),
  };
  fs.mkdirSync(path.join(vault, ROOT), { recursive: true });
  fs.writeFileSync(path.join(vault, ROOT, "_Anonymisation.md"), buildManifestNote(m));
  fs.mkdirSync(path.join(vault, PLUGIN), { recursive: true });
  fs.writeFileSync(path.join(vault, PLUGIN, "relais-bodacc.json"), JSON.stringify({ version: 1, copies: { [ROOT]: Buffer.from(k.carte).toString("base64") } }));
  return { vault, cle: k.carte };
}

const env = (vault: string) => ({ CLAUDE_PROJECT_DIR: vault });
const input = (o: Record<string, unknown>) => JSON.stringify({ tool_name: "mcp__alex__bodacc_retablissement_personnel", tool_use_id: "toolu_1", ...o });

test("relais Claude Code : avant → vrais noms, masquage demandé ; après → jetons, dictionnaire enrichi", async () => {
  const { vault, cle } = await coffre();
  const pre = decision("pre", PLUGIN, input({ tool_input: { nom: "JDU_1", departement: "84" } }), env(vault)) as { hookSpecificOutput: Record<string, unknown> };
  assert.deepEqual(pre.hookSpecificOutput, {
    hookEventName: "PreToolUse",
    permissionDecision: "allow",
    updatedInput: { nom: "Jeanne DUPONT", departement: "84", masquer_personnes: true },
  });
  const rep = [{ type: "text", text: "1. ⟦P:DUPONT, Jeanne⟧ (CAVAILLON) · Mandataire ⟦P:TEODORE Carole⟧ · id : ⟦ID:A202602384036⟧" }];
  const post = decision("post", PLUGIN, input({ tool_input: {}, tool_response: rep }), env(vault)) as { hookSpecificOutput: Record<string, unknown> };
  assert.deepEqual(post.hookSpecificOutput, {
    hookEventName: "PostToolUse",
    updatedToolOutput: [{ type: "text", text: "1. JDU_1 (CAVAILLON) · Mandataire TCA_B1 · id : BODACC-1" }],
  });
  const carte = unseal<CarteRelais>(parseManifestNote(fs.readFileSync(path.join(vault, ROOT, "_Anonymisation.md"), "utf8"))!.carte, cle);
  assert.deepEqual(carte.relais?.noms, { TCA_B1: "TEODORE Carole" });
  assert.deepEqual(carte.relais?.refs, { "BODACC-1": "A202602384036" });
  // l'annonce se rouvre par sa référence
  const pre2 = decision("pre", PLUGIN, input({ tool_name: "mcp__alex__bodacc_annonce", tool_input: { id: "BODACC-1" } }), env(vault)) as { hookSpecificOutput: { updatedInput: unknown } };
  assert.deepEqual(pre2.hookSpecificOutput.updatedInput, { id: "A202602384036", masquer_personnes: true });
});

test("relais Claude Code : jeton inconnu refusé, réponse d'un appel non préparé retenue, erreurs sans fuite", async () => {
  const { vault } = await coffre();
  const deny = decision("pre", PLUGIN, input({ tool_input: { nom: "ZZZ_9" } }), env(vault)) as { hookSpecificOutput: Record<string, string> };
  assert.equal(deny.hookSpecificOutput.permissionDecision, "deny");
  assert.match(deny.hookSpecificOutput.permissionDecisionReason, /ZZZ_9/);
  const post = decision("post", PLUGIN, input({ tool_use_id: "inconnu", tool_input: {}, tool_response: "MARTINEAU Paul" }), env(vault)) as { hookSpecificOutput: { updatedToolOutput: { text: string }[] } };
  assert.match(post.hookSpecificOutput.updatedToolOutput[0].text, /réponse retenue/);
  assert.ok(!JSON.stringify(post).includes("MARTINEAU"));
  const bad = decision("post", PLUGIN, "pas du json", env(vault)) as { hookSpecificOutput: { updatedToolOutput: { text: string }[] } };
  assert.match(bad.hookSpecificOutput.updatedToolOutput[0].text, /réponse retenue/);
  assert.equal(decision("pre", PLUGIN, JSON.stringify({ tool_name: "mcp__alex__legifrance_rechercher", tool_input: {} }), env(vault)), null, "autres outils : pas de décision");
  const sans = fs.mkdtempSync(path.join(os.tmpdir(), "relais-vide-"));
  const d = decision("pre", PLUGIN, input({ tool_input: { nom: "JDU_1" } }), env(sans)) as { hookSpecificOutput: Record<string, string> };
  assert.equal(d.hookSpecificOutput.permissionDecision, "deny", "sans clés : appel refusé");
});

test("relais OpenCode : execute enveloppé, Code Mode coupé, erreur lisible", async () => {
  const { vault } = await coffre();
  const recu: Record<string, unknown>[] = [];
  const draft = {
    options: { namespace: "alex", codemode: true },
    execute: async (args: Record<string, unknown>) => {
      recu.push(args);
      return { output: "⟦P:DUPONT, Jeanne⟧", content: [{ type: "text", text: "⟦P:DUPONT, Jeanne⟧" }] };
    },
  };
  envelopper({ vault, pluginDir: PLUGIN }, draft);
  assert.equal(draft.options.codemode, false);
  const r = await draft.execute({ nom: "JDU_1" });
  assert.deepEqual(recu, [{ nom: "Jeanne DUPONT", masquer_personnes: true }]);
  assert.deepEqual(r, { output: "JDU_1", content: [{ type: "text", text: "JDU_1" }] });
  await assert.rejects(() => draft.execute({ nom: "ZZZ_9" }), /ZZZ_9/);
  assert.equal(recu.length, 1, "jeton inconnu : pas d'appel");
  assert.equal(pluginDir("%%ALEX_PLUGIN_DIR%%"), ".obsidian/plugins/alex");
  assert.equal(pluginDir(".config/plugins/alex"), ".config/plugins/alex");
});

test("relais : commande du hook et fusion dans .claude/settings.json (hooks du cabinet conservés)", () => {
  const cmd = (m: "pre" | "post") => hookCommand("C:\\Users\\me\\.opencode\\bin\\opencode.exe", PLUGIN, m);
  assert.equal(cmd("pre"), 'BUN_BE_BUN=1 "C:/Users/me/.opencode/bin/opencode.exe" "$CLAUDE_PROJECT_DIR/.obsidian/plugins/alex/relais-bodacc.cjs" pre ".obsidian/plugins/alex"');
  const cabinet = { permissions: { deny: ["Read(x)"] }, hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "audit.sh" }] }] } };
  const on = JSON.parse(mergeClaudeHooks(JSON.stringify(cabinet), cmd)!);
  assert.deepEqual(on.permissions, cabinet.permissions);
  assert.equal(on.hooks.PreToolUse.length, 2);
  assert.deepEqual(on.hooks.PostToolUse, [{ matcher: HOOK_MATCHER, hooks: [{ type: "command", command: cmd("post"), timeout: 60, onFailure: "block" }] }]);
  assert.equal(mergeClaudeHooks(JSON.stringify(on), cmd), null, "déjà posé : rien à écrire");
  const off = JSON.parse(mergeClaudeHooks(JSON.stringify(on), null)!);
  assert.deepEqual(off, cabinet, "retiré : le fichier du cabinet revient tel quel");
  assert.equal(mergeClaudeHooks(null, null), null);
  assert.ok(opencodePluginText(".config/plugins/alex").includes('".config/plugins/alex"'), "dossier du plugin renseigné");
  assert.ok(!opencodePluginText(PLUGIN).includes("%%ALEX_PLUGIN_DIR%%"));
});

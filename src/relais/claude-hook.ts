/**
 * Hook de Claude Code pour le relais BODACC du bac à sable (src/anonymisation/relais-bodacc.ts), posé par le plugin
 * dans `.claude/settings.json` (PreToolUse et PostToolUse, outils `^mcp__alex__bodacc_.*$`) et lancé par
 * l'exécutable d'Obsidian en mode Node (`ELECTRON_RUN_AS_NODE=1 <Obsidian> relais-bodacc.cjs pre|post`) : aucun Node
 * à installer. Entrée : le JSON du hook sur stdin ; sortie : la décision sur stdout.
 *
 * - pre : arguments désanonymisés (`updatedInput`, permission `allow`) ; erreur → appel refusé (`deny`) avec un
 *   message lisible par l'assistant. Le modèle garde ses arguments d'origine (jetons) dans son historique.
 * - post : réponse ré-anonymisée (`updatedToolOutput`) ; appel inconnu → réponse retenue, jamais transmise brute.
 * Le script ne lève jamais (decision) : erreur → appel refusé ou réponse retenue. Un échec au lancement (exécutable
 * introuvable) bloque l'appel grâce à `onFailure: "block"` sur le hook « avant » ; Claude Code transmettrait en
 * revanche la réponse d'origine si le hook « après » échouait (vérifié, Claude Code 2.1.319) : il ne doit pas échouer.
 */
import { Lieu, PLUGIN_DIR, RETENUE, outilRelaye, preparer, reprendreAppel, retenirAppel, terminer } from "./io";
import { surTexte } from "../anonymisation/relais-bodacc";

interface HookInput {
  tool_name: string;
  tool_input: Record<string, unknown>;
  tool_response?: unknown;
  tool_use_id?: string;
  cwd?: string;
}

/** Sortie du hook « avant » (fonction pure, testée). */
export function avant(l: Lieu, i: HookInput): unknown | null {
  if (!outilRelaye(i.tool_name)) return null;
  const p = preparer(l, i.tool_input);
  if ("erreur" in p) return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: p.erreur } };
  if (i.tool_use_id) retenirAppel(l, i.tool_use_id, p.root);
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: p.args } };
}

/** Sortie du hook « après » (fonction pure, testée). */
export function apres(l: Lieu, i: HookInput): unknown | null {
  if (!outilRelaye(i.tool_name)) return null;
  const root = i.tool_use_id ? reprendreAppel(l, i.tool_use_id) : null;
  const out = root ? surTexte(i.tool_response, (s) => terminer(l, root, s)) : [{ type: "text", text: RETENUE }];
  return { hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput: out } };
}

/** Sortie d'échec : appel refusé (avant) ou réponse retenue (après), jamais la réponse brute. */
export function echec(mode: string, message: string): unknown {
  const msg = `Relais BODACC : erreur (${message}).`;
  return mode === "post"
    ? { hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput: [{ type: "text", text: `${RETENUE} ${msg}` }] } }
    : { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: msg } };
}

/** Sortie du hook pour son entrée JSON brute, sans jamais lever. */
export function decision(mode: string, pluginDir: string, stdin: string, env: Record<string, string | undefined>): unknown | null {
  try {
    const i = JSON.parse(stdin) as HookInput;
    const l: Lieu = { vault: env.CLAUDE_PROJECT_DIR || i.cwd || process.cwd(), pluginDir };
    return mode === "post" ? apres(l, i) : avant(l, i);
  } catch (e) {
    return echec(mode, (e as Error).message);
  }
}

/** Point d'entrée du script (src/relais/claude-main.ts) : stdin → décision sur stdout. */
export function main(): void {
  let s = "";
  process.stdin.on("data", (d) => (s += d));
  process.stdin.on("end", () => {
    const r = decision(process.argv[2] ?? "pre", process.argv[3] || PLUGIN_DIR, s, process.env);
    if (r) process.stdout.write(JSON.stringify(r));
  });
}


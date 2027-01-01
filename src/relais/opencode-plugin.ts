/**
 * Plugin d'OpenCode (API v2 : `export default { id, setup(ctx) }`) pour le relais BODACC du bac à sable
 * (src/anonymisation/relais-bodacc.ts), écrit par le plugin alex-app.fr dans `.opencode/plugins/alex-bodacc.js`.
 *
 * OpenCode 2.x n'exécute plus les hooks `tool.execute.before/after` ; `ctx.tool.transform` permet en revanche de
 * remplacer l'`execute` d'un outil existant, outils MCP compris (vérifié avec OpenCode 2.7.0). Pour les outils
 * `bodacc_*` du serveur « alex » : Code Mode coupé (sinon le modèle les appelle par du code, qui contourne
 * l'`execute` enveloppé), arguments désanonymisés avant l'appel, réponse ré-anonymisée avant d'être enregistrée et
 * montrée au modèle. Le vrai nom n'est jamais écrit dans la base de sessions d'OpenCode.
 * API non documentée : le plugin alex-app.fr vérifie au démarrage que l'enveloppe est posée (assistant-check).
 */
import { OUTILS_RELAYES, surTexte } from "../anonymisation/relais-bodacc";
import { Lieu, PLUGIN_DIR, preparer, terminer } from "./io";

/** Dossier du plugin alex-app.fr, renseigné à l'écriture du fichier (src/vault-init/relais-bodacc.ts). */
const DIR = "%%ALEX_PLUGIN_DIR%%";
export const pluginDir = (d: string): string => (d.startsWith("%%") ? PLUGIN_DIR : d);

/** Serveur MCP « Alex » dans la configuration d'OpenCode (src/vault-init/opencode-config.ts). */
export const NAMESPACE = "alex";

interface ToolDraft {
  options?: Record<string, unknown>;
  execute: (args: Record<string, unknown>, ctx: unknown) => Promise<unknown>;
}
interface ToolEntry {
  id: string;
  name: string;
  options?: { namespace?: string };
}
interface ToolRegistry {
  list(): ToolEntry[];
  update(id: string, f: (d: ToolDraft) => void): void;
}
interface Ctx {
  location: { directory: string };
  tool: { transform(f: (t: ToolRegistry) => void): Promise<unknown> };
}

/** Enveloppe d'un outil relayé : Code Mode coupé, appel préparé, réponse ré-anonymisée. (fonction pure, testée) */
export function envelopper(l: Lieu, d: ToolDraft): void {
  d.options = { ...(d.options ?? {}), codemode: false };
  const execute = d.execute;
  d.execute = async (args, c) => {
    const p = preparer(l, args);
    if ("erreur" in p) throw new Error(p.erreur);
    const r = await execute(p.args, c);
    return surTexte(r, (s) => terminer(l, p.root, s));
  };
}

export default {
  id: "alex-bodacc-relais",
  setup: async (ctx: Ctx) => {
    const l: Lieu = { vault: ctx.location.directory, pluginDir: pluginDir(DIR) };
    await ctx.tool.transform((t) => {
      for (const x of t.list())
        if (x.options?.namespace === NAMESPACE && OUTILS_RELAYES.includes(x.name)) t.update(x.id, (d) => envelopper(l, d));
    });
  },
};

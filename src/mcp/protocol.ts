/**
 * Protocole MCP (Model Context Protocol) minimal, sans dépendance : messages JSON-RPC 2.0 « initialize »,
 * « ping », « tools/list », « tools/call ». Indépendant du transport (src/mcp/http.ts) ; fonctions testées.
 */

export const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

export interface Tool {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Exécution : texte renvoyé à l'assistant ; une exception devient un résultat en erreur (isError). */
  run: (args: Record<string, unknown>) => Promise<string>;
}

export interface ServerInfo {
  name: string;
  version: string;
  instructions?: string;
}

/** Journal facultatif des appels d'outils (nom, durée, erreur). */
export type CallLog = (name: string, ms: number, error?: string) => void;

interface Request {
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export type Response = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

interface Context {
  tools: Tool[];
  info: ServerInfo;
  onCall?: CallLog;
}

const ok = (id: string | number, result: unknown): Response => ({ jsonrpc: "2.0", id, result });
const fail = (id: Request["id"], code: number, message: string): Response => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** Méthodes prises en charge : résultat (ou erreur JSON-RPC) pour les paramètres reçus. */
const METHODS: Record<string, (params: Record<string, unknown>, ctx: Context) => Promise<unknown>> = {
  initialize: async (params, { info }) => {
    const asked = String(params.protocolVersion ?? "");
    return {
      protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: info.name, version: info.version },
      ...(info.instructions ? { instructions: info.instructions } : {}),
    };
  },
  ping: async () => ({}),
  "tools/list": async (_params, { tools }) => ({ tools: tools.map(({ name, title, description, inputSchema }) => ({ name, ...(title ? { title } : {}), description, inputSchema })) }),
  "tools/call": callTool,
};

class RpcError extends Error {
  constructor(readonly code: number, message: string) {
    super(message);
  }
}

/** Exécution d'un outil : une erreur de l'outil devient un résultat isError, lisible par l'assistant. */
async function callTool(params: Record<string, unknown>, { tools, onCall }: Context): Promise<unknown> {
  const name = String(params.name ?? "");
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new RpcError(-32602, `Outil inconnu : ${name}`);
  const t0 = Date.now();
  try {
    const text = await tool.run((params.arguments ?? {}) as Record<string, unknown>);
    onCall?.(name, Date.now() - t0);
    return { content: [{ type: "text", text }] };
  } catch (e) {
    const message = (e as Error)?.message ?? String(e);
    onCall?.(name, Date.now() - t0, message);
    return { content: [{ type: "text", text: message }], isError: true };
  }
}

/** Réponse à un message JSON-RPC ; null pour une notification (pas d'id) ou une réponse du client. */
export async function handleMessage(msg: unknown, tools: Tool[], info: ServerInfo, onCall?: CallLog): Promise<Response | null> {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return fail(null, -32600, "Requête invalide");
  const m = msg as Request;
  if (m.id === undefined || m.id === null) return null; // notifications/initialized, notifications/cancelled…
  if (!m.method) return fail(m.id, -32600, "Requête invalide : méthode absente");
  const method = METHODS[m.method];
  if (!method) return fail(m.id, -32601, `Méthode non prise en charge : ${m.method}`);
  try {
    return ok(m.id, await method(m.params ?? {}, { tools, info, onCall }));
  } catch (e) {
    return fail(m.id, e instanceof RpcError ? e.code : -32603, (e as Error).message);
  }
}

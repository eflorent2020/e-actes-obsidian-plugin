import type { IncomingMessage, Server, ServerResponse } from "http";
import { CallLog, ServerInfo, Tool, handleMessage } from "./protocol";

/**
 * Transport HTTP du serveur MCP (« Streamable HTTP », réponses JSON, sans session ni flux SSE), DANS le processus
 * d'Obsidian : rien à installer pour le cabinet. Écoute seulement 127.0.0.1 et exige le jeton du fichier .mcp.json
 * (en-tête Authorization) ; une requête de navigateur (en-tête Origin) est refusée.
 */

const MAX_BODY = 1024 * 1024;

/** Comparaison à durée constante (jeton). (fonction pure, testée) */
export function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length || !a) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Contrôle d'une requête entrante : null si acceptée, sinon [code HTTP, message]. (fonction pure, testée) */
export function checkRequest(method: string | undefined, url: string | undefined, headers: Record<string, string | string[] | undefined>, token: string): [number, string] | null {
  if ((url ?? "").split("?")[0] !== "/mcp") return [404, "Introuvable"];
  if (headers.origin) return [403, "Requête de navigateur refusée"];
  if (!sameToken(String(headers.authorization ?? ""), `Bearer ${token}`)) return [401, "Jeton absent ou invalide"];
  if (method !== "POST") return [405, "Méthode non autorisée (POST seulement)"];
  return null;
}

function sendJson(res: ServerResponse, code: number, body: unknown): void {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
}

function sendError(res: ServerResponse, code: number, message: string): void {
  if (code === 405) res.setHeader("Allow", "POST");
  sendJson(res, code, { error: message });
}

/** Corps de la requête (texte), ou null s'il dépasse MAX_BODY. */
async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) return null;
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export class McpHttpServer {
  private server: Server | null = null;

  constructor(
    private tools: Tool[],
    private info: ServerInfo,
    private onCall?: CallLog
  ) {}

  get running(): boolean {
    return !!this.server?.listening;
  }

  /** Port effectivement écouté (utile avec le port 0 des tests), ou null. */
  get port(): number | null {
    const a = this.server?.address();
    return a && typeof a === "object" ? a.port : null;
  }

  /** Démarre l'écoute sur 127.0.0.1:`port`. Rejette si le port est occupé. */
  start(port: number, token: string): Promise<void> {
    const http = require("http") as typeof import("http");
    const server = http.createServer((req, res) => void this.handle(req, res, token));
    this.server = server;
    return new Promise((resolve, reject) => {
      server.once("error", (e) => {
        this.server = null;
        reject(e);
      });
      server.listen(port, "127.0.0.1", () => resolve());
    });
  }

  stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    return s ? new Promise((resolve) => s.close(() => resolve())) : Promise.resolve();
  }

  /** Réponse(s) JSON-RPC à un message ou à un lot ; null si rien à répondre (notifications). */
  private async answer(msg: unknown): Promise<unknown | null> {
    if (!Array.isArray(msg)) return handleMessage(msg, this.tools, this.info, this.onCall);
    const out = (await Promise.all(msg.map((m) => handleMessage(m, this.tools, this.info, this.onCall)))).filter(Boolean);
    return out.length ? out : null;
  }

  private async handle(req: IncomingMessage, res: ServerResponse, token: string): Promise<void> {
    try {
      const refused = checkRequest(req.method, req.url, req.headers, token);
      if (refused) return sendError(res, ...refused);
      const body = await readBody(req);
      if (body === null) return sendError(res, 413, "Requête trop volumineuse");
      let msg: unknown;
      try {
        msg = JSON.parse(body);
      } catch {
        return sendJson(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON invalide" } });
      }
      const reply = await this.answer(msg);
      if (reply === null) res.writeHead(202).end();
      else sendJson(res, 200, reply);
    } catch (e) {
      if (!res.headersSent) sendError(res, 500, (e as Error).message);
    }
  }
}

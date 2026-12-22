import { createServer, Server } from "http";
import type { AddressInfo } from "net";

/**
 * Adresse de bouclage du retour d'autorisation (DESIGN.md du dépôt e-actes.app, §1, étapes 3 et 5) : écoute sur
 * 127.0.0.1 (jamais localhost), port libre, chemin /callback ; une seule réponse attendue, puis fermeture.
 * Module http de Node (application de bureau seulement) ; sans « obsidian », testé.
 */

export interface Loopback {
  port: number;
  /** Paramètres du premier appel de /callback (ou rejet : délai dépassé, annulation). */
  result: Promise<URLSearchParams>;
  /** Arrêt (annulation par l'utilisateur, ou après le retour). */
  close(): void;
}

/** Page affichée dans le navigateur après le retour. (fonction pure, testée) */
export function callbackPage(ok: boolean): string {
  const title = ok ? "Connexion réussie" : "Connexion interrompue";
  const text = ok ? "Vous pouvez fermer cet onglet et revenir dans Obsidian." : "Revenez dans Obsidian pour réessayer.";
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title></head><body style="font-family:system-ui,sans-serif;margin:4rem auto;max-width:32rem;text-align:center"><h1>${title}</h1><p>${text}</p></body></html>`;
}

/**
 * Démarre l'écoute. `timeoutMs` : délai laissé à l'utilisateur pour se connecter et accepter (5 min par défaut).
 * `isOk` : appelé sur les paramètres reçus, choisit la page affichée.
 */
export function startLoopback(timeoutMs = 5 * 60_000, isOk: (q: URLSearchParams) => boolean = (q) => q.has("code")): Promise<Loopback> {
  return new Promise((resolveStart, rejectStart) => {
    let settle: { resolve: (q: URLSearchParams) => void; reject: (e: Error) => void } | null = null;
    const result = new Promise<URLSearchParams>((resolve, reject) => (settle = { resolve, reject }));
    result.catch(() => undefined); // rejet observé par l'appelant ; pas d'avertissement si personne n'attend
    let timer: ReturnType<typeof setTimeout> | null = null;
    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method !== "GET" || url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      const ok = isOk(url.searchParams);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(callbackPage(ok));
      settle?.resolve(url.searchParams);
      stop();
    });
    const stop = (error?: Error) => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (error) settle?.reject(error);
      settle = null;
      server.close();
    };
    server.on("error", (e) => {
      if (!server.listening) rejectStart(e);
      else stop(e);
    });
    server.listen(0, "127.0.0.1", () => {
      timer = setTimeout(() => stop(new Error("délai dépassé : connexion non terminée dans le navigateur")), timeoutMs);
      resolveStart({ port: (server.address() as AddressInfo).port, result, close: () => stop(new Error("connexion annulée")) });
    });
  });
}

import { createServer, Server } from "http";
import type { AddressInfo } from "net";
import { BRAND_LOGO_SVG } from "./brand-logo";

/**
 * Adresse de bouclage du retour d'autorisation (DESIGN.md du dépôt alex-app.fr, §1, étapes 3 et 5) : écoute sur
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

/**
 * Page affichée dans le navigateur après le retour, à la charte d'alex-app.fr (fond nuit teintée de violet, carte,
 * Inter, logo), sobre : ni halo ni ombre. Autonome : styles et logo intégrés (servie par le plugin, hors ligne).
 * (fonction pure, testée)
 */
export function callbackPage(ok: boolean): string {
  const title = ok ? "Connexion réussie" : "Connexion interrompue";
  const text = ok ? "Vous pouvez fermer cet onglet et revenir dans Obsidian." : "Revenez dans Obsidian pour réessayer.";
  const css = [
    ":root{color-scheme:dark}",
    "*{box-sizing:border-box}",
    "body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem;background:#0b0914;color:#b6b1c8;" +
      "font:400 1rem/1.65 'Inter Variable','Inter',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;-webkit-font-smoothing:antialiased}",
    "main{width:100%;max-width:26rem;padding:2.25rem 2rem;text-align:center;background:#141021;" +
      "border:1px solid rgba(168,130,255,.13);border-radius:14px}",
    ".logo{display:block;width:56px;height:56px;margin:0 auto 1rem}",
    ".brand{margin:0 0 1.5rem;color:#8b85a1;font-size:.875rem;letter-spacing:.01em}",
    `h1{margin:0 0 .5rem;color:#f0edf8;font-size:1.375rem;font-weight:600;letter-spacing:-.01em}`,
    `.status{color:${ok ? "#a882ff" : "#e9973f"}}`,
    "p{margin:0}",
  ].join("");
  const logo = BRAND_LOGO_SVG.replace("<svg ", '<svg class="logo" role="img" aria-label="alex-app.fr" ');
  return (
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${title} — alex-app.fr</title><style>${css}</style></head><body><main>${logo}<p class="brand">alex-app.fr</p>` +
    `<h1><span class="status" aria-hidden="true">${ok ? "✓" : "!"}</span> ${title}</h1><p>${text}</p></main></body></html>`
  );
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

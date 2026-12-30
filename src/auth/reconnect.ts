import { Notice } from "obsidian";
import type AlexPlugin from "../main";
import { mcpOf } from "../ui/assistant-panel";

/**
 * Connexion au compte alex-app.fr perdue : le dire, et la refaire en un clic.
 * - Coffre : avis persistant « Se reconnecter » (page d'autorisation du navigateur ; un clic sur « Autoriser » si la
 *   session du site est ouverte) et indicateur dans la barre d'état, gardé jusqu'à la reconnexion, même après un
 *   redémarrage (`state.authLost`).
 * - Assistant (Légifrance, Judilibre) : sa connexion est vérifiée avec celle du coffre ; perdue, un avis propose
 *   « Reconnecter l'assistant ».
 * Le renouvellement périodique (KEEPALIVE_MS) garde la connexion vivante tant qu'Obsidian reste ouvert.
 */

/** Renouvellement pendant la session (en plus du démarrage) : la connexion expire après 30 jours sans usage. */
export const KEEPALIVE_MS = 12 * 60 * 60 * 1000;

export class Reconnect {
  private bar: HTMLElement | null = null;
  private notice: Notice | null = null;
  private assistantNotice: Notice | null = null;

  constructor(private plugin: AlexPlugin) {}

  register(): void {
    this.bar = this.plugin.addStatusBarItem();
    this.bar.addClass("lcm-status-late", "mod-clickable");
    this.bar.setText("alex-app.fr : à reconnecter");
    this.bar.onclick = () => void this.plugin.account.signIn();
    this.render();
    this.plugin.register(() => (this.notice?.hide(), this.assistantNotice?.hide()));
  }

  /** Connexion perdue (`why` : message de l'AuthError) : avis et indicateur, une seule fois tant qu'elle l'est. */
  async lost(why: string): Promise<void> {
    const first = this.plugin.state.authLost !== why || !this.notice;
    this.plugin.state.authLost = why;
    await this.plugin.saveSettings();
    this.render();
    if (first) this.show(why);
  }

  /** Reconnecté, ou déconnecté volontairement : plus rien à signaler. */
  async restored(): Promise<void> {
    this.notice?.hide();
    this.notice = null;
    if (!this.plugin.state.authLost) return;
    this.plugin.state.authLost = "";
    await this.plugin.saveSettings();
    this.render();
  }

  /** Au démarrage, une connexion perdue lors d'une session précédente est rappelée. */
  remind(): void {
    if (this.plugin.state.authLost) this.show(this.plugin.state.authLost);
  }

  /** L'assistant a-t-il perdu l'accès aux outils juridiques ? Si oui, avis « Reconnecter l'assistant ». */
  async checkAssistant(): Promise<void> {
    const p = this.plugin;
    if (!p.settings.assistantMcp || this.assistantNotice || !(await p.account.isSignedIn())) return;
    const mcp = mcpOf(p);
    try {
      if ((await mcp.status()) !== "needs_auth") return;
    } catch {
      return; // état illisible (agent absent) : rien à proposer
    }
    await p.log("warn", "compte", "assistant : connexion aux outils juridiques à refaire");
    this.assistantNotice = action(
      "Assistant IA : la connexion à Légifrance et Judilibre (compte alex-app.fr) a expiré.",
      "Reconnecter l'assistant",
      () => void mcp.login(),
      () => (this.assistantNotice = null)
    );
  }

  private show(why: string): void {
    this.notice?.hide();
    this.notice = action(`Compte alex-app.fr : ${why}.`, "Se reconnecter", () => void this.plugin.account.signIn(), () => (this.notice = null));
  }

  private render(): void {
    if (!this.bar) return;
    const lost = this.plugin.state.authLost;
    this.bar.toggle(!!lost);
    this.bar.setAttr("aria-label", lost ? `${lost} — cliquer pour se reconnecter` : "");
  }
}

/** Avis persistant avec un bouton (et « Plus tard ») ; `closed` à sa fermeture. */
function action(text: string, label: string, run: () => void, closed: () => void): Notice {
  const notice = new Notice(
    createFragment((f) => {
      f.createDiv({ text });
      const row = f.createDiv({ cls: "lcm-notice-actions" });
      row.createEl("button", { text: label, cls: "mod-cta" }).onclick = () => (notice.hide(), closed(), run());
      row.createEl("button", { text: "Plus tard" }).onclick = () => (notice.hide(), closed());
    }),
    0
  );
  return notice;
}

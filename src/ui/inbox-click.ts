import { Platform, normalizePath } from "obsidian";
import { importMails, mailImportAvailable } from "../import";
import { importDesktopFiles } from "../desktop-inbox";
import type { UiContext, UiFeature } from "./feature";

/**
 * Clic sur le dossier « 00 A classer » dans l'explorateur : importe les fichiers du dossier du Bureau (src/desktop-inbox.ts)
 * et lance l'import des courriels de la messagerie choisie
 * (Outlook ou IMAP, même action que le clic droit « Importer le dossier … »). Le dossier se déplie / replie comme
 * d'habitude ; la flèche de repli seule ne déclenche rien. Un import à la fois (garde d'importMails), et pas plus d'un
 * déclenchement toutes les COOLDOWN_MS (clics répétés). Inactif (pause) ou import indisponible : clic ordinaire.
 */

/** Délai minimal entre deux imports déclenchés par un clic. */
const COOLDOWN_MS = 30_000;

/** Le clic vise-t-il le dossier boîte de réception lui-même ? (fonction pure, testée) */
export function isInboxFolder(path: string | undefined, inboxFolder: string): boolean {
  return !!path && path === normalizePath(inboxFolder);
}

/** Déclenchement permis : premier clic, ou dernier déclenchement plus ancien que COOLDOWN_MS. (fonction pure, testée) */
export function cooldownOver(now: number, last: number | null): boolean {
  return last === null || now - last >= COOLDOWN_MS;
}

export class InboxClick implements UiFeature {
  private last: number | null = null;

  constructor(private ctx: UiContext) {}

  register(): void {
    this.ctx.plugin.registerDomEvent(document, "click", (e) => this.onClick(e), { capture: true });
  }

  private onClick(e: MouseEvent): void {
    if (!this.ctx.active || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.(".collapse-icon")) return; // flèche : replier / déplier seulement
    const title = target?.closest?.(".nav-files-container .nav-folder-title[data-path]");
    if (!(title instanceof HTMLElement)) return;
    const p = this.ctx.plugin;
    const mails = mailImportAvailable(p);
    const files = Platform.isDesktopApp && p.settings.desktopInboxEnabled;
    if (!isInboxFolder(title.dataset.path, p.settings.inboxFolder) || (!mails && !files)) return;
    const now = Date.now();
    if (!cooldownOver(now, this.last)) return;
    this.last = now;
    // pas de preventDefault : le dossier se déplie / replie normalement
    if (mails) void importMails(p);
    if (files) void importDesktopFiles(p); // fichiers du dossier du Bureau (src/desktop-inbox.ts)
  }
}

import { MarkdownView, TFile } from "obsidian";
import { isFolderNote, isOutgoingEmail, isSent, localOutlookEnabled, prepareInOutlook } from "../mail";
import { openReply, replyTarget } from "../reply";
import { canSendBySmtp, cannotSendHere, sendBySmtp, sendUnavailableHelp } from "../smtp";
import { CORRESPONDANCE_FOLDER_NOTE } from "../schema";
import { DownloadLinkedModal, correspondanceNote, hasPendingLinks, knownLinkedFiles } from "../linked-files";
import type { UiContext, UiFeature } from "./feature";

/**
 * Boutons de l'en-tête d'une note de courriel (Correspondance/<courriel>/_Correspondance.md), en haut à droite à côté
 * d'« Éditer » (icônes Lucide) :
 *   - courriel sortant pas encore envoyé : [Envoyer] (send) → aperçu puis envoi SMTP (« Envoyer le courriel… ») ou
 *     « Préparer l'envoi dans Outlook », selon la messagerie des réglages ; rien n'est envoyé sans le clic de
 *     l'utilisateur sur Envoyer (aperçu SMTP ou fenêtre Outlook) ;
 *   - courriel reçu, ou envoyé : [Répondre] [Répondre à tous] (reply / reply-all) → fenêtre de réponse (src/reply.ts) ;
 *   - fichiers envoyés en lien (Google Drive, Dropbox…) : [Télécharger] (download) → src/linked-files.ts.
 * Même mécanique que ui/acte-header.ts (addAction pose à gauche : on ajoute de droite à gauche). Retirés en pause.
 */

const BTN = "fk-mail-header";
const SIG = "fkMailHeader";
/** « Envoyer » d'un courriel pas encore envoyé : en orange, comme ce courriel dans l'explorateur (ui/unsent-mail.ts ; styles.css). */
const SEND_BTN = "fk-mail-send";

interface Action {
  id: string;
  icon: string;
  title: string;
  run: (file: TFile) => void;
}

export class MailHeader implements UiFeature {
  constructor(private ctx: UiContext) {}

  private get plugin() {
    return this.ctx.plugin;
  }

  register(): void {
    const p = this.plugin;
    const later = () => this.apply();
    p.registerEvent(p.app.workspace.on("file-open", later));
    p.registerEvent(p.app.workspace.on("layout-change", later));
    // propriétés connues après l'indexation ; envoi constaté (envoye: true) → Envoyer remplacé par Répondre
    // un passage par lot de changements (src/core/change-batch.ts), pas un par note pendant l'indexation
    p.changes.on((b) => (b.initial || b.files.some((f) => f.name === CORRESPONDANCE_FOLDER_NOTE)) && later());
  }

  apply(): void {
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) this.render(leaf.view);
    });
  }

  /** Boutons attendus pour cette note, de gauche à droite. */
  private actions(file: TFile | null): Action[] {
    const p = this.plugin;
    if (!this.ctx.active || !file || !isFolderNote(file)) return [];
    const out: Action[] = [];
    if (canSendBySmtp(p, file)) out.push({ id: "send", icon: "send", title: "Envoyer le courriel…", run: (f) => void sendBySmtp(p, f) });
    else if (localOutlookEnabled(p) && isOutgoingEmail(p.app, file) && !isSent(p.app, file))
      out.push({ id: "send", icon: "send", title: "Préparer l'envoi dans Outlook", run: (f) => void prepareInOutlook(p, f) });
    else if (cannotSendHere(p, file)) out.push({ id: "send", icon: "send", title: "Envoyer le courriel…", run: () => sendUnavailableHelp(p) });
    if (replyTarget(p, file)) {
      out.push({ id: "reply", icon: "reply", title: "Répondre…", run: (f) => void openReply(p, f, false) });
      out.push({ id: "reply-all", icon: "reply-all", title: "Répondre à tous…", run: (f) => void openReply(p, f, true) });
    }
    // note lue à part (une fois par version) : le bouton apparaît quand c'est fait
    // affiché tant qu'un fichier en lien n'est pas dans le dossier du courriel (par son nom)
    const linked = correspondanceNote(p, file) ? knownLinkedFiles(p, file, () => this.apply()) : undefined;
    if (linked && hasPendingLinks(p, file, linked))
      out.push({ id: "download", icon: "download", title: "Télécharger les fichiers en lien…", run: (f) => new DownloadLinkedModal(p, f).open() });
    return out;
  }

  private render(view: MarkdownView): void {
    const wanted = this.actions(view.file);
    const sig = wanted.length && view.file ? `${view.file.path}|${wanted.map((a) => a.id).join(",")}` : "";
    if ((view.containerEl.dataset[SIG] ?? "") === sig) return;
    view.containerEl.querySelectorAll(`.${BTN}`).forEach((el) => el.remove());
    if (!sig) return void delete view.containerEl.dataset[SIG];
    // addAction pose à gauche des boutons existants : on ajoute de droite à gauche ; la note est relue au clic
    for (const a of wanted.slice().reverse())
      view
        .addAction(a.icon, a.title, () => view.file && this.actions(view.file).some((x) => x.id === a.id) && a.run(view.file))
        .addClasses(a.id === "send" ? [BTN, SEND_BTN] : [BTN]);
    view.containerEl.dataset[SIG] = sig;
  }

  dispose(): void {
    document.querySelectorAll(`.${BTN}`).forEach((el) => el.remove());
    document.querySelectorAll<HTMLElement>(`[data-fk-mail-header]`).forEach((el) => delete el.dataset[SIG]);
  }
}

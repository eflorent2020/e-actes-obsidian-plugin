import { Notice, Platform } from "obsidian";
import type FallkastenPlugin from "./main";
import { LcmSettings, mailBackendOf } from "./settings";
import { imapConnect, imapEnsureFolders, mailboxPath } from "./imap";
import { outlookAvailable, runScript } from "./mail";

/**
 * Dossiers de la messagerie (Outlook ou IMAP) : dossier à importer (« A classer »), son sous-dossier « Importés »,
 * dossier des courriels à envoyer (« A envoyer ») et, en IMAP, des courriels envoyés (« INBOX/envoyés »). Créés s'ils manquent, jamais renommés ni supprimés :
 *   - au démarrage, une fois par configuration (signature mémorisée dans l'état après un succès ; Outlook : seulement
 *     s'il est déjà ouvert, IMAP : pas de connexion à chaque lancement) ;
 *   - quand on change la messagerie ou un nom de dossier dans les réglages, et par le bouton des réglages ;
 *   - à l'import (dossier à importer manquant : créé, au lieu d'une erreur) et à la préparation d'un envoi Outlook.
 */

export type EnsureReason = "startup" | "settings" | "manual";

/** Dossiers voulus, en segments (`[import]`, `[import, importés]`, `[à envoyer]`, IMAP : `[envoyés]`) ; noms vides ignorés. (fonction pure, testée) */
export function wantedMailFolders(s: Pick<LcmSettings, "importFolder" | "importDoneSubfolder" | "toSendFolder"> & Partial<Pick<LcmSettings, "mailBackend" | "sentFolder">>): string[][] {
  const imp = mailboxPath(s.importFolder);
  const done = mailboxPath(s.importDoneSubfolder);
  const out: string[][] = [];
  if (imp.length) out.push(imp);
  if (imp.length && done.length) out.push([...imp, ...done]);
  const toSend = mailboxPath(s.toSendFolder);
  if (toSend.length) out.push(toSend);
  const sent = s.mailBackend === "imap" ? mailboxPath(s.sentFolder ?? "") : []; // copie des envois SMTP (IMAP seulement)
  if (sent.length) out.push(sent);
  return out;
}

/** Signature de la configuration : quand elle ne change pas, les dossiers ne sont pas revérifiés au démarrage. (fonction pure, testée) */
export function mailFoldersSignature(s: LcmSettings): string {
  const server = mailBackendOf(s) === "imap" ? `${s.imapHost.trim().toLowerCase()}:${s.imapPort}|${s.mailUser.trim().toLowerCase()}` : "";
  return [mailBackendOf(s), server, ...wantedMailFolders(s).map((f) => f.join("/"))].join("|");
}

/** Possible ici (application de bureau ; Outlook : Windows) et configuration suffisante. */
function canEnsure(s: LcmSettings): boolean {
  if (!wantedMailFolders(s).length) return false;
  if (mailBackendOf(s) === "imap") return Platform.isDesktopApp && !!s.imapHost.trim() && !!s.mailUser.trim();
  return outlookAvailable();
}

interface FoldersResult {
  status: "ok" | "error" | "outlook_closed";
  created?: string[] | string;
  message?: string;
}

let running: Promise<void> | null = null;
let timer: number | null = null;

/** Après un changement dans les réglages : vérification groupée, une seconde plus tard. */
export function scheduleEnsureMailFolders(plugin: FallkastenPlugin): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = null;
    void ensureMailFolders(plugin, "settings");
  }, 1000);
}

/** Crée les dossiers manquants de la messagerie choisie. Notices : création toujours ; erreurs sauf au démarrage. */
export async function ensureMailFolders(plugin: FallkastenPlugin, reason: EnsureReason): Promise<void> {
  const s = plugin.settings;
  if (!canEnsure(s)) {
    if (reason === "manual") new Notice(mailBackendOf(s) === "imap" ? "Renseigne d'abord le serveur IMAP, l'identifiant et les noms des dossiers." : "Dossiers Outlook : disponible seulement sur Windows avec Outlook classique.");
    return;
  }
  const signature = mailFoldersSignature(s);
  if (reason === "startup" && plugin.state.mailFoldersSignature === signature) return;
  while (running) await running; // une vérification à la fois
  const job = run(plugin, reason, signature);
  running = job;
  try {
    await job;
  } finally {
    running = null;
  }
}

async function run(plugin: FallkastenPlugin, reason: EnsureReason, signature: string): Promise<void> {
  const s = plugin.settings;
  const imap = mailBackendOf(s) === "imap";
  const source = imap ? "IMAP" : "Outlook";
  let res: FoldersResult;
  if (imap) res = await ensureImap(plugin);
  else
    res = await runScript<FoldersResult>(plugin, "folders", {
      folderName: s.importFolder,
      doneSubfolder: s.importDoneSubfolder,
      toSendFolder: s.toSendFolder,
      launch: reason === "manual",
    });
  if (res.status === "outlook_closed") return; // au prochain démarrage ou au prochain changement
  if (res.status === "error") {
    await plugin.log("warn", `dossiers ${source.toLowerCase()}`, res.message ?? "erreur");
    if (reason !== "startup") new Notice(`Dossiers ${source} : ${res.message ?? "erreur"}`, 10000);
    return;
  }
  const created = Array.isArray(res.created) ? res.created : res.created ? [res.created] : [];
  plugin.state.mailFoldersSignature = signature;
  await plugin.saveSettings();
  if (created.length) {
    await plugin.log("info", `dossiers ${source.toLowerCase()}`, `créés : ${created.join(", ")}`);
    new Notice(`📁 Dossiers créés dans ${source} : ${created.map((c) => `« ${c} »`).join(", ")}`, 8000);
  } else if (reason === "manual") new Notice(`📁 Dossiers ${source} déjà présents : ${wantedMailFolders(s).map((f) => `« ${f.join("/")} »`).join(", ")}`, 6000);
}

async function ensureImap(plugin: FallkastenPlugin): Promise<FoldersResult> {
  try {
    const client = await imapConnect(plugin.settings, (m) => void plugin.log("warn", "dossiers imap", m));
    try {
      const created = await imapEnsureFolders(client, wantedMailFolders(plugin.settings));
      return { status: "ok", created: created.map((f) => f.join("/")) };
    } finally {
      await client.logout().catch(() => undefined);
    }
  } catch (e) {
    return { status: "error", message: (e as Error).message };
  }
}

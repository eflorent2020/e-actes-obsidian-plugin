/**
 * Adresse `obsidian://alex?vault=…&op=anonymiser|deanonymiser&dossier=<numéro>` : l'assistant restreint au bac à sable
 * demande une copie anonymisée (accès refusé au dossier) ou la dé-anonymisation d'une copie, sans serveur local (voir
 * demandes-core.ts). Toute demande est confirmée par l'utilisateur : fenêtre « Autoriser ? » pour l'anonymisation,
 * fenêtre de restitution habituelle pour la dé-anonymisation. N'importe quel programme (ou un lien dans une page web)
 * peut ouvrir l'adresse : rien ne se fait sans clic. Résultat dans une note d'état du bac à sable, sans nom.
 */
import { Notice, TFile, TFolder, normalizePath } from "obsidian";
import type AlexPlugin from "../main";
import { confirmModal } from "../mail";
import { caseNumberOf } from "./core";
import { anonymizeCase, copyOfNumber, returnToCase } from "./index";
import { ensureLinuxHandler } from "./linux-handler";
import { DEMANDE_ACTION, Demande, Operation, Resultat, etatNote, etatPath, motifRefus, parseDemande, sansNom } from "./demandes-core";

/** Une demande à la fois : des adresses répétées n'empilent pas les fenêtres. */
let busy = false;

export function registerDemandes(plugin: AlexPlugin): void {
  plugin.registerObsidianProtocolHandler(DEMANDE_ACTION, (params) => {
    void handle(plugin, params);
  });
  // Linux (AppImage) : adresses obsidian:// associées à Obsidian, sans quoi xdg-open n'aboutit pas
  plugin.app.workspace.onLayoutReady(() => {
    if (!plugin.settings.demandesAssistant || !plugin.settings.claudianSandboxOnly) return;
    void ensureLinuxHandler().then((done) => {
      if (done) void plugin.log("info", "anonymisation", done);
    });
  });
}

/** Demande recevable, ou null (raison affichée). */
function recevable(plugin: AlexPlugin, params: Record<string, string>): Demande | null {
  const d = parseDemande(params);
  const refus = motifRefus(plugin.settings.demandesAssistant && plugin.settings.claudianSandboxOnly, d, busy);
  if (refus === null && !("erreur" in d)) return d;
  new Notice(refus ?? "", 10000);
  return null;
}

async function handle(plugin: AlexPlugin, params: Record<string, string>): Promise<void> {
  const d = recevable(plugin, params);
  if (!d) return;
  busy = true;
  const path = etatPath(normalizePath(plugin.settings.sandboxFolder), new Date(), d.op, d.numero);
  const write = (r: Resultat) => writeEtat(plugin, path, d.op, d.numero, r);
  try {
    await write({ etat: "en attente", message: "En attente de la confirmation de l'utilisateur dans Obsidian." });
    await write(d.op === "anonymiser" ? await anonymiser(plugin, d.numero, write) : await deanonymiser(plugin, d.numero));
  } catch (e) {
    await plugin.log("error", "anonymisation", `demande ${d.op} ${d.numero}`, e);
    await write({ etat: "erreur", message: "Demande impossible (détail au journal d'Obsidian)." });
  } finally {
    busy = false;
  }
}

/** Dossiers d'affaire de « 10 Dossiers » portant ce numéro. */
function casesOf(plugin: AlexPlugin, numero: string): TFolder[] {
  const root = plugin.app.vault.getAbstractFileByPath(normalizePath(plugin.settings.casesFolder));
  if (!(root instanceof TFolder)) return [];
  return root.children.filter((f): f is TFolder => f instanceof TFolder && caseNumberOf(f.name) === numero);
}

async function anonymiser(plugin: AlexPlugin, numero: string, write: (r: Resultat) => Promise<void>): Promise<Resultat> {
  const found = casesOf(plugin, numero);
  if (found.length !== 1)
    return { etat: "refusé", message: found.length ? `Plusieurs dossiers portent le numéro ${numero} : l'utilisateur anonymise le bon (clic droit → « Anonymiser »).` : `Aucun dossier ne porte le numéro ${numero}.` };
  const folder = found[0];
  const ok = await confirmModal(plugin.app, `L'assistant demande la copie anonymisée du dossier « ${folder.name} » (${numero}), pour y travailler dans le bac à sable. Autoriser ?`);
  if (!ok) return { etat: "refusé", message: "Refusé par l'utilisateur." };
  await write({ etat: "en cours", message: "Anonymisation en cours." });
  const r = await anonymizeCase(plugin, folder);
  return { ...r, message: sansNom(r.message, folder.name, folder.path, numero) };
}

async function deanonymiser(plugin: AlexPlugin, numero: string): Promise<Resultat> {
  const copy = copyOfNumber(plugin, numero);
  if (!copy) return { etat: "refusé", message: `Aucune copie anonymisée du dossier ${numero} dans le bac à sable.` };
  // la fenêtre de restitution est la confirmation : l'utilisateur choisit les notes et valide
  return new Promise<Resultat>((resolve) => void returnToCase(plugin, copy, resolve));
}

async function writeEtat(plugin: AlexPlugin, path: string, op: Operation, numero: string, r: Resultat): Promise<void> {
  const { vault } = plugin.app;
  const dir = path.slice(0, path.lastIndexOf("/"));
  if (!vault.getAbstractFileByPath(dir)) await vault.createFolder(dir).catch(() => undefined);
  const text = etatNote({ op, numero, date: new Date().toISOString(), ...r });
  const f = vault.getAbstractFileByPath(path);
  if (f instanceof TFile) await vault.modify(f, text);
  else await vault.create(path, text);
}

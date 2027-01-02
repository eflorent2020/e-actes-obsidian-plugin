/**
 * Anonymisation et dé-anonymisation à la demande de l'assistant (restreint au bac à sable), sans serveur local : il
 * ouvre une adresse `obsidian://alex?vault=<coffre>&op=<anonymiser|deanonymiser>&dossier=<numéro>` par une commande
 * du système (PowerShell sous Windows, `open` sous macOS, `xdg-open` sous Linux) ; Obsidian la transmet au plugin
 * (src/anonymisation/demandes.ts), qui demande confirmation à l'utilisateur puis agit. Le résultat est écrit dans une
 * note d'état du bac à sable (`15 Bac à sable/_Demandes/`), que l'assistant relit : numéro de dossier, état, chemin
 * de la copie et comptes seulement — jamais un nom.
 *
 * Le dossier n'est désigné que par son numéro (`2025-022`) : aucun nom dans l'adresse ni dans l'état. Logique pure,
 * testée (test/demandes.test.ts).
 */

/** Action de l'adresse `obsidian://alex` (registerObsidianProtocolHandler). */
export const DEMANDE_ACTION = "alex";
/** Sous-dossier du bac à sable des notes d'état (pas une copie : ignoré par l'anonymisation et le relais). */
export const DEMANDES_DIR = "_Demandes";

export type Operation = "anonymiser" | "deanonymiser";
export type Etat = "en attente" | "en cours" | "terminé" | "refusé" | "erreur";

/** Résultat d'une anonymisation ou d'une dé-anonymisation, écrit dans la note d'état. */
export interface Resultat {
  etat: Etat;
  message: string;
  /** Chemin de la copie (anonymisée), quand elle existe. */
  copie?: string;
}

const NUMERO = /^\d{4}-\d{3,4}$/;
const OPERATIONS: Operation[] = ["anonymiser", "deanonymiser"];

export interface Demande {
  op: Operation;
  numero: string;
}

/** Demande lue dans les paramètres de l'adresse, ou la raison du refus (jamais d'action sur un paramètre douteux). */
export function parseDemande(params: Record<string, string | undefined>): Demande | { erreur: string } {
  const op = (params.op ?? "").trim() as Operation;
  const numero = (params.dossier ?? "").trim();
  if (!OPERATIONS.includes(op)) return { erreur: `opération inconnue « ${op} »` };
  if (!NUMERO.test(numero)) return { erreur: `numéro de dossier invalide « ${numero} » (attendu : AAAA-NNN, ex. 2025-022)` };
  return { op, numero };
}

/** Raison du refus d'une demande (affichée), ou null si elle est recevable. (fonction pure, testée) */
export function motifRefus(actif: boolean, d: Demande | { erreur: string }, occupe: boolean): string | null {
  if (!actif) return "Demande de l'assistant ignorée : « Anonymisation à la demande de l'assistant » est désactivée.";
  if ("erreur" in d) return `Demande de l'assistant refusée : ${d.erreur}.`;
  return occupe ? "Une demande de l'assistant attend déjà votre réponse." : null;
}

/** Adresse `obsidian://alex?…` d'une demande (le coffre nommé : plusieurs coffres possibles sur le poste). */
export function demandeUri(vault: string, op: Operation, numero: string): string {
  return `obsidian://${DEMANDE_ACTION}?vault=${encodeURIComponent(vault)}&op=${op}&dossier=${encodeURIComponent(numero)}`;
}

/**
 * Commande qui ouvre l'adresse, selon le système. Windows : PowerShell, qui marche depuis Git Bash (Claude Code),
 * PowerShell et cmd (OpenCode), sans les pièges de `start` (le `&` de l'adresse) ; apostrophes doublées pour
 * PowerShell. macOS : `open` ; Linux : `xdg-open`.
 */
export function launchCommand(platform: string, uri: string): string {
  if (platform === "win32") return `powershell -NoProfile -Command "Start-Process '${uri.replace(/'/g, "''")}'"`;
  return `${platform === "darwin" ? "open" : "xdg-open"} '${uri.replace(/'/g, "'\\''")}'`;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Note d'état d'une demande : `<bac à sable>/_Demandes/AAAA-MM-JJ HHmm <opération> <numéro>.md`. */
export function etatPath(sandbox: string, now: Date, op: Operation, numero: string): string {
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `${sandbox}/${DEMANDES_DIR}/${stamp} ${op} ${numero}.md`;
}

/** Contenu de la note d'état (propriétés lues par l'assistant : `etat`, `copie`). */
export function etatNote(d: { op: Operation; numero: string; date: string } & Resultat): string {
  const yaml = (s: string) => JSON.stringify(s);
  return [
    "---",
    `demande: ${d.op}`,
    `numero_dossier: ${yaml(d.numero)}`,
    `etat: ${d.etat}`,
    `copie: ${d.copie ? yaml(d.copie) : ""}`,
    `mise_a_jour: ${yaml(d.date)}`,
    "---",
    d.message,
    "",
  ].join("\n");
}

/**
 * Message rendu sans nom : le nom du dossier d'affaire et son chemin (qui contiennent les noms des parties) remplacés
 * par son numéro. La note d'état est lue par l'assistant, qui ne doit pas voir le dossier réel.
 */
export function sansNom(message: string, folderName: string, folderPath: string, numero: string): string {
  return message.split(folderPath).join(numero).split(folderName).join(numero);
}

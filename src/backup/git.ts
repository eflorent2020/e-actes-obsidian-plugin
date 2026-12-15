import git from "isomorphic-git";
import type { HttpClient } from "isomorphic-git";

/**
 * Sauvegarde git du coffre, en JavaScript pur (isomorphic-git) : rien à installer, Windows / macOS / Linux.
 * Sans « obsidian » : testé sous Node sur un vrai dépôt (test/backup.test.ts). Utilisé par src/backup/index.ts.
 *
 * Le coffre entier est sauvegardé (choix du cabinet), sauf ce que liste .gitignore : .obsidian (configuration,
 * plugins, secrets) et fichiers techniques.
 * Les changements sont committés PAR LOTS (BATCH_BYTES) et chaque lot est poussé avant le suivant : isomorphic-git
 * construit le paquet d'un push en mémoire, impossible pour plusieurs Go d'un coup ; une interruption (fermeture
 * d'Obsidian) ne perd rien, la suite repart à la sauvegarde suivante.
 */

/** Taille visée d'un lot (octets) : un commit + un push par lot. Un fichier plus gros forme un lot à lui seul. */
export const BATCH_BYTES = 200 * 1024 * 1024;

/** .gitignore créé dans le coffre s'il n'existe pas (jamais réécrit ensuite : modifiable par le cabinet). */
export const DEFAULT_GITIGNORE = `# e-actes.app : sauvegarde git du coffre (créé par le plugin ; modifiable, jamais réécrit)
# Configuration d'Obsidian et plugins (code, réglages, mots de passe et clés d'API) : hors sauvegarde
.obsidian/
# Fichiers techniques
.trash/
.DS_Store
Thumbs.db
`;

/** Partie de l'API fs de Node utilisée (isomorphic-git attend un objet `fs` avec `promises`). */
export type NodeFs = typeof import("fs");

export interface Author {
  name: string;
  email: string;
}

export interface RemoteConfig {
  url: string;
  username: string;
  token: string;
}

export interface Change {
  path: string;
  /** Fichier supprimé du coffre, ou désormais ignoré par .gitignore : retiré du dépôt (jamais du disque). */
  removed: boolean;
  /** Taille sur disque (0 si supprimé). */
  size: number;
}

/** Crée le dépôt (git init) et le .gitignore s'ils manquent ; true si le dépôt vient d'être créé. */
export async function ensureRepo(fs: NodeFs, dir: string, branch: string): Promise<boolean> {
  const path = require("path") as typeof import("path");
  let created = false;
  if (!fs.existsSync(path.join(dir, ".git"))) {
    await git.init({ fs, dir, defaultBranch: branch });
    created = true;
  }
  const ignore = path.join(dir, ".gitignore");
  if (!fs.existsSync(ignore)) await fs.promises.writeFile(ignore, DEFAULT_GITIGNORE, "utf8");
  return created;
}

/**
 * Fichiers ajoutés, modifiés ou supprimés depuis le dernier commit (.gitignore respecté). Si .gitignore a changé, les
 * fichiers suivis qu'il exclut désormais sont aussi retirés du dépôt (ils restent sur le disque).
 */
export async function pendingChanges(fs: NodeFs, dir: string): Promise<Change[]> {
  const path = require("path") as typeof import("path");
  const out: Change[] = [];
  const matrix = await git.statusMatrix({ fs, dir });
  const ignoreChanged = matrix.some(([f, head, workdir]) => f === ".gitignore" && head === 1 && workdir === 2);
  for (const [filepath, head, workdir, stage] of matrix) {
    if (ignoreChanged && head === 1 && workdir !== 0 && filepath !== ".gitignore" && (await git.isIgnored({ fs, dir, filepath }))) {
      out.push({ path: filepath, removed: true, size: 0 }); // désormais ignoré : retiré du suivi
      continue;
    }
    if (head === 1 && workdir === 1 && stage === 1) continue; // inchangé
    if (workdir === 0) {
      if (head === 1 || stage !== 0) out.push({ path: filepath, removed: true, size: 0 });
      continue;
    }
    const st = await fs.promises.stat(path.join(dir, filepath)).catch(() => null);
    out.push({ path: filepath, removed: false, size: st?.size ?? 0 });
  }
  return out;
}

/** Découpe les changements en lots d'au plus `maxBytes` (un gros fichier seul dans son lot). (fonction pure, testée) */
export function planBatches(changes: Change[], maxBytes = BATCH_BYTES): Change[][] {
  const batches: Change[][] = [];
  let cur: Change[] = [];
  let bytes = 0;
  for (const c of changes) {
    if (cur.length && bytes + c.size > maxBytes) {
      batches.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(c);
    bytes += c.size;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

export interface SaveProgress {
  /** Lot en cours (1…), nombre de lots. */
  batch: number;
  batches: number;
  /** Fichiers traités dans l'ensemble, sur le total. */
  done: number;
  total: number;
  phase: "ajout" | "commit" | "push";
}

export interface SaveResult {
  changes: number;
  commits: number;
  pushed: boolean;
}

/** Laisse respirer l'interface entre deux fichiers (Obsidian reste utilisable pendant un gros import). */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Committe tous les changements par lots, et pousse chaque lot si un dépôt distant est configuré. `message` : base du
 * message de commit (« Ouverture 2026-12-15 09:12 »), complété par « (lot i/n) » s'il y a plusieurs lots.
 */
export async function save(
  fs: NodeFs,
  http: HttpClient,
  dir: string,
  opts: { branch: string; author: Author; message: string; remote: RemoteConfig | null; onProgress?: (p: SaveProgress) => void; maxBytes?: number }
): Promise<SaveResult> {
  const changes = await pendingChanges(fs, dir);
  const batches = planBatches(changes, opts.maxBytes);
  if (opts.remote) await git.addRemote({ fs, dir, remote: "origin", url: opts.remote.url, force: true });
  let done = 0;
  let commits = 0;
  for (let i = 0; i < batches.length; i++) {
    const report = (phase: SaveProgress["phase"]) => opts.onProgress?.({ batch: i + 1, batches: batches.length, done, total: changes.length, phase });
    for (const c of batches[i]) {
      if (c.removed) await git.remove({ fs, dir, filepath: c.path });
      else await git.add({ fs, dir, filepath: c.path });
      done++;
      if (done % 25 === 0) {
        report("ajout");
        await breathe();
      }
    }
    report("commit");
    await git.commit({ fs, dir, author: opts.author, message: batches.length > 1 ? `${opts.message} (lot ${i + 1}/${batches.length})` : opts.message });
    commits++;
    if (opts.remote) {
      report("push");
      await push(fs, http, dir, opts.branch, opts.remote);
    }
  }
  // rien de nouveau, mais des commits pas encore poussés (push interrompu, dépôt distant ajouté depuis) : on pousse
  let pushed = !!opts.remote && commits > 0;
  if (opts.remote && !commits && (await hasCommits(fs, dir))) {
    await push(fs, http, dir, opts.branch, opts.remote);
    pushed = true;
  }
  return { changes: changes.length, commits, pushed };
}

async function hasCommits(fs: NodeFs, dir: string): Promise<boolean> {
  try {
    await git.resolveRef({ fs, dir, ref: "HEAD" });
    return true;
  } catch {
    return false;
  }
}

export async function push(fs: NodeFs, http: HttpClient, dir: string, branch: string, remote: RemoteConfig): Promise<void> {
  try {
    const r = await git.push({ fs, http, dir, remote: "origin", ref: branch, onAuth: () => ({ username: remote.username || "git", password: remote.token }) });
    if (r && r.ok === false) throw new Error(r.error ?? "push refusé");
  } catch (e) {
    throw new Error(pushErrorMessage(e as Error & { code?: string; data?: { statusCode?: number } }));
  }
}

/** Message lisible d'un échec de push. (fonction pure, testée) */
export function pushErrorMessage(e: { message: string; code?: string; data?: { statusCode?: number; reason?: string } }): string {
  const status = e.data?.statusCode;
  if (e.code === "PushRejectedError" || /not a simple fast-forward|non-fast-forward|fetch first/i.test(e.message))
    return "dépôt distant plus récent que la sauvegarde locale (autre poste ?) : push refusé. La sauvegarde locale est faite ; réconcilier les deux dépôts avec un outil git.";
  if (status === 401 || status === 403 || /auth/i.test(e.message)) return "identifiants refusés par le dépôt distant (utilisateur, jeton d'accès).";
  if (status === 413 || /too large|exceeds|file size/i.test(e.message)) return "fichier ou envoi trop volumineux pour le dépôt distant (GitHub refuse les fichiers de plus de 100 Mo) : choisir un dépôt qui accepte les gros fichiers.";
  if (e.code === "HttpError" && status) return `le dépôt distant a répondu HTTP ${status}.`;
  return `push impossible : ${e.message}`;
}

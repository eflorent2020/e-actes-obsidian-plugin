import { App, Notice, TFile, normalizePath } from "obsidian";
import { pieceMainFile } from "./mail";
import { sha256 } from "./metadata";
import { PIECE_NOTE } from "./schema";

/**
 * Doublons de pièces : chaque nouvelle pièce porte l'empreinte SHA-256 de son fichier principal (propriété `empreinte`,
 * « sha256:<hex> », posée à la création : src/pieces.ts, src/desktop-inbox.ts). Une pièce dont le fichier est
 * identique à celui d'une pièce existante (même empreinte) n'est pas créée : elle est passée, avec une notification.
 * Pièces sans `empreinte` (anciennes, ou propriétés pas encore lues) : le fichier principal est relu et haché, seulement
 * s'il a la même taille.
 */

/** Empreinte comparable : « sha256:<hex> » en minuscules, préfixe ajouté s'il manque ; "" si vide. (fonction pure, testée) */
export function normalizeHash(v: unknown): string {
  const t = String(v ?? "").trim().toLowerCase();
  if (!t) return "";
  return t.startsWith("sha256:") ? t : `sha256:${t}`;
}

/** Notes `_Piece.md` sous l'un des dossiers `roots` (dossiers des pièces d'affaires, « 00 A classer »…). */
function pieceNotesUnder(app: App, roots: string[]): TFile[] {
  const prefixes = roots.map((r) => normalizePath(r) + "/");
  return app.vault.getFiles().filter((f) => f.name === PIECE_NOTE && prefixes.some((p) => f.path.startsWith(p)));
}

/**
 * Pièce existante (sa note `_Piece.md`) sous `roots` dont le fichier principal a l'empreinte `hash` (`size` : taille en
 * octets du nouveau fichier, pour ne relire que les candidats plausibles). `exclude` : chemin d'une note à ignorer
 * (la pièce elle-même). null si aucune.
 */
export async function findPieceByHash(app: App, roots: string[], hash: string, size: number, exclude?: string): Promise<TFile | null> {
  const want = normalizeHash(hash);
  if (!want) return null;
  const unknown: TFile[] = [];
  for (const note of pieceNotesUnder(app, roots)) {
    if (note.path === exclude) continue;
    // propriétés pas encore lues (note créée à l'instant, ex. deux fichiers identiques du même lot) : fichier relu
    const fm = app.metadataCache.getFileCache(note)?.frontmatter;
    if (fm && fm.type !== "piece") continue;
    const h = normalizeHash(fm?.empreinte);
    if (h === want) return note;
    if (!h) unknown.push(note);
  }
  for (const note of unknown) {
    const main = pieceMainFile(app, note.path);
    if (!main || main.stat.size !== size) continue;
    try {
      if ((await sha256(await app.vault.readBinary(main))) === want) return note;
    } catch {
      /* fichier illisible : pas un doublon reconnu */
    }
  }
  return null;
}

/** Notification « pièce déjà présente » (l'ajout est passé). */
export function noticeDuplicate(fileName: string, existing: TFile): void {
  new Notice(`« ${fileName} » non ajoutée : pièce déjà présente (même fichier) — « ${existing.parent?.name ?? existing.path} ».`, 10000);
}

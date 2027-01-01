import { App, Notice, TFile, TFolder, normalizePath } from "obsidian";
import { attachmentName, cleanName } from "./imap-import";
import { isMailFile, mailFileKind } from "./mail-text";
import type AlexPlugin from "./main";
import { expandZip } from "./zip-extract";

/**
 * Extraction LOCALE des pièces jointes d'un courriel déposé comme fichier (.eml, .reml, .msg, RFC 822 sans
 * extension) : chaque pièce jointe est écrite à côté du courriel (dossier de la pièce). Automatique à la conversion
 * du courriel (ocr.ts, mailPiece), et sur demande (clic droit → « Extraire les pièces jointes du courriel »).
 * Rien n'est envoyé hors du poste. Une pièce jointe déjà extraite (même nom, même taille) n'est pas réécrite.
 * Images intégrées au corps du message (logo de signature…) non extraites. Archive .zip jointe : ses fichiers
 * extraits à sa place (src/zip-extract.ts).
 */

/** Pièce jointe lue dans le courriel. */
export interface RawAttachment {
  name: string;
  content: Uint8Array;
}

/** Pièce jointe extraite (ou déjà présente) : nom, taille, chemin dans le coffre. */
export interface ExtractedFile {
  name: string;
  size: number;
  path: string;
}

export interface Extraction {
  files: ExtractedFile[];
  /** Nombre de fichiers nouvellement écrits (les autres étaient déjà extraits). */
  written: number;
  /** Échecs : « nom : raison ». */
  missing: string[];
}

// ------------------------------------------------------------------ pure helpers (tested)

/** Variantes d'un nom déjà prises par une extraction précédente : `nom.ext`, `nom (2).ext`… (fonction pure, testée) */
function isVariant(candidate: string, name: string): boolean {
  const m = /^(.*?)(\.[^.]*)?$/.exec(name);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${esc(m?.[1] ?? name)}( \\(\\d+\\))?${esc(m?.[2] ?? "")}$`, "i").test(candidate);
}

/**
 * Nom à écrire pour une pièce jointe parmi les fichiers du dossier (`siblings` : nom → taille) : `existing` si un
 * fichier de même nom (ou variante « (2) ») a déjà la même taille (déjà extrait), sinon un nom libre.
 * (fonction pure, testée)
 */
export function placeAttachment(name: string, size: number, siblings: Map<string, number>): { name: string; existing: boolean } {
  for (const [n, s] of siblings) if (s === size && isVariant(n, name)) return { name: n, existing: true };
  const taken = new Set([...siblings.keys()].map((n) => n.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return { name, existing: false };
  const m = /^(.*?)(\.[^.]*)?$/.exec(name);
  let i = 2;
  while (taken.has(`${m?.[1] ?? name} (${i})${m?.[2] ?? ""}`.toLowerCase())) i++;
  return { name: `${m?.[1] ?? name} (${i})${m?.[2] ?? ""}`, existing: false };
}

// ------------------------------------------------------------------ lecture

/** Pièces jointes d'un courriel MIME (hors images intégrées au corps). */
export async function mimeAttachments(data: ArrayBuffer | Uint8Array): Promise<RawAttachment[]> {
  const { simpleParser } = await import("mailparser");
  const p = await simpleParser(Buffer.from(data as ArrayBuffer));
  return (p.attachments ?? [])
    .filter((a) => !(a.related && a.contentDisposition !== "attachment"))
    .map((a) => ({ name: attachmentName(a), content: new Uint8Array(a.content) }));
}

/** Pièces jointes d'un courriel Outlook (.msg) ; un message joint est écrit en .msg. */
async function msgAttachments(data: ArrayBuffer): Promise<RawAttachment[]> {
  const { default: MsgReader } = await import("@kenjiuno/msgreader");
  const reader = new MsgReader(data);
  const d = reader.getFileData();
  if (d.error) throw new Error(d.error);
  return (d.attachments ?? [])
    .filter((a) => !a.attachmentHidden)
    .map((a) => {
      const got = reader.getAttachment(a);
      let name = attachmentName({ filename: got.fileName || a.fileName || a.name, contentType: "application/octet-stream", size: got.content.length });
      if (a.innerMsgContent && !/\.msg$/i.test(name)) name += ".msg";
      return { name, content: got.content };
    });
}

// ------------------------------------------------------------------ écriture

/** Archives .zip jointes remplacées par les fichiers qu'elles contiennent (archive illisible : gardée, notée). */
async function expandAll(list: RawAttachment[], missing: string[]): Promise<RawAttachment[]> {
  const out: RawAttachment[] = [];
  for (const a of list) {
    const parts = await expandZip(a.name, a.content, (why) => missing.push(`${a.name} : archive gardée telle quelle (${why})`));
    out.push(...parts.map((p) => ({ ...p, name: cleanName(p.name, 80) || "piece-jointe" })));
  }
  return out;
}

/** Écrit les pièces jointes du courriel `file` dans son dossier. Lève une Error si le courriel est illisible. */
export async function extractMailAttachments(app: App, file: TFile): Promise<Extraction> {
  const dir = file.parent;
  if (!(dir instanceof TFolder)) throw new Error("dossier introuvable");
  const data = await app.vault.readBinary(file);
  const raw = mailFileKind(file.extension) === "msg" ? await msgAttachments(data) : await mimeAttachments(data);
  const siblings = new Map(dir.children.filter((c): c is TFile => c instanceof TFile).map((c) => [c.name, c.stat.size]));
  const out: Extraction = { files: [], written: 0, missing: [] };
  const list = await expandAll(raw, out.missing);
  for (const a of list) {
    try {
      const place = placeAttachment(a.name, a.content.length, siblings);
      const path = normalizePath(`${dir.path}/${place.name}`);
      if (!place.existing) {
        await app.vault.createBinary(path, a.content.buffer.slice(a.content.byteOffset, a.content.byteOffset + a.content.byteLength) as ArrayBuffer);
        siblings.set(place.name, a.content.length);
        out.written++;
      }
      out.files.push({ name: place.name, size: a.content.length, path });
    } catch (e) {
      out.missing.push(`${a.name} : ${(e as Error).message}`);
    }
  }
  return out;
}

/** Premier courriel lisible de la liste (fichier cliqué, ou fichier principal de la pièce puis les autres). */
async function mailOf(app: App, files: TFile[]): Promise<TFile | null> {
  for (const f of files) if (await isMailFile(app, f)) return f;
  return null;
}

/** Candidat possible (reconnu d'après l'extension seule, le contenu est vérifié au clic). */
export function maybeMailFile(f: TFile): boolean {
  return mailFileKind(f.extension) !== null;
}

/** Clic droit → « Extraire les pièces jointes du courriel » : extraction, notice du résultat. */
export async function extractWithNotice(plugin: AlexPlugin, files: TFile[]): Promise<void> {
  const file = await mailOf(plugin.app, files);
  if (!file) {
    new Notice("Aucun courriel lisible (.eml, .reml, .msg) ici.", 6000);
    return;
  }
  try {
    const r = await extractMailAttachments(plugin.app, file);
    await plugin.log("info", "mail", `${file.path} : ${r.files.length} pièce(s) jointe(s), ${r.written} écrite(s)${r.missing.length ? `, échecs : ${r.missing.join(" ; ")}` : ""}`);
    const miss = r.missing.length ? ` ${r.missing.length} échec(s) : ${r.missing.join(" ; ")}` : "";
    if (!r.files.length && !r.missing.length) new Notice(`Le courriel « ${file.name} » n'a pas de pièce jointe.`, 5000);
    else new Notice(`Courriel « ${file.name} » : ${r.written} pièce(s) jointe(s) extraite(s)${r.files.length > r.written ? `, ${r.files.length - r.written} déjà présente(s)` : ""}.${miss}`, miss ? 10000 : 5000);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await plugin.log("error", "mail", `extraction ${file.path} : ${msg}`, e);
    new Notice(`Extraction des pièces jointes de « ${file.name} » impossible : ${msg}`, 10000);
  }
}

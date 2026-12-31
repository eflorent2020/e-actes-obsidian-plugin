import { Modal, Notice, Setting, TFile, TFolder, normalizePath, type App, type TAbstractFile } from "obsidian";
import type JSZip from "jszip";
import type AlexPlugin from "./main";
import { inFolder } from "./agenda";
import { avocatFile } from "./annuaire";
import { STATUT_DOSSIER, STATUT_FACTURE } from "./vocabulaire";

/**
 * « Archiver … » (clic droit sur un dossier d'affaire de 10 Dossiers) : après confirmation, le dossier est rangé dans
 * UNE archive zip, `70 Archives/Dossiers/<année>/<dossier>.zip` (année de l'archivage), puis retiré du coffre.
 *
 * Contenu du zip : chemins relatifs au coffre, pour une restauration à l'identique (« Restaurer l'archive … ») :
 * - `10 Dossiers/<dossier>/…` : tous les fichiers du dossier (notes, pièces, pièces jointes) ; dans `_Dossier.md`,
 *   `statut: clos` ;
 * - `40 Personnes/<catégorie>/<nom>.md` : les fiches des personnes liées depuis le dossier (toutes, gardées ou non) ;
 * - `archive.json` : date, dossier, statut d'avant, sous-dossiers (vides compris), fiches et ce qu'il en est advenu
 *   (ArchiveManifest).
 *
 * Après écriture, le zip est relu et comparé (chaque fichier, même taille) ; seulement alors : le dossier part dans la
 * corbeille (réglage « Fichiers supprimés » d'Obsidian), ainsi que les fiches de personnes qui ne sont plus liées
 * ailleurs (personsToRemove). Fiche de l'avocat par défaut : jamais supprimée.
 */

export const ARCHIVE_MANIFEST = "archive.json";

/** Contenu de `archive.json`. */
export interface ArchiveManifest {
  version: number;
  archive_le: string;
  /** Chemin du dossier dans le coffre (`10 Dossiers/<dossier>`). */
  dossier: string;
  /** Statut de `_Dossier.md` avant l'archivage, remis à la restauration (absent : archive plus ancienne → ouvert). */
  statut_avant?: string;
  sous_dossiers?: string[];
  fichiers: number;
  personnes: { chemin: string; supprimee: boolean }[];
}

const isCaseFolder = (plugin: AlexPlugin, f: TAbstractFile): f is TFolder => f instanceof TFolder && f.parent?.path === normalizePath(plugin.settings.casesFolder);

/** « Archiver … » proposé : sur un dossier d'affaire (enfant direct de « 10 Dossiers »). */
export function canArchive(plugin: AlexPlugin, f: TAbstractFile): f is TFolder {
  return isCaseFolder(plugin, f);
}

/** Chemin du zip : `<archives>/Dossiers/<année>/<dossier>.zip`. (fonction pure, testée) */
export function archiveZipPath(archivesFolder: string, year: string, caseName: string): string {
  return normalizePath(`${archivesFolder}/Dossiers/${year}/${caseName}.zip`);
}

/**
 * Fiches à supprimer : parmi les fiches liées depuis le dossier (`related`), celles qu'aucune note ne lie plus, hors le
 * dossier et hors les autres fiches supprimées (deux fiches qui ne se lient qu'entre elles partent ensemble).
 * `linkers` : fiche → notes qui la lient. `kept` : fiches toujours gardées. (fonction pure, testée)
 */
export function personsToRemove(related: string[], linkers: Map<string, Set<string>>, caseFolder: string, kept: Set<string> = new Set()): string[] {
  const removed = new Set(related.filter((p) => !kept.has(p)));
  const linkedElsewhere = (p: string) => [...(linkers.get(p) ?? [])].some((src) => src !== p && !inFolder(src, caseFolder) && !removed.has(src));
  // point fixe : garder une fiche peut en garder d'autres (celles qu'elle lie)
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of [...removed]) {
      if (!linkedElsewhere(p)) continue;
      removed.delete(p);
      changed = true;
    }
  }
  return related.filter((p) => removed.has(p));
}

/** Frontmatter de `_Dossier.md` : `statut: <statut>` (ajouté s'il manque) ; note sans frontmatter inchangée. (fonction pure, testée) */
export function setStatut(text: string, statut: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
  if (!m) return text;
  const body = /^statut:.*$/m.test(m[1]) ? m[1].replace(/^statut:.*$/m, `statut: ${statut}`) : `${m[1]}\nstatut: ${statut}`;
  return `---\n${body}\n---${m[2]}${text.slice(m[0].length)}`;
}

/** Ce que l'archivage fera, présenté avant confirmation. */
interface ArchivePlan {
  folder: TFolder;
  zipPath: string;
  files: TFile[];
  /** Sous-dossiers (vides compris), recréés à la restauration. */
  folders: string[];
  persons: TFile[];
  removed: Set<string>;
  invoices: number;
  drafts: number;
}

function contentsOf(folder: TFolder): { files: TFile[]; folders: string[] } {
  const files: TFile[] = [];
  const folders: string[] = [];
  const walk = (f: TFolder) => {
    for (const c of f.children) {
      if (c instanceof TFile) files.push(c);
      else if (c instanceof TFolder) {
        folders.push(c.path);
        walk(c);
      }
    }
  };
  walk(folder);
  return { files, folders };
}

/** Fiches de personnes liées depuis le dossier, et pour chacune les notes du coffre qui la lient. */
function personLinks(app: App, peopleFolder: string, caseFiles: TFile[]): { related: string[]; linkers: Map<string, Set<string>> } {
  const links = app.metadataCache.resolvedLinks;
  const related = new Set<string>();
  for (const f of caseFiles) for (const dest of Object.keys(links[f.path] ?? {})) if (inFolder(dest, peopleFolder) && dest.endsWith(".md")) related.add(dest);
  const linkers = new Map<string, Set<string>>([...related].map((p) => [p, new Set<string>()]));
  for (const [src, dests] of Object.entries(links)) for (const dest of Object.keys(dests)) linkers.get(dest)?.add(src);
  return { related: [...related].sort(), linkers };
}

function planArchive(plugin: AlexPlugin, folder: TFolder): ArchivePlan {
  const { app, settings: s } = plugin;
  const { files, folders } = contentsOf(folder);
  const { related, linkers } = personLinks(app, s.peopleFolder, files);
  const lawyer = avocatFile(app, s);
  const removed = new Set(personsToRemove(related, linkers, folder.path, new Set(lawyer ? [lawyer.path] : [])));
  const persons = related.map((p) => app.vault.getAbstractFileByPath(p)).filter((f): f is TFile => f instanceof TFile);
  const invoiceFm = files.map((f) => app.metadataCache.getFileCache(f)?.frontmatter).filter((fm) => fm?.type === "facture" || fm?.type === "reglement");
  return {
    folder,
    zipPath: archiveZipPath(s.archivesFolder, String(new Date().getFullYear()), folder.name),
    files,
    folders,
    persons,
    removed,
    invoices: invoiceFm.length,
    drafts: invoiceFm.filter((fm) => fm?.type === "facture" && (fm.statut ?? STATUT_FACTURE.BROUILLON) === STATUT_FACTURE.BROUILLON).length,
  };
}

/** Confirmation : contenu de l'archive, fiches supprimées ou gardées. « Annuler » a le focus. */
class ConfirmArchiveModal extends Modal {
  private done = false;
  constructor(plugin: AlexPlugin, private plan: ArchivePlan, private resolve: (ok: boolean) => void) {
    super(plugin.app);
  }
  onOpen(): void {
    const { plan, contentEl: el } = this;
    this.titleEl.setText(`Archiver « ${plan.folder.name} »`);
    el.createEl("p", { text: `${plan.files.length} fichier(s) du dossier seront rangés dans l'archive « ${plan.zipPath} », puis le dossier sera retiré de « ${plan.folder.parent?.name ?? ""} » (corbeille).` });
    if (plan.persons.length) {
      el.createEl("p", { text: `Fiches de personnes copiées dans l'archive (${plan.persons.length}) :` });
      const ul = el.createEl("ul");
      for (const p of plan.persons) ul.createEl("li", { text: `${p.basename} — ${plan.removed.has(p.path) ? "supprimée (plus liée ailleurs)" : "gardée (liée ailleurs)"}` });
    }
    if (plan.drafts) el.createEl("p", { cls: "mod-warning", text: `${plan.drafts} brouillon(s) de facture : ils seront archivés sans être émis.` });
    if (plan.invoices) el.createEl("p", { cls: "mod-warning", text: `${plan.invoices} facture(s) ou règlement(s) : une fois archivés, ils ne figureront plus dans l'export comptable (le registre des factures garde les numéros).` });
    let cancel: HTMLButtonElement | null = null;
    new Setting(el)
      .addButton((b) => b.setButtonText("Archiver").setWarning().onClick(() => this.finish(true)))
      .addButton((b) => {
        b.setButtonText("Annuler").onClick(() => this.finish(false));
        cancel = b.buttonEl;
      });
    window.setTimeout(() => cancel?.focus(), 0);
  }
  private finish(ok: boolean): void {
    this.done = true;
    this.resolve(ok);
    this.close();
  }
  onClose(): void {
    if (!this.done) this.resolve(false);
    this.contentEl.empty();
  }
}

async function ensureFolder(app: App, path: string): Promise<void> {
  let cur = "";
  for (const part of path.split("/")) {
    cur = cur ? `${cur}/${part}` : part;
    if (!app.vault.getAbstractFileByPath(cur)) await app.vault.createFolder(cur);
  }
}

/** Le zip : fichiers du dossier (`_Dossier.md` clos), fiches de personnes, archive.json. Renvoie les tailles attendues. */
async function buildZip(plugin: AlexPlugin, plan: ArchivePlan): Promise<{ data: Uint8Array; sizes: Map<string, number> }> {
  const { app } = plugin;
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  const sizes = new Map<string, number>();
  const add = (path: string, content: Uint8Array) => {
    zip.file(path, content, { binary: true, date: new Date() });
    sizes.set(path, content.byteLength);
  };
  const enc = new TextEncoder();
  for (const f of [...plan.files, ...plan.persons]) {
    if (f.parent === plan.folder && f.name === "_Dossier.md") add(f.path, enc.encode(setStatut(await app.vault.read(f), STATUT_DOSSIER.CLOS)));
    else add(f.path, new Uint8Array(await app.vault.readBinary(f)));
  }
  const dossierNote = plan.files.find((f) => f.parent === plan.folder && f.name === "_Dossier.md");
  const statut = dossierNote ? app.metadataCache.getFileCache(dossierNote)?.frontmatter?.statut : undefined;
  const manifest: ArchiveManifest = {
    version: 1,
    archive_le: new Date().toISOString(),
    dossier: plan.folder.path,
    statut_avant: typeof statut === "string" && statut !== STATUT_DOSSIER.CLOS ? statut : STATUT_DOSSIER.OUVERT,
    sous_dossiers: plan.folders,
    fichiers: plan.files.length,
    personnes: plan.persons.map((p) => ({ chemin: p.path, supprimee: plan.removed.has(p.path) })),
  };
  add(ARCHIVE_MANIFEST, enc.encode(JSON.stringify(manifest, null, 2) + "\n"));
  return { data: await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } }), sizes };
}

/** Relecture du zip écrit : chaque fichier présent, de la taille attendue ; sinon, message d'erreur. */
async function verifyZip(app: App, zipFile: TFile, sizes: Map<string, number>): Promise<string | null> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(await app.vault.readBinary(zipFile));
  for (const [path, size] of sizes) {
    const e = zip.file(path);
    if (!e) return `fichier absent de l'archive : ${path}`;
    if ((await e.async("uint8array")).byteLength !== size) return `fichier incomplet dans l'archive : ${path}`;
  }
  return null;
}

/** « Archiver … » : confirmation, zip écrit et vérifié, puis dossier et fiches plus liées à la corbeille. */
export async function archiveCase(plugin: AlexPlugin, folder: TFolder): Promise<void> {
  const { app } = plugin;
  const plan = planArchive(plugin, folder);
  if (app.vault.getAbstractFileByPath(plan.zipPath)) {
    new Notice(`Archive déjà présente : « ${plan.zipPath} ». Rien n'a été archivé.`);
    return;
  }
  if (!(await new Promise<boolean>((resolve) => new ConfirmArchiveModal(plugin, plan, resolve).open()))) return;
  const notice = new Notice(`Archivage de « ${folder.name} »…`, 0);
  let written = false; // zip écrit et vérifié : une erreur ensuite laisse le dossier (en partie) dans le coffre
  try {
    const { data, sizes } = await buildZip(plugin, plan);
    await ensureFolder(app, plan.zipPath.slice(0, plan.zipPath.lastIndexOf("/")));
    const zipFile = await app.vault.createBinary(plan.zipPath, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
    const problem = await verifyZip(app, zipFile, sizes);
    if (problem) {
      await app.vault.delete(zipFile).catch(() => undefined);
      throw new Error(problem);
    }
    written = true;
    await app.fileManager.trashFile(folder);
    for (const p of plan.persons) if (plan.removed.has(p.path)) await app.fileManager.trashFile(p);
    notice.hide();
    const gone = plan.removed.size ? `, ${plan.removed.size} fiche(s) de personne supprimée(s)` : "";
    new Notice(`« ${folder.name} » archivé dans « ${plan.zipPath} »${gone}.`, 8000);
  } catch (e) {
    notice.hide();
    console.error("[alex] archivage", e);
    new Notice(`Archivage interrompu : ${e instanceof Error ? e.message : String(e)}. ${written ? `L'archive « ${plan.zipPath} » est complète ; vérifiez ce qui reste du dossier et des fiches.` : "Le dossier n'a pas été retiré."}`, 10000);
  }
}

// ---------------------------------------------------------------- restauration

/*
 * « Restaurer l'archive … » (clic droit sur un .zip de `70 Archives/Dossiers/`) : le dossier revient dans 10 Dossiers,
 * à son chemin d'origine (archive.json), avec `_Dossier.md` à son statut d'avant l'archivage ; les fiches de personnes
 * absentes du coffre sont recréées, celles encore présentes restent telles quelles (elles ont pu changer depuis).
 * Refusé si le dossier existe déjà. Seuls les chemins du dossier et de 40 Personnes sont extraits (restoreTargets).
 * En cas d'erreur, ce qui a été recréé part à la corbeille et l'archive reste ; sinon l'archive part à la corbeille.
 */

/** Archive d'un dossier, proposée à la restauration : fichier .zip sous `<archives>/Dossiers/`. */
export function canRestore(plugin: AlexPlugin, f: TAbstractFile): f is TFile {
  return f instanceof TFile && f.extension === "zip" && inFolder(f.path, normalizePath(`${plugin.settings.archivesFolder}/Dossiers`));
}

/** Chemin relatif sûr : ni absolu, ni `..`, ni `\`, ni segment vide. */
const safePath = (p: string): boolean => !!p && !p.startsWith("/") && !p.includes("\\") && p.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");

/**
 * Entrées du zip à extraire : fichiers du dossier (`dossier`, enfant direct de `casesFolder`) et fiches .md de
 * `peopleFolder` ; le reste (archive.json compris) est ignoré, un chemin dangereux est refusé. `dossier` invalide :
 * null. (fonction pure, testée)
 */
export function restoreTargets(entries: string[], dossier: string, casesFolder: string, peopleFolder: string): { caseFiles: string[]; persons: string[]; rejected: string[] } | null {
  const cases = normalizePath(casesFolder);
  const name = dossier.startsWith(`${cases}/`) ? dossier.slice(cases.length + 1) : "";
  if (!name || name.includes("/") || !safePath(dossier)) return null;
  const out = { caseFiles: [] as string[], persons: [] as string[], rejected: [] as string[] };
  for (const e of entries) {
    if (e === ARCHIVE_MANIFEST) continue;
    if (!safePath(e)) out.rejected.push(e);
    else if (inFolder(e, dossier) && e !== dossier) out.caseFiles.push(e);
    else if (inFolder(e, normalizePath(peopleFolder)) && e.endsWith(".md")) out.persons.push(e);
    else out.rejected.push(e);
  }
  return out;
}

/** archive.json lu, ou null s'il manque ou n'est pas celui d'un dossier. (fonction pure, testée) */
export function parseManifest(text: string | null): ArchiveManifest | null {
  if (!text) return null;
  try {
    const m = JSON.parse(text) as ArchiveManifest;
    return m && typeof m.dossier === "string" && Array.isArray(m.personnes) ? m : null;
  } catch {
    return null;
  }
}

interface RestorePlan {
  zipFile: TFile;
  zip: JSZip;
  manifest: ArchiveManifest;
  caseFiles: string[];
  folders: string[];
  missing: string[];
  present: string[];
}

/** Confirmation : destination, fiches recréées ou gardées. « Annuler » a le focus. */
class ConfirmRestoreModal extends Modal {
  private done = false;
  constructor(plugin: AlexPlugin, private plan: RestorePlan, private resolve: (ok: boolean) => void) {
    super(plugin.app);
  }
  onOpen(): void {
    const { plan, contentEl: el } = this;
    this.titleEl.setText(`Restaurer « ${plan.zipFile.basename} »`);
    el.createEl("p", { text: `${plan.caseFiles.length} fichier(s) seront restaurés dans « ${plan.manifest.dossier} » (statut « ${plan.manifest.statut_avant ?? STATUT_DOSSIER.OUVERT} »), puis l'archive sera mise à la corbeille.` });
    if (plan.missing.length + plan.present.length) {
      el.createEl("p", { text: "Fiches de personnes :" });
      const ul = el.createEl("ul");
      for (const p of plan.missing) ul.createEl("li", { text: `${basename(p)} — recréée` });
      for (const p of plan.present) ul.createEl("li", { text: `${basename(p)} — déjà présente, gardée telle quelle` });
    }
    let cancel: HTMLButtonElement | null = null;
    new Setting(el)
      .addButton((b) => b.setButtonText("Restaurer").setCta().onClick(() => this.finish(true)))
      .addButton((b) => {
        b.setButtonText("Annuler").onClick(() => this.finish(false));
        cancel = b.buttonEl;
      });
    window.setTimeout(() => cancel?.focus(), 0);
  }
  private finish(ok: boolean): void {
    this.done = true;
    this.resolve(ok);
    this.close();
  }
  onClose(): void {
    if (!this.done) this.resolve(false);
    this.contentEl.empty();
  }
}

const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(/\.md$/, "");
const parentOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const toBuffer = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

/** Archive lue et vérifiée ; message d'erreur sinon. */
async function planRestore(plugin: AlexPlugin, zipFile: TFile): Promise<RestorePlan | string> {
  const { app, settings: s } = plugin;
  const JSZipCtor = (await import("jszip")).default;
  let zip: JSZip;
  try {
    zip = await JSZipCtor.loadAsync(await app.vault.readBinary(zipFile));
  } catch {
    return "archive illisible (zip endommagé ?)";
  }
  const manifest = parseManifest((await zip.file(ARCHIVE_MANIFEST)?.async("string")) ?? null);
  if (!manifest) return `ce n'est pas une archive de dossier (« ${ARCHIVE_MANIFEST} » absent ou illisible)`;
  const entries = Object.values(zip.files).filter((e) => !e.dir).map((e) => e.name);
  const t = restoreTargets(entries, manifest.dossier, s.casesFolder, s.peopleFolder);
  if (!t) return `dossier d'origine invalide dans l'archive : « ${manifest.dossier} »`;
  if (t.rejected.length) console.warn("[alex] restauration : entrées ignorées", t.rejected);
  if (app.vault.getAbstractFileByPath(manifest.dossier)) return `« ${manifest.dossier} » existe déjà : renommez-le ou retirez-le d'abord`;
  const folders = (manifest.sous_dossiers ?? []).filter((f) => safePath(f) && inFolder(f, manifest.dossier));
  const missing = t.persons.filter((p) => !app.vault.getAbstractFileByPath(p));
  const present = t.persons.filter((p) => !missing.includes(p));
  return { zipFile, zip, manifest, caseFiles: t.caseFiles, folders, missing, present };
}

/** « Restaurer l'archive … » : confirmation, dossier et fiches absentes recréés, puis archive à la corbeille. */
export async function restoreArchive(plugin: AlexPlugin, zipFile: TFile): Promise<void> {
  const { app } = plugin;
  const plan = await planRestore(plugin, zipFile);
  if (typeof plan === "string") {
    new Notice(`Restauration impossible : ${plan}.`, 8000);
    return;
  }
  if (!(await new Promise<boolean>((resolve) => new ConfirmRestoreModal(plugin, plan, resolve).open()))) return;
  const { manifest, zip } = plan;
  const notice = new Notice(`Restauration de « ${zipFile.basename} »…`, 0);
  const created: string[] = []; // fiches recréées, retirées en cas d'erreur (le dossier, lui, est retiré en entier)
  try {
    await ensureFolder(app, manifest.dossier);
    for (const f of plan.folders) await ensureFolder(app, f);
    const write = async (path: string) => {
      let data = await zip.file(path)!.async("uint8array");
      if (path === `${manifest.dossier}/_Dossier.md`) data = new TextEncoder().encode(setStatut(new TextDecoder().decode(data), manifest.statut_avant ?? STATUT_DOSSIER.OUVERT));
      await ensureFolder(app, parentOf(path));
      await app.vault.createBinary(path, toBuffer(data));
    };
    for (const p of plan.caseFiles) await write(p);
    for (const p of plan.missing) {
      await write(p);
      created.push(p);
    }
    await app.fileManager.trashFile(zipFile);
    notice.hide();
    const persons = plan.missing.length ? `, ${plan.missing.length} fiche(s) de personne recréée(s)` : "";
    new Notice(`« ${manifest.dossier} » restauré${persons}.`, 8000);
  } catch (e) {
    notice.hide();
    console.error("[alex] restauration", e);
    const folder = app.vault.getAbstractFileByPath(manifest.dossier);
    if (folder) await app.fileManager.trashFile(folder).catch(() => undefined);
    for (const p of created) {
      const f = app.vault.getAbstractFileByPath(p);
      if (f) await app.fileManager.trashFile(f).catch(() => undefined);
    }
    new Notice(`Restauration interrompue : ${e instanceof Error ? e.message : String(e)}. Ce qui avait été restauré est à la corbeille ; l'archive est intacte.`, 10000);
  }
}

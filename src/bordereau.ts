import { App, Modal, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type EActesPlugin from "./main";
import { listCases } from "./agenda";
import { LcmSettings } from "./settings";
import { linkPathOf } from "./checks";
import { appLocale } from "./locale";
import { procFolderFromLink, procedureLink } from "./procedure";
import { actesRoot, piecesRoot } from "./pieces";
import { ACTES_DIR, ACTE_NOTE, BORDEREAU_NOTE, PIECE_NOTE, PROCEDURES_DIR, pieceLink } from "./schema";

/**
 * Bordereau d'un acte : seulement le tableau numéroté du corps de la note d'acte (+ liste ORDONNÉE `pieces`, son
 * miroir), posé par « Communiquer des pièces… ».
 * Règle 3 : dans une procédure (et pour un même côté : nos actes / ceux de l'adversaire), une pièce déjà communiquée
 * garde son numéro ; une nouvelle pièce prend le suivant ; un numéro n'est jamais réutilisé. La procédure d'un acte est
 * sa propriété `procedure` ; les actes hors procédure du dossier ont leur propre suite.
 * Une pièce peut servir plusieurs actes / procédures : ses liens `actes` / `procedures` sont CALCULÉS (syncPieceActes).
 */

export interface ActeRef {
  caseFolder: string;
  /** Procédure de l'acte (propriété `procedure`), null si l'acte est hors procédure. */
  procFolder: string | null;
  acteName: string;
  /** Note d'acte _Acte.md du dossier d'acte. */
  acteNote: TFile;
  /** nous | adverse | juridiction | tiers (propriété `partie` de l'acte) */
  partie: string;
  /** Dossier de l'acte : Actes/<acte>/. */
  folder: string;
  /** Note « Bordereau des pièces.md » du dossier d'acte (null seulement si elle est absente). */
  bordereauNote: TFile | null;
}

/** Note qui porte le bordereau (liste `pieces` + tableau) : la note Bordereau des pièces.md du dossier d'acte. */
export const bordereauTarget = (ref: ActeRef): TFile => ref.bordereauNote ?? ref.acteNote;

/**
 * Dossier « Actes » qui contient ce chemin, l'affaire, et la procédure s'il s'agit du dossier Actes d'une procédure :
 * <dossier>/Actes ou <dossier>/Procédures/<procédure>/Actes, sinon null. (fonction pure, testée)
 */
export function actesFolderOf(path: string, s: LcmSettings): { caseFolder: string; root: string; procFolder: string | null } | null {
  const cases = normalizePath(s.casesFolder);
  if (!path.startsWith(cases + "/")) return null;
  const parts = path.slice(cases.length + 1).split("/");
  if (parts[1] === ACTES_DIR) return { caseFolder: parts[0], root: actesRoot(s, parts[0]), procFolder: null };
  if (parts[1] === PROCEDURES_DIR && parts[2] && parts[3] === ACTES_DIR) return { caseFolder: parts[0], root: actesRoot(s, parts[0], parts[2]), procFolder: parts[2] };
  return null;
}

/** Construit un ActeRef depuis la note d'acte _Acte.md (null si son type n'est pas « acte ») ; retrouve la note
  * bordereau du dossier. Partagé par acteOfPath et acteSources pour garantir la cohérence. */
function acteRefFromNote(app: App, note: TFile, folder: string, acteName: string, caseFolder: string, locatedProc: string | null = null): ActeRef | null {
  const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  if (fm.type !== "acte") return null;
  const bord = app.vault.getAbstractFileByPath(`${folder}/${BORDEREAU_NOTE}`);
  return {
    caseFolder,
    // procédure : la propriété `procedure` ; à défaut, celle où l'acte est rangé
    procFolder: procFolderFromLink(fm.procedure) ?? locatedProc,
    acteName, acteNote: note, partie: String(fm.partie ?? "nous").trim() || "nous",
    folder, bordereauNote: bord instanceof TFile ? bord : null,
  };
}

/** L'acte qui contient ce chemin : dossier Actes/<acte>/ (lui-même ou un sous-élément : _Acte.md, Bordereau des
  * pièces.md, Correspondances.md, fichier propre), ou null. */
export function acteOfPath(app: App, s: LcmSettings, path: string): ActeRef | null {
  const where = actesFolderOf(path, s);
  if (!where) return null;
  const rest = path.slice(where.root.length + 1).split("/");
  if (!rest[0]) return null;
  const folder = `${where.root}/${rest[0]}`;
  const acteNote = app.vault.getAbstractFileByPath(`${folder}/${ACTE_NOTE}`);
  return acteNote instanceof TFile ? acteRefFromNote(app, acteNote, folder, rest[0], where.caseFolder, where.procFolder) : null;
}

/** Tous les actes d'une affaire : dossiers Actes/<acte>/ (contenant _Acte.md) du dossier et de chaque procédure. */
export function acteSources(app: App, s: LcmSettings, caseFolder: string): ActeRef[] {
  const out: ActeRef[] = [];
  const scan = (rootPath: string, locatedProc: string | null) => {
    const root = app.vault.getAbstractFileByPath(rootPath);
    if (!(root instanceof TFolder)) return;
    for (const c of root.children) {
      if (!(c instanceof TFolder)) continue;
      const note = app.vault.getAbstractFileByPath(`${c.path}/${ACTE_NOTE}`);
      if (!(note instanceof TFile)) continue;
      const ref = acteRefFromNote(app, note, c.path, c.name, caseFolder, locatedProc);
      if (ref) out.push(ref);
    }
  };
  scan(actesRoot(s, caseFolder), null);
  const procs = app.vault.getAbstractFileByPath(normalizePath(`${s.casesFolder}/${caseFolder}/${PROCEDURES_DIR}`));
  if (procs instanceof TFolder) for (const p of procs.children) if (p instanceof TFolder) scan(actesRoot(s, caseFolder, p.name), p.name);
  return out;
}

/** Lignes d'un tableau de bordereau : « | 01 | [[cible\|alias]] | … | » → numéro + cible du lien. (fonction pure, testée) */
export function parseBordereauRows(md: string): { num: number; target: string }[] {
  const out: { num: number; target: string }[] = [];
  for (const line of md.split(/\r?\n/)) {
    const m = /^\|\s*(\d{1,4})\s*\|\s*\[\[([^\]|\\]+)/.exec(line.trim());
    if (m) out.push({ num: parseInt(m[1], 10), target: m[2].trim() });
  }
  return out;
}

/**
 * Numéros proposés : pièce déjà numérotée → son numéro (verrouillé) ; sinon le suivant après le plus grand utilisé.
 * (fonction pure, testée)
 */
export function proposeNumbers(existing: Map<string, number>, selected: string[]): Map<string, { num: number; locked: boolean }> {
  const out = new Map<string, { num: number; locked: boolean }>();
  let next = Math.max(0, ...existing.values()) + 1;
  for (const p of selected) {
    const known = existing.get(p);
    if (known !== undefined) out.set(p, { num: known, locked: true });
    else out.set(p, { num: next++, locked: false });
  }
  return out;
}

/**
 * Numéros déjà attribués aux actes de la même procédure (même propriété `procedure` ; hors procédure : les autres actes
 * hors procédure du dossier) et du même côté : chemin de la note de pièce → numéro. Source : le tableau de la note
 * Bordereau des pièces.md du dossier d'acte.
 */
export async function existingNumbers(app: App, s: LcmSettings, acte: ActeRef): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const sameSide = (p: string) => (acte.partie === "adverse" ? p === "adverse" : p !== "adverse");
  for (const src of acteSources(app, s, acte.caseFolder)) {
    if (src.procFolder !== acte.procFolder || !sameSide(src.partie)) continue;
    const target = bordereauTarget(src);
    const rows = parseBordereauRows(await app.vault.cachedRead(target));
    for (const row of rows) {
      const t = app.metadataCache.getFirstLinkpathDest(row.target, target.path);
      if (t && !map.has(t.path)) map.set(t.path, row.num);
    }
  }
  return map;
}

/**
 * Numéros de bordereau de chaque pièce, tous actes du dossier confondus (chemin de la note de pièce → numéros distincts,
 * croissants) : une pièce peut avoir un numéro différent dans chaque procédure / côté. Source : les tableaux des notes
 * Bordereau des pièces.md (comme existingNumbers). Affichage dans l'explorateur : ui/piece-labels.ts.
 */
export async function caseNumbers(app: App, s: LcmSettings, caseFolder: string): Promise<Map<string, number[]>> {
  const sets = new Map<string, Set<number>>();
  for (const src of acteSources(app, s, caseFolder)) {
    const target = bordereauTarget(src);
    for (const row of parseBordereauRows(await app.vault.cachedRead(target))) {
      const t = app.metadataCache.getFirstLinkpathDest(row.target, target.path);
      if (!t) continue;
      const set = sets.get(t.path) ?? new Set<number>();
      set.add(row.num);
      sets.set(t.path, set);
    }
  }
  return new Map([...sets].map(([k, v]) => [k, [...v].sort((a, b) => a - b)]));
}

interface PieceInfo {
  note: TFile;
  folder: string; // nom du dossier de la pièce
  /** Propriété `nom` de la pièce ; à défaut, le nom de son dossier (pièces créées avant cette propriété). */
  nom: string;
  description: string;
  partie: string;
}

/** Pièces du dossier (notes _Piece.md). */
export function casePieces(app: App, s: LcmSettings, caseFolder: string): PieceInfo[] {
  const root = app.vault.getAbstractFileByPath(piecesRoot(s, caseFolder));
  if (!(root instanceof TFolder)) return [];
  const out: PieceInfo[] = [];
  for (const dir of root.children) {
    if (!(dir instanceof TFolder)) continue;
    const note = app.vault.getAbstractFileByPath(`${dir.path}/${PIECE_NOTE}`);
    if (!(note instanceof TFile)) continue;
    const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
    out.push({ note, folder: dir.name, nom: String(fm.nom ?? "").trim() || dir.name, description: String(fm.description ?? dir.name), partie: String(fm.partie ?? "nous") });
  }
  return out.sort((a, b) => a.folder.localeCompare(b.folder, appLocale()));
}

/**
 * Tableau numéroté du bordereau : deux colonnes, le numéro et le nom de la pièce (propriété `nom`, à défaut le nom de
 * son dossier), en lien vers sa note. Vide si aucune pièce. (fonction pure, testée)
 */
export function actePiecesTable(caseFolder: string, rows: { num: number; piece: Pick<PieceInfo, "folder" | "nom"> }[]): string {
  if (!rows.length) return "";
  const width = rows.some((r) => r.num > 99) ? 3 : 2;
  const body = rows.map((r) => `| ${String(r.num).padStart(width, "0")} | ${pieceLink(caseFolder, r.piece.folder, r.piece.nom).replace("|", "\\|")} |`).join("\n");
  return `| N° | Pièce |\n|----|-------|\n${body}`;
}

/**
 * Remplace la section « ## Pièces » d'une note d'acte par le tableau numéroté du bordereau (pas de base : le tableau
 * suffit) ; retire une éventuelle ancienne base, garde les annotations manuelles. L'ajoute à la fin si absente.
 * (fonction pure, testée)
 */
export function withActePieces(md: string, caseFolder: string, rows: { num: number; piece: Pick<PieceInfo, "folder" | "nom"> }[]): string {
  const table = actePiecesTable(caseFolder, rows);
  const generated = `## Pièces\n${table}\n`;
  const lines = md.split("\n");
  const start = lines.findIndex((l) => l.trim() === "## Pièces");
  if (start < 0) return `${md.replace(/\s*$/, "")}\n\n${generated}`;
  let end = lines.findIndex((l, i) => i > start && /^#{1,2} /.test(l));
  if (end < 0) end = lines.length;
  const old = lines.slice(start + 1, end);
  const a = old.findIndex((l) => l.trim() === "```base");
  const b = a >= 0 ? old.findIndex((l, i) => i > a && l.trim() === "```") : -1;
  const noBlock = a >= 0 && b >= 0 ? [...old.slice(0, a), ...old.slice(b + 1)] : old;
  const keptText = noBlock.filter((l) => l.trim() && !l.trim().startsWith("|")).join("\n").trim();
  const replacement = (generated + (keptText ? `\n${keptText}\n` : "")).replace(/\n$/, "").split("\n");
  const after = lines.slice(end);
  const out = [...lines.slice(0, start), ...replacement, ...(after.length ? ["", ...after] : [])].join("\n");
  return out.endsWith("\n") ? out : out + "\n";
}

/** Agrège les liens acte / procédure de chaque pièce (chemin de note) à partir des bordereaux. (fonction pure) */
export function aggregatePieceLinks(entries: { acte: string; procedure: string | null; pieces: string[] }[]): Map<string, { actes: string[]; procedures: string[] }> {
  const m = new Map<string, { a: Set<string>; p: Set<string> }>();
  for (const e of entries) for (const piece of e.pieces) {
    const cur = m.get(piece) ?? { a: new Set<string>(), p: new Set<string>() };
    cur.a.add(e.acte);
    if (e.procedure) cur.p.add(e.procedure);
    m.set(piece, cur);
  }
  const out = new Map<string, { actes: string[]; procedures: string[] }>();
  for (const [k, v] of m) out.set(k, { actes: [...v.a].sort(), procedures: [...v.p].sort() });
  return out;
}

/**
 * Propriétés CALCULÉES `actes` / `procedures` de chaque pièce : les actes dont le bordereau (liste `pieces` de la note
 * d'acte) la référencent, et les procédures de ces actes. Réécrites si changement.
 */
export async function syncPieceActes(plugin: EActesPlugin): Promise<void> {
  const { app, settings: s } = plugin;
  const entries: { acte: string; procedure: string | null; pieces: string[] }[] = [];
  for (const c of listCases(app, s)) {
    for (const src of acteSources(app, s, c.folder)) {
      const procLink = src.procFolder ? procedureLink(c.folder, src.procFolder).replace(/^"|"$/g, "") : null;
      const target = bordereauTarget(src);
      const fmPieces = app.metadataCache.getFileCache(target)?.frontmatter?.pieces;
      const raw = Array.isArray(fmPieces) ? fmPieces.map(String) : [];
      const pieces: string[] = [];
      for (const pl of raw) {
        const t = app.metadataCache.getFirstLinkpathDest(linkPathOf(pl) ?? pl, target.path);
        if (t) pieces.push(t.path);
      }
      entries.push({ acte: `[[${src.acteNote.path}|${src.acteName}]]`, procedure: procLink, pieces });
    }
  }
  const map = aggregatePieceLinks(entries);
  for (const c of listCases(app, s)) {
    const root = app.vault.getAbstractFileByPath(piecesRoot(s, c.folder));
    if (!(root instanceof TFolder)) continue;
    for (const dir of root.children) {
      if (!(dir instanceof TFolder)) continue;
      const note = app.vault.getAbstractFileByPath(`${dir.path}/${PIECE_NOTE}`);
      if (!(note instanceof TFile)) continue;
      const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
      const want = map.get(note.path) ?? { actes: [], procedures: [] };
      if (JSON.stringify(fm.actes ?? []) === JSON.stringify(want.actes) && JSON.stringify(fm.procedures ?? []) === JSON.stringify(want.procedures)) continue;
      await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => {
        f.actes = want.actes;
        f.procedures = want.procedures;
      });
    }
  }
}

export class NewBordereauModal extends Modal {
  private existing = new Map<string, number>();
  private pieces: PieceInfo[] = [];
  private chosen = new Map<string, { checked: boolean; num: number; locked: boolean }>();
  /** Noms modifiés dans la fenêtre (chemin de la note de pièce → nom), écrits dans la propriété `nom` à l'enregistrement. */
  private names = new Map<string, string>();
  private showAll = false;
  private errorsEl!: HTMLElement;

  constructor(private plugin: EActesPlugin, private acte: ActeRef) {
    super(plugin.app);
  }

  async onOpen(): Promise<void> {
    this.existing = await existingNumbers(this.app, this.plugin.settings, this.acte);
    this.pieces = casePieces(this.app, this.plugin.settings, this.acte.caseFolder);
    // Pré-cocher les pièces déjà au bordereau de cet acte (liste `pieces`) — le bordereau est cumulatif.
    // Verrouillées si déjà numérotées (règle 3) ; sinon un numéro sera proposé.
    const target = bordereauTarget(this.acte);
    const fm = this.app.metadataCache.getFileCache(target)?.frontmatter ?? {};
    const own = Array.isArray(fm.pieces) ? fm.pieces.map(String) : [];
    for (const pl of own) {
      const t = this.app.metadataCache.getFirstLinkpathDest(linkPathOf(pl) ?? pl, target.path);
      if (!t) continue;
      const num = this.existing.get(t.path);
      this.chosen.set(t.path, { checked: true, num: num ?? 0, locked: num !== undefined });
    }
    this.renumber();
    this.render();
  }

  private visible(): PieceInfo[] {
    const side = this.acte.partie === "adverse" ? "adverse" : "nous";
    return this.showAll ? this.pieces : this.pieces.filter((p) => p.partie === side);
  }

  /** Renumérote les pièces cochées non verrouillées, dans l'ordre d'affichage. */
  private renumber(): void {
    const selected = this.visible().filter((p) => this.chosen.get(p.note.path)?.checked).map((p) => p.note.path);
    const prop = proposeNumbers(this.existing, selected);
    for (const [path, v] of prop) {
      const c = this.chosen.get(path);
      if (c && !c.locked) c.num = v.num;
      if (c && v.locked) Object.assign(c, v);
    }
  }

  private render(): void {
    const el = this.contentEl;
    el.empty();
    this.titleEl.setText(`Communiquer des pièces — ${this.acte.acteName}`);
    const side = this.acte.partie === "adverse" ? "de l'adversaire" : "de nos actes";
    el.createDiv({
      cls: "lcm-muted",
      text: `Numérotation ${side} ${this.acte.procFolder ? `dans la procédure « ${this.acte.procFolder} »` : "hors procédure (dans le dossier)"} : ${this.existing.size} pièce(s) déjà numérotée(s), jusqu'au n° ${Math.max(0, ...this.existing.values()) || "—"}. Une pièce déjà communiquée garde son numéro.`,
    });
    new Setting(el).setName("Afficher aussi les pièces de l'autre partie").addToggle((t) =>
      t.setValue(this.showAll).onChange((v) => {
        this.showAll = v;
        this.render();
      })
    );
    const list = el.createDiv({ cls: "lcm-plan" });
    const visible = this.visible();
    if (!visible.length) list.createDiv({ cls: "lcm-muted", text: "Aucune pièce dans Pièces/ du dossier (clic droit sur un fichier à classer, ou dossier Pièces/)." });
    for (const p of visible) {
      const known = this.existing.get(p.note.path);
      const state = this.chosen.get(p.note.path) ?? { checked: false, num: known ?? 0, locked: known !== undefined };
      this.chosen.set(p.note.path, state);
      // nom de la pièce (propriété `nom`, à défaut le nom du dossier) ; le dossier en sous-titre s'il diffère
      const sub = [p.nom !== p.folder ? p.folder : "", known !== undefined ? `Déjà communiquée dans la procédure : n° ${known} (verrouillé, règle 3).` : p.nom !== p.description ? p.description : ""];
      const s = new Setting(list).setName(p.nom).setDesc(sub.filter(Boolean).join(" — "));
      s.addToggle((t) =>
        t.setValue(state.checked).onChange((v) => {
          state.checked = v;
          this.renumber();
          this.render();
        })
      );
      if (state.checked)
        s.addText((t) => {
          t.inputEl.addClass("lcm-input-medium");
          t.setPlaceholder(p.folder)
            .setValue(this.names.get(p.note.path) ?? p.nom)
            .onChange((v) => this.names.set(p.note.path, v));
          t.inputEl.title = "Nom de la pièce (lien du bordereau) ; enregistré dans la propriété « nom » de la pièce";
        });
      if (state.checked)
        s.addText((t) => {
          t.inputEl.type = "number";
          t.inputEl.addClass("lcm-input-narrow");
          t.setValue(String(state.num)).setDisabled(state.locked).onChange((v) => (state.num = parseInt(v, 10)));
        });
    }
    this.errorsEl = el.createDiv({ cls: "lcm-calc" });
    new Setting(el).addButton((b) => b.setButtonText("Enregistrer le bordereau").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const rows = this.pieces
      .filter((p) => this.chosen.get(p.note.path)?.checked)
      .map((p) => ({ num: (this.chosen.get(p.note.path) as { num: number }).num, piece: { ...p, nom: (this.names.get(p.note.path) ?? p.nom).trim() || p.folder } }))
      .sort((a, b) => a.num - b.num);
    const errors: string[] = [];
    if (!rows.length) errors.push("Coche au moins une pièce.");
    const seen = new Set<number>();
    const usedBy = new Map([...this.existing].map(([path, n]) => [n, path]));
    for (const r of rows) {
      if (!isFinite(r.num) || r.num < 1) errors.push(`${r.piece.folder} : numéro invalide.`);
      else if (seen.has(r.num)) errors.push(`Numéro ${r.num} utilisé deux fois.`);
      else if (usedBy.has(r.num) && usedBy.get(r.num) !== r.piece.note.path) errors.push(`Le n° ${r.num} est déjà attribué à une autre pièce dans la procédure (règle 3).`);
      seen.add(r.num);
    }
    this.errorsEl.empty();
    if (errors.length) {
      for (const e of errors) this.errorsEl.createDiv({ text: `⚠ ${e}` });
      return;
    }
    const fm = this.app.metadataCache.getFileCache(this.acte.acteNote)?.frontmatter ?? {};
    const date = String(fm.date_communication ?? "").trim() || String(fm.date ?? "").trim();
    try {
      // le bordereau (liste `pieces` + tableau) est écrit dans la note Bordereau des pièces.md du dossier d'acte
      const note = bordereauTarget(this.acte);
      // noms modifiés : propriété `nom` de la pièce
      for (const r of rows)
        if (this.names.has(r.piece.note.path) && r.piece.nom !== String(this.app.metadataCache.getFileCache(r.piece.note)?.frontmatter?.nom ?? "").trim())
          await this.app.fileManager.processFrontMatter(r.piece.note, (f: Record<string, unknown>) => void (f.nom = r.piece.nom));
      const links = rows.map((r) => pieceLink(this.acte.caseFolder, r.piece.folder, r.piece.nom));
      await this.app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => {
        f.pieces = links;
        if (date) f.date_communication = date;
      });
      await this.app.vault.process(note, (text) => withActePieces(text, this.acte.caseFolder, rows));
      this.close();
      await this.app.workspace.getLeaf(false).openFile(note);
      this.plugin.scheduleSync();
    } catch (e) {
      this.errorsEl.createDiv({ text: `⚠ ${(e as Error).message}` });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

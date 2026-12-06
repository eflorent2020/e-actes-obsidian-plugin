import { App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseLink, listCases } from "./agenda";
import { LcmSettings } from "./settings";
import { linkPathOf } from "./checks";
import { procFolderFromLink, procOfPath, procRoot, procedureLink } from "./procedure";
import { actesRoot, piecesRoot } from "./pieces";
import { ACTES_DIR, PIECE_NOTE, bordereauName, pieceLink, renderFrontmatter } from "./schema";

/**
 * Bordereau d'un acte : la liste ORDONNÉE `pieces` + le tableau numéroté du corps de la note d'acte (nouveau format,
 * note plate Actes/<acte>.md). Ancien format : note « Bordereau - <acte>.md » dans le sous-dossier de l'acte — encore lu.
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
  acteNote: TFile;
  /** nous | adverse | juridiction | tiers (propriété `partie` de l'acte) */
  partie: string;
  /** Dossier de l'acte (ancien format Actes/<acte>/), ou null si l'acte est une note plate. */
  legacyFolder: string | null;
}

/**
 * Dossier « Actes » qui contient ce chemin et l'affaire : <dossier>/Actes (ou l'ancien Procédures/<proc>/Actes), ou null.
 * (fonction pure, testée)
 */
export function actesFolderOf(path: string, s: LcmSettings): { caseFolder: string; root: string; legacyProc: string | null } | null {
  const cases = normalizePath(s.casesFolder);
  if (!path.startsWith(cases + "/")) return null;
  const parts = path.slice(cases.length + 1).split("/");
  if (parts[1] === ACTES_DIR) return { caseFolder: parts[0], root: actesRoot(s, parts[0]), legacyProc: null };
  const inProc = procOfPath(path, s);
  if (inProc && parts[3] === ACTES_DIR) return { caseFolder: inProc.caseFolder, root: `${procRoot(s, inProc.caseFolder, inProc.procFolder)}/${ACTES_DIR}`, legacyProc: inProc.procFolder };
  return null;
}

/** L'acte qui contient ce chemin : note plate Actes/<acte>.md, ou ancien sous-dossier Actes/<acte>/… , ou null. */
export function acteOfPath(app: App, s: LcmSettings, path: string): ActeRef | null {
  const where = actesFolderOf(path, s);
  if (!where) return null;
  const rest = path.slice(where.root.length + 1).split("/");
  if (!rest[0]) return null;
  const flat = rest.length === 1 && rest[0].endsWith(".md");
  const acteName = rest[0].replace(/\.md$/, "");
  const legacyFolder = flat ? null : `${where.root}/${acteName}`;
  const note = app.vault.getAbstractFileByPath(flat ? `${where.root}/${rest[0]}` : `${legacyFolder}/${acteName}.md`);
  if (!(note instanceof TFile)) return null;
  const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  if (fm.type !== "acte") return null;
  const procFolder = procFolderFromLink(fm.procedure) ?? where.legacyProc;
  return { caseFolder: where.caseFolder, procFolder, acteName, acteNote: note, partie: String(fm.partie ?? "nous").trim() || "nous", legacyFolder };
}

/** Tous les actes d'une affaire : notes plates Actes/<acte>.md + anciens sous-dossiers (Actes/<acte>/, Procédures/<proc>/Actes/<acte>/). */
export function acteSources(app: App, s: LcmSettings, caseFolder: string): ActeRef[] {
  const out: ActeRef[] = [];
  const push = (note: TFile, legacyFolder: string | null, fallbackProc: string | null) => {
    const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
    if (fm.type !== "acte") return;
    out.push({ caseFolder, procFolder: procFolderFromLink(fm.procedure) ?? fallbackProc, acteName: note.basename, acteNote: note, partie: String(fm.partie ?? "nous").trim() || "nous", legacyFolder });
  };
  const scanDir = (dir: TFolder, fallbackProc: string | null) => {
    for (const c of dir.children) {
      if (c instanceof TFile && c.extension === "md") push(c, null, fallbackProc);
      else if (c instanceof TFolder) {
        const note = app.vault.getAbstractFileByPath(`${c.path}/${c.name}.md`);
        if (note instanceof TFile) push(note, c.path, fallbackProc);
      }
    }
  };
  const root = app.vault.getAbstractFileByPath(actesRoot(s, caseFolder));
  if (root instanceof TFolder) scanDir(root, null);
  const procs = app.vault.getAbstractFileByPath(normalizePath(`${s.casesFolder}/${caseFolder}/Procédures`));
  if (procs instanceof TFolder) for (const p of procs.children) if (p instanceof TFolder) {
    const af = app.vault.getAbstractFileByPath(`${p.path}/${ACTES_DIR}`);
    if (af instanceof TFolder) scanDir(af, p.name);
  }
  return out;
}

/** Lignes de bordereau d'un ancien dossier d'acte (notes « Bordereau - … »). */
async function legacyBordereauRows(app: App, folder: string): Promise<{ num: number; target: string }[]> {
  const dir = app.vault.getAbstractFileByPath(folder);
  if (!(dir instanceof TFolder)) return [];
  const out: { num: number; target: string }[] = [];
  for (const f of dir.children) {
    if (!(f instanceof TFile) || !f.basename.startsWith("Bordereau - ")) continue;
    out.push(...parseBordereauRows(await app.vault.cachedRead(f)));
  }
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
 * hors procédure du dossier) et du même côté : chemin de la note de pièce → numéro. Nouveau format : tableau du corps de
 * la note d'acte ; ancien format : notes bordereau du sous-dossier.
 */
export async function existingNumbers(app: App, s: LcmSettings, acte: ActeRef): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const sameSide = (p: string) => (acte.partie === "adverse" ? p === "adverse" : p !== "adverse");
  for (const src of acteSources(app, s, acte.caseFolder)) {
    if (src.procFolder !== acte.procFolder || !sameSide(src.partie)) continue;
    const rows = src.legacyFolder ? await legacyBordereauRows(app, src.legacyFolder) : parseBordereauRows(await app.vault.cachedRead(src.acteNote));
    for (const row of rows) {
      const t = app.metadataCache.getFirstLinkpathDest(row.target, src.acteNote.path);
      if (t && !map.has(t.path)) map.set(t.path, row.num);
    }
  }
  return map;
}

interface PieceInfo {
  note: TFile;
  folder: string; // nom du dossier de la pièce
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
    out.push({ note, folder: dir.name, description: String(fm.description ?? dir.name), partie: String(fm.partie ?? "nous") });
  }
  return out.sort((a, b) => a.folder.localeCompare(b.folder, "fr"));
}

/** Contenu de la note bordereau. */
export function bordereauContent(acte: ActeRef, date: string, rows: { num: number; piece: PieceInfo }[], proposed: boolean): string {
  const width = rows.some((r) => r.num > 99) ? 3 : 2;
  const fm = renderFrontmatter(
    "bordereau",
    {
      dossier: caseLink(acte.caseFolder).replace(/^"|"$/g, ""),
      procedure: procedureLink(acte.caseFolder, acte.procFolder).replace(/^"|"$/g, ""), // vide si hors procédure
      acte: `[[${acte.acteName}]]`,
      date_communication: date,
      pieces: rows.map((r) => pieceLink(acte.caseFolder, r.piece.folder)),
    },
    proposed
  );
  const table = rows
    .map((r) => `| ${String(r.num).padStart(width, "0")} | ${pieceLink(acte.caseFolder, r.piece.folder).replace("|", "\\|")} | ${r.piece.description.replace(/\|/g, "-")} |`)
    .join("\n");
  return `${fm}\n\n# ${bordereauName(acte.acteName)}\n\n> Pièces communiquées avec [[${acte.acteName}]]. **Le numéro appartient au bordereau** : dans la procédure (ou, hors procédure, dans le dossier), une pièce garde son numéro d'un bordereau à l'autre et une nouvelle pièce prend le suivant.\n\n| N° | Pièce | Description |\n|----|-------|-------------|\n${table}\n`;
}

/** Tableau numéroté du bordereau (corps de la note d'acte). Vide si aucune pièce. (fonction pure, testée) */
export function actePiecesTable(caseFolder: string, rows: { num: number; piece: PieceInfo }[]): string {
  if (!rows.length) return "";
  const width = rows.some((r) => r.num > 99) ? 3 : 2;
  const body = rows
    .map((r) => `| ${String(r.num).padStart(width, "0")} | ${pieceLink(caseFolder, r.piece.folder).replace("|", "\\|")} | ${r.piece.description.replace(/\|/g, "-")} |`)
    .join("\n");
  return `| N° | Pièce | Description |\n|----|-------|-------------|\n${body}`;
}

/**
 * Remplace la section « ## Pièces » d'une note d'acte par le tableau numéroté du bordereau (pas de base : le tableau
 * suffit) ; retire une éventuelle ancienne base, garde les annotations manuelles. L'ajoute à la fin si absente.
 * (fonction pure, testée)
 */
export function withActePieces(md: string, caseFolder: string, rows: { num: number; piece: PieceInfo }[]): string {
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

/** Liens `pieces` des notes bordereau d'un ancien dossier d'acte. */
async function legacyPieces(app: App, folder: string): Promise<string[]> {
  const dir = app.vault.getAbstractFileByPath(folder);
  if (!(dir instanceof TFolder)) return [];
  const out: string[] = [];
  for (const f of dir.children) {
    if (!(f instanceof TFile) || !f.basename.startsWith("Bordereau - ")) continue;
    const p = app.metadataCache.getFileCache(f)?.frontmatter?.pieces;
    if (Array.isArray(p)) out.push(...p.map(String));
  }
  return out;
}

/**
 * Propriétés CALCULÉES `actes` / `procedures` de chaque pièce : les actes dont le bordereau (liste `pieces` de la note
 * d'acte, ou notes bordereau de l'ancien format) la référencent, et les procédures de ces actes. Réécrites si changement.
 */
export async function syncPieceActes(plugin: FallkastenPlugin): Promise<void> {
  const { app, settings: s } = plugin;
  const entries: { acte: string; procedure: string | null; pieces: string[] }[] = [];
  for (const c of listCases(app, s)) {
    for (const src of acteSources(app, s, c.folder)) {
      const procLink = src.procFolder ? procedureLink(c.folder, src.procFolder).replace(/^"|"$/g, "") : null;
      const raw = src.legacyFolder ? await legacyPieces(app, src.legacyFolder) : ((p) => (Array.isArray(p) ? p.map(String) : []))(app.metadataCache.getFileCache(src.acteNote)?.frontmatter?.pieces);
      const pieces: string[] = [];
      for (const pl of raw) {
        const t = app.metadataCache.getFirstLinkpathDest(linkPathOf(pl) ?? pl, src.acteNote.path);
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
  private showAll = false;
  private errorsEl!: HTMLElement;

  constructor(private plugin: FallkastenPlugin, private acte: ActeRef) {
    super(plugin.app);
  }

  async onOpen(): Promise<void> {
    if (this.acte.legacyFolder) {
      // ancien format : un bordereau par acte (note séparée) ; s'il existe, on l'ouvre
      const already = this.app.vault.getAbstractFileByPath(`${this.acte.legacyFolder}/${bordereauName(this.acte.acteName)}.md`);
      if (already instanceof TFile) {
        this.close();
        new Notice("Cet acte a déjà un bordereau : il est ouvert.");
        await this.app.workspace.getLeaf(false).openFile(already);
        return;
      }
    }
    this.existing = await existingNumbers(this.app, this.plugin.settings, this.acte);
    this.pieces = casePieces(this.app, this.plugin.settings, this.acte.caseFolder);
    if (!this.acte.legacyFolder) {
      // note plate : pré-cocher les pièces déjà au bordereau de cet acte (liste `pieces`) — le bordereau est cumulatif.
      // Verrouillées si déjà numérotées dans le tableau ; sinon (ex. fichier de l'acte récemment classé en pièce) un numéro sera proposé.
      const nums = new Map<string, number>();
      for (const row of parseBordereauRows(await this.app.vault.cachedRead(this.acte.acteNote))) {
        const t = this.app.metadataCache.getFirstLinkpathDest(row.target, this.acte.acteNote.path);
        if (t) nums.set(t.path, row.num);
      }
      const fm = this.app.metadataCache.getFileCache(this.acte.acteNote)?.frontmatter ?? {};
      for (const pl of Array.isArray(fm.pieces) ? fm.pieces : []) {
        const t = this.app.metadataCache.getFirstLinkpathDest(linkPathOf(pl) ?? String(pl), this.acte.acteNote.path);
        if (!t) continue;
        const num = nums.get(t.path);
        this.chosen.set(t.path, { checked: true, num: num ?? 0, locked: num !== undefined });
      }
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
      const s = new Setting(list).setName(p.folder).setDesc(known !== undefined ? `Déjà communiquée dans la procédure : n° ${known} (verrouillé, règle 3).` : p.description);
      s.addToggle((t) =>
        t.setValue(state.checked).onChange((v) => {
          state.checked = v;
          this.renumber();
          this.render();
        })
      );
      if (state.checked)
        s.addText((t) => {
          t.inputEl.type = "number";
          t.inputEl.style.width = "5em";
          t.setValue(String(state.num)).setDisabled(state.locked).onChange((v) => (state.num = parseInt(v, 10)));
        });
    }
    this.errorsEl = el.createDiv({ cls: "lcm-calc" });
    new Setting(el).addButton((b) => b.setButtonText(this.acte.legacyFolder ? "Créer le bordereau" : "Enregistrer le bordereau").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const rows = this.pieces
      .filter((p) => this.chosen.get(p.note.path)?.checked)
      .map((p) => ({ num: (this.chosen.get(p.note.path) as { num: number }).num, piece: p }))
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
      if (this.acte.legacyFolder) {
        // ancien format : note bordereau séparée dans le dossier de l'acte
        const path = normalizePath(`${this.acte.legacyFolder}/${bordereauName(this.acte.acteName)}.md`);
        const note = await this.app.vault.create(path, bordereauContent(this.acte, date, rows, this.plugin.settings.proprietesProposees));
        this.close();
        await this.app.workspace.getLeaf(false).openFile(note);
      } else {
        // note plate : le bordereau est la liste `pieces` + le tableau du corps de la note d'acte
        const note = this.acte.acteNote;
        const links = rows.map((r) => pieceLink(this.acte.caseFolder, r.piece.folder));
        await this.app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => {
          f.pieces = links;
          if (date) f.date_communication = date;
        });
        await this.app.vault.process(note, (text) => withActePieces(text, this.acte.caseFolder, rows));
        this.close();
        await this.app.workspace.getLeaf(false).openFile(note);
      }
      this.plugin.scheduleSync();
    } catch (e) {
      this.errorsEl.createDiv({ text: `⚠ ${(e as Error).message}` });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

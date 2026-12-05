import { App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseLink } from "./agenda";
import { LcmSettings } from "./settings";
import { procFolderFromLink, procOfPath, procRoot, procedureLink } from "./procedure";
import { actesRoot, piecesRoot } from "./pieces";
import { ACTES_DIR, PIECE_NOTE, bordereauName, pieceLink, renderFrontmatter } from "./schema";

/**
 * Bordereau d'un acte : note « Bordereau - <acte>.md » dans le dossier de l'acte. Il numérote les pièces communiquées.
 * Règle 3 : dans une procédure (et pour un même côté : nos actes / ceux de l'adversaire), une pièce déjà communiquée
 * garde son numéro ; une nouvelle pièce prend le suivant ; un numéro n'est jamais réutilisé. La procédure d'un acte est
 * sa propriété `procedure` ; les actes hors procédure du dossier ont leur propre suite.
 */

export interface ActeRef {
  caseFolder: string;
  /** Procédure de l'acte (propriété `procedure`), null si l'acte est hors procédure. */
  procFolder: string | null;
  acteName: string;
  acteNote: TFile;
  /** nous | adverse | juridiction | tiers (propriété `partie` de l'acte) */
  partie: string;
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

/** L'acte qui contient ce chemin : <dossier>/Actes/<acte>/… (note de l'acte requise), ou null. */
export function acteOfPath(app: App, s: LcmSettings, path: string): ActeRef | null {
  const where = actesFolderOf(path, s);
  if (!where) return null;
  const rest = path.slice(where.root.length + 1).split("/");
  if (!rest[0]) return null;
  const acteName = rest[0].replace(/\.md$/, "");
  const note = app.vault.getAbstractFileByPath(`${where.root}/${acteName}/${acteName}.md`);
  if (!(note instanceof TFile)) return null;
  const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
  const procFolder = procFolderFromLink(fm.procedure) ?? where.legacyProc;
  return { caseFolder: where.caseFolder, procFolder, acteName, acteNote: note, partie: String(fm.partie ?? "nous").trim() || "nous" };
}

/** Sous-dossiers d'actes d'une affaire : <dossier>/Actes/* et, ancien emplacement, Procédures/<proc>/Actes/*. */
function acteFolders(app: App, s: LcmSettings, caseFolder: string): TFolder[] {
  const roots = [actesRoot(s, caseFolder)];
  const procs = app.vault.getAbstractFileByPath(normalizePath(`${s.casesFolder}/${caseFolder}/Procédures`));
  if (procs instanceof TFolder) for (const p of procs.children) if (p instanceof TFolder) roots.push(`${p.path}/${ACTES_DIR}`);
  const out: TFolder[] = [];
  for (const r of roots) {
    const f = app.vault.getAbstractFileByPath(r);
    if (f instanceof TFolder) for (const c of f.children) if (c instanceof TFolder) out.push(c);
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
 * hors procédure du dossier) et du même côté : chemin de la note de pièce → numéro.
 */
export async function existingNumbers(app: App, s: LcmSettings, acte: ActeRef): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const sameSide = (p: string) => (acte.partie === "adverse" ? p === "adverse" : p !== "adverse");
  for (const dir of acteFolders(app, s, acte.caseFolder)) {
    const note = app.vault.getAbstractFileByPath(`${dir.path}/${dir.name}.md`);
    if (!(note instanceof TFile)) continue;
    const fm = app.metadataCache.getFileCache(note)?.frontmatter ?? {};
    const legacy = actesFolderOf(dir.path + "/x", s)?.legacyProc ?? null;
    if ((procFolderFromLink(fm.procedure) ?? legacy) !== acte.procFolder) continue;
    if (!sameSide(String(fm.partie ?? "nous"))) continue;
    for (const f of dir.children) {
      if (!(f instanceof TFile) || !f.basename.startsWith("Bordereau - ")) continue;
      for (const row of parseBordereauRows(await app.vault.cachedRead(f))) {
        const t = app.metadataCache.getFirstLinkpathDest(row.target, f.path);
        if (t && !map.has(t.path)) map.set(t.path, row.num);
      }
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
    const target = `${this.acte.acteNote.parent?.path}/${bordereauName(this.acte.acteName)}.md`;
    const already = this.app.vault.getAbstractFileByPath(target);
    if (already instanceof TFile) {
      this.close();
      new Notice("Cet acte a déjà un bordereau : il est ouvert.");
      await this.app.workspace.getLeaf(false).openFile(already);
      return;
    }
    this.existing = await existingNumbers(this.app, this.plugin.settings, this.acte);
    this.pieces = casePieces(this.app, this.plugin.settings, this.acte.caseFolder);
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
    this.titleEl.setText(`Bordereau - ${this.acte.acteName}`);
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
    new Setting(el).addButton((b) => b.setButtonText("Créer le bordereau").setCta().onClick(() => void this.submit()));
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
    const path = normalizePath(`${this.acte.acteNote.parent?.path}/${bordereauName(this.acte.acteName)}.md`);
    try {
      const note = await this.app.vault.create(path, bordereauContent(this.acte, date, rows, this.plugin.settings.proprietesProposees));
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

import { App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type EActesPlugin from "../main";
import { createUniqueFile, sanitizeFileName } from "../agenda";
import { todayISO } from "../dates";
import { renderFrontmatter } from "../schema";
import { anonRootOf } from "../anonymisation";
import { TARGET_LABELS, VerifyTarget, referenceDate, verifyTarget } from "./target";
import { caseOfPath } from "../agenda";
import type { Tool } from "../mcp/protocol";
import { tool } from "../mcp/tools";
import { Reference, extractReferences } from "./parse";
import { estimatedCalls, verifyReferences } from "./verify";
import { cited, renderReport, summary } from "./report";
import { ficheLinkFor } from "../jurisprudence";

/**
 * Vérification des références juridiques d'un ACTE ou d'une PIÈCE d'une copie anonymisée du bac à sable
 * (15 Bac à sable/), ou d'une NOTE du sous-dossier Notes/ (d'une copie, ou d'un dossier de 10 Dossiers : les notes
 * sont aussi ouvertes à Claudian ; actes et pièces des dossiers restent réservés au bac à sable) : repérage local (parse.ts), contrôle Légifrance / Judilibre (verify.ts), rapport dans une
 * NOUVELLE note « Notes/AAAA-MM-JJ Vérification des références - <acte ou pièce>.md » DE LA COPIE (report.ts), qui
 * revient dans le dossier avec « Dé-anonymiser » comme toute note ajoutée. La note vérifiée n'est jamais modifiée.
 * Accès : clic droit sur l'acte ou la pièce (ou un fichier de son dossier), commande, outil MCP verifier_references.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Message quand la vérification est demandée hors du bac à sable. */
export const SANDBOX_ONLY = "La vérification des références se fait sur une note du sous-dossier Notes d'un dossier, ou sur un acte ou une pièce d'une copie anonymisée (15 Bac à sable) : clic droit sur le dossier d'affaire → « Anonymiser », puis dans la copie.";

interface Located {
  file: TFile;
  /** Racine de la copie anonymisée, ou dossier d'affaire (note de Notes/ d'un dossier de 10 Dossiers). */
  root: TFolder;
  target: VerifyTarget;
  /** Dans une copie du bac à sable. */
  sandbox: boolean;
}

/** Acte ou pièce d'une copie anonymisée désigné par `path`, avec sa note ; null ailleurs (et hors du bac à sable). */
function locate(plugin: EActesPlugin, path: string): Located | null {
  const { app, settings: s } = plugin;
  const f = app.vault.getAbstractFileByPath(normalizePath(path));
  if (!f) return null;
  const copy = anonRootOf(app, s.sandboxFolder, f);
  // hors du bac à sable : seulement une note de Notes/ d'un dossier de 10 Dossiers
  const caseFolder = copy ? null : caseOfPath(f.path, s);
  const rootFile = copy ?? (caseFolder ? app.vault.getAbstractFileByPath(`${normalizePath(s.casesFolder)}/${caseFolder}`) : null);
  if (!(rootFile instanceof TFolder)) return null;
  const target = verifyTarget(f.path.slice(rootFile.path.length + 1));
  if (!target || (!copy && target.kind !== "note")) return null;
  const note = app.vault.getAbstractFileByPath(`${rootFile.path}/${target.note}`);
  return note instanceof TFile ? { file: note, root: rootFile, target, sandbox: !!copy } : null;
}

/** Note à vérifier pour un clic sur `path` (acte ou pièce d'une copie du bac à sable), ou null. */
export function verifiableNote(plugin: EActesPlugin, path: string): TFile | null {
  return locate(plugin, path)?.file ?? null;
}

/** Texte sans les propriétés (front matter). */
const bodyOf = (content: string) => content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");

/** Date de référence : date de l'acte ou de la pièce, sinon aujourd'hui. */
function defaultDate(app: App, l: Located): { date: string; origin: string } {
  return referenceDate(app.metadataCache.getFileCache(l.file)?.frontmatter, l.target.kind, l.target.name) ?? { date: todayISO(), origin: "date du jour" };
}

const nowLabel = () => {
  const d = new Date();
  return `${todayISO()} à ${String(d.getHours()).padStart(2, "0")}h${String(d.getMinutes()).padStart(2, "0")}`;
};

interface RunResult {
  report: string;
  summary: string;
  note: TFile | null;
}

/** Vérifie l'acte ou la pièce à la date `date` ; crée la note de rapport dans Notes/ de la copie si `createNote`. */
async function run(plugin: EActesPlugin, l: Located, refs: Reference[], date: string, origin: string, createNote: boolean, onProgress?: (d: number, t: number) => void): Promise<RunResult> {
  const verdicts = await verifyReferences(plugin.droitMcp.client, refs, { date, onProgress });
  // lien relatif à la copie : reste valable quand le rapport revient dans le dossier (« Dé-anonymiser »)
  const rel = l.target.note.replace(/\.md$/, "");
  const what = TARGET_LABELS[l.target.kind].titre;
  const report = renderReport(verdicts, { source: `${what} : [[${rel}|${l.target.name}]]`, date, dateOrigin: origin, checkedAt: nowLabel(), ficheLink: ficheLinkFor(plugin) });
  let note: TFile | null = null;
  if (createNote) {
    const title = sanitizeFileName(`${todayISO()} Vérification des références - ${l.target.name}`);
    // lien `dossier` repris de la note vérifiée : anonymisé comme elle, restitué avec elle
    const dossier = String(plugin.app.metadataCache.getFileCache(l.file)?.frontmatter?.dossier ?? "");
    const fm = renderFrontmatter("note", { dossier, date: todayISO(), participants: [], tags: ["verification-references"] });
    note = await createUniqueFile(plugin.app, normalizePath(`${l.root.path}/Notes`), title, `${fm}\n# ${title}\n\n${report}\n`);
  }
  await plugin.log("info", "references", `vérification (${l.sandbox ? "bac à sable" : "note du dossier"}) : ${summary(verdicts)}`);
  return { report, summary: summary(verdicts), note };
}

/** Fenêtre : références repérées, date de référence, nombre d'appels ; « Vérifier » crée la note de rapport. */
export class VerifyReferencesModal extends Modal {
  private refs: Reference[] = [];
  private date: string;
  private origin: string;

  private located: Located | null;

  constructor(private plugin: EActesPlugin, private file: TFile) {
    super(plugin.app);
    this.located = locate(plugin, file.path);
    ({ date: this.date, origin: this.origin } = this.located ? defaultDate(plugin.app, this.located) : { date: todayISO(), origin: "date du jour" });
  }

  async onOpen(): Promise<void> {
    const el = this.contentEl;
    if (!this.located) return void el.createEl("p", { text: SANDBOX_ONLY });
    this.titleEl.setText(`Vérifier les références — ${this.located.target.name}`);
    this.refs = extractReferences(bodyOf(await this.app.vault.cachedRead(this.located.file)));
    if (!this.refs.length) {
      el.createEl("p", { text: `Aucune référence reconnue dans ${TARGET_LABELS[this.located.target.kind].ce} : articles de codes, décisions citées avec leur numéro.` });
      return;
    }
    const nArt = this.refs.filter((r) => r.kind === "article").length;
    el.createEl("p", { text: `${this.refs.length} référence(s) repérée(s) : ${nArt} texte(s), ${this.refs.length - nArt} décision(s).` });
    const list = el.createEl("ul", { cls: "lcm-calc" });
    for (const r of this.refs.slice(0, 40)) list.createEl("li", { text: cited(r) });
    if (this.refs.length > 40) list.createEl("li", { text: `… et ${this.refs.length - 40} autre(s)` });
    new Setting(el)
      .setName("Date de référence des textes")
      .setDesc(`Version des articles applicable à cette date (par défaut : ${this.origin}).`)
      .addText((t) => {
        t.inputEl.type = "date";
        t.setValue(this.date).onChange((v) => {
          this.date = v;
          this.origin = "date choisie";
        });
      });
    el.createEl("p", {
      cls: "setting-item-description",
      text: `Seules les références partent vers PISTE (Légifrance, Judilibre), jamais le texte. ${estimatedCalls(this.refs)} appel(s) au plus (moins si déjà en cache). ${this.located.sandbox ? "Le rapport est créé dans Notes/ de la copie (il revient dans le dossier avec « Dé-anonymiser »)" : "Le rapport est créé dans Notes/ du dossier"} ; ${TARGET_LABELS[this.located.target.kind].le} n'est pas ${TARGET_LABELS[this.located.target.kind].modifie}.`,
    });
    new Setting(el).addButton((b) => b.setButtonText("Vérifier et créer le rapport").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    if (!ISO.test(this.date)) return void new Notice("Date de référence invalide.");
    if (!this.located) return;
    const located = this.located;
    this.close();
    const notice = new Notice("Vérification des références…", 0);
    try {
      const r = await run(this.plugin, located, this.refs, this.date, this.origin, true, (d, t) => notice.setMessage(`Vérification des références… ${d}/${t}`));
      notice.hide();
      new Notice(`Références vérifiées — ${r.summary}`, 8000);
      if (r.note) await this.app.workspace.getLeaf(false).openFile(r.note);
    } catch (e) {
      notice.hide();
      new Notice(`Vérification impossible : ${(e as Error).message}`, 0);
      await this.plugin.log("error", "references", "vérification impossible", e);
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Outil MCP verifier_references : même vérification, pour l'assistant (le texte de la note reste dans le coffre). */
export function referenceTools(plugin: EActesPlugin): Tool[] {
  return [
    tool<{ chemin: string; date?: string; creer_note?: boolean }>(
      "verifier_references",
      "Vérifier les références d'une note",
      "Vérifie toutes les références juridiques citées dans une NOTE du sous-dossier Notes/ d'un dossier, ou dans un ACTE ou une PIÈCE d'une copie anonymisée du bac à sable (15 Bac à sable/ ; ailleurs : refusé) : existence des articles de codes à la date de référence (Légifrance), existence des décisions et concordance chambre / date (Judilibre, Légifrance pour le Conseil d'État). Le texte n'est PAS envoyé à PISTE : seules les références repérées le sont. Renvoie le rapport (✅ ⚠️ ❌ ⏸️) ; creer_note=true l'enregistre aussi dans Notes/ (de la copie, ou du dossier pour une note).",
      {
        chemin: { type: "string", required: true, description: "Chemin, dans le bac à sable, de l'acte ou de la pièce (son dossier ou sa note), ex. « 15 Bac à sable/2026-014 DUP_1 c. DUP_2 - anonymisé 2026-12-14 08h30/Actes/2026-03-12 Conclusions n°1 (nous)/_Acte.md »." },
        date: { type: "string", date: true, description: "Date de référence des textes (défaut : date de l'acte ou de la pièce, sinon aujourd'hui)." },
        creer_note: { type: "boolean", description: "Enregistrer aussi le rapport dans Notes/ (de la copie, ou du dossier) (défaut false)." },
      },
      async (a) => {
        const l = locate(plugin, a.chemin);
        if (!l) throw new Error(`« ${a.chemin} » : ${SANDBOX_ONLY}`);
        const refs = extractReferences(bodyOf(await plugin.app.vault.cachedRead(l.file)));
        const d = a.date ? { date: a.date, origin: "date demandée" } : defaultDate(plugin.app, l);
        const r = await run(plugin, l, refs, d.date, d.origin, !!a.creer_note);
        return r.note ? `Rapport enregistré : ${r.note.path}\n\n${r.report}` : r.report;
      }
    ),
  ];
}

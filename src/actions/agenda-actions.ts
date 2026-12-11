import { App, Notice, SuggestModal, TFile, TFolder, normalizePath } from "obsidian";
import { AgendaItem, caseOfPath, collectItems } from "../agenda";
import { formatDate, todayISO } from "../dates";
import { appLocale } from "../locale";
import { AudienceModal, EcheanceModal } from "../modals";
import { procFolderFromLink, procOfPath } from "../procedure";
import { casePieces } from "../bordereau";
import { CORRESPONDANCE_DIR, CORRESPONDANCE_FOLDER_NOTE } from "../schema";
import { CORRESPONDANCE_DE_L_ECHEANCE, PIECES_DE_L_ECHEANCE, withLinkedView } from "../vues-liees";
import type FallkastenPlugin from "../main";
import { STATUT_AUDIENCE, STATUT_ECHEANCE } from "../vocabulaire";

/**
 * Actions sur l'agenda, communes aux commandes (Ctrl+P) et au clic droit.
 * Règle 9 d'AGENTS.md : ces actions sont déclenchées par l'utilisateur (commande, menu), jamais automatiquement.
 */

/** Élément d'agenda de la note active, ou null. */
export function activeItem(plugin: FallkastenPlugin): AgendaItem | null {
  const f = plugin.app.workspace.getActiveFile();
  return f ? collectItems(plugin.app, plugin.settings).find((i) => i.file.path === f.path) ?? null : null;
}

/** Dossier de la note active, ou null. */
export function activeCase(plugin: FallkastenPlugin): string | null {
  const f = plugin.app.workspace.getActiveFile();
  return f ? caseOfPath(f.path, plugin.settings) : null;
}

export function newEcheance(plugin: FallkastenPlugin): void {
  new EcheanceModal(plugin, activeCase(plugin)).open();
}

/** Depuis une note d'une procédure : cette procédure ; sinon la procédure par défaut du dossier (obligatoire). */
export function newAudience(plugin: FallkastenPlugin): void {
  const f = plugin.app.workspace.getActiveFile();
  const inProc = f ? procOfPath(f.path, plugin.settings) : null;
  new AudienceModal(plugin, inProc ? { caseFolder: inProc.caseFolder, procFolder: inProc.procFolder } : { caseFolder: activeCase(plugin) }).open();
}

/** Échéance → `fait` (avec `fait_le`), audience → `tenue`. */
export async function markDone(plugin: FallkastenPlugin, it: AgendaItem): Promise<void> {
  await plugin.app.fileManager.processFrontMatter(it.file, (f: Record<string, unknown>) => {
    if (it.kind === "echeance") {
      f.statut = STATUT_ECHEANCE.FAIT;
      f.fait_le = todayISO();
    } else {
      f.statut = STATUT_AUDIENCE.TENUE;
    }
  });
  new Notice(it.kind === "echeance" ? "Échéance marquée comme faite." : "Audience marquée comme tenue. Pense au compte rendu.");
  plugin.scheduleSync();
}

/** L'utilisateur confirme une date calculée (`date_a_verifier: false`). */
export async function confirmDate(plugin: FallkastenPlugin, it: AgendaItem): Promise<void> {
  await plugin.app.fileManager.processFrontMatter(it.file, (f: Record<string, unknown>) => {
    f.date_a_verifier = false;
  });
  new Notice(`Date confirmée : ${formatDate(it.date ?? "")}`);
  plugin.scheduleSync();
}

/** Renvoi : nouvelle audience (renvoi_de) puis l'ancienne passe à `renvoyée` avec `renvoi_au`. */
export function renvoi(plugin: FallkastenPlugin, it: AgendaItem): void {
  new AudienceModal(
    plugin,
    {
      caseFolder: it.caseFolder,
      procFolder: procFolderFromLink(it.procedure),
      objet: it.nature,
      heure: it.heure,
      juridiction: it.juridiction,
      salle: it.salle,
      renvoiDe: it.file,
    },
    async (_file, date) => {
      await plugin.app.fileManager.processFrontMatter(it.file, (f: Record<string, unknown>) => {
        f.statut = STATUT_AUDIENCE.RENVOYEE;
        f.renvoi_au = date;
      });
    }
  ).open();
}

// --------------------------------------------------------------------------- rattacher une pièce / correspondance à une échéance

interface EcheanceCandidate {
  label: string;
  sub: string;
  file: TFile;
}

/** Sélecteur d'un élément existant du dossier à lier à l'échéance. */
class EcheanceLinkPicker extends SuggestModal<EcheanceCandidate> {
  constructor(app: App, private candidates: EcheanceCandidate[], placeholder: string, private onPick: (f: TFile) => Promise<void>) {
    super(app);
    this.setPlaceholder(placeholder);
    this.setInstructions([
      { command: "↑↓", purpose: "naviguer" },
      { command: "↵", purpose: "lier" },
      { command: "échap", purpose: "annuler" },
    ]);
  }
  getSuggestions(query: string): EcheanceCandidate[] {
    const q = query.toLowerCase().trim();
    return this.candidates.filter((c) => !q || c.label.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q));
  }
  renderSuggestion(c: EcheanceCandidate, el: HTMLElement): void {
    el.createDiv({ text: c.label });
    if (c.sub) el.createEl("small", { text: c.sub, cls: "lcm-muted" });
  }
  onChooseSuggestion(c: EcheanceCandidate): void {
    void this.onPick(c.file);
  }
}

/** Correspondances du dossier : la note _Correspondance.md de chaque dossier de Correspondance/ (libellé : nom du dossier). */
function correspondanceCandidates(app: App, casesFolder: string, caseFolder: string): EcheanceCandidate[] {
  const dir = app.vault.getAbstractFileByPath(normalizePath(`${casesFolder}/${caseFolder}/${CORRESPONDANCE_DIR}`));
  if (!(dir instanceof TFolder)) return [];
  const out: EcheanceCandidate[] = [];
  for (const sub of dir.children) {
    if (!(sub instanceof TFolder)) continue;
    const c = sub.children.find((x): x is TFile => x instanceof TFile && x.name === CORRESPONDANCE_FOLDER_NOTE);
    const fm = c ? app.metadataCache.getFileCache(c)?.frontmatter : undefined;
    if (!c || fm?.type !== "correspondance") continue;
    out.push({ label: sub.name, sub: String(fm.objet ?? ""), file: c });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, appLocale()));
}

/**
 * « Ajouter une correspondance / une pièce » à une échéance : choisit un élément existant du dossier, pose le lien
 * retour (`echeance`) sur sa note, et garantit la section (base) correspondante dans la note d'échéance.
 */
export function addEcheanceElement(plugin: FallkastenPlugin, it: AgendaItem, kind: "correspondance" | "piece"): void {
  const { app, settings: s } = plugin;
  if (!it.caseFolder) {
    new Notice("Échéance hors dossier : aucune pièce/correspondance de dossier à lier.");
    return;
  }
  const candidates = kind === "piece" ? casePieces(app, s, it.caseFolder).map((p) => ({ label: p.folder, sub: p.description, file: p.note })) : correspondanceCandidates(app, s.casesFolder, it.caseFolder);
  if (!candidates.length) {
    new Notice(kind === "piece" ? "Aucune pièce dans ce dossier (classe d'abord un fichier dans Pièces/)." : "Aucune correspondance dans ce dossier.");
    return;
  }
  const view = kind === "piece" ? PIECES_DE_L_ECHEANCE : CORRESPONDANCE_DE_L_ECHEANCE;
  new EcheanceLinkPicker(app, candidates, kind === "piece" ? "Pièce à lier à l'échéance…" : "Correspondance à lier à l'échéance…", async (file) => {
    const link = `[[${it.file.path}|${it.file.basename}]]`;
    await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
      fm.echeance = link;
    });
    await app.vault.process(it.file, (text) => withLinkedView(text, view));
    new Notice(`« ${file.basename} » lié à l'échéance.`);
    plugin.scheduleSync();
  }).open();
}

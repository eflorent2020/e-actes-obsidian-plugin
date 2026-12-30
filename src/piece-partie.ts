import { App, Notice, SuggestModal, TFile, TFolder, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { sanitizeFileName } from "./agenda";

/**
 * « Choisir la partie… » d'une pièce (clic droit sur la pièce, comme « Choisir l'action… » d'une échéance) : qui la
 * produit, « nous », « adverse », ou une valeur libre (tiers, intervenant…). La propriété `partie` de `_Piece.md` est
 * mise à jour, et le nom du dossier de la pièce suit (« … (adverse) », « … (tiers) », rien pour « nous ») avec son
 * fichier principal du même nom ; les liens (bordereaux) suivent le renommage.
 */

/** Nom après changement de partie : ancien suffixe « (partie) » retiré, nouveau ajouté (rien pour « nous »). (fonction pure, testée) */
export function renamedForPartie(name: string, oldPartie: string, newPartie: string): string {
  const old = oldPartie.trim();
  let base = name;
  if (old && old !== "nous" && base.endsWith(` (${old})`)) base = base.slice(0, -` (${old})`.length);
  const next = newPartie.trim();
  return sanitizeFileName(next && next !== "nous" ? `${base} (${next})` : base);
}

interface Choice {
  value: string;
  label: string;
  hint: string;
}

const CHOICES: Choice[] = [
  { value: "nous", label: "Notre pièce", hint: "produite par nous" },
  { value: "adverse", label: "Pièce adverse", hint: "produite par la partie adverse" },
];

/** Choix proposés : nous, adverse, puis la saisie comme valeur libre. (fonction pure, testée) */
export function partieChoices(query: string): Choice[] {
  const q = query.trim();
  const f = q.toLowerCase();
  const list = CHOICES.filter((c) => !f || c.value.startsWith(f) || c.label.toLowerCase().includes(f));
  if (q && !CHOICES.some((c) => c.value === f)) list.push({ value: q, label: `Autre : ${q}`, hint: "valeur libre (tiers, intervenant…)" });
  if (!q) list.push({ value: "", label: "Autre…", hint: "tapez qui produit la pièce (tiers, intervenant…)" });
  return list;
}

class PartieModal extends SuggestModal<Choice> {
  constructor(app: App, current: string, private onPick: (partie: string) => void) {
    super(app);
    this.setPlaceholder(`Qui produit la pièce ? (actuellement : ${current || "nous"})`);
    this.setInstructions([
      { command: "↑↓", purpose: "naviguer" },
      { command: "↵", purpose: "choisir" },
      { command: "tapez", purpose: "une autre partie" },
      { command: "échap", purpose: "annuler" },
    ]);
  }
  getSuggestions(query: string): Choice[] {
    return partieChoices(query);
  }
  renderSuggestion(c: Choice, el: HTMLElement): void {
    el.createDiv({ text: c.label });
    el.createEl("small", { text: c.hint, cls: "lcm-muted" });
  }
  onChooseSuggestion(c: Choice): void {
    if (c.value) this.onPick(c.value);
    else new Notice("Tapez qui produit la pièce (ex. tiers), puis Entrée.");
  }
}

/** Ouvre le choix de la partie d'une pièce (sa note `_Piece.md`). */
export function pickPartie(plugin: AlexPlugin, note: TFile): void {
  const current = String(plugin.app.metadataCache.getFileCache(note)?.frontmatter?.partie ?? "nous").trim() || "nous";
  new PartieModal(plugin.app, current, (partie) => void setPartie(plugin, note, current, partie)).open();
}

async function setPartie(plugin: AlexPlugin, note: TFile, current: string, partie: string): Promise<void> {
  const { app } = plugin;
  if (partie === current) return;
  await app.fileManager.processFrontMatter(note, (f: Record<string, unknown>) => (f.partie = partie));
  const folder = note.parent;
  let renamed = "";
  if (folder instanceof TFolder && folder.parent) {
    const name = renamedForPartie(folder.name, current, partie);
    const target = normalizePath(`${folder.parent.path}/${name}`);
    if (name !== folder.name && !app.vault.getAbstractFileByPath(target)) {
      // fichier principal au nom du dossier (création de la pièce) : renommé avec lui
      for (const c of [...folder.children])
        if (c instanceof TFile && c.basename === folder.name) await app.fileManager.renameFile(c, `${folder.path}/${name}${c.extension ? `.${c.extension}` : ""}`);
      await app.fileManager.renameFile(folder, target);
      renamed = name;
    }
  }
  const label = partie === "nous" ? "notre pièce" : partie === "adverse" ? "pièce adverse" : `pièce de : ${partie}`;
  new Notice(`Partie : ${label}${renamed ? ` — dossier renommé « ${renamed} »` : ""}.`);
}

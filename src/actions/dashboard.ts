import { App, Notice, TFile, WorkspaceLeaf, normalizePath } from "obsidian";
import { leafFile } from "../core/obsidian-internals";

/** Tableau de bord d'agenda (fichier .base du dossier `sidebarDashboard` (src/arborescence.ts)). */

const shownFile = leafFile;

/** Ouvre le tableau de bord dans un onglet principal, ou le révèle s'il y est déjà. */
export async function openDashboard(app: App, dashboardPath: string): Promise<void> {
  const { workspace, vault } = app;
  const file = vault.getAbstractFileByPath(normalizePath(dashboardPath));
  if (!(file instanceof TFile)) return void new Notice(`Tableau de bord introuvable : ${dashboardPath} (emplacement fixe, src/arborescence.ts).`);
  let leaf: WorkspaceLeaf | null = null;
  workspace.iterateAllLeaves((l) => {
    if (!leaf && shownFile(l)?.path === file.path && l.getRoot() === workspace.rootSplit) leaf = l;
  });
  if (!leaf) {
    leaf = workspace.getLeaf("tab");
    await leaf.openFile(file, { active: true });
  }
  await workspace.revealLeaf(leaf);
}

/** Ferme les onglets du volet de droite qui affichent le tableau de bord (ancien emplacement). */
export function closeRightDashboard(app: App, dashboardPath: string): void {
  const { workspace } = app;
  const path = normalizePath(dashboardPath);
  const stale: WorkspaceLeaf[] = [];
  workspace.iterateAllLeaves((l) => {
    if (shownFile(l)?.path === path && l.getRoot() === workspace.rightSplit) stale.push(l);
  });
  stale.forEach((l) => l.detach());
}

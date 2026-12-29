import { App, normalizePath } from "obsidian";
import editorAgents from "./templates/AGENTS.md";
import claudeNote from "./templates/CLAUDE.md";
import sandboxSection from "./templates/AGENTS-bac-a-sable.md";
import onboardingSection from "./templates/AGENTS-configuration-initiale.md";
import { ONBOARDING_PATH } from "../onboarding-checklist";

/**
 * Instructions des assistants à la racine du coffre : `AGENTS.md` (contenu de l'ÉDITEUR, fourni par le plugin dans
 * templates/AGENTS.md) et `CLAUDE.md` (renvoi vers AGENTS.md).
 *
 * Au démarrage et par la commande « Initialiser la structure du coffre » :
 *  - AGENTS.md absent : créé (contenu de l'éditeur entre deux marques, puis une zone libre pour le cabinet) ;
 *  - AGENTS.md avec les marques : le contenu de l'éditeur entre les marques est remplacé par celui de cette version
 *    du plugin ; le reste du fichier (instructions propres au cabinet) n'est jamais modifié ;
 *  - AGENTS.md sans marques, version antérieure de l'éditeur (même titre) : remplacé ; l'ancien texte, s'il diffère,
 *    est gardé dans le dossier du plugin (AGENTS.precedent.md) ;
 *  - AGENTS.md sans marques, autre contenu (écrit par le cabinet) : le contenu de l'éditeur est ajouté en tête, le
 *    texte existant est conservé dessous.
 * CLAUDE.md : créé s'il manque, jamais réécrit.
 *
 * Modifier les instructions de l'éditeur : templates/AGENTS.md (le fichier du coffre est réécrit au démarrage).
 */

export const AGENTS_BEGIN = "<!-- alex-app.fr : début du contenu de l'éditeur. Mis à jour par le plugin : ne rien modifier jusqu'à la marque de fin. -->";
export const AGENTS_END = "<!-- alex-app.fr : fin du contenu de l'éditeur. Instructions propres au cabinet ci-dessous : jamais modifiées par le plugin. -->";

/** Titre du contenu de l'éditeur : reconnaît une version antérieure sans marques. */
const editorTitle = (editor: string) => editor.split("\n", 1)[0].trim();

export type AgentsAction = "cree" | "mis-a-jour" | "inchange" | "remplace" | "ajoute";

/**
 * Nouveau contenu d'AGENTS.md à partir de l'actuel (null : absent) et du contenu de l'éditeur. `previous` : ancien
 * texte remplacé (version antérieure sans marques, différente), à garder. (fonction pure, testée)
 */
export function mergeAgents(current: string | null, editor: string): { content: string; action: AgentsAction; previous?: string } {
  const block = `${AGENTS_BEGIN}\n${editor.trim()}\n${AGENTS_END}\n`;
  if (current === null) return { content: `${block}\n`, action: "cree" };
  const b = current.indexOf(AGENTS_BEGIN);
  const e = current.indexOf(AGENTS_END);
  if (b >= 0 && e > b) {
    const content = current.slice(0, b) + block + current.slice(e + AGENTS_END.length).replace(/^\r?\n/, "");
    return { content, action: content === current ? "inchange" : "mis-a-jour" };
  }
  if (current.trim().split("\n", 1)[0].trim() === editorTitle(editor)) {
    return { content: `${block}\n`, action: "remplace", ...(current.trim() === editor.trim() ? {} : { previous: current }) };
  }
  return { content: `${block}\n${current}`, action: "ajoute" };
}

const LABELS: Record<AgentsAction, string> = {
  cree: "AGENTS.md créé (instructions de l'éditeur)",
  "mis-a-jour": "AGENTS.md : instructions de l'éditeur mises à jour",
  inchange: "",
  remplace: "AGENTS.md : version antérieure remplacée par les instructions de l'éditeur",
  ajoute: "AGENTS.md : instructions de l'éditeur ajoutées en tête (votre texte est conservé dessous)",
};

/**
 * Section « ## <titre> » des instructions complètes (templates/AGENTS.md), du titre jusqu'à la section suivante ; titre
 * reconnu par son début (« Propriétés du dossier » pour « Propriétés du dossier (`_Dossier.md`) »). Exception si
 * absente : un renvoi cassé se voit aux tests. (fonction pure, testée)
 */
export function agentsSection(full: string, title: string): string {
  const lines = full.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`## ${title}`));
  if (start < 0) throw new Error(`AGENTS.md : section « ${title} » introuvable`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
  return lines.slice(start, end < 0 ? undefined : end).join("\n").trim();
}

/** Renvois `{{AGENTS:<titre>}}` d'une version d'AGENTS.md remplacés par les sections des instructions complètes. */
const withSections = (template: string): string => template.replace(/\{\{AGENTS:([^}]+)\}\}/g, (_m, t: string) => agentsSection(editorAgents, t.trim()));

/**
 * AGENTS.md fourni par le plugin, une version par situation (jamais ajoutées l'une à l'autre) :
 *  - normale : templates/AGENTS.md ;
 *  - restriction au bac à sable : templates/AGENTS-bac-a-sable.md, qui la remplace (accès permis, règles impératives et
 *    sections utiles dans une copie, reprises d'AGENTS.md) ; accès aux Notes des dossiers si `caseNotes` (réglage
 *    « Autoriser les Notes des dossiers ») ;
 *  - configuration initiale en cours (`onboarding`) : templates/AGENTS-configuration-initiale.md, qui renvoie aux
 *    instructions cachées (src/onboarding.ts) ; la restriction est alors suspendue (`sandboxOnly` faux).
 * (fonction pure, testée)
 */
export function editorContent(sandboxOnly: boolean, caseNotes = false, onboarding = false): string {
  if (onboarding) return `${withSections(onboardingSection.split("{{ONBOARDING}}").join(ONBOARDING_PATH)).trim()}\n`;
  if (!sandboxOnly) return editorAgents;
  const acces = caseNotes
    ? "`15 Bac à sable/` (copies anonymisées), `60 Documentation/` et le sous-dossier `Notes/` de chaque dossier de `10 Dossiers/`"
    : "`15 Bac à sable/` (copies anonymisées) et `60 Documentation/`";
  const notes = caseNotes
    ? "- **Notes des dossiers** : tu peux lire et écrire dans `10 Dossiers/<dossier>/Notes/` (notes `AAAA-MM-JJ <Objet>.md`, propriétés d'une note : `type: note`, `dossier`). Ces notes ne sont PAS anonymisées : n'en recopie jamais le contenu (noms, faits) vers un service extérieur, ni dans le bac à sable (règle 6). Le reste du dossier (`_Dossier.md`, actes, pièces, correspondance, agenda) reste refusé.\n"
    : "";
  return `${withSections(sandboxSection.split("{{ACCES}}").join(acces).split("{{NOTES}}").join(notes)).trim()}\n`;
}

/** Crée ou met à jour AGENTS.md et crée CLAUDE.md s'il manque. Jamais d'exception. */
export async function ensureAgents(app: App, pluginDir: string, sandboxOnly = false, caseNotes = false, onboarding = false): Promise<{ changed: string[]; failed: string[] }> {
  const changed: string[] = [];
  const failed: string[] = [];
  try {
    const path = "AGENTS.md";
    const file = app.vault.getFileByPath(path);
    const r = mergeAgents(file ? await app.vault.read(file) : null, editorContent(sandboxOnly, caseNotes, onboarding));
    if (r.previous !== undefined) await app.vault.adapter.write(normalizePath(`${pluginDir}/AGENTS.precedent.md`), r.previous);
    if (r.action !== "inchange") {
      if (file) await app.vault.process(file, () => r.content);
      else await app.vault.create(path, r.content);
      changed.push(LABELS[r.action] + (r.previous !== undefined ? ` (ancien texte : ${pluginDir}/AGENTS.precedent.md)` : ""));
    }
  } catch (e) {
    failed.push(`AGENTS.md (${(e as Error).message})`);
  }
  try {
    if (!app.vault.getAbstractFileByPath("CLAUDE.md")) {
      await app.vault.create("CLAUDE.md", claudeNote);
      changed.push("CLAUDE.md créé (renvoi vers AGENTS.md)");
    }
  } catch (e) {
    failed.push(`CLAUDE.md (${(e as Error).message})`);
  }
  return { changed, failed };
}

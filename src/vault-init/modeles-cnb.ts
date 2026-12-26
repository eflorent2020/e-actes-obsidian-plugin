import { App, normalizePath } from "obsidian";
import { contentHash, seedDecision, skillAction } from "./skills";
import refereTj from "./templates/modeles-cnb/2020/Assignation en référé devant le président du tribunal judiciaire avec représentation obligatoire/Assignation en référé devant le président du tribunal judiciaire avec représentation obligatoire.md";
import refereTjNotes from "./templates/modeles-cnb/2020/Assignation en référé devant le président du tribunal judiciaire avec représentation obligatoire/_Notes.md";

/**
 * Modèles d'actes du Conseil national des barreaux (CNB), fournis avec le plugin : rangés dans
 * `<modèles d'actes>/CNB/<année>/<nom de l'acte>/`, un dossier par modèle avec le modèle (appliqué par la baguette,
 * src/modeles.ts) et sa note `_Notes.md` (mode d'emploi et avertissements du CNB, notes du cabinet ; jamais un modèle).
 * Le texte est celui publié par le CNB (cnb.avocat.fr), avec les variables du plugin à la place des blancs (`XXX`,
 * `[VILLE]`…) quand le coffre connaît la valeur.
 *
 * Comme les skills (src/vault-init/skills.ts), dans TOUS les coffres, au démarrage :
 *  - absent : créé ; intact (empreinte de ce que le plugin a écrit, état `skillHashes`) : mis à jour ;
 *  - modifié par le cabinet : jamais touché ; supprimé par le cabinet : jamais recréé (réglage partagé
 *    `modelesRemoved`), sauf s'il est remis.
 * Ajouter un modèle : son dossier dans templates/modeles-cnb/<année>/, puis une ligne dans CNB_MODELES.
 */

export interface ProvidedFile {
  /** Chemin relatif au dossier des modèles d'actes. */
  rel: string;
  content: string;
}

const REFERE_TJ = "Assignation en référé devant le président du tribunal judiciaire avec représentation obligatoire";

export const CNB_MODELES: ProvidedFile[] = [
  { rel: `CNB/2020/${REFERE_TJ}/${REFERE_TJ}.md`, content: refereTj },
  { rel: `CNB/2020/${REFERE_TJ}/_Notes.md`, content: refereTjNotes },
];

/** Crée ou met à jour les fichiers fournis sous `root` ; `hashes` et `removed` mis à jour. Jamais d'exception. */
export async function seedProvidedFiles(
  app: App,
  root: string,
  files: ProvidedFile[],
  hashes: Record<string, string>,
  removed: string[]
): Promise<{ changed: string[]; failed: string[]; kept: string[]; hashes: Record<string, string>; removed: string[] }> {
  const changed: string[] = [];
  const failed: string[] = [];
  const kept: string[] = [];
  const next = { ...hashes };
  const gone = new Set(removed.filter((r) => typeof r === "string"));
  const a = app.vault.adapter;
  for (const f of files) {
    const path = normalizePath(`${root}/${f.rel}`);
    try {
      const exists = await a.exists(path);
      const decision = seedDecision(exists, gone.has(f.rel), hashes[path] !== undefined);
      if (decision === "supprimee") continue;
      if (decision === "marquer-supprimee") {
        gone.add(f.rel);
        delete next[path];
        changed.push(`${path} : supprimé par le cabinet, ne sera plus recréé`);
        continue;
      }
      if (decision === "retablie") gone.delete(f.rel);
      const current = exists ? await a.read(path) : null;
      const action = skillAction(current, f.content, hashes[path]);
      if (action === "personnalise") {
        kept.push(path);
        continue;
      }
      next[path] = contentHash(f.content);
      if (action === "inchange") continue;
      const dir = path.slice(0, path.lastIndexOf("/"));
      const parts = dir.split("/");
      for (let i = 1; i <= parts.length; i++) {
        const d = parts.slice(0, i).join("/");
        if (!(await a.exists(d))) await a.mkdir(d);
      }
      await a.write(path, f.content);
      changed.push(`${path} ${action === "cree" ? "créé" : "mis à jour"} (modèle du CNB)`);
    } catch (e) {
      failed.push(`${path} (${(e as Error).message})`);
    }
  }
  return { changed, failed, kept, hashes: next, removed: [...gone].sort() };
}

import { App, normalizePath } from "obsidian";
import critiqueConclusions from "./templates/skills/critique-conclusions.md";

/**
 * Skills de l'assistant fournies par le plugin, dans le coffre : `.claude/skills/<nom>/SKILL.md`, lues par Claude
 * Code et donc par l'assistant (Copilot le lance dans le coffre). Au démarrage et par « Initialiser la structure du coffre » :
 *  - absente : créée ;
 *  - avec la marque de l'éditeur : remplacée par la version de ce plugin si elle diffère ;
 *  - sans la marque (modifiée par le cabinet) : jamais touchée (signalé dans le journal).
 * Modifier une skill : templates/skills/<nom>.md.
 */

export const SKILL_MARK = "<!-- alex-app.fr : skill fournie par le plugin";

export const SKILLS: Record<string, string> = {
  "critique-conclusions": critiqueConclusions,
};

export const skillPath = (name: string) => normalizePath(`.claude/skills/${name}/SKILL.md`);

export type SkillAction = "cree" | "mis-a-jour" | "inchange" | "personnalise";

/** Action à mener pour une skill, d'après son contenu actuel (null : absente). (fonction pure, testée) */
export function skillAction(current: string | null, editor: string): SkillAction {
  if (current === null) return "cree";
  if (!current.includes(SKILL_MARK)) return "personnalise";
  return current === editor ? "inchange" : "mis-a-jour";
}

/** Crée ou met à jour les skills du plugin. Jamais d'exception. */
export async function ensureSkills(app: App): Promise<{ changed: string[]; failed: string[]; kept: string[] }> {
  const changed: string[] = [];
  const failed: string[] = [];
  const kept: string[] = [];
  const a = app.vault.adapter;
  for (const [name, editor] of Object.entries(SKILLS)) {
    const path = skillPath(name);
    try {
      const action = skillAction((await a.exists(path)) ? await a.read(path) : null, editor);
      if (action === "personnalise") kept.push(path);
      if (action !== "cree" && action !== "mis-a-jour") continue;
      for (const dir of [".claude", ".claude/skills", `.claude/skills/${name}`]) if (!(await a.exists(dir))) await a.mkdir(dir);
      await a.write(path, editor);
      changed.push(`${path} ${action === "cree" ? "créé" : "mis à jour"} (skill de l'assistant)`);
    } catch (e) {
      failed.push(`${path} (${(e as Error).message})`);
    }
  }
  return { changed, failed, kept };
}

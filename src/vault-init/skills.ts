import { App, DataAdapter, normalizePath } from "obsidian";
import critiqueConclusions from "./templates/skills/critique-conclusions.md";
import analyserPieces from "./templates/skills/analyser-pieces.md";
import construireChronologie from "./templates/skills/construire-chronologie.md";
import preparerEntretien from "./templates/skills/preparer-entretien-client.md";
import controlerProjet from "./templates/skills/controler-projet.md";
import dicteeCorrespondance from "./templates/skills/dictee-correspondance.md";
import raisonnementJuridique from "./templates/skills/raisonnement-juridique.md";
import preparerAudience from "./templates/skills/preparer-audience.md";
import pointClient from "./templates/skills/point-client.md";
import repondreCourriel from "./templates/skills/repondre-courriel.md";

/**
 * Skills de l'assistant, éditables dans Obsidian : source unique `60 Documentation/Agent/Skills/<nom>/` (un SKILL.md,
 * et d'autres fichiers au besoin), lisible et modifiable même avec la restriction au bac à sable.
 *
 * Le plugin en fait des COPIES dans `.claude/skills/<nom>/` (lu par Claude Code au début de chaque conversation) ET
 * dans `.opencode/skills/<nom>/` (dossier propre d'OpenCode, qui surveille les deux : skill rechargée aussitôt, sans
 * relancer OpenCode ; vérifié avec OpenCode 2.2.7). OpenCode déduplique les skills par nom : la même skill dans les
 * deux dossiers n'est pas doublée. Les deux copies sont nécessaires pour Copilot 4.2 : il ne propose une skill à un
 * agent que si elle est présente dans le dossier de cet agent (la mention `copilot-enabled-agents` du SKILL.md n'est
 * plus lue pour ces copies ; sans copie dans `.opencode/skills/`, les skills n'apparaissent pas avec OpenCode).
 * Des copies plutôt que des liens symboliques : elles marchent sur tous les systèmes et tous les disques (pas de
 * droits Windows, pas de lien cassé si le coffre est déplacé). Chaque copie porte
 * un fichier marque (SYNC_MARK, avec l'empreinte de la source) : le plugin ne touche qu'à ses copies, jamais aux
 * skills posées autrement (liens de Copilot, skills écrites à la main dans ce dossier). Copies mises à jour au
 * démarrage et 10 secondes après la dernière création, modification, renommage ou suppression dans la source
 * (VaultInit.scheduleSkillSync) ; la copie d'une skill supprimée de la source est retirée.
 *
 * Skills fournies par le plugin (templates/skills/<nom>.md, embarquées dans main.js) : écrites dans la source
 *  - absente : créée (coffre neuf, ou nouvelle skill du plugin) ;
 *  - intacte (identique à ce que le plugin a écrit, empreinte dans l'état `skillHashes`) : remplacée par la version de
 *    ce plugin si elle diffère ;
 *  - modifiée par le cabinet : jamais touchée ;
 *  - supprimée par le cabinet : jamais recréée (réglage `skillsRemoved`, partagé entre les postes par la sauvegarde),
 *    sauf si le cabinet la remet.
 * Ancien emplacement (versions précédentes : `.claude/skills/<nom>/` réel, sans marque) : retiré s'il était intact,
 * repris comme source s'il avait été modifié par le cabinet.
 */

/** Marque des skills des versions précédentes (écrites directement dans .claude/skills/) : contenu de l'éditeur. */
export const SKILL_MARK = "<!-- alex-app.fr : skill fournie par le plugin";
/** Fichier marque d'une copie faite par le plugin (contient l'empreinte de la source). */
export const SYNC_MARK = ".alex-app-copie";
/** Dossiers des copies : `.claude/skills/` (Claude Code, OpenCode) et `.opencode/skills/` (OpenCode, Copilot 4.2). */
export const AGENT_SKILL_DIRS = [".claude/skills", ".opencode/skills"];

/** Dossier source des skills, dans la documentation (`60 Documentation/Délais` → `60 Documentation/Agent/Skills`). */
export const skillsFolder = (delaisFolder: string): string => {
  const p = normalizePath(delaisFolder);
  return normalizePath(`${p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : p}/Agent/Skills`);
};

/** Projets d'origine des skills adaptées (licence MIT) : nom, adresse, titulaire des droits. */
const ORIGINS = {
  "skills-avocats-fr": { url: "https://github.com/Gauthier-Huguenin/skills-avocats-fr", copyright: "Copyright (c) 2026 Gauthier Huguenin" },
  "awesome-legal-skills": {
    url: "https://github.com/lawvable/awesome-legal-skills/tree/main/skills/raisonnement-juridique-amaury-fouret",
    copyright: "Copyright (c) 2025 Amaury Fouret",
  },
} as const;

/**
 * Mention de la licence MIT d'une skill adaptée : obligatoire dans toute copie, ajoutée à la fin de la skill.
 * (fonction pure, testée)
 */
export function adaptedFrom(original: string, project: keyof typeof ORIGINS = "skills-avocats-fr"): string {
  const o = ORIGINS[project];
  return `
<!-- Adapté de « ${project} » (${original}), ${o.url}
MIT License — ${o.copyright}.
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:
The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE. -->
`;
}

/**
 * Skills fournies par le plugin. Les quatre dernières sont adaptées, pour le bac à sable (copie anonymisée, résultat
 * en note de `Notes/` de la copie, restituée par « Dé-anonymiser »), de « skills-avocats-fr » (licence MIT).
 */
export const SKILLS: Record<string, string> = {
  "critique-conclusions": critiqueConclusions,
  "analyser-pieces": analyserPieces + adaptedFrom("analyser-pieces"),
  "construire-chronologie": construireChronologie + adaptedFrom("construire-chronologie"),
  "preparer-entretien-client": preparerEntretien + adaptedFrom("preparer-entretien-client"),
  "controler-projet": controlerProjet + adaptedFrom("controler-livrable"),
  "dictee-correspondance": dicteeCorrespondance,
  "raisonnement-juridique": raisonnementJuridique + adaptedFrom("raisonnement-juridique", "awesome-legal-skills"),
  "preparer-audience": preparerAudience,
  "point-client": pointClient,
  "repondre-courriel": repondreCourriel,
};

export const skillPath = (folder: string, name: string) => normalizePath(`${folder}/${name}/SKILL.md`);

/** Empreinte d'un contenu (FNV-1a 32 bits, fins de ligne CRLF / LF confondues). (fonction pure, testée) */
export function contentHash(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of text.replace(/\r\n/g, "\n")) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export type SkillAction = "cree" | "mis-a-jour" | "inchange" | "personnalise";

/**
 * Action pour une skill du plugin dans la source, d'après son contenu (null : absente), la version de ce plugin et
 * l'empreinte de ce que le plugin a écrit la dernière fois (undefined : inconnue). (fonction pure, testée)
 */
export function skillAction(current: string | null, editor: string, writtenHash: string | undefined): SkillAction {
  if (current === null) return "cree";
  if (contentHash(current) === contentHash(editor)) return "inchange";
  return writtenHash !== undefined && contentHash(current) === writtenHash ? "mis-a-jour" : "personnalise";
}

export type SeedDecision = "normal" | "supprimee" | "marquer-supprimee" | "retablie";

/**
 * Skill du plugin face aux suppressions du cabinet (réglage `skillsRemoved`) : absente alors que le plugin l'avait
 * écrite (empreinte connue) → supprimée par le cabinet, à mémoriser ; mémorisée supprimée → jamais recréée, sauf si
 * le cabinet la remet (fichier présent : rétablie). (fonction pure, testée)
 */
export function seedDecision(exists: boolean, removed: boolean, written: boolean): SeedDecision {
  if (removed) return exists ? "retablie" : "supprimee";
  return !exists && written ? "marquer-supprimee" : "normal";
}

/** Ancienne skill de .claude/skills/ intacte (fournie par le plugin, avec sa marque). (fonction pure, testée) */
export const legacyIntact = (content: string): boolean => content.includes(SKILL_MARK);

/** État d'un dossier de skill chez un agent : absent, copie du plugin (empreinte de la source copiée), autre. */
export type TargetState = { kind: "absent" } | { kind: "copie"; hash: string } | { kind: "autre" };

/**
 * Opérations pour un dossier d'agent : copier (nouvelle source, ou source modifiée), retirer (copie du plugin dont la
 * source n'existe plus), laisser (skill posée autrement : lien de Copilot, skill du cabinet). (fonction pure, testée)
 */
export function syncPlan(sources: Map<string, string>, targets: Map<string, TargetState>): { copy: string[]; remove: string[]; skipped: string[] } {
  const copy: string[] = [];
  const skipped: string[] = [];
  for (const [name, hash] of sources) {
    const t = targets.get(name) ?? { kind: "absent" };
    if (t.kind === "autre") skipped.push(name);
    else if (t.kind === "absent" || t.hash !== hash) copy.push(name);
  }
  const remove = [...targets].filter(([name, t]) => t.kind === "copie" && !sources.has(name)).map(([name]) => name);
  return { copy, remove, skipped };
}

// ---------------------------------------------------------------- fichiers (adaptateur du coffre : dossiers cachés compris)

/** Fichiers d'un dossier, récursivement (chemins relatifs au dossier, triés). */
async function listFiles(a: DataAdapter, dir: string, rel = ""): Promise<string[]> {
  const out: string[] = [];
  const { files, folders } = await a.list(rel ? `${dir}/${rel}` : dir);
  for (const f of files) out.push(f.slice(dir.length + 1));
  for (const sub of folders) out.push(...(await listFiles(a, dir, sub.slice(dir.length + 1))));
  return out.sort();
}

/** Empreinte d'un dossier de skill (chemins et contenus de ses fichiers). */
async function dirHash(a: DataAdapter, dir: string): Promise<string> {
  const parts: string[] = [];
  for (const f of await listFiles(a, dir)) {
    const bytes = new Uint8Array(await a.readBinary(`${dir}/${f}`));
    parts.push(`${f}\u0000${new TextDecoder("latin1").decode(bytes)}`);
  }
  return contentHash(parts.join("\u0001"));
}

async function mkdirs(a: DataAdapter, path: string): Promise<void> {
  const parts = path.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const dir = parts.slice(0, i).join("/");
    if (!(await a.exists(dir))) await a.mkdir(dir);
  }
}

/** Skills de la source : nom → empreinte (dossiers qui contiennent un SKILL.md). */
async function sourceSkills(a: DataAdapter, folder: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!(await a.exists(folder))) return out;
  for (const dir of (await a.list(folder)).folders) {
    if (await a.exists(`${dir}/SKILL.md`)) out.set(dir.slice(folder.length + 1), await dirHash(a, dir));
  }
  return out;
}

/** Dossiers de skills d'un agent : nom → état. */
async function targetSkills(a: DataAdapter, agentDir: string): Promise<Map<string, TargetState>> {
  const out = new Map<string, TargetState>();
  if (!(await a.exists(agentDir))) return out;
  for (const dir of (await a.list(agentDir)).folders) {
    const mark = `${dir}/${SYNC_MARK}`;
    out.set(dir.slice(agentDir.length + 1), (await a.exists(mark)) ? { kind: "copie", hash: (await a.read(mark)).trim().split(/\s/)[0] } : { kind: "autre" });
  }
  return out;
}

// ---------------------------------------------------------------- opérations

/**
 * Skills du plugin écrites dans la source (et reprise de l'ancien emplacement) ; `hashes` (état `skillHashes`) mis à
 * jour. Jamais d'exception.
 */
export async function seedSkills(
  app: App,
  folder: string,
  hashes: Record<string, string>,
  removed: string[] = []
): Promise<{ changed: string[]; failed: string[]; kept: string[]; hashes: Record<string, string>; removed: string[] }> {
  const changed: string[] = [];
  const failed: string[] = [];
  const kept: string[] = [];
  const next = { ...hashes };
  const gone = new Set(removed.filter((n) => typeof n === "string"));
  const a = app.vault.adapter;
  for (const [name, editor] of Object.entries(SKILLS)) {
    const path = skillPath(folder, name);
    try {
      const legacy = `.claude/skills/${name}`;
      if ((await a.exists(`${legacy}/SKILL.md`)) && !(await a.exists(`${legacy}/${SYNC_MARK}`)) && !isSymlink(app, legacy)) {
        const content = await a.read(`${legacy}/SKILL.md`);
        if (!legacyIntact(content) && !(await a.exists(path))) {
          await mkdirs(a, path.slice(0, path.lastIndexOf("/")));
          await a.write(path, content);
          changed.push(`${path} : skill modifiée par le cabinet, reprise de .claude/skills/`);
        }
        await a.rmdir(legacy, true);
      }
      const exists = await a.exists(path);
      const decision = seedDecision(exists, gone.has(name), hashes[path] !== undefined);
      if (decision === "supprimee") continue;
      if (decision === "marquer-supprimee") {
        gone.add(name);
        delete next[path];
        changed.push(`${path} : skill supprimée par le cabinet, ne sera plus recréée`);
        continue;
      }
      if (decision === "retablie") {
        gone.delete(name);
        changed.push(`${path} : skill remise par le cabinet`);
      }
      const current = exists ? await a.read(path) : null;
      const action = skillAction(current, editor, hashes[path]);
      if (action === "personnalise") {
        kept.push(path);
        continue;
      }
      next[path] = contentHash(editor);
      if (action === "inchange") continue;
      await mkdirs(a, path.slice(0, path.lastIndexOf("/")));
      await a.write(path, editor);
      changed.push(`${path} ${action === "cree" ? "créé" : "mis à jour"} (skill de l'assistant)`);
    } catch (e) {
      failed.push(`${path} (${(e as Error).message})`);
    }
  }
  return { changed, failed, kept, hashes: next, removed: [...gone].sort() };
}

/** Copies des skills de la source chez chaque agent (SYNC_MARK) ; copies orphelines retirées. Jamais d'exception. */
export async function syncSkills(app: App, folder: string): Promise<{ changed: string[]; failed: string[]; skipped: string[] }> {
  const changed: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];
  const a = app.vault.adapter;
  let sources: Map<string, string>;
  try {
    sources = await sourceSkills(a, folder);
  } catch (e) {
    return { changed, failed: [`${folder} (${(e as Error).message})`], skipped };
  }
  for (const agentDir of AGENT_SKILL_DIRS) {
    try {
      const plan = syncPlan(sources, await targetSkills(a, agentDir));
      for (const name of plan.copy) {
        const src = `${folder}/${name}`;
        const dst = `${agentDir}/${name}`;
        if (await a.exists(dst)) await a.rmdir(dst, true);
        await mkdirs(a, dst);
        for (const f of await listFiles(a, src)) {
          const target = `${dst}/${f}`;
          if (f.includes("/")) await mkdirs(a, target.slice(0, target.lastIndexOf("/")));
          await a.writeBinary(target, await a.readBinary(`${src}/${f}`));
        }
        await a.write(`${dst}/${SYNC_MARK}`, `${sources.get(name)}\nCopie faite par alex-app.fr depuis ${src}/ : modifiez la skill là-bas (cette copie est réécrite).\n`);
        changed.push(`${dst} (copie de ${src})`);
      }
      for (const name of plan.remove) {
        await a.rmdir(`${agentDir}/${name}`, true);
        changed.push(`${agentDir}/${name} retiré (skill supprimée de ${folder})`);
      }
      skipped.push(...plan.skipped.map((n) => `${agentDir}/${n}`));
    } catch (e) {
      failed.push(`${agentDir} (${(e as Error).message})`);
    }
  }
  return { changed, failed, skipped };
}

/** Dossier du coffre qui est un lien symbolique ou une jonction (lien de Copilot). */
function isSymlink(app: App, path: string): boolean {
  const base = (app.vault.adapter as { getBasePath?: () => string }).getBasePath?.();
  if (!base) return false;
  try {
    const fs = require("fs") as typeof import("fs");
    return fs.lstatSync(`${base}/${path}`).isSymbolicLink();
  } catch {
    return false;
  }
}

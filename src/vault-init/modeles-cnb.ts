import { App, normalizePath } from "obsidian";
import { contentHash, seedDecision, skillAction } from "./skills";
import m0 from "./templates/modeles-cnb/2020/Acte contresigné par avocats de constatation de faits/Acte contresigné par avocats de constatation de faits.md";
import n0 from "./templates/modeles-cnb/2020/Acte contresigné par avocats de constatation de faits/_Notes.md";
import m1 from "./templates/modeles-cnb/2020/Acte contresigné par avocats de désignation d'un technicien/Acte contresigné par avocats de désignation d'un technicien.md";
import n1 from "./templates/modeles-cnb/2020/Acte contresigné par avocats de désignation d'un technicien/_Notes.md";
import m2 from "./templates/modeles-cnb/2020/Assignation devant le juge des contentieux de la protection - chambre de proximité/Assignation devant le juge des contentieux de la protection - chambre de proximité.md";
import n2 from "./templates/modeles-cnb/2020/Assignation devant le juge des contentieux de la protection - chambre de proximité/_Notes.md";
import m3 from "./templates/modeles-cnb/2020/Assignation devant le tribunal de commerce avec représentation obligatoire/Assignation devant le tribunal de commerce avec représentation obligatoire.md";
import n3 from "./templates/modeles-cnb/2020/Assignation devant le tribunal de commerce avec représentation obligatoire/_Notes.md";
import m4 from "./templates/modeles-cnb/2020/Assignation devant le tribunal judiciaire avec représentation obligatoire/Assignation devant le tribunal judiciaire avec représentation obligatoire.md";
import n4 from "./templates/modeles-cnb/2020/Assignation devant le tribunal judiciaire avec représentation obligatoire/_Notes.md";
import m5 from "./templates/modeles-cnb/2020/Assignation devant le tribunal judiciaire sans représentation obligatoire/Assignation devant le tribunal judiciaire sans représentation obligatoire.md";
import n5 from "./templates/modeles-cnb/2020/Assignation devant le tribunal judiciaire sans représentation obligatoire/_Notes.md";
import m6 from "./templates/modeles-cnb/2020/Assignation en référé devant le juge des contentieux de la protection/Assignation en référé devant le juge des contentieux de la protection.md";
import n6 from "./templates/modeles-cnb/2020/Assignation en référé devant le juge des contentieux de la protection/_Notes.md";
import m7 from "./templates/modeles-cnb/2020/Assignation en référé devant le président du tribunal de commerce/Assignation en référé devant le président du tribunal de commerce.md";
import n7 from "./templates/modeles-cnb/2020/Assignation en référé devant le président du tribunal de commerce/_Notes.md";
import m8 from "./templates/modeles-cnb/2020/Assignation en référé devant le président du tribunal judiciaire/Assignation en référé devant le président du tribunal judiciaire.md";
import n8 from "./templates/modeles-cnb/2020/Assignation en référé devant le président du tribunal judiciaire/_Notes.md";
import m9 from "./templates/modeles-cnb/2020/Constitution d'avocat devant le président du tribunal de commerce/Constitution d'avocat devant le président du tribunal de commerce.md";
import n9 from "./templates/modeles-cnb/2020/Constitution d'avocat devant le président du tribunal de commerce/_Notes.md";
import m10 from "./templates/modeles-cnb/2020/Constitution d'avocat devant le président du tribunal judiciaire/Constitution d'avocat devant le président du tribunal judiciaire.md";
import n10 from "./templates/modeles-cnb/2020/Constitution d'avocat devant le président du tribunal judiciaire/_Notes.md";
import m11 from "./templates/modeles-cnb/2020/Constitution d'avocat devant le tribunal de commerce/Constitution d'avocat devant le tribunal de commerce.md";
import n11 from "./templates/modeles-cnb/2020/Constitution d'avocat devant le tribunal de commerce/_Notes.md";
import m12 from "./templates/modeles-cnb/2020/Constitution d'avocat devant le tribunal judiciaire/Constitution d'avocat devant le tribunal judiciaire.md";
import n12 from "./templates/modeles-cnb/2020/Constitution d'avocat devant le tribunal judiciaire/_Notes.md";
import m13 from "./templates/modeles-cnb/2020/Convention de procédure participative aux fins de mise en état/Convention de procédure participative aux fins de mise en état.md";
import n13 from "./templates/modeles-cnb/2020/Convention de procédure participative aux fins de mise en état/_Notes.md";
import m14 from "./templates/modeles-cnb/2020/Déclaration d'appel devant la cour d'appel/Déclaration d'appel devant la cour d'appel.md";
import n14 from "./templates/modeles-cnb/2020/Déclaration d'appel devant la cour d'appel/_Notes.md";
import m15 from "./templates/modeles-cnb/2020/Requête devant le tribunal judiciaire - tribunal de proximité/Requête devant le tribunal judiciaire - tribunal de proximité.md";
import n15 from "./templates/modeles-cnb/2020/Requête devant le tribunal judiciaire - tribunal de proximité/_Notes.md";
import m16 from "./templates/modeles-cnb/2023/Conclusions aux fins de comparution hors du box vitré/Conclusions aux fins de comparution hors du box vitré.md";
import n16 from "./templates/modeles-cnb/2023/Conclusions aux fins de comparution hors du box vitré/_Notes.md";
import m17 from "./templates/modeles-cnb/2023/Convention de divorce par consentement mutuel avec éléments d'extranéité/Convention de divorce par consentement mutuel avec éléments d'extranéité.md";
import n17 from "./templates/modeles-cnb/2023/Convention de divorce par consentement mutuel avec éléments d'extranéité/_Notes.md";
import m18 from "./templates/modeles-cnb/2024/Conclusions aux fins de nullité des réquisitions d'accès aux données de connexion/Conclusions aux fins de nullité des réquisitions d'accès aux données de connexion.md";
import n18 from "./templates/modeles-cnb/2024/Conclusions aux fins de nullité des réquisitions d'accès aux données de connexion/_Notes.md";
import m19 from "./templates/modeles-cnb/2026/Convention d'honoraires - honoraire fixe et honoraire de résultat/Convention d'honoraires - honoraire fixe et honoraire de résultat.md";
import n19 from "./templates/modeles-cnb/2026/Convention d'honoraires - honoraire fixe et honoraire de résultat/_Notes.md";
import m20 from "./templates/modeles-cnb/2026/Convention d'honoraires - tarif horaire et honoraire de résultat/Convention d'honoraires - tarif horaire et honoraire de résultat.md";
import n20 from "./templates/modeles-cnb/2026/Convention d'honoraires - tarif horaire et honoraire de résultat/_Notes.md";
import m21 from "./templates/modeles-cnb/2026/Convention d'honoraires en présence d'une protection juridique/Convention d'honoraires en présence d'une protection juridique.md";
import n21 from "./templates/modeles-cnb/2026/Convention d'honoraires en présence d'une protection juridique/_Notes.md";
import m22 from "./templates/modeles-cnb/2026/Convention d'instruction simplifiée entre avocats devant la cour d'appel/Convention d'instruction simplifiée entre avocats devant la cour d'appel.md";
import n22 from "./templates/modeles-cnb/2026/Convention d'instruction simplifiée entre avocats devant la cour d'appel/_Notes.md";
import m23 from "./templates/modeles-cnb/2026/Convention d'instruction simplifiée entre avocats devant le tribunal judiciaire/Convention d'instruction simplifiée entre avocats devant le tribunal judiciaire.md";
import n23 from "./templates/modeles-cnb/2026/Convention d'instruction simplifiée entre avocats devant le tribunal judiciaire/_Notes.md";
import m24 from "./templates/modeles-cnb/2026/Convention de désignation d'un technicien/Convention de désignation d'un technicien.md";
import n24 from "./templates/modeles-cnb/2026/Convention de désignation d'un technicien/_Notes.md";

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
 * Ajouter un modèle : son dossier dans templates/modeles-cnb/<année>/<acte>/ (`<acte>.md` et `_Notes.md`), puis
 * son import et une ligne dans CNB_MODELES. Noms courts : le chemin complet dans le coffre doit rester sous
 * 260 caractères (Windows).
 */

export interface ProvidedFile {
  /** Chemin relatif au dossier des modèles d'actes. */
  rel: string;
  content: string;
}

/** Un modèle et sa note : `CNB/<année>/<acte>/<acte>.md` et `CNB/<année>/<acte>/_Notes.md`. */
const modele = (dir: string, content: string, notes: string): ProvidedFile[] => {
  const name = dir.slice(dir.lastIndexOf("/") + 1);
  return [
    { rel: `CNB/${dir}/${name}.md`, content },
    { rel: `CNB/${dir}/_Notes.md`, content: notes },
  ];
};

/** Modèles du CNB fournis (cnb.avocat.fr/modeles), par année de publication. */
export const CNB_MODELES: ProvidedFile[] = [
  ...modele("2020/Acte contresigné par avocats de constatation de faits", m0, n0),
  ...modele("2020/Acte contresigné par avocats de désignation d'un technicien", m1, n1),
  ...modele("2020/Assignation devant le juge des contentieux de la protection - chambre de proximité", m2, n2),
  ...modele("2020/Assignation devant le tribunal de commerce avec représentation obligatoire", m3, n3),
  ...modele("2020/Assignation devant le tribunal judiciaire avec représentation obligatoire", m4, n4),
  ...modele("2020/Assignation devant le tribunal judiciaire sans représentation obligatoire", m5, n5),
  ...modele("2020/Assignation en référé devant le juge des contentieux de la protection", m6, n6),
  ...modele("2020/Assignation en référé devant le président du tribunal de commerce", m7, n7),
  ...modele("2020/Assignation en référé devant le président du tribunal judiciaire", m8, n8),
  ...modele("2020/Constitution d'avocat devant le président du tribunal de commerce", m9, n9),
  ...modele("2020/Constitution d'avocat devant le président du tribunal judiciaire", m10, n10),
  ...modele("2020/Constitution d'avocat devant le tribunal de commerce", m11, n11),
  ...modele("2020/Constitution d'avocat devant le tribunal judiciaire", m12, n12),
  ...modele("2020/Convention de procédure participative aux fins de mise en état", m13, n13),
  ...modele("2020/Déclaration d'appel devant la cour d'appel", m14, n14),
  ...modele("2020/Requête devant le tribunal judiciaire - tribunal de proximité", m15, n15),
  ...modele("2023/Conclusions aux fins de comparution hors du box vitré", m16, n16),
  ...modele("2023/Convention de divorce par consentement mutuel avec éléments d'extranéité", m17, n17),
  ...modele("2024/Conclusions aux fins de nullité des réquisitions d'accès aux données de connexion", m18, n18),
  ...modele("2026/Convention d'honoraires - honoraire fixe et honoraire de résultat", m19, n19),
  ...modele("2026/Convention d'honoraires - tarif horaire et honoraire de résultat", m20, n20),
  ...modele("2026/Convention d'honoraires en présence d'une protection juridique", m21, n21),
  ...modele("2026/Convention d'instruction simplifiée entre avocats devant la cour d'appel", m22, n22),
  ...modele("2026/Convention d'instruction simplifiée entre avocats devant le tribunal judiciaire", m23, n23),
  ...modele("2026/Convention de désignation d'un technicien", m24, n24),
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

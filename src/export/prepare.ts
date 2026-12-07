import { placeholdersIn } from "../modeles";
import { ACTE_BODY } from "../pieces";
import { stripFrontmatter } from "../schema";

/**
 * Préparation du texte d'un acte avant rendu (export Word / PDF). Voir DESIGN.md, « Export des actes ».
 *  1. frontmatter retiré ;
 *  2. ligne interne « Fichier de l'acte : [[…]] » et emplacement « ajouter le contenu de l'acte ici » retirés ;
 *  3. commentaires `%% … %%` retirés ;
 *  4. une ligne qui ne contient QUE des espaces (blancs laissés pour l'huissier) devient un paragraphe vide (`&nbsp;`) ;
 *     une ligne vraiment vide garde son sens Markdown (séparateur de paragraphes) ;
 *  5. variables `{{…}}` restantes relevées (confirmation avant export).
 */

export interface PreparedActe {
  markdown: string;
  unresolved: string[];
}

const ACTE_PLACEHOLDER = ACTE_BODY.trim();

/** Ligne de la note qui n'est pas du contenu d'acte (lien interne vers le fichier propre, emplacement vide). */
function isInternalLine(line: string): boolean {
  const t = line.trim();
  return t === ACTE_PLACEHOLDER || /^Fichier de l'acte\s*:/.test(t);
}

/** Texte prêt à être rendu par Obsidian, et variables non résolues. (fonction pure, testée) */
export function prepareActeMarkdown(md: string): PreparedActe {
  const body = stripFrontmatter(md).replace(/%%[\s\S]*?%%/g, "");
  const lines: string[] = [];
  let fence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (!fence && isInternalLine(line)) continue;
    // blanc voulu : paragraphe vide isolé par des lignes vides (sinon il serait rattaché au paragraphe précédent)
    if (!fence && line.length > 0 && line.trim() === "") lines.push("", "&nbsp;", "");
    else lines.push(line);
  }
  const markdown = lines.join("\n").replace(/^\s*\n/, "").replace(/\s*$/, "\n");
  return { markdown, unresolved: placeholdersIn(markdown) };
}

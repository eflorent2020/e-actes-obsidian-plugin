/**
 * Représentation intermédiaire d'un acte exporté (Word / PDF), indépendante d'Obsidian et du format de sortie.
 * Construite par walk.ts (DOM rendu par Obsidian → ActeDocument), consommée par docx-fill.ts.
 * Voir DESIGN.md, « Export des actes ».
 */

export type Align = "left" | "center" | "right" | "justify";

export interface Run {
  /** Texte (espaces déjà normalisés). Vide pour un saut de ligne (`br`). */
  text: string;
  /** Saut de ligne dans le paragraphe (`<br>`). */
  br?: boolean;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  superscript?: boolean;
  subscript?: boolean;
  code?: boolean;
  /** Lien externe (http, https, mailto) ; les liens internes du coffre deviennent du texte. */
  href?: string;
}

export type Block =
  /** Titre de l'acte : premier titre centré de la note → style « Title » du modèle Word. */
  | { kind: "title"; runs: Run[]; align?: Align }
  | { kind: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; runs: Run[]; align?: Align }
  /** runs vide = paragraphe vide voulu (espace laissé en blanc). */
  | { kind: "paragraph"; runs: Run[]; align?: Align }
  /** Chaque élément contient des blocs (paragraphes, sous-listes). */
  | { kind: "list"; ordered: boolean; start?: number; items: Block[][] }
  | { kind: "table"; header: Run[][]; rows: Run[][][] }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "pagebreak" }
  | { kind: "rule" };

export interface ActeDocument {
  /** Propriétés du fichier Word (Fichier → Informations), pas affichées sur la page. */
  meta: { title: string; subject?: string };
  blocks: Block[];
  /** Éléments non exportés (images…), pour la notice et le journal. */
  ignored: string[];
}

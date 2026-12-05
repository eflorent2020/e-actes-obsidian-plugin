/**
 * Nettoyage des gabarits laissés dans les anciennes notes (2026-12-05 : les corps de notes ne contiennent plus de
 * tableau de bord, de gabarit vide ni de phrase d'aide ; voir DOSSIER_BODY, PROCEDURE_BODY, l'import REDACTES).
 *
 * Règle commune : on ne retire que ce qui est EXACTEMENT du gabarit. Une section dont le contenu, une fois retirés son
 * bloc ```base```, ses phrases d'aide connues et ses cases vides, n'est pas vide est gardée telle quelle ; une étiquette
 * (« **Points clés :** ») suivie de texte est gardée. Rien d'écrit à la main n'est perdu.
 * Réutilisable : `stripTemplateSections(texte, règles)` + `stripEmptyLabels(texte, étiquettes)`.
 */

export interface TemplateSection {
  /** Titre de la section (sans « ## »). */
  heading: string;
  /** Lignes de gabarit retirables (comparées après trim). */
  lines?: string[];
}

/** Sections du tableau de bord des anciens _Dossier.md (plugin et import REDACTES, toutes versions). */
export const DOSSIER_TEMPLATE_SECTIONS: TemplateSection[] = [
  { heading: "Prochaines étapes", lines: ["- [ ]"] },
  { heading: "Agenda" },
  {
    heading: "Procédures",
    lines: [
      "Chaque procédure a son n° RG et ses actes (un sous-dossier chacun, avec leur bordereau de pièces le cas échéant).",
      "Chaque procédure a son n° RG, ses actes et le registre de ses pièces (bordereaux = extraits, dans chaque acte).",
    ],
  },
  {
    heading: "Pièces",
    lines: [
      "Un sous-dossier par pièce dans `Pièces/` : la note `_Piece.md` et les fichiers (PDF, images, tableurs…, conversions OCR). Une pièce n'a pas de numéro : il est donné par le bordereau de chaque acte qui la communique.",
    ],
  },
  { heading: "Chronologie", lines: ["Voir [[Chronologie]]."] },
];

/** Étiquettes de synthèse vides des anciens _Dossier.md. */
export const DOSSIER_TEMPLATE_LABELS = ["**Objectifs du client :**", "**Points clés :**"];

/** Retire un bloc ```base``` … ``` (le premier) d'une liste de lignes. */
function withoutBaseBlock(lines: string[]): string[] {
  const a = lines.findIndex((l) => l.trim() === "```base");
  if (a < 0) return lines;
  const b = lines.findIndex((l, i) => i > a && l.trim() === "```");
  return b < 0 ? lines : [...lines.slice(0, a), ...lines.slice(b + 1)];
}

/** Supprime les sections qui ne contiennent que du gabarit. (fonction pure, testée) */
export function stripTemplateSections(md: string, rules: TemplateSection[]): string {
  let lines = md.split("\n");
  for (const rule of rules) {
    const start = lines.findIndex((l) => l.trim() === `## ${rule.heading}`);
    if (start < 0) continue;
    let end = lines.findIndex((l, i) => i > start && /^#{1,2} /.test(l));
    if (end < 0) end = lines.length;
    const rest = withoutBaseBlock(lines.slice(start + 1, end)).filter((l) => l.trim() && !(rule.lines ?? []).includes(l.trim()));
    if (rest.length) continue; // écrit à la main : on garde
    lines = [...lines.slice(0, start), ...lines.slice(end)];
  }
  return tidy(lines.join("\n"));
}

/**
 * Supprime les étiquettes vides : la ligne est exactement l'étiquette et ce qui suit, jusqu'à la prochaine étiquette,
 * le prochain titre, encadré (« > ») ou la fin, est vide. (fonction pure, testée)
 */
export function stripEmptyLabels(md: string, labels: string[]): string {
  const lines = md.split("\n");
  const isStop = (l: string) => /^#{1,6} /.test(l) || l.startsWith(">") || labels.includes(l.trim()) || /^\*\*[^*]+ :\*\*/.test(l.trim());
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (labels.includes(lines[i].trim())) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j >= lines.length || isStop(lines[j])) continue; // étiquette sans contenu
    }
    out.push(lines[i]);
  }
  return tidy(out.join("\n"));
}

/** Corps d'un ancien _Dossier.md sans le gabarit (sections du tableau de bord, étiquettes vides). (fonction pure) */
export function stripDossierTemplate(md: string): string {
  return stripEmptyLabels(stripTemplateSections(md, DOSSIER_TEMPLATE_SECTIONS), DOSSIER_TEMPLATE_LABELS);
}

/** Pas plus d'une ligne vide de suite (hors blocs de code), fin de fichier avec un seul saut de ligne. */
function tidy(md: string): string {
  const out: string[] = [];
  let fence = false;
  for (const l of md.split("\n")) {
    if (l.trim().startsWith("```")) fence = !fence;
    if (!fence && !l.trim() && out.length && !out[out.length - 1].trim()) continue;
    out.push(l);
  }
  return out.join("\n").replace(/\s*$/, "\n");
}

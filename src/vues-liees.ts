/**
 * Vues liées : sections de note qui listent, EN DIRECT, les notes d'un type qui pointent vers la note affichée.
 * Chaque section est un titre `## …` suivi d'un bloc ```base``` intégré : dans une base intégrée, `this` désigne la note
 * qui la contient ; le filtre `file.hasLink(this.file)` retient les notes qui ont un lien vers elle (propriétés ou texte).
 * Rien n'est recopié dans la note : la liste se met à jour seule (dossier créé, renommé, archivé…).
 *
 * Réutilisable : définir une vue avec `linkedView({...})` (type de note listé, colonnes, tri), puis
 *   - à la création d'une note : `linkedViewSection(vue)` dans son corps ;
 *   - sur des notes existantes : `withLinkedView(texte, vue, anciensTitres)` remplace la section (ou l'ajoute à la fin).
 * Utilisé par : fiches de personnes (DOSSIERS_LIES), fiches de juridictions (PROCEDURES_LIEES) — src/annuaire.ts ;
 * matières (ACTES_LIES) — src/catalogues.ts ; _Procédure.md (ACTES_DE_LA_PROCEDURE) — src/procedure.ts ;
 * modèles d'actes (ACTES_DU_MODELE) — src/modeles.ts.
 * L'import REDACTES (DATAMODEL/redactes_import.js) écrit les mêmes blocs : les garder alignés.
 */

export interface LinkedViewSpec {
  /** Titre de la section (sans « ## »). */
  heading: string;
  /** Nom de la vue (onglet de la base). */
  name: string;
  /** `type` des notes listées (un ou plusieurs). */
  type: string | string[];
  /** Cible explicite du filtre `file.hasLink` (chemin de note) ; sinon `this.file` (la note qui contient la base). */
  target?: string;
  /** Filtres Bases supplémentaires (ex. `statut == "à venir"`). */
  where?: string[];
  /** Formules Bases (nom → expression). */
  formulas?: Record<string, string>;
  /** Libellés des colonnes (propriété ou `formula.x` → libellé). */
  labels?: Record<string, string>;
  /** Colonnes, dans l'ordre. */
  order: string[];
  sort?: { property: string; direction: "ASC" | "DESC" }[];
}

export interface LinkedView extends LinkedViewSpec {
  /** Bloc ```base``` complet. */
  block: string;
}

const yamlStr = (s: string): string => (/^[\w.]+$/.test(s) ? s : JSON.stringify(s));

/** Construit une vue liée (bloc ```base``` compris). (fonction pure) */
export function linkedView(spec: LinkedViewSpec): LinkedView {
  const types = Array.isArray(spec.type) ? spec.type : [spec.type];
  const linkFilter = spec.target ? `file.hasLink("[[${spec.target}]]")` : "file.hasLink(this.file)";
  const l = ["```base", "filters:", "  and:", `    - '${types.map((t) => `type == "${t}"`).join(" || ")}'`, `    - ${linkFilter}`, ...(spec.where ?? []).map((w) => `    - '${w}'`)];
  if (spec.formulas && Object.keys(spec.formulas).length) {
    l.push("formulas:");
    for (const [k, v] of Object.entries(spec.formulas)) l.push(`  ${k}: ${JSON.stringify(v)}`);
  }
  if (spec.labels && Object.keys(spec.labels).length) {
    l.push("properties:");
    for (const [k, v] of Object.entries(spec.labels)) l.push(`  ${k}:`, `    displayName: ${yamlStr(v)}`);
  }
  l.push("views:", "  - type: table", `    name: ${yamlStr(spec.name)}`, "    order:", ...spec.order.map((o) => `      - ${o}`));
  if (spec.sort?.length) {
    l.push("    sort:");
    for (const s of spec.sort) l.push(`      - property: ${s.property}`, `        direction: ${s.direction}`);
  }
  l.push("```");
  return { ...spec, block: l.join("\n") };
}

/** Section complète : titre + bloc. (fonction pure) */
export const linkedViewSection = (v: LinkedView): string => `## ${v.heading}\n${v.block}\n`;

/** Lien « numéro intitulé » vers un `_Dossier.md` (formule Bases ; numéro seul si pas d'intitulé). */
const DOSSIER_LINK = 'file.asLink(if(intitule, numero_dossier + " " + intitule, numero_dossier))';

/** Dossiers qui citent la note (client, partie adverse, avocat, client associé…). Fiches de personnes. */
export const DOSSIERS_LIES = linkedView({
  heading: "Dossiers",
  name: "Dossiers liés",
  type: "dossier",
  formulas: { dossier: DOSSIER_LINK },
  labels: { "formula.dossier": "Dossier", matiere: "Matière", statut: "Statut", prochaine_audience: "Prochaine audience", prochaine_echeance: "Prochaine échéance" },
  order: ["formula.dossier", "matiere", "statut", "prochaine_audience", "prochaine_echeance"],
  sort: [{ property: "numero_dossier", direction: "DESC" }],
});

/** Audiences à venir devant la juridiction (propriété `juridiction` de l'audience). Fiches de juridictions. */
export const AUDIENCES_A_VENIR = linkedView({
  heading: "Audiences à venir",
  name: "Audiences à venir",
  type: "audience",
  where: ['statut == "à venir"'],
  labels: { date: "Date", heure: "Heure", objet: "Objet", dossier: "Dossier", procedure: "Procédure", salle: "Salle" },
  order: ["date", "heure", "objet", "dossier", "procedure", "salle"],
  sort: [{ property: "date", direction: "ASC" }],
});

/** Procédures qui citent la note (propriété `juridiction`…). Fiches de juridictions. */
export const PROCEDURES_LIEES = linkedView({
  heading: "Procédures",
  name: "Procédures liées",
  type: "procedure",
  formulas: { procedure: 'file.asLink(if(numero_rg, nature + " - RG " + numero_rg, nature))' },
  labels: { "formula.procedure": "Procédure", dossier: "Dossier", chambre: "Chambre", statut: "Statut", date_saisine: "Saisine" },
  order: ["formula.procedure", "dossier", "chambre", "statut", "date_saisine"],
  sort: [{ property: "date_saisine", direction: "DESC" }],
});

/**
 * Actes d'une procédure : parmi tous les actes du dossier (`<dossier>/Actes/`), ceux dont la propriété
 * `procedure` pointe vers la procédure affichée. Section « Actes » de _Procédure.md (indépendante de l'emplacement).
 */
export const ACTES_DE_LA_PROCEDURE = linkedView({
  heading: "Actes",
  name: "Actes de la procédure",
  type: ["acte"],
  order: ["date", "file.name", "type", "nature", "partie", "date_communication", "pieces"],
  sort: [{ property: "date", direction: "ASC" }],
});

/** Actes types qui citent la note (propriété `matieres`). Notes du catalogue des matières. */
export const ACTES_LIES = linkedView({
  heading: "Actes",
  name: "Actes de la matière",
  type: "type_acte",
  formulas: { acte: "file.asLink(code)" },
  labels: { "formula.acte": "Acte", description: "Description" },
  order: ["formula.acte", "description"],
  sort: [{ property: "code", direction: "ASC" }],
});

/**
 * Actes qui citent le modèle (propriété facultative `modele`, posée par « Appliquer un modèle à l'acte »).
 * Modèles d'actes (60 Documentation/Modèles/Actes/, src/modeles.ts). Titre distinct de « Actes » : le corps d'un
 * modèle peut contenir des titres de document ; la section est retirée du corps appliqué à l'acte (`templateBody`).
 */
export const ACTES_DU_MODELE = linkedView({
  heading: "Actes liés",
  name: "Actes liés",
  type: "acte",
  formulas: { acte: 'file.asLink(file.folder.split("/").slice(-1).join(""))' },
  labels: { "formula.acte": "Acte", date: "Date", nature: "Nature", partie: "Partie", dossier: "Dossier" },
  order: ["formula.acte", "date", "nature", "partie", "dossier"],
  sort: [{ property: "date", direction: "DESC" }],
});

/** Modèles d'actes qui citent l'acte type (propriété facultative `acte_type`). Notes du catalogue des actes types. */
export const MODELES_LIES = linkedView({
  heading: "Modèles",
  name: "Modèles liés",
  type: "documentation",
  formulas: { modele: "file.asLink()" },
  labels: { "formula.modele": "Modèle", nature: "Nature" },
  order: ["formula.modele", "nature"],
  sort: [{ property: "file.name", direction: "ASC" }],
});

/** Correspondances rattachées à l'acte (propriété facultative `acte` de la correspondance). */
const CORRESPONDANCE_ACTE_SPEC: LinkedViewSpec = {
  heading: "Correspondance",
  name: "Correspondances de l'acte",
  type: "correspondance",
  labels: { date_reception: "Reçu le", date_envoi: "Envoyé le", sens: "Sens", de: "De", objet: "Objet" },
  order: ["date_reception", "date_envoi", "sens", "de", "objet"],
  sort: [{ property: "date_reception", direction: "DESC" }],
};

/** Base des correspondances d'un acte, pour la note Correspondances.md du dossier d'acte : cible _Acte.md (et non this.file). */
export const correspondanceDeLActe = (acteNotePath: string): LinkedView => linkedView({ ...CORRESPONDANCE_ACTE_SPEC, target: acteNotePath });

/** Pièces d'une procédure : celles liées à un acte de cette procédure (propriété calculée `procedures` de la pièce). */
export const PIECES_DE_LA_PROCEDURE = linkedView({
  heading: "Pièces",
  name: "Pièces de la procédure",
  type: "piece",
  labels: { description: "Description", date_document: "Date du document", partie: "Partie", actes: "Actes" },
  order: ["description", "date_document", "partie", "actes"],
  sort: [{ property: "description", direction: "ASC" }],
});

/** Correspondances rattachées à une échéance (propriété facultative `echeance` de la correspondance). */
export const CORRESPONDANCE_DE_L_ECHEANCE = linkedView({
  heading: "Correspondance",
  name: "Correspondances de l'échéance",
  type: "correspondance",
  labels: { date_reception: "Reçu le", date_envoi: "Envoyé le", sens: "Sens", de: "De", objet: "Objet" },
  order: ["date_reception", "date_envoi", "sens", "de", "objet"],
  sort: [{ property: "date_reception", direction: "DESC" }],
});

/** Pièces rattachées à une échéance (propriété facultative `echeance` de la pièce). */
export const PIECES_DE_L_ECHEANCE = linkedView({
  heading: "Pièces",
  name: "Pièces de l'échéance",
  type: "piece",
  labels: { description: "Description", date_document: "Date du document", partie: "Partie", fichier_principal: "Fichier" },
  order: ["description", "date_document", "partie", "fichier_principal"],
  sort: [{ property: "date_document", direction: "ASC" }],
});

/** Ligne d'une ancienne liste générée (« - [[…/_Dossier|…]] »), sans rien d'autre. (fonction pure) */
export const isGeneratedListLine = (line: string): boolean => /^- \[\[[^\]|]+\/_Dossier\|[^\]]+\]\]$/.test(line.trim());

/**
 * Retire la section d'une vue liée (titre `## …`, bloc et annotations, jusqu'au titre suivant) : le corps d'un
 * modèle ne doit pas emporter sa vue « Actes liés » dans l'acte généré. Texte inchangé si la section est absente.
 * (fonction pure)
 */
export function stripLinkedView(md: string, v: LinkedView): string {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${v.heading}`);
  if (start < 0) return md;
  let end = lines.findIndex((l, i) => i > start && /^#{1,2} /.test(l));
  if (end < 0) end = lines.length;
  return [...lines.slice(0, start), ...lines.slice(end)].join("\n");
}

/**
 * Remplace la section de la vue (titre `## <heading>` ou l'un des `oldHeadings`) par le titre + le bloc ; l'ajoute à la
 * fin si aucune n'existe. Déjà à jour : texte inchangé. Dans l'ancienne section, les lignes générées
 * (`isGeneratedListLine`) disparaissent ; toute autre ligne (annotation à la main) est gardée sous le bloc.
 * (fonction pure, testée)
 */
export function withLinkedView(md: string, v: LinkedView, oldHeadings: string[] = []): string {
  const headings = [v.heading, ...oldHeadings];
  const lines = md.split("\n");
  const start = lines.findIndex((l) => headings.some((h) => l.trim() === `## ${h}`));
  const section = linkedViewSection(v);
  if (start < 0) return `${md.replace(/\s*$/, "")}\n\n${section}`;
  let end = lines.findIndex((l, i) => i > start && /^#{1,2} /.test(l));
  if (end < 0) end = lines.length;
  const old = lines.slice(start + 1, end);
  // bloc déjà présent : garder ce qui suit le bloc tel quel
  const inBlock = old.findIndex((l) => l.trim() === "```base");
  let kept: string[];
  if (inBlock >= 0) {
    const close = old.findIndex((l, i) => i > inBlock && l.trim() === "```");
    kept = close >= 0 ? old.slice(close + 1) : [];
  } else kept = old.filter((l) => !isGeneratedListLine(l));
  const keptText = kept.join("\n").trim();
  const replacement = (section + (keptText ? `\n${keptText}\n` : "")).replace(/\n$/, "").split("\n");
  const after = lines.slice(end);
  const out = [...lines.slice(0, start), ...replacement, ...(after.length ? ["", ...after] : [])].join("\n");
  return out.endsWith("\n") ? out : out + "\n";
}

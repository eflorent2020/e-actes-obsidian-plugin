import { Params, inputSchema, parseArgs } from "./args";
import type { Tool } from "./protocol";
import type { PisteClient } from "./piste";
import * as legifrance from "./legifrance";
import * as judilibre from "./judilibre";

/**
 * Outils MCP « droit français » exposés à l'assistant (Claudian) : Légifrance et Judilibre, via PISTE.
 * Les paramètres sont déclarés une seule fois, dans legifrance.ts / judilibre.ts (schéma montré à l'assistant ET
 * contrôle des arguments reçus, src/mcp/args.ts). Les descriptions disent à l'assistant quand utiliser chaque outil.
 */

/** Rappel de confidentialité commun (règle 6 d'AGENTS.md : secret professionnel). */
const CONFIDENTIEL =
  "La requête part vers un service public extérieur (PISTE) : n'y mettre AUCUN nom de client, de partie ni fait identifiant d'un dossier, seulement des notions juridiques, textes ou références.";

export const SERVER_INSTRUCTIONS = `Accès aux bases juridiques officielles françaises : Légifrance (codes, lois, décrets, JORF, conventions collectives, jurisprudence administrative et constitutionnelle) et Judilibre (décisions de la Cour de cassation, des cours d'appel, des tribunaux judiciaires et de commerce). Utiliser ces outils pour VÉRIFIER tout article ou toute décision cité (règle 5 : ne jamais inventer de droit). Citer l'identifiant (LEGIARTI…, numéro de pourvoi, ECLI) des sources utilisées. Pour contrôler toutes les références d'un acte ou d'une pièce d'une copie anonymisée (15 Bac à sable), utiliser verifier_references avec son chemin : le texte reste dans le coffre ; refusé hors du bac à sable. ${CONFIDENTIEL} Les quotas PISTE sont limités : pas de recherches en rafale, et ne pas réessayer après une erreur 429.`;

/** Outil dont les arguments sont convertis et contrôlés selon `params` avant `run`. */
export function tool<T>(name: string, title: string, description: string, params: Params, run: (args: T) => Promise<string>): Tool {
  return { name, title, description, inputSchema: inputSchema(params), run: (raw) => run(parseArgs<T>(params, raw)) };
}

export function droitTools(client: PisteClient, today: () => string): Tool[] {
  return [
    tool<legifrance.LegifranceSearch>(
      "legifrance_rechercher",
      "Légifrance : rechercher",
      `Recherche dans Légifrance (textes et jurisprudence publique). Renvoie les titres, identifiants et extraits. Exemples : article d'un code (fond=CODE_ETAT, code="Code civil", champ=NUM_ARTICLE, recherche="1240") ; notion dans un code (fond=CODE_ETAT, code="Code de procédure civile", recherche="délai d'appel") ; loi ou décret (fond=LODA_ETAT) ; Conseil d'État (fond=CETAT) ; Conseil constitutionnel (fond=CONSTIT) ; convention collective (fond=KALI). Pour la Cour de cassation, préférer judilibre_rechercher. Consulter ensuite le texte complet avec legifrance_consulter. ${CONFIDENTIEL}`,
      legifrance.SEARCH_PARAMS,
      (a) => legifrance.rechercher(client, a)
    ),
    tool<legifrance.LegifranceConsult>(
      "legifrance_consulter",
      "Légifrance : consulter un document",
      "Texte complet d'un document Légifrance par son identifiant : article (LEGIARTI…), section de code (LEGISCTA…), code ou loi entière (LEGITEXT…, très long : préférer l'article ou la section), décision (JURITEXT…, CETATEXT…, CONSTEXT…), JORF (JORFTEXT…), convention collective (KALITEXT…, KALIARTI…). Les textes longs sont renvoyés par tranches : rappeler avec « debut » pour la suite.",
      legifrance.CONSULT_PARAMS,
      (a) => legifrance.consulter(client, a, today())
    ),
    tool<judilibre.JudilibreSearch>(
      "judilibre_rechercher",
      "Judilibre : rechercher des décisions",
      `Recherche de décisions de justice judiciaires dans Judilibre (Cour de cassation par défaut ; cours d'appel, tribunaux judiciaires et de commerce sur demande). Renvoie la référence (juridiction, date, numéro), l'identifiant, le sommaire et des extraits. Lire ensuite la décision avec judilibre_decision. Les valeurs possibles des filtres sont données par judilibre_taxonomie. ${CONFIDENTIEL}`,
      judilibre.SEARCH_PARAMS,
      (a) => judilibre.rechercher(client, a)
    ),
    tool<{ article: string; code: string; chambre?: string[]; publication?: string[]; date_debut?: string; page?: number; taille?: number }>(
      "judilibre_citant_article",
      "Judilibre : décisions au visa d'un article",
      "Décisions de la Cour de cassation rendues au visa d'un article (zone « textes appliqués »), les plus récentes d'abord : interprétation actuelle d'un texte, jurisprudence contraire ou plus récente à opposer. Exemple : article=« L. 452-1 », code=« Code de la sécurité sociale », publication=[« b »].",
      {
        article: { type: "string", required: true, description: "Numéro de l'article : 1240, L. 452-1, R. 4624-42…" },
        code: { type: "string", required: true, description: "Nom du code, ex. « Code civil », « Code du travail »." },
        chambre: { type: "array", description: "Chambres (civ1, civ2, civ3, comm, soc, cr…)." },
        publication: { type: "array", description: "b : publiées au Bulletin seulement." },
        date_debut: { type: "string", date: true },
        page: { type: "integer", minimum: 0 },
        taille: { type: "integer", minimum: 1, maximum: 50, description: "Résultats (défaut 10)." },
      },
      (a) => judilibre.citantArticle(client, a)
    ),
    tool<{ question: string; chambre?: string[]; date_debut?: string; taille?: number }>(
      "jurisprudence_question",
      "Jurisprudence sur une question de droit",
      `Sur une question de droit (pas les faits du dossier), les décisions publiées au Bulletin les plus pertinentes ET les plus récentes de la Cour de cassation, pour apprécier un moyen : solution établie, évolution, revirement, jurisprudence contraire. Deux appels PISTE. Exemple : question=« faute inexcusable rechute indemnisation », chambre=[« civ2 »]. ${CONFIDENTIEL}`,
      {
        question: { type: "string", required: true, description: "Question de droit en mots-clés (notions, pas de noms)." },
        chambre: { type: "array", description: "Chambres (civ1, civ2, civ3, comm, soc, cr…)." },
        date_debut: { type: "string", date: true },
        taille: { type: "integer", minimum: 1, maximum: 20, description: "Décisions par liste (défaut 5)." },
      },
      (a) => judilibre.surQuestion(client, a)
    ),
    tool<{ id: string; debut?: number }>(
      "judilibre_decision",
      "Judilibre : lire une décision",
      "Texte intégral (pseudonymisé) d'une décision Judilibre par son identifiant (champ « id » des résultats de judilibre_rechercher, 24 caractères hexadécimaux), avec sommaire, thèmes et textes visés. Les décisions longues sont renvoyées par tranches : rappeler avec « debut » pour la suite.",
      judilibre.DECISION_PARAMS,
      (a) => judilibre.decision(client, a)
    ),
    tool<{ id: string; contexte?: string }>(
      "judilibre_taxonomie",
      "Judilibre : valeurs des filtres",
      "Valeurs possibles d'un filtre de judilibre_rechercher, avec leur libellé : chamber, type, solution, publication, formation, location (sièges des cours d'appel et tribunaux), jurisdiction, theme.",
      judilibre.TAXONOMY_PARAMS,
      (a) => judilibre.taxonomie(client, a)
    ),
  ];
}

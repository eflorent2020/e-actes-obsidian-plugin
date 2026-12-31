import { MATIERES } from "./schema";
import { defaultActionColor } from "./couleurs";

/**
 * Contenu de départ des catalogues Matières et Actes (créé par vault-init seulement dans un dossier neuf : un élément
 * supprimé par l'utilisateur ne revient jamais). Ensuite, le catalogue du coffre fait foi.
 */

/** Famille de chaque matière (liste MATIERES de schema.ts) ; « Divers » par défaut. */
const FAMILLES: [famille: string, matieres: string[]][] = [
  [
    "Famille et personnes",
    ["divorce", "garde", "succession", "séparation de corps", "après divorce", "pension alimentaire", "autorité parentale", "filiation", "adoption", "violences conjugales", "régimes matrimoniaux", "pacs et concubinage", "libéralités", "partage", "protection des majeurs", "état civil", "nationalité", "droit des étrangers"],
  ],
  [
    "Obligations et responsabilité",
    ["contrat", "assurances", "crédit", "surendettement", "consommation", "recouvrement", "voies d'exécution", "responsabilité civile", "dommage corporel", "responsabilité médicale", "accident de la circulation"],
  ],
  ["Immobilier", ["vente immobilière", "bail", "bail commercial", "bail rural", "copropriété", "construction", "troubles du voisinage", "saisie immobilière", "urbanisme", "expropriation"]],
  ["Travail et protection sociale", ["prud'hommes", "sécurité sociale", "accident du travail", "fonction publique"]],
  ["Affaires", ["droit des sociétés", "procédures collectives", "commercial", "concurrence", "propriété intellectuelle", "données personnelles", "fiscal"]],
  ["Pénal et public", ["pénal", "pénal des affaires", "pénal routier", "mineurs", "victimes", "administratif", "environnement"]],
];

export interface MatiereSeed {
  code: string;
  libelle: string;
  famille: string;
}

/** Une matière par valeur de MATIERES (même ordre). (fonction pure) */
export function matiereSeeds(): MatiereSeed[] {
  const famille = (m: string) => FAMILLES.find(([, l]) => l.includes(m))?.[0] ?? "Divers";
  return MATIERES.map((code) => ({ code, libelle: code.charAt(0).toUpperCase() + code.slice(1), famille: famille(code) }));
}

export interface ActeSeed {
  /** Nom de l'acte (code du catalogue, nom de la note). */
  code: string;
  description: string;
  /** Codes de matières (catalogue Matières). */
  matieres: string[];
}

const D = ["divorce"];
const SI = ["saisie immobilière"];

/** Liste fournie par l'utilisateur (2026-12-05), dédoublonnée : un doublon fusionne ses matières (description : la première). */
const ACTES_BRUTS: ActeSeed[] = [
  // divorce
  { code: "Assignation en divorce", description: "Saisir le juge aux affaires familiales (JAF) pour engager la procédure judiciaire.", matieres: D },
  { code: "Requête conjointe", description: "Saisir le juge lorsque les deux époux présentent ensemble leurs demandes, dans les cas prévus par la procédure.", matieres: D },
  { code: "Conclusions", description: "Présenter les demandes, les arguments juridiques et les prétentions de l'époux représenté.", matieres: D },
  { code: "Conclusions en réponse", description: "Répondre aux arguments et demandes de l'avocat adverse.", matieres: D },
  { code: "Conclusions récapitulatives", description: "Regrouper les demandes et arguments définitifs de l'avocat.", matieres: D },
  { code: "Conclusions d'incident", description: "Soumettre au juge une difficulté particulière pendant la procédure.", matieres: D },
  { code: "Bordereau de pièces", description: "Lister les documents communiqués à l'avocat adverse et au tribunal.", matieres: D },
  { code: "Communication de pièces", description: "Transmettre les justificatifs nécessaires à la défense du dossier.", matieres: D },
  { code: "Note en délibéré", description: "Apporter, avec l'autorisation du juge, des observations complémentaires après les débats.", matieres: D },
  { code: "Déclaration d'appel", description: "Contester une décision devant la cour d'appel, dans les conditions légales.", matieres: D },
  { code: "Requête aux fins de mesures provisoires", description: "Demander l'organisation temporaire de la vie des époux et des enfants.", matieres: D },
  { code: "Conclusions d'incident", description: "Demander une décision particulière au juge de la mise en état.", matieres: D },
  { code: "Requête aux fins d'expertise", description: "Solliciter une expertise, notamment patrimoniale ou familiale.", matieres: D },
  { code: "Conclusions sur incident", description: "Répondre à une demande incidente formulée par l'avocat adverse.", matieres: D },
  { code: "Demande de modification des mesures provisoires", description: "Solliciter une adaptation des mesures déjà fixées, lorsque les conditions le permettent.", matieres: D },
  { code: "Bordereau de communication de pièces", description: "", matieres: D },
  { code: "Conclusions accompagnées de pièces justificatives", description: "", matieres: D },
  { code: "Courriers officiels entre avocats", description: "", matieres: D },
  { code: "Sommations de communiquer des documents", description: "", matieres: D },
  { code: "Observations écrites", description: "", matieres: D },
  { code: "Demandes de report ou de renvoi d'audience", description: "", matieres: D },
  { code: "Convention de procédure participative aux fins de mise en état", description: "", matieres: D },
  { code: "Conclusions définitives", description: "", matieres: D },
  { code: "Conclusions de désistement", description: "Le cas échéant.", matieres: D },
  { code: "Déclaration d'appel", description: "", matieres: D },
  { code: "Conclusions d'appel", description: "", matieres: D },
  { code: "Conclusions en réponse devant la cour d'appel", description: "", matieres: D },
  { code: "Pourvoi en cassation", description: "Lorsque les conditions sont réunies.", matieres: D },
  { code: "Convention de divorce par consentement mutuel", description: "Rédigée par les avocats et signée par les époux et leurs avocats.", matieres: D },
  { code: "Avenants éventuels à la convention", description: "Dans les situations où ils sont juridiquement possibles.", matieres: D },
  { code: "Actes et formalités liés au dépôt de la convention chez le notaire", description: "", matieres: D },
  // enchères (vente sur saisie immobilière)
  { code: "Mandat d'enchérir", description: "Document par lequel le client autorise l'avocat à porter les enchères pour son compte.", matieres: SI },
  { code: "Pouvoir spécial d'enchérir", description: "Précise notamment l'identité du client, le bien concerné et le montant maximal autorisé.", matieres: SI },
  { code: "Attestation sur l'honneur", description: "Document relatif à la capacité légale de l'acquéreur.", matieres: SI },
  { code: "Récépissé de remise de garantie", description: "Justifie la remise du chèque de banque ou de la caution bancaire exigée.", matieres: SI },
  { code: "Consultation du cahier des conditions de vente", description: "Examen des conditions juridiques de la vente et des caractéristiques du bien.", matieres: SI },
  { code: "Portée des enchères", description: "L'avocat formule les enchères au nom de son client.", matieres: SI },
  { code: "Déclaration d'adjudication", description: "Formalisation du résultat lorsque son client remporte les enchères.", matieres: SI },
  { code: "Procès-verbal d'adjudication", description: "Acte constatant l'adjudication du bien.", matieres: SI },
  { code: "Signification du jugement d'adjudication", description: "Selon les formalités applicables.", matieres: SI },
  { code: "Déclaration de l'identité de l'adjudicataire", description: "Si nécessaire.", matieres: SI },
  { code: "Suivi du paiement du prix d'adjudication", description: "", matieres: SI },
  { code: "Suivi du paiement des frais préalables et des droits de mutation", description: "", matieres: SI },
  { code: "Publication du titre de propriété au service de la publicité foncière", description: "", matieres: SI },
  { code: "Procédure de surenchère", description: "Si elle est engagée.", matieres: SI },
  { code: "Procédure de réitération des enchères", description: "En cas de défaillance de l'adjudicataire, selon les conditions légales.", matieres: SI },
  // ventes (saisie immobilière, côté créancier poursuivant)
  { code: "Commandement de payer valant saisie immobilière", description: "Acte préparant la saisie du bien, délivré par commissaire de justice à la demande du créancier.", matieres: SI },
  { code: "Assignation à comparaître à l'audience d'orientation", description: "Faire convoquer le débiteur devant le juge de l'exécution.", matieres: SI },
  { code: "Conclusions", description: "Présenter les demandes et arguments du créancier.", matieres: SI },
  { code: "Cahier des conditions de vente", description: "Fixer les conditions juridiques de la vente aux enchères.", matieres: SI },
  { code: "Requête aux fins de publicité", description: "Effectuer les formalités nécessaires à la publicité de la vente.", matieres: SI },
  { code: "Conclusions d'incident", description: "Soumettre une difficulté procédurale au juge.", matieres: SI },
  { code: "Réquisition de vente", description: "Demander la poursuite de la vente selon les conditions applicables.", matieres: SI },
  { code: "État de frais", description: "Détailler les frais engagés dans la procédure.", matieres: SI },
];

/** Actes de départ, dédoublonnés par nom (casse ignorée) ; matières fusionnées, première description non vide. (fonction pure) */
export function acteSeeds(): ActeSeed[] {
  const out: ActeSeed[] = [];
  for (const a of ACTES_BRUTS) {
    const prev = out.find((x) => x.code.toLowerCase() === a.code.toLowerCase());
    if (!prev) out.push({ ...a, matieres: [...a.matieres] });
    else {
      for (const m of a.matieres) if (!prev.matieres.includes(m)) prev.matieres.push(m);
      if (!prev.description) prev.description = a.description;
    }
  }
  return out;
}

/** Actions de départ du catalogue (60 Documentation/Actions/), dans un coffre neuf : code = libellé, action d'agenda. */
export const ACTIONS_DEPART = [
  "A Faire", "A Penser", "A Préparer", "Absent", "Acheter", "Vente", "Appeler", "Assigner", "Quid", "Commission",
  "Écrire", "Délibérer", "Dépôt", "Dire", "Étude", "Facture", "Frais", "Mise au rôle", "Notifier", "Permanence",
  "Publier", "Rappel", "Rendez-vous", "Suivre Règlement", "Suivre Règlement AJ", "Rendez-vous Expertise",
  "Rendez-vous téléphonique", "Rendez-vous Extérieur", "Saisie", "Signifier", "Sommation de communiquer", "Sortir dossier",
];

/** Actions de départ, par ordre alphabétique (français, sans tenir compte des accents ni de la casse). (fonction pure) */
export function actionSeeds(): { code: string; libelle: string; agenda: boolean; couleur?: string }[] {
  return [...ACTIONS_DEPART]
    .sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }))
    .map((code) => ({ code, libelle: code, agenda: true, ...(defaultActionColor(code) ? { couleur: defaultActionColor(code)! } : {}) }));
}

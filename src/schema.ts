/**
 * Schéma des propriétés (frontmatter) par type de note — la référence des propriétés.
 * AGENTS.md du coffre reste la règle.
 * Une valeur autorisée se désigne par « type.propriété » (ex. `dossier.statut`) : le même nom de clé
 * peut avoir un vocabulaire différent selon le type de note (statut d'un dossier ≠ statut d'une échéance).
 */

import { ETAT_PAIEMENT, STATUT_AUDIENCE, STATUT_DOSSIER, STATUT_ECHEANCE, STATUT_FACTURE, STATUT_PROCEDURE } from "./vocabulaire";

export type FieldKind = "text" | "enum" | "date" | "datetime" | "link" | "list" | "number" | "checkbox" | "color";

/** H = saisie humaine, P = calculée par le plugin, I = posée à l'import. */
export type Owner = "H" | "P" | "I";

export interface FieldDef {
  kind: FieldKind;
  owner: Owner;
  /** Valeurs proposées (enum). */
  values?: string[];
  /** Enum : true = valeurs libres acceptées en plus de la liste. */
  open?: boolean;
  /** Valeurs proposées lues dans un réglage (une par ligne), pas dans le schéma : contrôlées par checks.ts, choisies par
   * src/person-picker.ts (ex. mode_honoraires ← réglage « Modes d'honoraires »). */
  valuesSetting?: "modesHonoraires";
  /** Valeurs proposées : codes des notes d'un catalogue (ex. matiere ← 60 Documentation/Matières) ; contrôlées par
   * checks.ts, choisies par src/person-picker.ts et la fenêtre « Nouveau dossier ». */
  valuesCatalogue?: "matieres";
  /** Valeurs ou liens tirés des notes de ce dossier (clé de réglage, résolue à l'exécution). */
  from?: "people" | "clients" | "adverses" | "avocats" | "intervenants" | "courts" | "actions" | "modeles" | "actes";
  default?: string | number | boolean | string[] | number[];
  required?: boolean;
  /** Obligatoire seulement si une autre clé a l'une de ces valeurs (ex. identité d'une personne : client/adverse). */
  requiredWhen?: { key: string; values: string[] };
  /** La propriété n'existe que si une autre clé a l'une de ces valeurs (ex. état civil et domicile d'une personne :
   * client / adverse). Sinon elle n'est ni écrite, ni exigée, ni contrôlée ; présente et vide, elle est signalée
   * (correction : la retirer). */
  onlyWhen?: { key: string; values: string[] };
  /** Clé écrite seulement si elle a une valeur (ex. date_a_verifier, propriétés du plugin). */
  optional?: boolean;
  /**
   * Avec `optional` : écrite VIDE dans les nouvelles notes (sa ligne est dans le panneau Propriétés, prête à remplir),
   * sans être exigée des notes existantes (ex. `commissaire_justice` d'un acte).
   */
  seeded?: boolean;
  pattern?: RegExp;
  patternHint?: string;
  /** Lien : un texte simple est aussi accepté (ex. partie adverse sans fiche, `nous`, adresse email). */
  allowText?: boolean;
}

/**
 * Modèle : dossier (affaire) 1 ── 0..n procédure (1 procédure = 1 n° RG, une juridiction)
 *          dossier 1 ── 0..n pièce   : Pièces/<pièce>/ = un sous-dossier par pièce (note `piece` + PDF, image, OCR…), SANS numéro
 *          dossier 1 ── 0..n acte    : acte hors procédure, <dossier>/Actes/<acte>/ ;
 *          procédure 1 ── 0..n acte  : acte de la procédure, <dossier>/Procédures/<procédure>/Actes/<acte>/ ; sa propriété
 *                                      `procedure` est cette procédure (un acte de procédure rangé dans <dossier>/Actes/ est signalé).
 *                                      UN DOSSIER par acte : _Acte.md (propriétés + contenu), Bordereau des pièces.md (bordereau),
 *                                      Correspondances.md (base), fichier propre (PDF…).
 *          acte 0..1 ── 1 modèle     : lien facultatif `modele` vers une note de 60 Documentation/Modèles/Actes (posé par
 *                                      « Appliquer un modèle à l'acte ») ; le modèle affiche ses actes (vue liée « Actes liés »).
 *          modèle 0..1 ── 1 acte type : lien facultatif `acte_type` vers le catalogue 60 Documentation/Actes ;
 *                                      l'acte type affiche ses modèles (vue liée « Modèles »).
 *          acte 1 ── 0..n pièce      : BORDEREAU = `pieces` (liste ordonnée) + tableau numéroté « ## Pièces » de la note
 *                                      Bordereau des pièces.md, posé par « Communiquer des pièces… » (créé vide).
 *          pièce 0..n ── 0..n acte / procédure : propriétés CALCULÉES `actes` / `procedures` (une pièce sert plusieurs actes).
 *          correspondance 0..1 ── 1 acte / dossier / procédure : liens facultatifs (`acte`, `dossier`, `procedure`).
 */
export type NoteType =
  | "dossier"
  | "procedure"
  | "acte"
  | "bordereau"
  | "piece"
  | "personne"
  | "juridiction"
  | "echeance"
  | "audience"
  | "correspondance"
  | "note"
  | "chronologie"
  | "facturation"
  | "facture"
  | "reglement"
  | "temps"
  | "documentation"
  | "action"
  | "delai"
  | "matiere"
  | "type_acte"
  | "jurisprudence";

export type TypeSchema = Record<string, FieldDef>;

const h = (kind: FieldKind, extra: Partial<FieldDef> = {}): FieldDef => ({ kind, owner: "H", ...extra });
const p = (kind: FieldKind, extra: Partial<FieldDef> = {}): FieldDef => ({ kind, owner: "P", optional: true, ...extra });
const imp = (kind: FieldKind, extra: Partial<FieldDef> = {}): FieldDef => ({ kind, owner: "I", optional: true, ...extra });

const DOSSIER_LINK = h("link");
const PROCEDURE_LINK = h("link");
const TAGS = h("list", { default: [] });

/** Identité d'une personne (civilité, prénom, nom) : exigée seulement pour les parties au dossier (client / adverse /
 * partie adverse). Leur état civil et leur domicile n'existent que pour elles (`onlyWhen`). */
const PARTIE: { key: string; values: string[] } = { key: "role", values: ["client", "adverse", "partie adverse"] };
const IDENTITE_PERSONNE: FieldDef["requiredWhen"] = PARTIE;
const AVOCAT: { key: string; values: string[] } = { key: "role", values: ["avocat"] };
/** Enfants d'une partie (prénoms facultatifs `enfant_1_prenoms` … `enfant_5_prenoms` de sa fiche). */
export const ENFANTS = [1, 2, 3, 4, 5] as const;

/**
 * Matières (domaine du dossier), liste FERMÉE. Les 13 premières valeurs sont celles d'origine (ne pas les renommer :
 * des dossiers les utilisent). Reprise REDACTES (TYPAFF) : JAF → divorce/garde…, CPH → prud'hommes, VENTES → vente immobilière,
 * ADJUDICATION → saisie immobilière, ENVOI EN POSSESSION → succession, CREDIT → crédit, CONSEIL → conseil.
 */
export const MATIERES = [
  // valeurs d'origine
  "divorce",
  "garde",
  "succession",
  "contrat",
  "prud'hommes",
  "assurances",
  "crédit",
  "surendettement",
  "vente immobilière",
  "bail",
  "pénal",
  "conseil",
  "divers",
  // famille et personnes
  "séparation de corps",
  "après divorce",
  "pension alimentaire",
  "autorité parentale",
  "filiation",
  "adoption",
  "violences conjugales",
  "régimes matrimoniaux",
  "pacs et concubinage",
  "libéralités",
  "partage",
  "protection des majeurs",
  "état civil",
  "nationalité",
  "droit des étrangers",
  // obligations et responsabilité
  "responsabilité civile",
  "dommage corporel",
  "responsabilité médicale",
  "accident de la circulation",
  "consommation",
  "recouvrement",
  "voies d'exécution",
  // immobilier
  "bail commercial",
  "bail rural",
  "copropriété",
  "construction",
  "troubles du voisinage",
  "saisie immobilière",
  "urbanisme",
  "expropriation",
  // travail et protection sociale
  "sécurité sociale",
  "accident du travail",
  "fonction publique",
  // affaires
  "droit des sociétés",
  "procédures collectives",
  "commercial",
  "concurrence",
  "propriété intellectuelle",
  "données personnelles",
  "fiscal",
  // public, pénal et divers
  "administratif",
  "environnement",
  "pénal des affaires",
  "pénal routier",
  "mineurs",
  "victimes",
];

/**
 * Rôle du client dans une procédure, liste simple (sans distinguer la juridiction), ouverte : « Autre… » permet une saisie libre.
 * Un même rôle peut servir en plusieurs matières (ex. « requérant » en civil gracieux et devant le TA).
 */
export const ROLES_CLIENT = [
  // civil, commercial, prud'homal
  "demandeur", // engage le procès en première instance (assignation ou requête)
  "défendeur", // celui contre qui le procès est engagé ; aussi l'administration attaquée devant le TA
  "intervenant volontaire", // tiers qui rejoint spontanément une instance en cours
  "intervenant forcé", // tiers attrait par une partie
  "appelé en garantie", // ex. assureur, sous-traitant
  "requérant", // saisit le juge par requête (gracieux, mesures non contradictoires) ; recours devant le TA
  "tiers opposant", // conteste un jugement auquel il n'était pas partie
  // pénal
  "victime",
  "partie civile", // victime qui demande réparation
  "plaignant", // a déposé plainte, avant ou sans constitution de partie civile
  "mis en cause", // soupçonné au stade de l'enquête
  "gardé à vue",
  "suspect libre",
  "témoin assisté",
  "mis en examen",
  "prévenu", // tribunal de police ou correctionnel
  "accusé", // cour d'assises ou cour criminelle départementale
  "civilement responsable", // répond financièrement des dommages (parents, employeur)
  "condamné", // après jugement (aménagement de peine, JAP)
  "détenu",
  // administratif
  "intervenant", // tiers intéressé au maintien ou à l'annulation de la décision (ex. bénéficiaire d'un permis)
  // selon le stade du recours
  "appelant",
  "intimé", // peut former appel incident
  "demandeur au pourvoi", // Cour de cassation, Conseil d'État
  "défendeur au pourvoi",
  // exécution (JEX)
  "créancier poursuivant", // ou saisissant
  "débiteur saisi",
];

/** Natures de procédure : chacune reçoit son propre numéro (RG, pourvoi, parquet…) quand une juridiction est saisie. */
export const NATURES_PROCEDURE = [
  "référé", // TJ / président : un RG propre, distinct du fond
  "référé expertise", // mesure d'instruction avant tout procès
  "requête", // ordonnance sur requête (non contradictoire)
  "fond", // assignation ou requête au fond
  "divorce", // JAF : les mesures provisoires (AOMP) restent dans le même RG
  "après divorce", // JAF : modification de résidence, pension… nouveau RG
  "appel", // cour d'appel : RG propre à la cour (+ n° Portalis)
  "appel à bref délai", // appel d'ordonnance de référé, de mesures provisoires…
  "pourvoi", // Cour de cassation : numéro de pourvoi (format 26-12.345)
  "opposition", // contre un jugement par défaut / une injonction de payer
  "injonction de payer", // requête puis ordonnance, RG propre
  "exécution", // JEX : contestation de saisie, délais de grâce
  "saisie immobilière", // JEX : orientation, adjudication
  "expertise", // suivi par le contrôle des expertises (parfois RG distinct)
  "prud'hommes", // CPH : conciliation puis jugement dans le même RG
  "surendettement", // commission (n° de dossier BdF) puis recours devant le juge
  "partage judiciaire",
  "pénal", // plainte, partie civile : n° de parquet ou d'instruction
  "procédure participative", // conventionnelle : pas de RG avant homologation
  "médiation",
];

/** Natures d'acte : tout ce qui s'insère dans une procédure. */
export const NATURES_ACTE = [
  "assignation",
  "requête",
  "déclaration d'appel",
  "constitution",
  "conclusions",
  "conclusions récapitulatives",
  "conclusions d'incident",
  "communication de pièces", // l'acte se réduit à son bordereau
  "sommation de communiquer",
  "demande de renvoi",
  "message RPVA", // échange avec le greffe ou le confrère via le RPVA
  "avis du greffe", // convocation, avis de fixation, calendrier
  "calendrier de procédure",
  "ordonnance de mise en état",
  "ordonnance de clôture",
  "ordonnance sur mesures provisoires",
  "ordonnance de référé",
  "jugement",
  "arrêt",
  "signification", // acte de commissaire de justice
  "dires à expert",
  "rapport d'expertise",
  "note en délibéré",
  "dossier de plaidoirie",
  "désistement",
  "mémoire", // cassation
  "acte d'avocat", // acte sous signature privée contresigné par avocats (modèles du CNB)
  "convention", // procédure participative, instruction conventionnelle, divorce par consentement mutuel
  "convention d'honoraires",
];

/** Types de juridiction (fiche de 60 Documentation/Juridictions/, propriété `type_juridiction` ; liste ouverte). */
export const TYPES_JURIDICTION = [
  "cour d'appel",
  "tribunal judiciaire",
  "tribunal de proximité",
  "conseil de prud'hommes",
  "tribunal de commerce",
  "tribunal administratif",
  "cour administrative d'appel",
  "Cour de cassation",
  "Conseil d'État",
  "autre",
];

/** Natures d'une facture (liste fermée). */
export const NATURES_FACTURE = ["facture", "provision", "avoir"];
/** Modes de règlement (liste ouverte). */
export const MODES_REGLEMENT = ["virement", "chèque", "carte", "CARPA", "espèces", "prélèvement"];

export const SCHEMA: Record<NoteType, TypeSchema> = {
  dossier: {
    numero_dossier: h("text", { required: true, pattern: /^\d{4}-\d{3,4}$/, patternHint: "AAAA-NNN" }),
    matiere: h("enum", { valuesCatalogue: "matieres" }), // code d'une note du catalogue des matières (60 Documentation/Matières)
    statut: h("enum", { values: Object.values(STATUT_DOSSIER), default: STATUT_DOSSIER.OUVERT, required: true }),
    intitule: h("text"), // = nom du dossier sans le numéro (« Client c. Adversaire ») ; le nom du dossier fait foi pour les liens
    // personnes : choisies dans l'annuaire (src/person-picker.ts : bouton du panneau Propriétés, commandes « Dossier : choisir … »)
    avocat_charge: h("link", { from: "avocats" }), // lien vers la fiche de l'avocat du cabinet en charge (40 Personnes/Avocats)
    client: h("link", { from: "clients", required: true }),
    clients_associes: h("list", { from: "clients", default: [] }), // liens vers les autres clients (dossier à plusieurs clients)
    partie_adverse: h("link", { from: "adverses", allowText: true }),
    avocat_adverse: h("link", { from: "avocats" }),
    autres_adverses: h("list", { from: "adverses", default: [] }), // liens vers les autres parties adverses
    tiers: h("list", { from: "intervenants", default: [] }), // liens vers les autres intervenants (experts, notaires…)
    prochaine_audience: p("date", { optional: false }),
    prochaine_echeance: p("date", { optional: false }), // CALCULÉ : échéance à venir la plus proche
    echeance_en_retard: p("date", { optional: false }), // CALCULÉ : échéance dépassée non faite la plus ancienne
    ouverture: h("date", { required: true }),
    // honoraires
    mode_honoraires: h("enum", { open: true, valuesSetting: "modesHonoraires" }), // liste du réglage « Modes d'honoraires »
    montant_forfait: h("number", { required: true, requiredWhen: { key: "mode_honoraires", values: ["forfait"] } }), // € HT, obligatoire au forfait
    taux_horaire: h("number", { required: true, requiredWhen: { key: "mode_honoraires", values: ["horaire"] } }), // € HT, obligatoire à l'heure
    aj_numero: h("text", { required: true, requiredWhen: { key: "mode_honoraires", values: ["aide juridictionnelle"] } }), // n° de décision d'AJ, obligatoire à l'aide juridictionnelle
    facture_total_ht: p("number"), // CALCULÉ : total HT des factures émises du dossier (avoirs déduits)
    regle_total: p("number"), // CALCULÉ : total des règlements du dossier
    reste_du: p("number"), // CALCULÉ : reste dû des factures émises du dossier
    tags: TAGS,
    cote_archive: h("text"), // cote d'archive (dossiers clos repris) ; en dernier
  },
  procedure: {
    dossier: h("link", { required: true }),
    nature: h("enum", { open: true, values: NATURES_PROCEDURE, required: true }),
    juridiction: h("link", { from: "courts" }),
    chambre: h("text"), // formation, cabinet du JAF, chambre de la cour
    numero_rg: h("text"), // RG « AA/NNNNN » ; pourvoi « AA-NN.NNN » ; vide tant que non attribué
    numero_portalis: h("text", { optional: true }), // cour d'appel
    role_client: h("enum", { values: ROLES_CLIENT, open: true }), // liste proposée + « Autre… » (saisie libre)
    avocat_adverse: h("link", { from: "avocats" }), // peut changer d'une procédure à l'autre (postulant en appel…)
    date_saisine: h("date"), // facultative : souvent inconnue à l'ouverture de la procédure
    acte_introductif: h("link"),
    procedure_parente: h("link"), // appel → fond, pourvoi → appel, exécution → jugement
    statut: h("enum", { values: Object.values(STATUT_PROCEDURE), default: STATUT_PROCEDURE.EN_COURS, required: true }),
    date_decision: h("date"),
    decision: h("link"),
    tags: TAGS,
  },
  acte: {
    dossier: DOSSIER_LINK,
    procedure: h("link"), // facultative : un acte peut ne relever d'aucune procédure (mise en demeure, convention…)
    nature: h("enum", { open: true, values: NATURES_ACTE, required: true }),
    partie: h("enum", { values: ["nous", "adverse", "juridiction", "tiers"], required: true }),
    numero: h("number"), // conclusions n°…
    date: h("date", { required: true }),
    date_communication: h("date"), // notification RPVA, signification, dépôt
    mode_communication: h("enum", { open: true, values: ["RPVA", "signification", "LRAR", "remise au greffe", "courriel", "audience"] }),
    modele: h("link", { optional: true, from: "modeles" }), // facultatif : modèle du cabinet appliqué au corps (baguette) ; le modèle affiche ses actes (« Actes liés »)
    // facultatif : commissaire de justice (ex-huissier) qui signifie ou dresse l'acte — fiche de 40 Personnes/Experts et
    // intervenants (rôle « commissaire de justice »), choisie par autocomplétion (person-picker.ts)
    commissaire_justice: h("link", { optional: true, seeded: true, from: "intervenants" }),
    tags: TAGS,
  },
  /**
   * Bordereau de pièces d'un acte — note « Bordereau des pièces.md » dans le dossier d'acte (Actes/<acte>/).
   * Porte la liste `pieces` (ordonnée) + le tableau numéroté « ## Pièces » du corps, posés par « Communiquer des pièces… ».
   * Créé VIDE automatiquement à la création de l'acte. C'est le bordereau qui numérote (règle 3).
   */
  bordereau: {
    dossier: h("link", { required: true }),
    procedure: h("link"), // celle de l'acte (vide si l'acte est hors procédure)
    acte: h("link", { required: true }), // lien vers _Acte.md du même dossier
    date_communication: h("date"),
    pieces: h("list", { default: [] }), // liens vers les notes de pièce du dossier, dans l'ordre des numéros ; le tableau du corps fait foi
    tags: TAGS,
  },

  /**
   * Pièce : note `_Piece.md` dans son sous-dossier Pièces/<pièce>/, à côté de ses fichiers (un ou plusieurs PDF, images,
   * tableurs, autres) et des conversions produites par d'autres plugins (images → PDF → OCR JSON).
   * Pas de numéro : il est porté par le bordereau.
   */
  piece: {
    dossier: h("link", { required: true }),
    partie: h("enum", { values: ["nous", "adverse"], open: true, required: true }), // qui produit la pièce ; « Autre… » : saisie libre (tiers, intervenant…)
    nom: h("text", { optional: true }), // nom de la pièce, affiché (lien) dans le tableau du bordereau ; posé à la création (= description) ; à défaut, le nom du dossier de la pièce
    description: h("text", { required: true }),
    date_document: h("datetime"), // date et heure du document (AAAA-MM-JJTHH:mm) ; le nom du dossier de la pièce n'en garde que la date
    fichier_principal: h("link"), // le fichier communiqué / joint (en général le PDF) ; proposé par le contrôle
    localisation: h("text", { optional: true }), // coordonnées GPS « latitude, longitude » lues dans les métadonnées (photo) ; facultative
    outil_creation: h("text", { optional: true }), // appareil photo ou logiciel qui a créé / produit le PDF (métadonnées, xmp:CreatorTool)
    date_modification: h("date", { optional: true }), // date de modification du fichier (métadonnées)
    piece_auteur: h("text", { optional: true }), // auteur du PDF ou photographe (métadonnées)
    empreinte: imp("text"), // « sha256:<hex> » du fichier à la création de la pièce : intégrité ; ne pas modifier
    numerise_a: p("datetime"), // GÉRÉ PAR LE PLUGIN : date et heure de la numérisation (texte reconnu écrit dans la note : OCR, courriel converti) ; vide = pas encore numérisée
    echeance: h("link", { optional: true }), // échéance de l'agenda à laquelle la pièce est rattachée (la note d'échéance affiche ses pièces)
    actes: p("list", { optional: false, default: [] }), // CALCULÉ : actes (note `acte`) dont le bordereau liste cette pièce — une pièce sert plusieurs actes
    procedures: p("list", { optional: false, default: [] }), // CALCULÉ : procédures de ces actes (dédoublonnées)
    tags: TAGS,
  },
  personne: {
    role: h("enum", {
      open: true,
      values: ["client", "adverse", "avocat", "expert", "notaire", "commissaire de justice", "médiateur", "assureur", "organisme", "autre"],
    }),
    civilite: h("enum", { values: ["Monsieur", "Madame", "Maître"], required: true, requiredWhen: IDENTITE_PERSONNE }),
    prenom: h("text", { required: true, requiredWhen: IDENTITE_PERSONNE }),
    nom: h("text", { required: true, requiredWhen: IDENTITE_PERSONNE }),
    nom_naissance: h("text", { onlyWhen: PARTIE }),
    domicile_adresse_ligne1: h("text", { required: true, onlyWhen: PARTIE }),
    domicile_code_postal: h("text", { required: true, onlyWhen: PARTIE }),
    domicile_ville: h("text", { required: true, onlyWhen: PARTIE }),
    domicile_pays: h("text", { onlyWhen: PARTIE }),
    nationalite: h("text", { required: true, onlyWhen: PARTIE }),
    date_naissance: h("date", { required: true, onlyWhen: PARTIE }),
    naissance_ville: h("text", { required: true, onlyWhen: PARTIE }),
    naissance_departement: h("text", { onlyWhen: PARTIE }),
    naissance_pays: h("text", { onlyWhen: PARTIE }),
    profession: h("text", { onlyWhen: PARTIE }),
    // famille et organismes (facultatifs, écrits seulement s'ils ont une valeur) : variables des modèles d'actes
    // (convention de divorce…, src/modeles.ts identityValues)
    date_mariage: h("date", { optional: true, onlyWhen: PARTIE }),
    lieu_mariage: h("text", { optional: true, onlyWhen: PARTIE }),
    regime_matrimonial: h("text", { optional: true, onlyWhen: PARTIE }),
    numero_securite_sociale: h("text", { optional: true, onlyWhen: PARTIE }),
    numero_caf: h("text", { optional: true, onlyWhen: PARTIE }),
    ...Object.fromEntries(ENFANTS.map((n) => [`enfant_${n}_prenoms`, h("text", { optional: true, onlyWhen: PARTIE })])),
    email: h("text"),
    telephone: h("text"),
    adresse: h("text"),
    cabinet: h("text"),
    nature: h("enum", { values: ["physique", "morale"] }),
    // client professionnel (société, entrepreneur individuel) : identifiants de la facture électronique (facturx.ts) ;
    // facultatifs, vides pour un particulier
    siren: h("text", { optional: true, onlyWhen: { key: "role", values: ["client"] } }), // 9 chiffres
    tva_intracommunautaire: h("text", { optional: true, onlyWhen: { key: "role", values: ["client", "avocat"] } }), // FR + 11 caractères
    barreau: h("text"), // avocats
    vestiaire: h("text", { optional: true, seeded: true, onlyWhen: AVOCAT }), // vestiaire Palais ou n° de toque (actes : modèles du CNB)
    // personne morale (société, association) : variables des modèles d'actes (« La {{forme_juridique}} {{nom}}… ») ;
    // la dénomination est le `nom`, le siège social l'adresse de domicile
    forme_juridique: h("text", { optional: true, seeded: true, onlyWhen: { key: "nature", values: ["morale"] } }), // SAS, SARL, SCI…
    rcs_ville: h("text", { optional: true, seeded: true, onlyWhen: { key: "nature", values: ["morale"] } }), // greffe du RCS
    representant: h("text", { optional: true, seeded: true, onlyWhen: { key: "nature", values: ["morale"] } }), // organe : gérant, président…
    // avocat du cabinet : identité imprimée sur les factures quand sa fiche est celle de l'avocat par défaut
    // (src/cabinet.ts ; raison sociale = cabinet, rue = adresse) ; facultatives, écrites vides sur une fiche d'avocat
    code_postal: h("text", { onlyWhen: AVOCAT }),
    ville: h("text", { onlyWhen: AVOCAT }),
    siret: h("text", { onlyWhen: AVOCAT, pattern: /^\d{3} ?\d{3} ?\d{3} ?\d{5}$/, patternHint: "14 chiffres" }),
    iban: h("text", { onlyWhen: AVOCAT }),
    bic: h("text", { onlyWhen: AVOCAT }),
    site_internet: h("text", { onlyWhen: AVOCAT }), // site du cabinet (configuration initiale : mentions légales)
    formule_politesse: h("text"), // avocats
    tags: TAGS,
  },
  juridiction: {
    type_juridiction: h("enum", { values: TYPES_JURIDICTION, open: true }),
    formation: h("text"), // JAF, JEX, 2e ch. B… (une formation d'une juridiction : voir juridiction_parente)
    juridiction_parente: h("link", { from: "courts" }), // JAF Lyon → TJ Lyon
    cour_appel: h("link", { from: "courts" }), // ressort : TJ Lyon → CA Lyon
    adresse: h("text"), // numéro et voie
    code_postal: h("text", { pattern: /^\d{5}$/, patternHint: "5 chiffres" }),
    ville: h("text"),
    code_insee: h("text", { pattern: /^(\d{5}|2[AB]\d{3})$/, patternHint: "code commune INSEE, 5 caractères" }),
    greffe: h("text"),
    telephone: h("text"),
    email: h("text"),
    site_internet: h("text"),
    horaires: h("text"),
    communication: h("enum", { values: ["RPVA", "Télérecours", "courriel", "papier"], open: true }), // communication électronique des actes
    id_annuaire: h("text"), // identifiant de l'Annuaire de l'administration (Service-Public.fr), pour remettre la fiche à jour
    code_judilibre: h("text", { pattern: /^(ca_[a-z_]+|tj\d{5}|[a-z][a-z0-9_]*)$/, patternHint: "code Judilibre, ex. ca_lyon, tj69123" }),
    mis_a_jour_le: h("date"), // dernière mise à jour depuis l'annuaire officiel
    alias: h("list", { default: [] }), // autres libellés de la juridiction (ex. « TGI LYON JAF », « JAF »)
    tags: TAGS,
  },
  echeance: {
    dossier: DOSSIER_LINK,
    procedure: PROCEDURE_LINK,
    action: h("link", { optional: true, from: "actions", allowText: true }), // lien vers une note du catalogue des actions (60 Documentation/Actions/) ; un code libre (hors catalogue, anciennes échéances, import REDACTES) est accepté
    date: h("date", { required: true }),
    point_de_depart: h("date"),
    criticite: h("enum", { values: ["fatale", "importante", "interne"], default: "importante", required: true }),
    rappels: h("list"),
    statut: h("enum", { values: Object.values(STATUT_ECHEANCE), default: STATUT_ECHEANCE.A_FAIRE, required: true }),
    fait_le: h("date"),
    date_a_verifier: p("checkbox"),
    debut_alerte: p("date"),
    prochain_rappel: p("date"),
    tags: TAGS,
  },
  audience: {
    dossier: h("link", { required: true }),
    procedure: h("link", { required: true }), // une audience relève toujours d'une procédure

    date: h("date", { required: true }),
    heure: h("text", { pattern: /^\d{2}:\d{2}$/, patternHint: "HH:MM" }),
    // fiche de 60 Documentation/Juridictions (pas de texte libre) : reprise de la procédure, autocomplétion dans « Nouvelle audience »
    juridiction: h("link", { from: "courts" }),
    salle: h("text"),
    // liste ouverte : proposée par l'autocomplétion de « Nouvelle audience », saisie libre acceptée
    objet: h("enum", { open: true, values: ["plaidoirie", "AOMP", "mise en état", "délibéré", "médiation"] }),
    rappels: h("list"),
    statut: h("enum", { values: Object.values(STATUT_AUDIENCE), default: STATUT_AUDIENCE.A_VENIR, required: true }),
    renvoi_au: h("date"),
    renvoi_de: h("link", { optional: true }),
    debut_alerte: p("date"),
    prochain_rappel: p("date"),
    tags: TAGS,
  },
  correspondance: {
    dossier: DOSSIER_LINK,
    procedure: h("link", { optional: true }), // facultative (clé absente admise) : renseignée si l'échange relève d'une procédure (greffe, confrère)
    acte: h("link", { optional: true }), // facultatif : l'acte auquel l'échange se rattache (au plus un) ; une correspondance peut n'être liée à aucun acte. La note d'acte affiche ses correspondances
    echeance: h("link", { optional: true }), // facultatif : l'échéance de l'agenda à laquelle l'échange se rattache (au plus un)
    support: h("enum", { values: ["email", "courrier postal"], required: true }),
    sens: h("enum", { values: ["entrant", "sortant"], required: true }),
    date_reception: h("datetime"), // date et heure (AAAA-MM-JJTHH:mm)
    date_envoi: h("datetime"),
    de: h("link", { allowText: true }), // personne, juridiction, `nous` ou adresse
    a: h("list"),
    cc: h("list", { optional: true }),
    objet: h("text"),
    pieces_jointes: h("list", { optional: true }),
    en_reponse_a: h("link", { optional: true }), // facultatif : courriel d'origine (sa note _Correspondance) d'une réponse, posé par « Répondre »
    dictee: h("text", { optional: true }), // facultatif : identifiant de l'enregistrement Plaud dicté (skill dictee-correspondance)
    envoye: p("checkbox"),
    outlook_id: p("text"),
    outlook_prepare_le: p("text"),
    envoye_le: p("text"),
    copie_msg: p("link"),
    message_id: imp("text"), // en-tête MIME Message-ID (anti-doublon de l'import) ; ancien nom outlook_message_id, renommé au démarrage
    importe_le: imp("datetime"),
    dossier_suggere: imp("text"),
    raison_suggestion: imp("text"),
    tags: TAGS,
  },
  note: {
    dossier: DOSSIER_LINK,
    date: h("date"),
    participants: h("list"),
    tags: TAGS,
  },
  chronologie: {},
  /** Facturation/ du dossier : convention d'honoraires, temps passé (autres clés libres : mode, taux_horaire, provision…). */
  facturation: {
    dossier: DOSSIER_LINK,
    // facture créée par « Nouvelle facture » (clic droit sur Facturation/) ; facultatives : les notes REDACTES n'en ont pas
    date: h("date", { optional: true }),
    numero: h("text", { optional: true }),
    objet: h("text", { optional: true }),
    montant_ht: h("number", { optional: true }),
  },
  /**
   * Facture : UN DOSSIER par facture, Facturation/Factures/<facture>/ avec sa note _Facture.md (src/facturation.ts).
   * Brouillon (nom « Brouillon <objet> », sans numéro, modifiable ; montants recalculés depuis les tableaux « ## Lignes »
   * et « ## Débours » du corps) → émise (numéro AAAA-NNNN du registre du cabinet, figée : étape 2) → annulée (avoir).
   * Plusieurs destinataires possibles (époux, indivision) : `clients`.
   */
  facture: {
    dossier: DOSSIER_LINK,
    statut: h("enum", { values: Object.values(STATUT_FACTURE), default: STATUT_FACTURE.BROUILLON, required: true }),
    nature: h("enum", { values: NATURES_FACTURE, default: "facture", required: true }),
    // noms propres à la facture : le type d'une propriété est commun à tout le coffre dans Obsidian (`numero` d'un acte
    // est un nombre, `echeance` d'une pièce un lien)
    numero_facture: p("text"), // GÉRÉ PAR LE PLUGIN : attribué à l'émission (AAAA-NNNN, registre du cabinet), jamais saisi
    date: h("date"), // date d'émission (fixée à l'émission)
    clients: h("list", { from: "clients", required: true, default: [] }), // destinataires (liens) : un ou plusieurs
    objet: h("text", { required: true }),
    taux_tva: h("number", { default: 20 }), // 0 : franchise / exonération
    montant_ht: p("number"), // CALCULÉ : total des lignes (honoraires), tant que brouillon
    montant_tva: p("number"), // CALCULÉ
    montant_debours: p("number"), // CALCULÉ : débours (non soumis à TVA)
    montant_ttc: p("number"), // CALCULÉ : HT + TVA + débours
    provisions_deduites: h("list", { optional: true }), // facture définitive : provisions imputées (étape 4)
    avoir_de: h("link", { optional: true }), // avoir : facture d'origine (étape 4)
    date_echeance: h("date"), // date limite de paiement
    emise_a: p("datetime"), // GÉRÉ PAR LE PLUGIN (étape 2)
    empreinte: p("text"), // GÉRÉ PAR LE PLUGIN (étape 2)
    pdf: p("link"), // GÉRÉ PAR LE PLUGIN (étape 2)
    // CALCULÉS d'après les règlements imputés (src/facturation-reglements.ts), hors empreinte
    regle: p("number"),
    reste_du: p("number"),
    etat_paiement: p("enum", { values: Object.values(ETAT_PAIEMENT) }),
    derniere_relance: h("date", { optional: true }), // posée par « Relancer le client »
    relances: h("number", { optional: true }), // nombre de relances
    soldee_le: h("date", { optional: true }), // soldée sans encaissement (créance abandonnée) : reste dû 0, état « soldée » ; « Solder sans règlement »
    motif_solde: h("text", { optional: true }),
    tags: TAGS,
  },
  /** Règlement : une note par encaissement, Facturation/Règlements/<AAAA-MM-JJ> <mode> <montant>.md (imputations : étape 3). */
  reglement: {
    dossier: DOSSIER_LINK,
    date: h("date", { required: true }),
    montant: h("number", { required: true }),
    mode: h("enum", { values: MODES_REGLEMENT, open: true }),
    payeur: h("link", { from: "people", allowText: true }),
    reference: h("text"), // n° de chèque, libellé du virement, n° CARPA
    imputations: h("list", { default: [] }), // « [[2026-0042]]: 1200 » : facture → montant imputé (étape 3)
    tags: TAGS,
  },
  /** Temps passé du dossier : UNE note, Facturation/Temps passés.md ; lignes dans le tableau « ## Temps passé » du corps. */
  temps: {
    dossier: DOSSIER_LINK,
    non_facture_h: p("number"), // CALCULÉ : heures facturables non encore facturées
    non_facture_ht: p("number"), // CALCULÉ : × taux_horaire du dossier
    tags: TAGS,
  },
  /** 60 Documentation/ : barèmes, notes libres… (les catalogues ont leur type : action, delai).
   *  Les modèles d'actes (Modèles/Actes/, src/modeles.ts) sont des notes `documentation` : `acte_type` facultatif
   *  vers le catalogue des actes types ; l'acte type affiche ses modèles (vue liée « Modèles »). */
  documentation: {
    acte_type: h("link", { optional: true, from: "actes" }),
    // modèle de facture du cabinet (60 Documentation/Modèles/Factures/Facture.md, src/facturation-modele.ts)
    delai_paiement_jours: h("number", { optional: true }),
    mentions_facture: h("text", { optional: true }),
    message_relance: h("text", { optional: true }),
  },
  /** Catalogue des actions : une note par action dans le dossier du dossier `actionsFolder` (src/arborescence.ts) (repris de REDACTES ACTION). */
  action: {
    code: h("text", { required: true }), // valeur stockée dans la propriété `action` des échéances ; unique
    libelle: h("text"),
    agenda: h("checkbox", { default: false }), // action d'agenda (PLANNING de REDACTES)
    couleur: h("color", { optional: true }), // #rrggbb : calendrier de l'agenda, Actions.base (src/couleurs.ts ; COULAK de REDACTES)
    tags: TAGS,
  },
  /** Catalogue des matières : une note par matière dans le dossier du dossier `matieresFolder` (src/arborescence.ts) (amorcé avec MATIERES). */
  matiere: {
    code: h("text", { required: true }), // valeur de `matiere` d'un dossier (ex. « divorce »)
    libelle: h("text"),
    famille: h("text"), // regroupement (Famille et personnes, Immobilier…)
    tags: TAGS,
  },
  /** Catalogue des actes types : une note par acte dans le dossier du dossier `actesFolder` (src/arborescence.ts), liée à ses matières. */
  type_acte: {
    code: h("text", { required: true }), // nom de l'acte (ex. « Assignation en divorce ») ; ≠ note `acte` (acte déposé)
    description: h("text"),
    matieres: h("list", { default: [] }), // liens vers les notes du catalogue des matières
    tags: TAGS,
  },
  /** Fiches de jurisprudence : une note par décision dans `jurisprudenceFolder` (src/arborescence.ts), saisie à la main. */
  jurisprudence: {
    code: h("text", { required: true }), // référence courte « Cass. 2e civ., 2020-01-23, n° 18-19.080 » ; unique
    juridiction: h("text"),
    chambre: h("text"),
    date: h("date"),
    numero: h("text"), // pourvoi ou RG
    ecli: h("text"),
    solution: h("text"),
    publication: h("text"),
    source_id: h("text"), // identifiant Judilibre des fiches créées par une ancienne version ; ne pas modifier
    lien: h("text"),
    matieres: h("list", { default: [] }), // liens vers les notes du catalogue des matières
    tags: TAGS,
  },
  /** Catalogue des délais de procédure : une note par délai dans le dossier du dossier `delaisFolder` (src/arborescence.ts) (calcul des échéances). */
  delai: {
    code: h("text", { required: true }), // identifiant court, unique (ex. appel-refere) ; repris dans `nature` de l'échéance calculée
    libelle: h("text", { required: true }),
    duree: h("number", { required: true }),
    unite: h("enum", { values: ["jours", "semaines", "mois", "ans"], default: "mois", required: true }),
    depart: h("text"), // événement qui fait courir le délai (texte) ; ≠ point_de_depart (date) de l'échéance
    criticite: h("enum", { values: ["fatale", "importante", "interne"], default: "fatale", required: true }),
    fondement: h("text"), // article ou texte ; « À VÉRIFIER » tant qu'il n'est pas contrôlé
    tags: TAGS,
  },
};

/** Dossier des procédures dans une affaire. */
export const PROCEDURES_DIR = "Procédures";
/** Dossier des pièces de l'affaire (un sous-dossier par pièce). */
export const PIECES_DIR = "Pièces";
/**
 * Dossier des actes : un DOSSIER par acte (Actes/<acte>/). Un acte relève soit du dossier (<dossier>/Actes/), soit
 * d'une procédure (<dossier>/Procédures/<procédure>/Actes/) ; dans une procédure, sa propriété `procedure` est celle-là.
 */
export const ACTES_DIR = "Actes";

/** Notes du dossier d'acte (Actes/<acte>/), au nom fixe (comme _Dossier.md, _Procédure.md, _Piece.md). */
/** Note d'une procédure (Procédures/<procédure>/), au nom fixe. */
export const PROCEDURE_NOTE = "_Procédure.md";
export const ACTE_NOTE = "_Acte.md"; // propriétés de l'acte + contenu (sans pieces, sans ## Pièces ni ## Correspondance)
export const BORDEREAU_NOTE = "Bordereau des pièces.md"; // type bordereau : pieces + tableau numéroté (créé vide)
export const CORRESPONDANCE_NOTE = "Correspondances.md"; // note libre : base des correspondances pointant vers _Acte.md (pas de titre : le nom de la note suffit)

/**
 * Correspondance d'une affaire : un DOSSIER par courriel ou courrier (Correspondance/<correspondance>/), avec sa note
 * `_Correspondance.md`, le message d'origine (`original.eml` en IMAP, `original.msg` avec Outlook) et les pièces
 * jointes (images comprises), à plat.
 */
export const CORRESPONDANCE_DIR = "Correspondance";
export const CORRESPONDANCE_FOLDER_NOTE = "_Correspondance.md";
/** Nom (sans extension) du message d'origine dans le dossier d'une correspondance. */
export const ORIGINAL_MESSAGE = "original";

/** Facturation d'une affaire : Factures/<facture>/_Facture.md, Règlements/<règlement>.md, Temps passés.md. */
export const FACTURATION_DIR = "Facturation";
export const FACTURES_DIR = "Factures";
export const REGLEMENTS_DIR = "Règlements";
export const FACTURE_NOTE = "_Facture.md";
export const TEMPS_NOTE = "Temps passés.md";

/** Sous-dossiers créés pour chaque affaire (avec _Dossier.md, produit par le code). `{agenda}` = réglage. */
export const DOSSIER_SUBFOLDERS = [
  "{agenda}",
  ACTES_DIR,
  PROCEDURES_DIR,
  PIECES_DIR,
  CORRESPONDANCE_DIR,
  "Notes",
  FACTURATION_DIR,
  `${FACTURATION_DIR}/${FACTURES_DIR}`,
  `${FACTURATION_DIR}/${REGLEMENTS_DIR}`,
];

/** Sous-dossiers créés pour chaque procédure : ses actes (Procédures/<procédure>/Actes/<acte>/). */
export const PROCEDURE_SUBFOLDERS: string[] = [ACTES_DIR];

/** Nom du sous-dossier d'une pièce : « 2018-01-25 Livret de famille », « … (adverse) », « … (tiers) ». Pas de numéro. */
export const pieceName = (partie: string, description: string, dateDocument?: string): string =>
  `${dateDocument ? `${dateDocument.slice(0, 10)} ` : ""}${description}${partie && partie !== "nous" ? ` (${partie})` : ""}`;

/** Note de chaque pièce, au nom fixe (comme _Dossier.md, _Procédure.md). */
export const PIECE_NOTE = "_Piece.md";


/** Lien vers une pièce (sans guillemets) : « [[<dossier>/Pièces/<pièce>/_Piece|<texte>]] » ; texte = `label` (nom de la pièce), sinon le nom de son dossier. */
export const pieceLink = (caseFolder: string, pieceFolder: string, label?: string): string =>
  `[[${caseFolder}/${PIECES_DIR}/${pieceFolder}/_Piece|${(label ?? "").replace(/[[\]|#^]/g, " ").replace(/\s+/g, " ").trim() || pieceFolder}]]`;

/**
 * Lien vers la note d'acte _Acte.md (sans guillemets) : « [[<dossier>/Actes/<acte>/_Acte|<acte>]] », ou dans une
 * procédure « [[<dossier>/Procédures/<procédure>/Actes/<acte>/_Acte|<acte>]] ».
 */
export const acteLink = (caseFolder: string, acteFolder: string, procFolder: string | null = null): string =>
  `[[${caseFolder}/${procFolder ? `${PROCEDURES_DIR}/${procFolder}/` : ""}${ACTES_DIR}/${acteFolder}/_Acte|${acteFolder}]]`;

/** Catégorie d'un fichier de pièce d'après son nom ; les conversions OCR sont nommées « *.ocr.json ». */
export function fileFormat(name: string): "pdf" | "image" | "tableur" | "texte" | "ocr" | "autre" {
  const n = name.toLowerCase();
  if (/\.ocr\.json$/.test(n)) return "ocr";
  const ext = n.slice(n.lastIndexOf(".") + 1);
  if (ext === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "tif", "tiff", "bmp"].includes(ext)) return "image";
  if (["xls", "xlsx", "xlsm", "ods", "csv"].includes(ext)) return "tableur";
  if (["doc", "docx", "odt", "rtf", "txt"].includes(ext)) return "texte";
  return "autre";
}

/** Champs effectifs d'un type, dans l'ordre d'écriture. */
export function fieldsOf(type: NoteType): [string, FieldDef][] {
  return Object.entries(SCHEMA[type]);
}

/** Libellé « type.propriété » d'un champ. */
export const fieldId = (type: NoteType, key: string): string => `${type}.${key}`;

/** Valeurs fixes autorisées pour `type.propriété` (vide si champ libre ou dynamique). */
export function allowedValues(type: NoteType, key: string): string[] {
  return SCHEMA[type][key]?.values ?? [];
}

// ---------------------------------------------------------------- validation

const isEmpty = (v: unknown): boolean =>
  v === null || v === undefined || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);

export interface FieldIssue {
  key: string;
  problem: "required" | "enum" | "date" | "number" | "pattern";
  message: string;
}

/**
 * Problèmes de valeur d'après le schéma (obligatoire, liste fermée, date, nombre, format), sous forme structurée :
 * utilisé par les fenêtres de saisie (`validate`) et par le contrôle des notes existantes (`checks.ts`).
 * Les propriétés calculées par le plugin (`P`) ne sont pas contrôlées.
 */
/** La condition requiredWhen d'un champ est-elle satisfaite (champ exigé dans ce contexte) ? */
/** Condition `requiredWhen` remplie (comparaison sans tenir compte de la casse : « Forfait » = « forfait »). (testée) */
export const meetsRequiredWhen = (f: FieldDef, values: Record<string, unknown>): boolean => meets(f.requiredWhen, values);

/** La propriété existe-t-elle pour cette note (condition `onlyWhen`, sans tenir compte de la casse) ? (testée) */
export const appliesTo = (f: FieldDef, values: Record<string, unknown>): boolean => meets(f.onlyWhen, values);

const meets = (c: { key: string; values: string[] } | undefined, values: Record<string, unknown>): boolean =>
  !c || c.values.map((v) => v.toLowerCase()).includes(String(values[c.key] ?? "").trim().toLowerCase());

/** Date et heure d'une propriété `datetime` (format d'Obsidian : AAAA-MM-JJTHH:mm, secondes admises). */
export const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/** Date et heure au format d'une propriété `datetime` (AAAA-MM-JJTHH:mm), heure locale. (fonction pure, testée) */
export function toDatetime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fieldIssues(type: NoteType, values: Record<string, unknown>): FieldIssue[] {
  const out: FieldIssue[] = [];
  const add = (key: string, problem: FieldIssue["problem"], msg: string) => out.push({ key, problem, message: `${fieldId(type, key)} : ${msg}` });
  for (const [key, f] of fieldsOf(type)) {
    if (f.owner === "P" || !appliesTo(f, values)) continue;
    const v = values[key];
    if (isEmpty(v)) {
      if (f.required && f.owner === "H" && meetsRequiredWhen(f, values)) add(key, "required", "valeur obligatoire.");
      continue;
    }
    if (Array.isArray(v)) continue; // listes : pas de contrôle de valeur
    const s = String(v).trim();
    if (f.kind === "enum" && f.values && !f.open && !f.values.includes(s))
      add(key, "enum", `« ${s} » n'est pas dans la liste (${f.values.length > 8 ? `choisis parmi ${f.values.length} valeurs` : f.values.join(", ")}).`);
    if (f.kind === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(s)) add(key, "date", "date attendue au format AAAA-MM-JJ.");
    if (f.kind === "datetime" && !DATETIME.test(s)) add(key, "date", "date et heure attendues au format AAAA-MM-JJTHH:mm.");
    if (f.kind === "number" && !isFinite(Number(s))) add(key, "number", "nombre attendu.");
    if (f.kind === "color" && !/^#[0-9a-fA-F]{6}$/.test(s)) add(key, "pattern", "couleur attendue au format #rrggbb.");
    if (f.pattern && typeof v === "string" && !f.pattern.test(s)) add(key, "pattern", `format attendu ${f.patternHint ?? f.pattern.source}.`);
  }
  return out;
}

/**
 * Valeurs d'une note à CRÉER complétées par les valeurs par défaut du schéma (clés vides ou absentes), comme
 * renderFrontmatter les écrira. À utiliser avant `validate` dans les fenêtres de création ; jamais pour contrôler une
 * note existante (une clé vide doit y rester signalée). (fonction pure, testée)
 */
export function withDefaults(type: NoteType, values: Record<string, unknown>): Record<string, unknown> {
  const out = { ...values };
  for (const [key, f] of Object.entries(SCHEMA[type])) if (f.default !== undefined && isEmpty(out[key])) out[key] = f.default;
  return out;
}

/** Erreurs de validation (messages en français) pour un jeu de valeurs. */
export function validate(type: NoteType, values: Record<string, unknown>): string[] {
  return fieldIssues(type, values).map((i) => i.message);
}

/** Clés qui doivent figurer dans une note de ce type (même vides). `tags` reste facultatif. */
/**
 * Clés dont l'absence est signalée par le contrôle : non optionnelles, hors `tags` et hors propriétés CALCULÉES (P).
 * Les propriétés P sont écrites par le plugin (synchronisation) : une pièce peut n'être liée à aucun acte/procédure
 * (`actes`/`procedures` vides ou absents), ce n'est pas une anomalie à corriger par l'utilisateur.
 */
export function requiredKeys(type: NoteType): [string, FieldDef][] {
  return fieldsOf(type).filter(([k, f]) => !f.optional && f.owner !== "P" && k !== "tags");
}

/** Valeur écrite pour une clé absente : sa valeur par défaut, `[]` pour une liste, sinon vide. */
export const emptyValue = (f: FieldDef): unknown => f.default ?? (f.kind === "list" ? [] : null);

// ---------------------------------------------------------------- YAML

const NUMBER_LIKE = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const RESERVED = /^(true|false|yes|no|on|off|null|~)$/i;

function scalar(v: unknown, kind: FieldKind): string {
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  const s = String(v);
  if (kind === "link" || /^\[\[/.test(s)) return JSON.stringify(s);
  if (kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (kind === "datetime" && DATETIME.test(s)) return s; // sans guillemets : Obsidian la lit comme date et heure
  const needsQuotes =
    s !== s.trim() ||
    /^[-?:,[\]{}#&*!|>'"%@`]/.test(s) ||
    /: |\s#|:$/.test(s) ||
    NUMBER_LIKE.test(s) ||
    RESERVED.test(s) ||
    /^\d{4}-\d{2}-\d{2}/.test(s);
  return needsQuotes ? JSON.stringify(s) : s;
}

/** Une valeur « lien » : "Nom" → "[[Nom]]", inchangée si déjà un lien. */
export const asLink = (name: string): string => (/^\[\[.*\]\]$/.test(name.trim()) ? name.trim() : `[[${name.trim()}]]`);

/**
 * Bloc frontmatter complet (avec les `---`) : toutes les clés du schéma, dans l'ordre, vides si besoin.
 * Les clés `optional` sans valeur sont omises ; les clés hors schéma présentes dans `values` sont ajoutées à la fin.
 */
export function renderFrontmatter(type: NoteType, values: Record<string, unknown>): string {
  const lines = ["---", `type: ${type}`];
  const emit = (key: string, v: unknown, kind: FieldKind) => {
    if (Array.isArray(v)) {
      if (!v.length) lines.push(`${key}: []`);
      else if (v.every((x) => typeof x === "number")) lines.push(`${key}: [${v.join(", ")}]`);
      else {
        lines.push(`${key}:`);
        for (const x of v) lines.push(`  - ${scalar(x, kind === "list" ? "text" : kind)}`);
      }
    } else if (isEmpty(v)) lines.push(`${key}:`);
    else lines.push(`${key}: ${scalar(v, kind)}`);
  };
  const known = new Set<string>(["type"]);
  for (const [key, f] of fieldsOf(type)) {
    known.add(key);
    const v = values[key] !== undefined ? values[key] : f.default;
    if (((f.optional && !f.seeded) || !appliesTo(f, values)) && isEmpty(v)) continue;
    emit(key, v, f.kind);
  }
  for (const [key, v] of Object.entries(values)) if (!known.has(key) && !isEmpty(v)) emit(key, v, "text");
  lines.push("---");
  return lines.join("\n");
}

/** Corps d'une note sans son frontmatter. */
export function stripFrontmatter(md: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(md);
  return m ? md.slice(m[0].length) : md;
}

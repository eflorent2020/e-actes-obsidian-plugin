/**
 * Arborescence du coffre : emplacements fixes des dossiers et fichiers système (dictionnaire isolé).
 *
 * Ce ne sont pas des réglages : ils ne figurent ni dans l'onglet des réglages ni dans data.json. Ils décrivent la
 * même structure que la section « Arborescence » d'AGENTS.md (coffre) ; les noms des sous-dossiers d'une affaire
 * (Actes/, Pièces/, Procédures/…) sont dans src/schema.ts (ACTES_DIR, PIECES_DIR, DOSSIER_SUBFOLDERS…).
 *
 * Le reste du code les lit par `plugin.settings.casesFolder`… (LcmSettings les inclut, toujours égaux à ces valeurs) :
 * les fonctions restent paramétrables, ce qui permet aux tests d'essayer d'autres emplacements.
 * Changer un emplacement : le modifier ici ET dans AGENTS.md, puis déplacer le dossier dans le coffre.
 */

export interface Arborescence {
  /** Un sous-dossier par affaire, contenant _Dossier.md. */
  casesFolder: string;
  /** Sous-dossier d'agenda de chaque affaire (échéances, audiences). */
  agendaSubfolder: string;
  /** Échéances non liées à un dossier (cotisations, formation, TVA…). */
  officeFolder: string;
  /** Fiches de personnes (clients, parties adverses, avocats, intervenants) ; adresses email lues dans leur propriété `email`. */
  peopleFolder: string;
  /** Une note par juridiction ou chambre. */
  courtsFolder: string;
  /** Lecture seule (règle 2 d'AGENTS.md) : lu pour ne pas réutiliser un numéro de dossier archivé. */
  archivesFolder: string;
  /** Ce qui reste à classer, dont les courriels importés d'Outlook. */
  inboxFolder: string;
  /** Bac à sable : copies anonymisées des dossiers d'affaire (src/anonymisation/index.ts) ; ignoré par les contrôles. */
  sandboxFolder: string;
  /** Catalogue des délais de procédure (une note par délai) ; vue .base du même nom à côté. */
  delaisFolder: string;
  /** Catalogue des actions (valeurs de la propriété `action` des échéances). */
  actionsFolder: string;
  /** Catalogue des matières. */
  matieresFolder: string;
  /** Catalogue des actes types, liés à leurs matières. */
  actesFolder: string;
  /** Fiches de jurisprudence du cabinet (une note par décision, créée depuis Judilibre ; src/jurisprudence/). */
  jurisprudenceFolder: string;
  /** Modèles d'actes : notes appliquées au corps d'un acte (baguette, src/modeles.ts). */
  modelesFolder: string;
  /** Modèles Word du cabinet (.docx / .dotx) proposés à l'export des actes (src/export/). */
  presentationsFolder: string;
  /** Modèle Markdown de la facture imprimée (variables {{…}}, src/facturation-modele.ts) ; livré à l'initialisation. */
  invoiceModel: string;
  /** Registre des factures émises (src/facturation-emission.ts), tenu par le plugin, à côté des vues de facturation. */
  invoiceRegister: string;
  /** Signature des courriels envoyés par SMTP (src/smtp.ts) ; modèle fourni à l'initialisation. Pas utilisée avec Outlook. */
  mailSignature: string;
  /** Tableau de bord d'agenda (.base) ouvert par l'icône du ruban, la barre d'état, la commande et les rappels. */
  sidebarDashboard: string;
}

export const ARBORESCENCE: Readonly<Arborescence> = Object.freeze({
  casesFolder: "10 Dossiers",
  agendaSubfolder: "Agenda",
  officeFolder: "30 Agenda Cabinet",
  peopleFolder: "40 Personnes",
  courtsFolder: "60 Documentation/Juridictions",
  archivesFolder: "70 Archives",
  inboxFolder: "00 A classer",
  sandboxFolder: "15 Bac à sable",
  delaisFolder: "60 Documentation/Délais",
  actionsFolder: "60 Documentation/Actions",
  matieresFolder: "60 Documentation/Matières",
  actesFolder: "60 Documentation/Actes",
  jurisprudenceFolder: "60 Documentation/Jurisprudence",
  modelesFolder: "60 Documentation/Modèles/Actes",
  presentationsFolder: "60 Documentation/Modèles/Présentations",
  mailSignature: "60 Documentation/Modèles/Courriels/Signature.md",
  invoiceModel: "60 Documentation/Modèles/Factures/Facture.md",
  sidebarDashboard: "20 Tableaux de bord/Agenda.base",
  invoiceRegister: "20 Tableaux de bord/Facturation/Registre des factures.md",
});

export const ARBORESCENCE_KEYS = Object.keys(ARBORESCENCE) as (keyof Arborescence)[];

/**
 * Dossier ou fichier système concerné par le renommage / déplacement `oldPath` (lui-même ou un de ses parents), ou
 * null. Sert à prévenir l'utilisateur : ces emplacements sont fixes. (fonction pure, testée)
 */
export function systemPathMoved(oldPath: string, a: Arborescence = ARBORESCENCE): string | null {
  for (const k of ARBORESCENCE_KEYS) {
    if (k === "agendaSubfolder") continue; // nom relatif, présent dans chaque affaire
    const p = a[k];
    if (p === oldPath || p.startsWith(oldPath + "/")) return p;
  }
  return null;
}

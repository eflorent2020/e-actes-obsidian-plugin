/**
 * Identité du cabinet (factures, Factur-X, identité de facturation du compte e-actes.app) : lue dans la fiche de
 * l'avocat par défaut (réglage « Avocat par défaut », fiche de 40 Personnes/Avocats). Plus de réglages
 * « Facturation » d'identité (les anciens, cabinet*, sont retirés de data.json : src/core/store.ts OBSOLETE_KEYS).
 * Sans « obsidian » : fonctions pures, testées (test/cabinet.test.ts).
 */

export interface Cabinet {
  raisonSociale: string;
  /** Lignes de rue (sans le code postal ni la ville). */
  adresse: string;
  codePostal: string;
  ville: string;
  siret: string;
  tva: string;
  barreau: string;
  iban: string;
  bic: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
/** Nombre saisi sans guillemets dans les propriétés (06000 lu 6000) : zéros de tête rétablis. */
const code = (v: unknown, width: number): string => (typeof v === "number" ? String(v).padStart(width, "0") : str(v));

/** Identité du cabinet depuis les propriétés de la fiche de l'avocat (vide si aucune fiche). */
export function cabinetFromFiche(fm: Record<string, unknown>): Cabinet {
  const person = [str(fm.civilite), str(fm.prenom), str(fm.nom)].filter(Boolean).join(" ");
  return {
    raisonSociale: str(fm.cabinet) || person,
    adresse: str(fm.adresse),
    codePostal: code(fm.code_postal, 5),
    ville: str(fm.ville),
    siret: code(fm.siret, 14).replace(/\s+/g, ""),
    tva: str(fm.tva_intracommunautaire).replace(/\s+/g, "").toUpperCase(),
    barreau: str(fm.barreau),
    iban: str(fm.iban),
    bic: str(fm.bic),
  };
}

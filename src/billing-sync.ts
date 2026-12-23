/**
 * Identité de facturation du compte e-actes.app tenue à jour depuis le plugin (route PUT /desktop/v1/billing de
 * l'API, ressource https://api.e-actes.app/account) : prise dans les réglages « Facturation », complétée par la fiche
 * de l'avocat par défaut quand un champ y est vide. Le site s'en sert pour préremplir la facturation du compte.
 * Sans « obsidian » : fonctions pures, testées (test/billing-sync.test.ts).
 */

/** Corps attendu par l'API (mêmes règles que le site : SIREN obligatoire, SIRET commençant par le SIREN). */
export interface BillingBody {
  company: string;
  address: string;
  siren: string;
  siret: string | null;
  vatNumber: string | null;
}

/** Réglages « Facturation » du cabinet utilisés ici. */
export interface CabinetSettings {
  cabinetRaisonSociale: string;
  cabinetAdresse: string;
  cabinetCodePostal: string;
  cabinetVille: string;
  cabinetSiret: string;
  cabinetTva: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const digits = (v: string): string => v.replace(/\D/g, "");

/**
 * Le corps à envoyer, ou ce qui manque pour l'envoyer. `fiche` : propriétés de la fiche de l'avocat par défaut (vide
 * si aucune). L'adresse est sur plusieurs lignes, comme sur une facture.
 */
export function billingBody(s: CabinetSettings, fiche: Record<string, unknown>): { body: BillingBody | null; missing: string[] } {
  const person = [str(fiche.civilite), str(fiche.prenom), str(fiche.nom)].filter(Boolean).join(" ");
  const company = str(s.cabinetRaisonSociale) || str(fiche.cabinet) || person;
  const city = [str(s.cabinetCodePostal), str(s.cabinetVille)].filter(Boolean).join(" ");
  const address = [str(s.cabinetAdresse), city].filter(Boolean).join("\n") || str(fiche.adresse);
  const siret = digits(str(s.cabinetSiret));
  const siren = siret.length >= 9 ? siret.slice(0, 9) : "";
  const missing = [
    company ? null : "raison sociale (réglages, « Facturation »)",
    address ? null : "adresse du cabinet (réglages, « Facturation »)",
    siren ? null : "SIRET du cabinet (réglages, « Facturation ») : le SIREN en est tiré",
  ].filter((m): m is string => m !== null);
  if (missing.length) return { body: null, missing };
  return { body: { company, address, siren, siret: siret.length === 14 ? siret : null, vatNumber: str(s.cabinetTva) || null }, missing };
}

/** Empreinte du corps : republier seulement ce qui a changé. */
export const billingKey = (b: BillingBody): string => JSON.stringify([b.company, b.address, b.siren, b.siret, b.vatNumber]);

/** Raison d'un refus de l'API, en clair : messages des champs refusés, sinon le détail, sinon le statut. */
export function problemText(status: number, text: string): string {
  try {
    const j = JSON.parse(text) as { detail?: unknown; errors?: { message?: unknown }[] };
    const fields = (j.errors ?? []).map((e) => (typeof e.message === "string" ? e.message : "")).filter(Boolean);
    if (fields.length) return fields.join(" ; ");
    if (typeof j.detail === "string" && j.detail) return j.detail;
  } catch {
    /* corps non JSON */
  }
  return `HTTP ${status}`;
}

/** Issue d'une publication. */
export type PublishResult = "done" | "signed-out" | "needs-consent" | { error: string };

/** Refus du compte vu comme une issue de publication (codes de session de src/auth/session.ts). */
export function refusalOf(code: string | null, message: string): PublishResult {
  if (code === "forbidden") return "needs-consent";
  if (code === "signed_out" || code === "sign_in_required") return "signed-out";
  return { error: message };
}

/** Ce que les réglages affichent après une tentative : le texte, et si « Publier » reste proposé. */
export function publishMessage(r: Exclude<PublishResult, "done">): { text: string; retry: true } {
  if (r === "signed-out") return { text: "Non publiée : ce poste n'est pas connecté au compte (ci-dessous). « Publier » une fois connecté.", retry: true };
  if (r === "needs-consent") return { text: "Non publiée : ce poste doit être autorisé à nouveau (« Se déconnecter » puis « Se connecter » ci-dessous), puis « Publier ».", retry: true };
  return { text: `Non publiée : ${r.error}.`, retry: true };
}

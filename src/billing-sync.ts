/**
 * Identité de facturation du compte alex-app.fr tenue à jour depuis le plugin (route PUT /desktop/v1/billing de
 * l'API, ressource https://api.alex-app.fr/account) : prise dans la fiche de l'avocat par défaut (src/cabinet.ts).
 * Le site s'en sert pour préremplir la facturation du compte.
 * Sans « obsidian » : fonctions pures, testées (test/billing-sync.test.ts).
 */

import type { Cabinet } from "./cabinet";

/** Corps attendu par l'API (mêmes règles que le site : SIREN obligatoire, SIRET commençant par le SIREN). */
export interface BillingBody {
  company: string;
  /** Champ par champ, comme Stripe et Factur-X la prennent (France). */
  address: { line1: string; line2: string | null; postalCode: string; city: string; country: "FR" };
  siren: string;
  siret: string | null;
  vatNumber: string | null;
}

const digits = (v: string): string => v.replace(/\D/g, "");

/** Clé de Luhn (mod 10), portée par le SIREN et le SIRET : une faute de frappe se voit avant l'envoi. */
export function luhn(d: string): boolean {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    const n = Number(d[d.length - 1 - i]) * (i % 2 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  }
  return d.length > 0 && sum % 10 === 0;
}

const FICHE = "fiche de l'avocat par défaut";

/** Ce qui ne va pas dans le SIRET de la fiche (null : rien). */
function siretProblem(siret: string): string | null {
  if (siret.length < 9) return `SIRET (propriété siret de la ${FICHE}) : le SIREN en est tiré`;
  if (!luhn(siret.slice(0, 9))) return `SIRET (propriété siret de la ${FICHE}) : le SIREN ${siret.slice(0, 9)} n'est pas valide (clé de contrôle)`;
  if (siret.length === 14 && !luhn(siret)) return `SIRET (propriété siret de la ${FICHE}) : ${siret} n'est pas valide (clé de contrôle)`;
  return null;
}

/**
 * Le corps à envoyer, ou ce qui manque pour l'envoyer, depuis l'identité du cabinet (fiche de l'avocat par défaut,
 * src/cabinet.ts). L'adresse part champ par champ : la première ligne de rue, les suivantes en complément, le
 * code postal et la ville tels que la fiche les porte.
 */
export function billingBody(c: Cabinet): { body: BillingBody | null; missing: string[] } {
  const [line1 = "", ...rest] = c.adresse.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const address = { line1, line2: rest.join(", ") || null, postalCode: c.codePostal, city: c.ville, country: "FR" as const };
  const siret = digits(c.siret);
  const missing = [
    c.raisonSociale ? null : `raison sociale (propriété cabinet de la ${FICHE})`,
    line1 && c.codePostal && c.ville ? null : `adresse (propriétés adresse, code_postal, ville de la ${FICHE})`,
    siretProblem(siret),
  ].filter((m): m is string => m !== null);
  if (missing.length) return { body: null, missing };
  return { body: { company: c.raisonSociale, address, siren: siret.slice(0, 9), siret: siret.length === 14 ? siret : null, vatNumber: c.tva || null }, missing };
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

/** Le compte tel que GET /desktop/v1/account le rend : son courriel, son identité de facturation (null si jamais saisie). */
export interface AccountInfo {
  email: string;
  billing: {
    company: string;
    address: { line1: string; line2?: string | null; postalCode: string; city: string; country?: string };
    siren: string;
    siret?: string | null;
    vatNumber?: string | null;
  } | null;
}

/**
 * Les propriétés de la fiche de l'avocat qu'un coffre neuf reprend du compte alex-app.fr (étape « Identité du
 * cabinet » de la configuration initiale, préremplie, à vérifier) : l'inverse de billingBody. Seules les valeurs
 * connues sont rendues ; le SIRET, ou à défaut le SIREN (la recherche dans l'annuaire accepte les deux).
 */
export function ficheFromAccount(a: AccountInfo): Record<string, string> {
  const out: Record<string, string> = {};
  if (a.email) out.email = a.email;
  const b = a.billing;
  if (!b) return out;
  const put = (k: string, v: string | null | undefined) => {
    if (v && v.trim()) out[k] = v.trim();
  };
  put("cabinet", b.company);
  put("adresse", [b.address?.line1, b.address?.line2].filter((l) => l && l.trim()).join("\n"));
  put("code_postal", b.address?.postalCode);
  put("ville", b.address?.city);
  put("siret", b.siret || b.siren);
  put("tva_intracommunautaire", b.vatNumber);
  return out;
}

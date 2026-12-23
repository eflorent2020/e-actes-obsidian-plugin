import type { MailSecurity } from "./settings";

/**
 * Données de l'assistant de configuration initiale (src/onboarding-wizard.ts) : identité du cabinet lue dans l'annuaire
 * des entreprises (données publiques), n° de TVA déduit du SIREN, préréglages des messageries courantes, mot de passe
 * des copies anonymisées. Sans « obsidian » : fonctions pures, testées (test/onboarding-data.test.ts).
 */

/** Chiffres seuls (espaces, points retirés). */
const digits = (v: string): string => v.replace(/\D/g, "");

/** SIREN (9 chiffres) d'un SIREN ou d'un SIRET saisi, sinon "". (fonction pure, testée) */
export function sirenOf(v: string): string {
  const d = digits(v);
  return d.length === 9 || d.length === 14 ? d.slice(0, 9) : "";
}

/** N° de TVA intracommunautaire français d'un SIREN : FR + clé (12 + 3 × (SIREN mod 97)) mod 97 + SIREN. (fonction pure, testée) */
export function tvaFromSiren(siren: string): string {
  const s = sirenOf(siren);
  if (!s) return "";
  const key = (12 + 3 * (Number(s) % 97)) % 97;
  return `FR${String(key).padStart(2, "0")}${s}`;
}

/** Adresse de l'annuaire des entreprises (recherche-entreprises.api.gouv.fr) pour un SIREN. */
export const entrepriseUrl = (siren: string): string => `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(siren)}&per_page=1`;

const VOIES: Record<string, string> = {
  AV: "avenue", BD: "boulevard", PL: "place", CRS: "cours", QUA: "quai", QU: "quai", IMP: "impasse", CHE: "chemin",
  RTE: "route", ALL: "allée", SQ: "square", PAS: "passage", R: "rue", RUE: "rue", FG: "faubourg", MAIL: "mail",
};

/** « SAINT-ETIENNE » → « Saint-Etienne » ; les petits mots restent en minuscules (au début aussi si `inside`). */
function titleCase(v: string, inside = false): string {
  const small = new Set(["de", "du", "des", "la", "le", "les", "d", "l", "et", "en", "sur", "sous", "aux", "au"]);
  return v
    .toLowerCase()
    .split(/(\s+|-|')/)
    .map((w, i) => ((i > 0 || inside) && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join("");
}

export interface IdentiteEntreprise {
  cabinet: string;
  adresse: string;
  code_postal: string;
  ville: string;
  siret: string;
  tva_intracommunautaire: string;
}

/**
 * Identité du siège d'après la réponse de l'annuaire des entreprises (premier résultat dont le SIREN correspond) ;
 * null si rien. (fonction pure, testée)
 */
export function parseEntreprise(json: unknown, siren: string): IdentiteEntreprise | null {
  const results = (json as { results?: unknown[] })?.results;
  if (!Array.isArray(results)) return null;
  const r = results.find((x) => (x as { siren?: string })?.siren === sirenOf(siren)) as Record<string, unknown> | undefined;
  const siege = r?.siege as Record<string, string | null> | undefined;
  if (!r || !siege) return null;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const type = str(siege.type_voie);
  const rue = [str(siege.numero_voie), str(siege.indice_repetition).toLowerCase(), VOIES[type.toUpperCase()] ?? type.toLowerCase(), titleCase(str(siege.libelle_voie), true)]
    .filter(Boolean)
    .join(" ");
  return {
    cabinet: titleCase(str(r.nom_raison_sociale) || str(r.nom_complet)),
    adresse: [rue, titleCase(str(siege.complement_adresse))].filter(Boolean).join(", "),
    code_postal: str(siege.code_postal),
    ville: titleCase(str(siege.libelle_commune)),
    siret: str(siege.siret),
    tva_intracommunautaire: tvaFromSiren(sirenOf(siren)),
  };
}

// ------------------------------------------------------------------ messagerie

export interface MailPreset {
  label: string;
  imapHost: string;
  imapPort: number;
  imapSecurity: MailSecurity;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: MailSecurity;
  /** Ce que le fournisseur demande en plus (mot de passe d'application…). */
  note?: string;
}

/** Messageries courantes (réglages publiés par les fournisseurs ; à vérifier en cas d'échec). */
export const MAIL_PRESETS: Record<string, MailPreset> = {
  gmail: { label: "Gmail / Google Workspace", imapHost: "imap.gmail.com", imapPort: 993, imapSecurity: "tls", smtpHost: "smtp.gmail.com", smtpPort: 465, smtpSecurity: "tls", note: "Google demande un « mot de passe d'application » (compte Google → Sécurité), pas le mot de passe habituel." },
  microsoft: { label: "Microsoft 365 / Outlook.com", imapHost: "outlook.office365.com", imapPort: 993, imapSecurity: "tls", smtpHost: "smtp.office365.com", smtpPort: 587, smtpSecurity: "starttls", note: "Microsoft 365 refuse souvent l'accès IMAP par mot de passe : sous Windows, préférez « Outlook sur ce poste »." },
  ovh: { label: "OVH", imapHost: "ssl0.ovh.net", imapPort: 993, imapSecurity: "tls", smtpHost: "ssl0.ovh.net", smtpPort: 465, smtpSecurity: "tls" },
  gandi: { label: "Gandi", imapHost: "mail.gandi.net", imapPort: 993, imapSecurity: "tls", smtpHost: "mail.gandi.net", smtpPort: 465, smtpSecurity: "tls" },
  ionos: { label: "IONOS", imapHost: "imap.ionos.fr", imapPort: 993, imapSecurity: "tls", smtpHost: "smtp.ionos.fr", smtpPort: 465, smtpSecurity: "tls" },
  orange: { label: "Orange", imapHost: "imap.orange.fr", imapPort: 993, imapSecurity: "tls", smtpHost: "smtp.orange.fr", smtpPort: 465, smtpSecurity: "tls" },
  free: { label: "Free", imapHost: "imap.free.fr", imapPort: 993, imapSecurity: "tls", smtpHost: "smtp.free.fr", smtpPort: 465, smtpSecurity: "tls" },
};

const BY_DOMAIN: [RegExp, string][] = [
  [/^(gmail|googlemail)\.com$/, "gmail"],
  [/^(outlook|hotmail|live|msn)\.(com|fr)$/, "microsoft"],
  [/^orange\.fr$|^wanadoo\.fr$/, "orange"],
  [/^free\.fr$/, "free"],
];

/** Préréglage deviné d'après l'adresse (messageries grand public seulement), sinon "". (fonction pure, testée) */
export function presetForEmail(email: string): string {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  return BY_DOMAIN.find(([re]) => re.test(domain))?.[1] ?? "";
}

/** Expéditeur des courriels : « Me Prénom Nom <adresse> ». (fonction pure, testée) */
export function mailFromOf(prenom: string, nom: string, email: string): string {
  const name = ["Me", prenom.trim(), nom.trim()].filter(Boolean).join(" ");
  return email.trim() ? (name !== "Me" ? `${name} <${email.trim()}>` : email.trim()) : "";
}

// ------------------------------------------------------------------ copies anonymisées

/**
 * Faut-il (re)générer le mot de passe des copies anonymisées ? Oui s'il est vide ou encore celui d'autrefois
 * (« 1234 »), sauf si des copies existent déjà : elles en dépendent pour revenir au dossier. (fonction pure, testée)
 */
export function needsAnonymisationPassword(current: string, copiesExist: boolean): boolean {
  return (current.trim() === "" || current === "1234") && !copiesExist;
}

/** Mot de passe aléatoire (32 octets, base64url) : jamais affiché, partagé entre les postes par la sauvegarde. */
export function randomAnonymisationPassword(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

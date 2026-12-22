/**
 * Annuaire officiel des juridictions : API de l'Annuaire de l'administration (Service-Public.fr, DILA), publique,
 * (juridictions judiciaires : ministère de la Justice ; administratives : Conseil d'État, sans partenaire renseigné)
 * gratuite et sans clé. Seuls un nom de juridiction ou un numéro de département sont envoyés (jamais de donnée d'un
 * dossier). L'API ne donne PAS l'adresse des juridictions (champ vide pour le ministère de la Justice) : la fiche
 * reçoit le type, la ville et la commune, le téléphone, le site, les horaires, l'identifiant de l'annuaire, et la
 * cour d'appel (ou la cour administrative d'appel) du ressort, calculée d'après la liste des communes de chaque cour.
 * Fonctions pures (testées : test/annuaire-officiel.test.ts) ; les appels réseau sont dans `fetch*` (requestUrl).
 */

export const ANNUAIRE_URL = "https://api-lannuaire.service-public.fr/api/explore/v2.1/catalog/datasets/api-lannuaire-administration/records";

/** Types de l'annuaire retenus (pivot `type_service_local`) → type de la fiche, abréviation du nom usuel. */
export const ANNUAIRE_TYPES: Record<string, { type: string; court: string; communication?: string }> = {
  cour_appel: { type: "cour d'appel", court: "CA", communication: "RPVA" },
  caa: { type: "cour administrative d'appel", court: "CAA", communication: "Télérecours" },
  tgi: { type: "tribunal judiciaire", court: "TJ", communication: "RPVA" },
  ti: { type: "tribunal de proximité", court: "TProx", communication: "RPVA" },
  prudhommes: { type: "conseil de prud'hommes", court: "CPH" },
  tribunal_commerce: { type: "tribunal de commerce", court: "TC" },
  ta: { type: "tribunal administratif", court: "TA", communication: "Télérecours" },
  te: { type: "autre", court: "TPE" },
};

/** Enregistrement de l'annuaire (champs utilisés ; les listes sont des chaînes JSON). */
export interface AnnuaireRecord {
  id: string;
  nom: string;
  code_insee_commune?: string | null;
  pivot?: string | null;
  telephone?: string | null;
  adresse_courriel?: string | null;
  site_internet?: string | null;
  plage_ouverture?: string | null;
  url_service_public?: string | null;
}

/** Juridiction lue dans l'annuaire, prête à devenir une fiche. */
export interface OfficialCourt {
  id: string;
  /** Nom officiel (« Tribunal judiciaire de Lyon »). */
  nom: string;
  /** Nom usuel court proposé pour la fiche (« TJ Lyon »). */
  court: string;
  serviceType: string;
  type_juridiction: string;
  ville: string;
  code_insee: string;
  telephone: string;
  email: string;
  site_internet: string;
  horaires: string;
  communication: string;
  /** Communes du ressort (cours d'appel et cours administratives d'appel seulement). */
  ressort: string[];
}

const parseJson = <T>(s: unknown): T[] => {
  if (typeof s !== "string" || !s.trim()) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** Désignations des juridictions retenues, en tête du nom officiel. */
const DESIGNATION =
  /^(?:cour d'appel|cour administrative d'appel|tribunal judiciaire|tribunal de proximité|conseil de prud'hommes|tribunal de commerce|tribunal administratif|tribunal pour enfants|tribunal supérieur d'appel)\s+/i;

/** Ville d'après le nom officiel : ce qui suit « de », « du », « d' »… (« Tribunal judiciaire de Lyon » → « Lyon »). (fonction pure, testée) */
export function villeOf(nom: string): string {
  const n = nom.replace(/\s+/g, " ").trim();
  const dash = /\s[-–]\s([^-–]+)$/.exec(n); // « Tribunal administratif - Lyon »
  if (dash) return dash[1].trim();
  const rest = n.replace(DESIGNATION, "");
  if (rest !== n) return rest.replace(/^(?:de la |de l['’]|du |des |de |d['’])/i, "").trim();
  return /^.*\s(?:du|des|de|d['’])\s?([^,(]+?)\s*$/i.exec(n)?.[1].trim() ?? "";
}

/** « 08:45:00 » → « 08:45 ». */
const hm = (t: unknown) => String(t ?? "").replace(/^(\d{2}:\d{2}):\d{2}$/, "$1");

/** Horaires lisibles : « Lundi-Vendredi 08:45-12:00, 13:30-17:00 ; … ». (fonction pure, testée) */
export function horairesOf(plages: unknown): string {
  return parseJson<Record<string, string>>(plages)
    .map((p) => {
      const jours = p.nom_jour_fin && p.nom_jour_fin !== p.nom_jour_debut ? `${p.nom_jour_debut}-${p.nom_jour_fin}` : p.nom_jour_debut;
      const ranges = [1, 2]
        .map((i) => (p[`valeur_heure_debut_${i}`] ? `${hm(p[`valeur_heure_debut_${i}`])}-${hm(p[`valeur_heure_fin_${i}`])}` : ""))
        .filter(Boolean)
        .join(", ");
      return [jours, ranges, String(p.commentaire ?? "").trim()].filter(Boolean).join(" ").trim();
    })
    .filter(Boolean)
    .join(" ; ");
}

/** Site propre à la juridiction (le site général du ministère n'est pas retenu). */
function siteOf(sites: unknown): string {
  const v = parseJson<{ valeur?: string }>(sites).map((x) => String(x.valeur ?? "").trim()).find(Boolean) ?? "";
  return /^https?:\/\/(www\.)?justice\.gouv\.fr\/?$/i.test(v) ? "" : v;
}

/** Enregistrement de l'annuaire → juridiction, ou null si son type n'est pas retenu. (fonction pure, testée) */
export function toOfficialCourt(r: AnnuaireRecord): OfficialCourt | null {
  const pivot = parseJson<{ type_service_local?: string; code_insee_commune?: string[] }>(r.pivot);
  const p = pivot.find((x) => x.type_service_local && ANNUAIRE_TYPES[x.type_service_local]);
  if (!p?.type_service_local) return null;
  const t = ANNUAIRE_TYPES[p.type_service_local];
  const ville = villeOf(r.nom);
  const email = String(r.adresse_courriel ?? "").trim();
  return {
    id: r.id,
    nom: r.nom.trim(),
    court: ville ? `${t.court} ${ville}` : r.nom.trim(),
    serviceType: p.type_service_local,
    type_juridiction: t.type,
    ville,
    code_insee: String(r.code_insee_commune ?? "").trim(),
    telephone: String(parseJson<{ valeur?: string }>(r.telephone)[0]?.valeur ?? "").trim(),
    email: email === "None" ? "" : email,
    site_internet: siteOf(r.site_internet),
    horaires: horairesOf(r.plage_ouverture),
    communication: t.communication ?? "",
    ressort: p.type_service_local === "cour_appel" || p.type_service_local === "caa" ? p.code_insee_commune ?? [] : [],
  };
}

/** Code commune de la ville pour une commune d'arrondissement (Paris, Lyon, Marseille), sinon le code lui-même. */
export function communeOf(insee: string): string {
  if (/^751(0[1-9]|1\d|20)$/.test(insee)) return "75056";
  if (/^6938[1-9]$/.test(insee)) return "69123";
  if (/^132(0[1-9]|1[0-6])$/.test(insee)) return "13055";
  return insee;
}

/**
 * Cour du ressort d'une juridiction : cour d'appel (juridictions judiciaires) ou cour administrative d'appel
 * (tribunaux administratifs) dont la liste des communes contient sa commune. (fonction pure, testée)
 */
export function ressortOf(c: OfficialCourt, cours: OfficialCourt[]): OfficialCourt | null {
  if (c.serviceType === "cour_appel" || c.serviceType === "caa" || !c.code_insee) return null;
  const want = c.serviceType === "ta" ? "caa" : "cour_appel";
  const codes = new Set([c.code_insee, communeOf(c.code_insee)]);
  return cours.find((k) => k.serviceType === want && k.ressort.some((x) => codes.has(x))) ?? null;
}

/** Département valide : 2 chiffres, 2A / 2B, ou 971 à 976. (fonction pure, testée) */
export function normalizeDepartement(s: string): string | null {
  const d = s.trim().toUpperCase();
  if (/^[1-9]$/.test(d)) return `0${d}`;
  return /^(0[1-9]|1\d|2[1-9AB]|[3-8]\d|9[0-5]|97[1-6])$/.test(d) ? d : null;
}

/** Filtre de l'annuaire : types retenus seulement. */
const typesWhere = (types: string[]) => `(${types.map((t) => `pivot like "%\\"${t}\\"%"`).join(" or ")})`;

/** Requête de l'annuaire (paramètres `where`, `limit`…) → URL. */
export function annuaireUrl(params: Record<string, string>): string {
  return `${ANNUAIRE_URL}?${new URLSearchParams(params).toString()}`;
}

/** Requêtes d'un département : ses juridictions (types retenus), plus les cours du ressort (toutes). (fonction pure, testée) */
export function departementQueries(dep: string): { courts: string; cours: string } {
  const select = "id,nom,code_insee_commune,pivot,telephone,adresse_courriel,site_internet,plage_ouverture,url_service_public";
  const types = Object.keys(ANNUAIRE_TYPES).filter((t) => t !== "cour_appel" && t !== "caa");
  return {
    courts: annuaireUrl({ where: `startswith(code_insee_commune, "${dep}") and ${typesWhere(types)}`, select, limit: "100" }),
    cours: annuaireUrl({ where: typesWhere(["cour_appel", "caa"]), select, limit: "100" }),
  };
}

/** Recherche par nom (« lyon », « prud'hommes villefranche ») parmi les types retenus. (fonction pure) */
export function searchQuery(text: string): string {
  const words = text
    .replace(/["\\]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const select = "id,nom,code_insee_commune,pivot,telephone,adresse_courriel,site_internet,plage_ouverture,url_service_public";
  const byName = words.map((w) => `search(nom, "${w}")`).join(" and ") || "true";
  return annuaireUrl({ where: `${typesWhere(Object.keys(ANNUAIRE_TYPES))} and ${byName}`, select, limit: "20" });
}

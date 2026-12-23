import type JSZip from "jszip";

/**
 * Identité du cabinet dans le modèle de présentation de départ (`Modèles/Présentations/Standard.docx`) : les textes
 * génériques de l'en-tête et du pied de page (`[Nom du cabinet]`, `[Adresse du cabinet]`, `[ville]`…) sont remplacés
 * par les propriétés de la fiche de l'avocat par défaut. Demandé par l'assistant de configuration initiale
 * (`state.remplirPresentation`, src/onboarding.ts), ou par la commande « Remplir le modèle de présentation ».
 * Un segment (séparé par « · ») dont la valeur manque est retiré. Un modèle déjà personnalisé (plus aucun texte
 * générique) n'est pas modifié. Sans « obsidian » : fonctions pures, testées (test/presentation-identite.test.ts).
 */

export interface IdentitePresentation {
  nomCabinet: string;
  adresse: string;
  barreau: string;
  telephone: string;
  courriel: string;
  site: string;
  siren: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** Identité imprimée depuis les propriétés de la fiche de l'avocat. (fonction pure, testée) */
export function identiteFromFiche(fm: Record<string, unknown>): IdentitePresentation {
  const personne = [str(fm.civilite), str(fm.prenom), str(fm.nom)].filter(Boolean).join(" ");
  const cp = typeof fm.code_postal === "number" ? String(fm.code_postal).padStart(5, "0") : str(fm.code_postal);
  const ville = [cp, str(fm.ville)].filter(Boolean).join(" ");
  const siret = (typeof fm.siret === "number" ? String(fm.siret).padStart(14, "0") : str(fm.siret)).replace(/\s+/g, "");
  return {
    nomCabinet: str(fm.cabinet) || personne,
    adresse: [str(fm.adresse), ville].filter(Boolean).join(", "),
    barreau: str(fm.barreau),
    telephone: str(fm.telephone),
    courriel: str(fm.email),
    site: str(fm.site_internet).replace(/^https?:\/\//, "").replace(/\/$/, ""),
    siren: siret.length >= 9 ? siret.slice(0, 9) : "",
  };
}

const PLACEHOLDERS: Array<[RegExp, keyof IdentitePresentation]> = [
  [/\[Nom du cabinet\]/g, "nomCabinet"],
  [/\[Adresse du cabinet\]/g, "adresse"],
  [/\[ville\]/g, "barreau"],
  [/\[téléphone\]/g, "telephone"],
  [/\[courriel\]/g, "courriel"],
  [/\[site internet\]/g, "site"],
];
// « SIREN [n°] » traité à part (même texte générique que « Toque [n°] », sans propriété : segment retiré)
const GENERIC = /\[(Nom du cabinet|Adresse du cabinet|ville|téléphone|courriel|site internet|n°)\]/;

const escXml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Un texte d'en-tête ou de pied : variables remplacées, segments « · » restés génériques retirés. (fonction pure, testée) */
export function fillLine(text: string, id: IdentitePresentation): string {
  let t = text;
  for (const [re, key] of PLACEHOLDERS) if (id[key]) t = t.replace(re, escXml(id[key]));
  if (id.siren) t = t.replace(/SIREN \[n°\]/g, `SIREN ${id.siren}`);
  if (!GENERIC.test(t)) return t;
  const sep = t.includes("  ·  ") ? "  ·  " : " · ";
  return t.split(sep).filter((seg) => !GENERIC.test(seg)).join(sep);
}

/** XML d'un en-tête ou d'un pied de page : chaque `<w:t>` rempli. Renvoie null si rien de générique. (fonction pure, testée) */
export function fillPartXml(xml: string, id: IdentitePresentation): string | null {
  if (!GENERIC.test(xml)) return null;
  return xml.replace(/(<w:t(?: [^>]*)?>)([^<]*)(<\/w:t>)/g, (_m, open: string, text: string, close: string) =>
    GENERIC.test(text) ? open + fillLine(text, id) + close : open + text + close
  );
}

/**
 * Modèle Word rempli (en-têtes et pieds de page seulement : le texte d'exemple du corps reste tel quel).
 * Renvoie null si le modèle est déjà personnalisé (aucun texte générique). Ne modifie pas l'entrée.
 */
export async function fillPresentationDocx(docx: ArrayBuffer | Uint8Array, id: IdentitePresentation): Promise<Uint8Array | null> {
  const JSZipCtor = (await import("jszip")).default;
  const zip: JSZip = await JSZipCtor.loadAsync(docx);
  let changed = false;
  for (const path of Object.keys(zip.files).filter((p) => /^word\/(header|footer)\d*\.xml$/.test(p))) {
    const xml = await zip.file(path)?.async("string");
    const filled = xml ? fillPartXml(xml, id) : null;
    if (filled === null || filled === xml) continue;
    zip.file(path, filled);
    changed = true;
  }
  return changed ? zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }) : null;
}

// ------------------------------------------------------------------ signature des courriels

/** Texte générique de la signature de départ (Modèles/Courriels/Signature.md) : présent = signature à remplir. */
const SIGNATURE_GENERIQUE = "Maître Prénom NOM";

/**
 * Signature des courriels depuis la fiche de l'avocat : nom de l'avocat, cabinet (s'il a un nom propre), barreau,
 * adresse, téléphone et courriel, site. Lignes sans valeur omises ; retours à la ligne Markdown (deux espaces).
 * (fonction pure, testée)
 */
export function signatureFromFiche(fm: Record<string, unknown>): string {
  const id = identiteFromFiche(fm);
  const avocat = ["Maître", str(fm.prenom), str(fm.nom)].filter(Boolean).join(" ");
  const contact = [id.telephone && `Tél. : ${id.telephone}`, id.courriel && `Courriel : ${id.courriel}`].filter(Boolean).join(" | ");
  const lines = [
    `**${avocat}**`,
    str(fm.cabinet),
    id.barreau && `Avocat au Barreau de ${id.barreau}`,
    id.adresse,
    contact,
    id.site,
  ].filter(Boolean);
  return lines.join("  \n");
}

/**
 * Note de signature remplie : le texte après le commentaire `%%…%%` remplacé par la signature de la fiche, seulement
 * s'il contient encore le texte générique ; sinon null (signature déjà personnalisée). (fonction pure, testée)
 */
export function fillSignatureNote(note: string, fm: Record<string, unknown>): string | null {
  const m = /^([\s\S]*%%[\s\S]*?%%[ \t]*\r?\n)([\s\S]*)$/.exec(note);
  const head = m ? m[1] : "";
  const body = m ? m[2] : note;
  if (!body.includes(SIGNATURE_GENERIQUE)) return null;
  return `${head}${signatureFromFiche(fm)}\n`;
}

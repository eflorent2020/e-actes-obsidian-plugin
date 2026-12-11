import { App, TFile, loadPdfJs } from "obsidian";

/**
 * Métadonnées d'un fichier de pièce, lues localement (rien n'est envoyé à l'extérieur, règle 6 de AGENTS.md) :
 *   - images (JPEG, HEIC, TIFF, PNG, WebP) : EXIF par la bibliothèque exifr (date de prise de vue et de modification,
 *     coordonnées GPS, appareil, auteur) ;
 *   - PDF : dictionnaire d'information et XMP, lus avec pdf.js fourni par Obsidian (dates, logiciel, auteur) ;
 *   - tout fichier : empreinte SHA-256 (intégrité de la pièce).
 * Les coordonnées restent des coordonnées : pas de géocodage inverse (il faudrait un service en ligne).
 */

export interface FileMetadata {
  /** Date et heure du document (AAAA-MM-JJTHH:mm) : prise de vue d'une photo, création d'un PDF. */
  date?: string;
  /** Coordonnées GPS « latitude, longitude » (degrés décimaux, 6 décimales). */
  location?: string;
  /** Appareil photo (marque modèle) ou logiciel qui a créé / produit le PDF (xmp:CreatorTool). */
  tool?: string;
  /** Date de modification (AAAA-MM-JJ). */
  modified?: string;
  /** Auteur (PDF) ou photographe (EXIF Artist). */
  author?: string;
  /** Empreinte « sha256:<hex> » du fichier. */
  hash?: string;
}

// ------------------------------------------------------------------ pure helpers (tested)

const pad = (n: number) => String(n).padStart(2, "0");

/** Date locale AAAA-MM-JJ d'une Date valide, sinon undefined. (fonction pure, testée) */
export function isoDay(d: unknown): string | undefined {
  return d instanceof Date && !isNaN(d.getTime()) ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : undefined;
}

/**
 * Date et heure d'un PDF : « D:20261209103000+01'00' » (dictionnaire d'information) ou ISO « 2026-12-09T10:30:00+01:00 »
 * (XMP) → « 2026-12-09T10:30 » (heure telle qu'écrite dans le fichier, sans conversion de fuseau ; 00:00 si absente).
 * Année plausible seulement. (fonction pure, testée)
 */
export function parsePdfDate(v: unknown): string | undefined {
  const m = /^(?:D:)?(\d{4})-?(\d{2})?-?(\d{2})?(?:T?(\d{2}):?(\d{2}))?/.exec(String(v ?? "").trim());
  if (!m) return undefined;
  const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2] ?? 1), Number(m[3] ?? 1), Number(m[4] ?? 0), Number(m[5] ?? 0)];
  if (y < 1980 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return undefined;
  return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}`;
}

/** Date et heure locales AAAA-MM-JJTHH:mm d'une Date valide, sinon undefined. (fonction pure, testée) */
export function isoMinute(d: unknown): string | undefined {
  const day = isoDay(d);
  return day && `${day}T${pad((d as Date).getHours())}:${pad((d as Date).getMinutes())}`;
}

/** Coordonnées « lat, lon » (6 décimales) si valides et non nulles (0, 0 = GPS absent). (fonction pure, testée) */
export function formatCoords(lat: unknown, lon: unknown): string | undefined {
  const [a, b] = [Number(lat), Number(lon)];
  if (!isFinite(a) || !isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180 || (a === 0 && b === 0)) return undefined;
  return `${a.toFixed(6)}, ${b.toFixed(6)}`;
}

/** Texte nettoyé (espaces, caractères nuls), undefined si vide. */
const clean = (v: unknown): string | undefined => {
  const t = (typeof v === "string" ? v : "").replace(/\u0000/g, "").replace(/\s+/g, " ").trim();
  return t || undefined;
};

/** « A / B » sans doublon ni vide (« Microsoft Word / Microsoft Word » → « Microsoft Word »). (fonction pure, testée) */
export function joinTools(...parts: unknown[]): string | undefined {
  const out: string[] = [];
  for (const p of parts.map(clean)) if (p && !out.some((o) => o.toLowerCase() === p.toLowerCase())) out.push(p);
  return out.length ? out.join(" / ") : undefined;
}

/** Appareil : « marque modèle », sans répéter la marque déjà en tête du modèle (« Apple » + « iPhone 14 »). (fonction pure, testée) */
export function cameraName(make: unknown, model: unknown): string | undefined {
  const [mk, md] = [clean(make), clean(model)];
  if (mk && md) return md.toLowerCase().startsWith(mk.toLowerCase()) ? md : `${mk} ${md}`;
  return md ?? mk;
}

/** Métadonnées utiles d'une sortie d'exifr. (fonction pure, testée) */
export function fromExif(e: Record<string, unknown> | null | undefined): FileMetadata {
  if (!e) return {};
  return {
    date: isoMinute(e.DateTimeOriginal) ?? isoMinute(e.CreateDate),
    location: formatCoords(e.latitude, e.longitude),
    tool: cameraName(e.Make, e.Model) ?? clean(e.Software),
    modified: isoDay(e.ModifyDate),
    author: clean(e.Artist),
  };
}

/** Métadonnées utiles d'un PDF (dictionnaire d'information de pdf.js, XMP en secours). (fonction pure, testée) */
export function fromPdf(info: Record<string, unknown> | null | undefined, xmp: (key: string) => unknown = () => undefined): FileMetadata {
  const i = info ?? {};
  const dc = xmp("dc:creator");
  return {
    date: parsePdfDate(i.CreationDate) ?? parsePdfDate(xmp("xmp:createdate")),
    tool: joinTools(i.Creator ?? xmp("xmp:creatortool"), i.Producer ?? xmp("pdf:producer")),
    modified: (parsePdfDate(i.ModDate) ?? parsePdfDate(xmp("xmp:modifydate")))?.slice(0, 10),
    author: clean(i.Author) ?? clean(Array.isArray(dc) ? dc.join(", ") : dc),
  };
}

/** Empreinte « sha256:<hex> » d'un contenu. */
export async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return "sha256:" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const IMAGE = /^(jpe?g|heic|heif|tiff?|png|webp)$/i;

/** Extension lisible (image EXIF ou PDF). (fonction pure, testée) */
export function hasReadableMetadata(ext: string): boolean {
  return IMAGE.test(ext) || /^pdf$/i.test(ext);
}

// ------------------------------------------------------------------ lecture

/** Métadonnées du fichier et son empreinte ; le reste vide si le format n'est pas lu ou si la lecture échoue (jamais d'exception). */
export async function readFileMetadata(app: App, file: TFile): Promise<FileMetadata> {
  let data: ArrayBuffer;
  try {
    data = await app.vault.readBinary(file);
  } catch {
    return {};
  }
  const hash = await sha256(data).catch(() => undefined);
  try {
    if (IMAGE.test(file.extension)) {
      const exifr = (await import("exifr")).default;
      return { ...fromExif(await exifr.parse(data, { gps: true, tiff: true, exif: true, xmp: false, icc: false, iptc: false })), hash };
    }
    if (/^pdf$/i.test(file.extension)) {
      const pdfjs = await loadPdfJs();
      // copie : pdf.js peut s'approprier (détacher) le tampon transmis
      const doc = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;
      try {
        const meta = await doc.getMetadata();
        const x = meta?.metadata;
        return { ...fromPdf(meta?.info, (k) => x?.get?.(k)), hash };
      } finally {
        await doc.destroy();
      }
    }
  } catch {
    /* fichier illisible ou format inattendu : empreinte seule */
  }
  return { hash };
}

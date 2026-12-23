/**
 * Contenu d'un objet avant chiffrement (BACKUP-CRYPTO.md §5.3, BACKUP-SPEC.md §8.1) :
 *
 *   clair = codec (1 octet) ‖ données        codec 0x00 = données telles quelles, 0x01 = Brotli (RFC 7932)
 *
 * Compression sans perte, décidée à l'envoi par fichier et inscrite dans l'objet ; à la réception, l'octet est lu après
 * déchiffrement. La décompression est bornée par la taille d'origine (`size`), puis la sortie doit faire exactement
 * `size` octets et redonner `contentMac` : sinon l'objet est refusé.
 */
import * as zlib from "zlib";
import { Bytes, ProtocolError, concat, equal } from "./bytes";
import { contentMac } from "./keys";

export const CODEC_RAW = 0x00;
export const CODEC_BROTLI = 0x01;

/** Gain minimal pour garder la version compressée (10 %). */
export const MIN_GAIN = 0.1;
/** Au-delà de cette taille, l'essai se fait d'abord sur un échantillon. */
export const SAMPLE_ABOVE = 4 * 1024 * 1024;
export const SAMPLE_SIZE = 1024 * 1024;

/** Formats déjà compressés : jamais d'essai (BACKUP-SPEC.md §8.1, règle 1). */
const NEVER = new Set([
  "mp4", "mov", "m4v", "avi", "mkv", "webm", "m4a", "mp3", "aac", "ogg", "opus", "flac",
  "zip", "7z", "rar", "gz", "bz2", "xz", "zst", "br",
  "docx", "xlsx", "pptx", "odt", "ods", "odp", "epub",
  "jpg", "jpeg", "png", "webp", "heic", "heif", "gif", "avif",
]);

const extensionOf = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

/** Le fichier fait-il partie des formats qu'on n'essaie jamais de compresser ? */
export const neverCompressed = (path: string): boolean => NEVER.has(extensionOf(path));

function brotli(data: Bytes): Promise<Bytes> {
  return new Promise((resolve, reject) =>
    zlib.brotliCompress(
      data,
      { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length } },
      (err, out) => (err ? reject(err) : resolve(new Uint8Array(out.buffer, out.byteOffset, out.byteLength)))
    )
  );
}

const worthIt = (compressed: number, original: number) => compressed <= original * (1 - MIN_GAIN);

/**
 * Le clair à chiffrer pour ce fichier : Brotli si le format s'y prête et que le gain dépasse 10 % (échantillon d'1 Mio
 * d'abord au-delà de 4 Mio), sinon les données telles quelles.
 */
export async function packContent(path: string, data: Bytes): Promise<Bytes> {
  if (data.length === 0 || neverCompressed(path)) return concat(Uint8Array.of(CODEC_RAW), data);
  if (data.length > SAMPLE_ABOVE) {
    const sample = data.subarray(0, SAMPLE_SIZE);
    if (!worthIt((await brotli(sample)).length, sample.length)) return concat(Uint8Array.of(CODEC_RAW), data);
  }
  const compressed = await brotli(data);
  return worthIt(compressed.length, data.length) ? concat(Uint8Array.of(CODEC_BROTLI), compressed) : concat(Uint8Array.of(CODEC_RAW), data);
}

/** Décompression Brotli qui s'arrête au-delà de `size` octets (pas de « bombe de décompression »). */
function unbrotli(stream: Bytes, size: number): Promise<Bytes> {
  return new Promise((resolve, reject) =>
    zlib.brotliDecompress(stream, { maxOutputLength: Math.max(size, 1) }, (err, out) => {
      if (err) reject(new ProtocolError(err instanceof RangeError || /maxOutputLength|buffer/i.test(err.message) ? "CONTENT_TOO_LARGE" : "BAD_COMPRESSION"));
      else resolve(new Uint8Array(out.buffer, out.byteOffset, out.byteLength));
    })
  );
}

/**
 * Le fichier d'origine à partir du clair déchiffré : codec lu, décompression bornée par `size`, puis taille exacte et
 * `contentMac` vérifiés. Tout écart est un refus (rien ne doit être écrit sur le disque).
 */
export async function unpackContent(clear: Bytes, size: bigint | number, kCmp: Bytes, expectedMac: Bytes): Promise<Bytes> {
  if (clear.length === 0) throw new ProtocolError("BAD_CONTENT");
  const n = Number(size);
  if (!Number.isSafeInteger(n) || n < 0) throw new ProtocolError("BAD_CONTENT");
  const body = clear.subarray(1);
  let data: Bytes;
  if (clear[0] === CODEC_RAW) data = body;
  else if (clear[0] === CODEC_BROTLI) data = await unbrotli(body, n);
  else throw new ProtocolError("UNKNOWN_CODEC");
  if (data.length !== n) throw new ProtocolError("CONTENT_SIZE");
  if (!equal(await contentMac(kCmp, data), expectedMac)) throw new ProtocolError("CONTENT_MAC");
  return data;
}

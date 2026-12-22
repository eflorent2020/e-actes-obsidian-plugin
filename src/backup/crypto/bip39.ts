/**
 * Phrase de récupération (BACKUP-CRYPTO.md §4.1) : BIP-39, **encodage seulement** de 16 octets d'entropie en 12 mots
 * de la liste française (128 bits + 4 bits de somme de contrôle SHA-256, 12 index de 11 bits). Ni graine PBKDF2 ni
 * dérivation BIP-32.
 *
 * Saisie : minuscules ou majuscules, avec ou sans accents ; chaque mot est reconnu par ses quatre premières lettres
 * sans accents (uniques dans la liste française), le reste du mot doit correspondre s'il est saisi.
 */
import { Bytes, ProtocolError, expectLength } from "./bytes";
import { sha256 } from "./primitives";
import { FRENCH_WORDS } from "./wordlist-fr";

/** Minuscules sans accents (forme de comparaison). */
export const foldWord = (w: string): string => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const PREFIX = new Map(FRENCH_WORDS.map((w, i) => [foldWord(w).slice(0, 4), i]));

/** Entropie (16 octets) → 12 index de 11 bits, le dernier portant les 4 bits de somme de contrôle. */
export async function entropyToIndices(entropy: Bytes): Promise<number[]> {
  expectLength(entropy, 16, "entropie");
  const cs = (await sha256(entropy))[0] >> 4;
  let bits = BigInt(0);
  for (const b of entropy) bits = (bits << BigInt(8)) | BigInt(b);
  bits = (bits << BigInt(4)) | BigInt(cs);
  return Array.from({ length: 12 }, (_, i) => Number((bits >> BigInt(11 * (11 - i))) & BigInt(0x7ff)));
}

/** 12 index → entropie ; somme de contrôle fausse : refus. */
export async function indicesToEntropy(indices: number[]): Promise<Bytes> {
  if (indices.length !== 12 || indices.some((i) => !Number.isInteger(i) || i < 0 || i > 2047)) throw new ProtocolError("BAD_MNEMONIC");
  const bits = indices.reduce((acc, i) => (acc << BigInt(11)) | BigInt(i), BigInt(0));
  const entropy = new Uint8Array(16);
  for (let i = 0; i < 16; i++) entropy[i] = Number((bits >> BigInt(4 + 8 * (15 - i))) & BigInt(0xff));
  if ((await sha256(entropy))[0] >> 4 !== Number(bits & BigInt(0xf))) throw new ProtocolError("BAD_CHECKSUM");
  return entropy;
}

export async function entropyToWords(entropy: Bytes): Promise<string[]> {
  return (await entropyToIndices(entropy)).map((i) => FRENCH_WORDS[i]);
}

/** Index d'un mot saisi : quatre premières lettres sans accents ; le reste, s'il est saisi, doit correspondre. */
export function wordIndex(typed: string): number {
  const f = foldWord(typed.trim());
  const i = f.length >= 4 ? PREFIX.get(f.slice(0, 4)) : undefined;
  if (i === undefined || !foldWord(FRENCH_WORDS[i]).startsWith(f)) throw new ProtocolError("UNKNOWN_WORD", typed);
  return i;
}

/** Phrase saisie (mots séparés par des espaces, virgules, tirets ou retours à la ligne) → entropie. */
export async function wordsToEntropy(phrase: string): Promise<Bytes> {
  const words = phrase.split(/[\s,;-]+/).filter(Boolean);
  if (words.length !== 12) throw new ProtocolError("BAD_MNEMONIC", `${words.length} mots au lieu de 12`);
  return indicesToEntropy(words.map(wordIndex));
}

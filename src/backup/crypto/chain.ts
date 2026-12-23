/**
 * Journal authentifié (BACKUP-CRYPTO.md §7) : chaque commit est un maillon d'une chaîne MAC.
 *
 *   body_n  = enc("commit", vaultId, uint64(e), uint64(n), token_{n-1}, deviceId, uint64(nb entrées),
 *                 puis pour chaque entrée, triée par fileId : fileId, uint64(revision), deleted (1 octet),
 *                 objectId (vide si supprimée), SHA-256(meta))
 *   token_n = HMAC(K_chain_e, body_n)          token_0 = chaîne vide (avant le premier commit, n = 1)
 *
 * L'API ne recalcule pas le jeton (elle n'a pas la clé) mais vérifie que le corps cite exactement les entrées envoyées.
 */
import { Bytes, ProtocolError, compareBytes, equal, expectLength, readUint64be, toBigUint } from "./bytes";
import { NONE, bool, decodeEnc, enc, u64 } from "./enc";
import { hmac, sha256 } from "./primitives";

export interface ChainEntry {
  fileId: Bytes;
  revision: bigint | number;
  deleted: boolean;
  objectId: Bytes | null;
  meta: Bytes;
}

export interface CommitInput {
  vaultId: Bytes;
  epoch: bigint | number;
  n: bigint | number;
  prevToken: Bytes;
  deviceId: Bytes;
  entries: ChainEntry[];
}

export const TOKEN_0: Bytes = NONE;

async function entryFields(e: ChainEntry): Promise<Bytes[]> {
  expectLength(e.fileId, 16, "fileId");
  if (e.deleted !== (e.objectId === null)) throw new ProtocolError("ENTRY_SHAPE");
  return [e.fileId, u64(e.revision), bool(e.deleted), e.objectId ?? NONE, await sha256(e.meta)];
}

export async function commitBody(c: CommitInput): Promise<Bytes> {
  if (toBigUint(c.n) < BigInt(1)) throw new ProtocolError("BAD_COMMIT_N");
  if (c.prevToken.length !== 0) expectLength(c.prevToken, 32, "token");
  expectLength(c.deviceId, 16, "deviceId");
  const sorted = [...c.entries].sort((a, b) => compareBytes(a.fileId, b.fileId));
  sorted.forEach((e, i) => {
    if (i && equal(sorted[i - 1].fileId, e.fileId)) throw new ProtocolError("DUPLICATE_ENTRY");
  });
  const fields = await Promise.all(sorted.map(entryFields));
  return enc("commit", c.vaultId, u64(c.epoch), u64(c.n), c.prevToken, c.deviceId, u64(sorted.length), ...fields.flat());
}

/** Une entrée telle que le corps d'un commit la cite. */
export interface CitedEntry {
  fileId: Bytes;
  revision: bigint;
  deleted: boolean;
  /** null si supprimée. */
  objectId: Bytes | null;
  metaSha256: Bytes;
}

export interface ParsedCommit {
  vaultId: Bytes;
  epoch: bigint;
  n: bigint;
  prevToken: Bytes;
  deviceId: Bytes;
  entries: CitedEntry[];
}

/**
 * Relit le corps canonique d'un commit reçu (le corps entier est authentifié par le jeton : ce qu'il cite fait foi).
 * Refus s'il est mal formé.
 */
export function parseCommitBody(body: Bytes): ParsedCommit {
  const f = decodeEnc("commit", body);
  if (f.length < 6) throw new ProtocolError("BAD_COMMIT_BODY");
  const count = Number(readUint64be(f[5]));
  if (f.length !== 6 + 5 * count || f.some((x, i) => i === 1 || i === 2 || i === 5 ? x.length !== 8 : false)) throw new ProtocolError("BAD_COMMIT_BODY");
  const entries: CitedEntry[] = [];
  for (let i = 6; i < f.length; i += 5) {
    if (f[i].length !== 16 || f[i + 1].length !== 8 || f[i + 2].length !== 1 || f[i + 4].length !== 32) throw new ProtocolError("BAD_COMMIT_BODY");
    const deleted = f[i + 2][0] === 1;
    entries.push({ fileId: f[i], revision: readUint64be(f[i + 1]), deleted, objectId: deleted ? null : f[i + 3], metaSha256: f[i + 4] });
  }
  return { vaultId: f[0], epoch: readUint64be(f[1]), n: readUint64be(f[2]), prevToken: f[3], deviceId: f[4], entries };
}

export const commitToken = async (kChain: Bytes, body: Bytes): Promise<Bytes> => hmac(kChain, body);

export interface VerifiedHead {
  n: bigint;
  token: Bytes;
}

/**
 * Vérifie une suite de commits reçus à partir de la tête mémorisée : numéros consécutifs, chaque jeton recalculé sur
 * le précédent. `keyFor(e)` donne K_chain de l'époque e. Toute rupture est un refus (retour en arrière, troncature,
 * réordonnancement, commit forgé).
 */
export async function verifyChain(head: VerifiedHead, commits: (CommitInput & { token: Bytes })[], keyFor: (epoch: bigint) => Promise<Bytes>): Promise<VerifiedHead> {
  let cur = head;
  for (const c of commits) {
    if (toBigUint(c.n) !== cur.n + BigInt(1)) throw new ProtocolError("CHAIN_GAP");
    if (!equal(c.prevToken, cur.token)) throw new ProtocolError("CHAIN_PREV_TOKEN");
    const expected = await commitToken(await keyFor(toBigUint(c.epoch)), await commitBody(c));
    if (!equal(expected, c.token)) throw new ProtocolError("CHAIN_TOKEN");
    cur = { n: toBigUint(c.n), token: c.token };
  }
  return cur;
}

/**
 * Cache des réponses PISTE (quota limité) : clé = requête (méthode, URL, corps), durée de vie limitée, taille bornée
 * (les plus anciennes sortent d'abord). Ne contient que des réponses des API publiques (textes, décisions).
 *
 *  - SqliteCache : base SQLite `piste-cache.sqlite` du dossier du plugin (hors dépôt), par le module `node:sqlite`
 *    intégré à Node / Electron (Obsidian 1.15 : Electron 43) : rien à installer.
 *  - MemoryCache : repli en mémoire si `node:sqlite` est indisponible (version d'Obsidian plus ancienne), et tests.
 * Testés : test/references-verify.test.ts.
 */

export interface PisteCache {
  get(key: string): unknown | undefined;
  set(key: string, value: unknown): void;
  readonly size: number;
  close?(): void;
}

/** Durée de vie par défaut : 7 jours (un texte ou une décision change rarement ; la version datée est dans la clé). */
export const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;
export const CACHE_MAX = 5000;

export class MemoryCache implements PisteCache {
  private entries = new Map<string, { t: number; v: unknown }>();

  constructor(
    private now: () => number = Date.now,
    private ttl = CACHE_TTL_MS,
    private max = CACHE_MAX
  ) {}

  get(key: string): unknown | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    if (this.now() - e.t > this.ttl) {
      this.entries.delete(key);
      return undefined;
    }
    return e.v;
  }

  set(key: string, value: unknown): void {
    this.entries.delete(key); // réinsertion : la plus récente en dernier
    this.entries.set(key, { t: this.now(), v: value });
    while (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value as string);
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Partie de l'API `node:sqlite` utilisée (types absents de @types/node 20). */
interface Statement {
  get(...params: unknown[]): Record<string, unknown> | undefined;
  run(...params: unknown[]): unknown;
}
interface DatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
}

/** Ménage (expirées, excédent) toutes les PRUNE_EVERY écritures, et à l'ouverture. */
const PRUNE_EVERY = 100;

export class SqliteCache implements PisteCache {
  private db: DatabaseSync;
  private q: Record<"get" | "set" | "del" | "expire" | "trim" | "count", Statement>;
  private writes = 0;

  /** Ouvre (ou crée) la base `path` ; lève une exception si `node:sqlite` est indisponible. */
  constructor(
    path: string,
    private now: () => number = Date.now,
    private ttl = CACHE_TTL_MS,
    private max = CACHE_MAX
  ) {
    const { DatabaseSync } = require("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };
    this.db = new DatabaseSync(path);
    this.db.exec("CREATE TABLE IF NOT EXISTS piste_cache (key TEXT PRIMARY KEY, t INTEGER NOT NULL, v TEXT NOT NULL); CREATE INDEX IF NOT EXISTS piste_cache_t ON piste_cache (t);");
    this.q = {
      get: this.db.prepare("SELECT t, v FROM piste_cache WHERE key = ?"),
      set: this.db.prepare("INSERT OR REPLACE INTO piste_cache (key, t, v) VALUES (?, ?, ?)"),
      del: this.db.prepare("DELETE FROM piste_cache WHERE key = ?"),
      expire: this.db.prepare("DELETE FROM piste_cache WHERE t < ?"),
      trim: this.db.prepare("DELETE FROM piste_cache WHERE key IN (SELECT key FROM piste_cache ORDER BY t DESC LIMIT -1 OFFSET ?)"),
      count: this.db.prepare("SELECT COUNT(*) AS n FROM piste_cache"),
    };
    this.prune();
  }

  get(key: string): unknown | undefined {
    const row = this.q.get.get(key);
    if (!row) return undefined;
    if (this.now() - Number(row.t) > this.ttl) {
      this.q.del.run(key);
      return undefined;
    }
    try {
      return JSON.parse(String(row.v));
    } catch {
      this.q.del.run(key);
      return undefined;
    }
  }

  set(key: string, value: unknown): void {
    this.q.set.run(key, this.now(), JSON.stringify(value));
    if (++this.writes % PRUNE_EVERY === 0) this.prune();
  }

  /** Retire les entrées expirées et l'excédent (les plus anciennes). */
  prune(): void {
    this.q.expire.run(this.now() - this.ttl);
    this.q.trim.run(this.max);
  }

  get size(): number {
    return Number(this.q.count.get()?.n ?? 0);
  }

  close(): void {
    this.db.close();
  }
}

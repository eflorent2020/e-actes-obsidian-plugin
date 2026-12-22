import { DpopKey, generateDpopKey, jwkThumbprint } from "./jose";

/**
 * Identifiants de l'appareil (PLAN-auth.md, T2) : la clé DPoP et le jeton de rafraîchissement, rien d'autre.
 * Les jetons d'accès (5 min) restent en mémoire (T4), jamais enregistrés.
 *
 * - Clé DPoP : `CryptoKey` NON exportable, conservée telle quelle (IndexedDB : storage.ts) ; elle signe, ne se lit
 *   jamais. Perdue (données du navigateur effacées, coffre copié ailleurs) : il faut se reconnecter.
 * - Jeton de rafraîchissement : stockage des secrets d'Obsidian (1.11.4+), sinon IndexedDB à côté de la clé
 *   (storage.ts) ; jamais data.json (le coffre peut être sauvegardé par git). Chaque rafraîchissement le remplace
 *   (rotation) : enregistré aussitôt.
 *
 * Sans « obsidian » : les deux stockages sont injectés (en mémoire dans les tests).
 */

export interface KeyStore {
  load(): Promise<DpopKey | null>;
  save(key: DpopKey): Promise<void>;
  remove(): Promise<void>;
}

export interface SecretStore {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Secret dans `primary`, repris de `legacy` s'il n'y est encore que là (ex. IndexedDB avant la mise à jour
 * d'Obsidian vers 1.11.4 : stockage des secrets) ; `legacy` est alors vidé. (testé)
 */
export class MigratingSecretStore implements SecretStore {
  constructor(private primary: SecretStore, private legacy: SecretStore) {}
  async get(): Promise<string | null> {
    const p = await this.primary.get();
    if (p) return p;
    const l = await this.legacy.get();
    if (!l) return null;
    await this.primary.set(l);
    await this.legacy.clear();
    return l;
  }
  async set(value: string): Promise<void> {
    await this.primary.set(value);
  }
  async clear(): Promise<void> {
    await this.primary.clear();
    await this.legacy.clear();
  }
}

export class DeviceCredentials {
  private key: DpopKey | null = null;
  private jkt: string | null = null;

  constructor(private keys: KeyStore, private secrets: SecretStore, private newKey: () => Promise<DpopKey> = generateDpopKey) {}

  /** Clé DPoP de l'appareil, créée et enregistrée au premier besoin (connexion). */
  async ensureKey(): Promise<DpopKey> {
    if (this.key) return this.key;
    const stored = await this.keys.load();
    if (stored) return (this.key = stored);
    const created = await this.newKey();
    await this.keys.save(created);
    return (this.key = created);
  }

  /** Clé existante, sans en créer (appels des services) ; null si aucune. */
  async existingKey(): Promise<DpopKey | null> {
    if (!this.key) this.key = await this.keys.load();
    return this.key;
  }

  /** Empreinte de la clé (`dpop_jkt` de la page de consentement). */
  async thumbprint(): Promise<string> {
    if (!this.jkt) this.jkt = await jwkThumbprint((await this.ensureKey()).publicJwk);
    return this.jkt;
  }

  async refreshToken(): Promise<string | null> {
    return (await this.secrets.get()) || null;
  }

  /** Nouveau jeton de rafraîchissement (échange du code, puis chaque rafraîchissement : l'ancien est mort). */
  async setRefreshToken(token: string): Promise<void> {
    await this.secrets.set(token);
  }

  /** Appareil connecté : une clé et un jeton de rafraîchissement. */
  async isSignedIn(): Promise<boolean> {
    return !!(await this.refreshToken()) && !!(await this.existingKey());
  }

  /**
   * Déconnexion ou appareil révoqué (`invalid_grant`) : jeton et clé effacés ; la prochaine connexion crée une
   * nouvelle clé (nouvel appareil côté compte).
   */
  async clear(): Promise<void> {
    await this.secrets.clear();
    this.key = null;
    this.jkt = null;
    await this.keys.remove();
  }
}

/** Stockages en mémoire (tests, ou repli sans IndexedDB : connexion perdue à la fermeture d'Obsidian). */
export class MemoryKeyStore implements KeyStore {
  private key: DpopKey | null = null;
  async load(): Promise<DpopKey | null> {
    return this.key;
  }
  async save(key: DpopKey): Promise<void> {
    this.key = key;
  }
  async remove(): Promise<void> {
    this.key = null;
  }
}

export class MemorySecretStore implements SecretStore {
  private value: string | null = null;
  async get(): Promise<string | null> {
    return this.value;
  }
  async set(value: string): Promise<void> {
    this.value = value;
  }
  async clear(): Promise<void> {
    this.value = null;
  }
}

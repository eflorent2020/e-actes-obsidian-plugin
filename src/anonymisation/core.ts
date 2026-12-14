/**
 * Anonymisation réversible d'un dossier d'affaire vers le bac à sable : logique pure (sans Obsidian ni stella).
 *
 * Le moteur est la bibliothèque @stll/anonymize (stella), chargée par anonymisation/stella.ts ; les actions
 * (clic droit) sont dans anonymisation/index.ts. Ici : noms connus de l'affaire, détections fournies à stella,
 * noms de fichiers, note `_Anonymisation.md` (dictionnaire chiffré) et chiffrement.
 *
 * Réversibilité : la session stella (jeton ↔ texte d'origine) est exportée par `toEncryptedArchive(clé)` ; la clé
 * vient du mot de passe des réglages (scrypt). La liste des fichiers (chemins d'origine, donc des noms) est chiffrée
 * à part (AES-256-GCM) avec une seconde clé tirée du même mot de passe.
 */

/** Nom de la note du dictionnaire, à la racine de chaque copie anonymisée. */
export const ANON_NOTE = "_Anonymisation.md";
/** Version du format de la note `_Anonymisation.md`. */
export const ANON_FORMAT = 3;
/** Langue des documents pour stella. */
export const ANON_LANGUAGE = "fr";

// ------------------------------------------------------------------ noms connus de l'affaire

/** Civilités et titres retirés d'un nom (comparaison en minuscules, sans point final). */
const CIVILITES = new Set(["monsieur", "madame", "mademoiselle", "m", "mme", "mlle", "mr", "me", "maître", "maitre", "docteur", "dr", "pr", "professeur"]);
/** Mots de liaison d'un nom, jamais remplacés seuls. */
const PARTICULES = new Set(["de", "du", "des", "la", "le", "les", "d", "l", "van", "von", "der", "den", "y", "épouse", "epouse", "ép", "ep", "née", "nee", "veuve", "vve", "et"]);
/** Mots d'un intitulé de dossier qui ne sont pas des noms (« Chadet - Dettes », « Accueil »). */
const NON_NOMS = new Set(["accueil", "succession", "dettes", "divorce", "location", "bureau", "sci", "sarl", "sas", "sa", "eurl", "syndicat", "cour", "appel"]);
/** Formules et fonctions que stella prend parfois pour un nom (« Bien cordialement », « Votre dévouée »). */
const POLITESSE = new Set([
  "bien", "cordialement", "codialement", "bien-cordialement", "dévoué", "dévouée", "dévoués", "sincèrement", "salutations", "respectueusement",
  "confraternellement", "amicalement", "bonjour", "bonsoir", "merci", "bonne", "journée", "cher", "chère", "chers", "confrère", "consœur",
  "consoeur", "avocat", "avocate", "tribunal", "juge", "greffe", "votre", "vos", "nos", "notre",
]);

/**
 * Mots d'un nom de personne à remplacer partout : « Me Jean-Pierre de La Tour » → Jean-Pierre, Jean, Pierre, Tour
 * (civilités, particules, formules de politesse et initiales retirées ; un mot composé donne aussi ses parties ;
 * un mot doit commencer par une majuscule). (fonction pure, testée)
 */
export function nameTokens(fullName: string): string[] {
  const out: string[] = [];
  const keep = (w: string) => {
    const low = w.toLowerCase();
    return w.length >= 2 && !CIVILITES.has(low) && !PARTICULES.has(low) && !POLITESSE.has(low) && /^\p{Lu}/u.test(w) && /^[\p{L}'’-]+$/u.test(w);
  };
  for (const raw of fullName.split(/[\s,;()"«»]+/)) {
    const w = raw.replace(/^[.'’-]+|[.'’-]+$/g, "");
    if (!keep(w)) continue;
    out.push(w);
    if (w.includes("-")) for (const part of w.split("-")) if (part.length >= 3 && keep(part)) out.push(part);
  }
  return out;
}

/**
 * Noms tirés du nom du dossier d'affaire « AAAA-NNN Client c. Adversaire » : le premier mot de chaque partie ; pour
 * « Client - Objet », seulement le client. (fonction pure, testée)
 */
export function intituleNames(caseFolderName: string): string[] {
  const intitule = caseFolderName.replace(/^\d{4}-\d{3}\s+/, "").trim();
  const parts = /\s+c\.\s+/i.test(intitule) ? intitule.split(/\s+c\.\s+/i) : [intitule.split(/\s+-\s+/)[0]];
  const out: string[] = [];
  for (const part of parts) {
    const first = nameTokens(part)[0];
    if (first && !NON_NOMS.has(first.toLowerCase())) out.push(first);
  }
  return out;
}

/**
 * Autres noms possibles d'un intitulé « Client - Autre - Objet » : segments suivants d'un seul mot, hors mots connus
 * (« Bellaton » dans « Dardaine - Bellaton - Succession », pas « Ventes 23 24 »). Ils ne comptent comme noms que si
 * stella a aussi repéré ce mot dans un nom de personne du dossier (voir confirmedNames). (fonction pure, testée)
 */
export function intituleMaybeNames(caseFolderName: string): string[] {
  const intitule = caseFolderName.replace(/^\d{4}-\d{3}\s+/, "").trim();
  if (/\s+c\.\s+/i.test(intitule)) return [];
  return intitule
    .split(/\s+-\s+/)
    .slice(1)
    .filter((seg) => !/\s/.test(seg.trim()))
    .flatMap((seg) => nameTokens(seg))
    .filter((w) => !NON_NOMS.has(w.toLowerCase()));
}

/** Noms possibles confirmés par un nom de personne trouvé par stella (comparaison sans casse). (fonction pure, testée) */
export function confirmedNames(maybe: string[], guessed: Iterable<string>): string[] {
  const seen = new Set<string>();
  for (const g of guessed) for (const t of nameTokens(g)) seen.add(t.toLowerCase());
  return maybe.filter((m) => seen.has(m.toLowerCase()));
}

/**
 * Mot à rechercher. `sur` : nom connu de l'affaire (intitulé, fiche liée, partie du dossier), cherché quelle que soit
 * la casse ; sinon nom deviné par stella, cherché en casse exacte et en capitales (en minuscules seulement dans une
 * adresse ou un identifiant), pour ne pas remplacer un nom commun.
 */
export interface NameToken {
  t: string;
  sur: boolean;
}

/** Mots uniques des noms connus (`sure`) et devinés (`guessed`), les plus longs d'abord. (fonction pure, testée) */
export function uniqueTokens(sure: Iterable<string>, guessed: Iterable<string> = []): NameToken[] {
  const map = new Map<string, NameToken>();
  for (const n of sure) for (const t of nameTokens(n)) map.set(t.toLowerCase(), { t, sur: true });
  for (const n of guessed)
    for (const t of nameTokens(n)) {
      const k = t.toLowerCase();
      if (!map.has(k)) map.set(k, { t, sur: false });
    }
  return [...map.values()].sort((a, b) => b.t.length - a.t.length || a.t.localeCompare(b.t));
}

// ------------------------------------------------------------------ détections fournies à stella

/** Détection « fournie par l'appelant » (format de stella : `planTextBatchWithCallerDetections`). */
export interface CallerDetection {
  start: number;
  end: number;
  label: string;
  score: number;
  providerId: string;
  detectionId: string;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Occurrences des mots dans le texte (mot entier : « _ », « - » et les chiffres séparent : « DUPONT__1.eml », « dupont007 »), sans
 * chevauchement (le mot le plus long gagne). Nom connu : toute casse. Nom deviné : casse exacte ou capitales, et en
 * minuscules seulement collé à « . », « @ », « _ », « - » ou un chiffre (« jean.dupont@ », « dupont007 »). Stella les ajoute à ses propres
 * détections (étiquette `person`). (fonction pure, testée)
 */
export function findNameDetections(text: string, tokens: NameToken[], idPrefix = "n"): CallerDetection[] {
  const taken: [number, number][] = [];
  const out: CallerDetection[] = [];
  const free = (s: number, e: number) => taken.every(([a, b]) => e <= a || s >= b);
  const B = "(?<!\\p{L})";
  const E = "(?!\\p{L})";
  const patterns: { len: number; re: RegExp }[] = [];
  for (const { t, sur } of tokens) {
    const x = escapeRe(t);
    if (sur) {
      patterns.push({ len: t.length, re: new RegExp(`${B}${x}${E}`, "giu") });
      continue;
    }
    patterns.push({ len: t.length, re: new RegExp(`${B}${x}${E}`, "gu") });
    if (t.toUpperCase() !== t) patterns.push({ len: t.length, re: new RegExp(`${B}${escapeRe(t.toUpperCase())}${E}`, "gu") });
    const low = escapeRe(t.toLowerCase());
    if (t.length >= 3) patterns.push({ len: t.length, re: new RegExp(`(?<=[.@_-])${low}${E}|${B}${low}(?=\\d|[.@_-][\\p{L}\\p{N}])`, "gu") });
  }
  for (const { re } of patterns.sort((a, b) => b.len - a.len)) {
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const s = m.index;
      const e = s + m[0].length;
      if (!free(s, e)) continue;
      taken.push([s, e]);
      out.push({ start: s, end: e, label: "person", score: 1, providerId: "e-actes", detectionId: `${idPrefix}${out.length}` });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Remplacements (positions dans le texte d'origine) appliqués de la fin vers le début. (fonction pure, testée) */
export function applyReplacements(text: string, reps: readonly { start: number; end: number; replacement: string }[]): string {
  let out = text;
  for (const r of [...reps].sort((a, b) => b.start - a.start)) out = out.slice(0, r.start) + r.replacement + out.slice(r.end);
  return out;
}

// ------------------------------------------------------------------ numéro de dossier (conservé)

/** Numéro de dossier du cabinet en tête du nom du dossier d'affaire (« 2026-047 Dupont c. Dupont » → 2026-047). (fonction pure, testée) */
export function caseNumberOf(caseFolderName: string): string | null {
  return /^(\d{4}-\d{3,4})(?!\d)/.exec(caseFolderName.trim())?.[1] ?? null;
}

/**
 * Dossiers d'affaire (noms des sous-dossiers de « 10 Dossiers ») portant ce numéro : la dé-anonymisation retrouve le
 * dossier par son numéro, même renommé depuis la copie. (fonction pure, testée)
 */
export function casesWithNumber(folderNames: string[], numero: string): string[] {
  return numero ? folderNames.filter((n) => caseNumberOf(n) === numero) : [];
}

/**
 * Écritures du numéro de dossier, conservées en clair dans le bac à sable (l'utilisateur sait de quel dossier il
 * s'agit) : 2026-047, 2026-47, 20260047 (ancien logiciel), 2026-0047. (fonction pure, testée)
 */
export function caseNumberForms(numero: string | null): string[] {
  const m = /^(\d{4})-(\d{3,4})$/.exec(numero ?? "");
  if (!m) return [];
  const [, y, n] = m;
  const short = String(parseInt(n, 10));
  return [...new Set([`${y}-${n}`, `${y}-${short}`, `${y}-${n.padStart(4, "0")}`, `${y}${n.padStart(4, "0")}`])];
}

/** Positions des écritures du numéro dans le texte (nombre entier : pas au milieu d'un autre nombre). (fonction pure, testée) */
export function keepSpans(text: string, forms: string[]): [number, number][] {
  const out: [number, number][] = [];
  for (const f of [...forms].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`(?<!\\d)${escapeRe(f)}(?!\\d)`, "g");
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const span: [number, number] = [m.index, m.index + f.length];
      if (out.every(([a, b]) => span[1] <= a || span[0] >= b)) out.push(span);
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Intervalle [start, end) privé des intervalles `holes` (triés) : morceaux restants. (fonction pure, testée) */
export function subtractSpans(start: number, end: number, holes: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let cur = start;
  for (const [a, b] of holes) {
    if (b <= cur || a >= end) continue;
    if (a > cur) out.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (cur < end) out.push([cur, end]);
  return out;
}

// ------------------------------------------------------------------ variantes de casse

/**
 * Stella associe UN texte d'origine à chaque jeton, sans tenir compte de la casse : « Dupont » puis « DUPONT »
 * reçoivent le même jeton, restauré en « Dupont ». Pour que la restauration soit exacte, un passage qui diffère du
 * texte retenu pour son jeton reçoit un jeton de variante `[PERSON_k3f9_1_2]`, enregistré dans `variantes`
 * (jeton → texte d'origine), restauré avant stella.
 *
 * `canon` : texte retenu par stella pour chaque jeton (dictionnaire de la session ; à défaut, le premier rencontré) ;
 * `variantes` : complétée. Les deux sont partagées par tous les fichiers de la session. (fonction pure, testée)
 */
export function withCaseVariants(
  text: string,
  reps: readonly { start: number; end: number; replacement: string }[],
  canon: Map<string, string>,
  variantes: Map<string, string>
): { start: number; end: number; replacement: string }[] {
  const byText = new Map<string, string>();
  for (const [ph, orig] of variantes) byText.set(`${ph.slice(0, ph.lastIndexOf("_"))}]\u0000${orig}`, ph);
  return reps.map((r) => {
    const orig = text.slice(r.start, r.end);
    const first = canon.get(r.replacement);
    if (first === undefined) {
      canon.set(r.replacement, orig);
      return r;
    }
    if (first === orig) return r;
    const key = `${r.replacement}\u0000${orig}`;
    let ph = byText.get(key);
    if (!ph) {
      let n = 2;
      while (variantes.has(r.replacement.replace(/\]$/, `_${n}]`))) n++;
      ph = r.replacement.replace(/\]$/, `_${n}]`);
      variantes.set(ph, orig);
      byText.set(key, ph);
    }
    return { ...r, replacement: ph };
  });
}

/** Remplace les jetons de variante par leur texte d'origine (avant la restauration par stella). (fonction pure, testée) */
export function restoreVariants(text: string, variantes: Record<string, string>): string {
  const keys = Object.keys(variantes).sort((a, b) => b.length - a.length);
  if (!keys.length) return text;
  const re = new RegExp(keys.map(escapeRe).join("|"), "g");
  return text.replace(re, (m) => variantes[m] ?? m);
}

// ------------------------------------------------------------------ jetons et noms de fichiers

/** Identifiant de session : 4 caractères (lettre puis lettres / chiffres), repris dans chaque jeton (`PERSON_1_k3f9`). */
export function newSessionId(rand: () => number = Math.random): string {
  const letters = "abcdefghijkmnpqrstuvwxyz";
  const chars = letters + "23456789";
  let id = letters[Math.floor(rand() * letters.length)];
  while (id.length < 4) id += chars[Math.floor(rand() * chars.length)];
  return id;
}

/** Jetons d'une session au format de stella : `[PERSON_k3f9_1]` (variante de casse : `[PERSON_k3f9_1_2]`). */
export const placeholderRe = (sid: string) => new RegExp(`\\[([A-Z][A-Z_]*)_${escapeRe(sid)}_(\\d+)(?:_\\d+)?\\]`, "g");

/** Étiquettes des jetons de stella (en capitales) : délimitent un jeton sans crochets (displayRe). */
const LABEL_KEYS = [
  "PERSON", "ORGANIZATION", "PHONE_NUMBER", "ADDRESS", "COUNTRY", "EMAIL_ADDRESS", "DATE_OF_BIRTH", "DATE",
  "BANK_ACCOUNT_NUMBER", "IBAN", "TAX_IDENTIFICATION_NUMBER", "IDENTITY_CARD_NUMBER", "BIRTH_NUMBER",
  "NATIONAL_IDENTIFICATION_NUMBER", "SOCIAL_SECURITY_NUMBER", "REGISTRATION_NUMBER", "CASE_NUMBER",
  "CREDIT_CARD_NUMBER", "PASSPORT_NUMBER", "CRYPTO", "MONETARY_AMOUNT", "LAND_PARCEL", "MISC", "IP_ADDRESS",
  "MAC_ADDRESS", "URL",
];

/**
 * Jetons écrits dans le bac à sable : `PERSON_7_k3f9` (variante de casse : `PERSON_7_2_k3f9`), sans crochets ni
 * caractère spécial pour Markdown ou YAML (les soulignés à l'intérieur d'un mot ne font ni gras ni italique).
 * L'identifiant de session, en fin de jeton, le termine sans ambiguïté, même collé à des chiffres ou des lettres.
 */
const displayRe = (sid: string) =>
  new RegExp(`(?<![A-Za-z0-9])(${LABEL_KEYS.join("|")})_(\\d+)(?:_(\\d+))?_${escapeRe(sid)}`, "g");

/** Jetons de stella → jetons du bac à sable : `[PERSON_k3f9_7]` → `PERSON_7_k3f9`. (fonction pure, testée) */
export function toDisplay(text: string, sid: string): string {
  return text.replace(placeholderRe(sid), (m) => {
    const x = new RegExp(`^\\[([A-Z][A-Z_]*)_${escapeRe(sid)}_(\\d+)(?:_(\\d+))?\\]$`).exec(m);
    return x ? `${x[1]}_${x[2]}${x[3] ? `_${x[3]}` : ""}_${sid}` : m;
  });
}

/**
 * Jetons du bac à sable → jetons de stella (avant la restauration) : `PERSON_7_k3f9` → `[PERSON_k3f9_7]` ; anciens
 * noms de fichiers entre parenthèses `(PERSON_k3f9_7)` → `[PERSON_k3f9_7]` ; les jetons déjà entre crochets (copies
 * des versions précédentes) restent tels quels. (fonction pure, testée)
 */
export function fromDisplay(text: string, sid: string): string {
  return text
    .replace(displayRe(sid), (_m, label: string, n: string, k: string | undefined) => `[${label}_${sid}_${n}${k ? `_${k}` : ""}]`)
    .replace(new RegExp(`\\(([A-Z][A-Z_]*_${escapeRe(sid)}_\\d+(?:_\\d+)?)\\)`, "g"), "[$1]");
}

/** Nombre de jetons de la session restés dans un texte (jetons inconnus après restauration), tous formats. (fonction pure, testée) */
export function countPlaceholders(text: string, sid: string): number {
  return (fromDisplay(text, sid).match(placeholderRe(sid)) ?? []).length;
}

/**
 * Nom de fichier ou de dossier anonymisé (jetons déjà au format du bac à sable, `PERSON_1_k3f9`) : caractères
 * interdits (Windows, liens Obsidian) remplacés ; crochets restants en parenthèses. (fonction pure, testée)
 */
export function safeSegment(seg: string): string {
  const s = seg
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .replace(/[\\/:*?"<>|#^]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
  return s || "_";
}

/** Horodatage local pour un nom de dossier : « 2026-12-14 08h30 ». (fonction pure, testée) */
export function folderStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}h${p(d.getMinutes())}`;
}

/** Date et heure locales avec décalage : « 2026-12-14T08:30:12+01:00 ». (fonction pure, testée) */
export function isoLocal(d: Date): string {
  const p = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `${sign}${p(Math.trunc(off / 60))}:${p(off % 60)}`
  );
}

// ------------------------------------------------------------------ chiffrement

/** Paramètres de dérivation de clé (scrypt), enregistrés dans la note pour pouvoir les changer plus tard. */
export interface KdfParams {
  algo: "scrypt";
  N: number;
  r: number;
  p: number;
  /** Sel, base64. */
  salt: string;
}

export const DEFAULT_KDF: Omit<KdfParams, "salt"> = { algo: "scrypt", N: 1 << 15, r: 8, p: 1 };

type NodeCrypto = typeof import("crypto");
const nodeCrypto = (): NodeCrypto => require("crypto") as NodeCrypto;

export function newKdf(): KdfParams {
  return { ...DEFAULT_KDF, salt: nodeCrypto().randomBytes(16).toString("base64") };
}

/** Deux clés de 32 octets tirées du mot de passe : `session` (archive stella) et `carte` (liste des fichiers). */
export function deriveKeys(password: string, kdf: KdfParams): Promise<{ session: Uint8Array; carte: Uint8Array }> {
  const c = nodeCrypto();
  return new Promise((resolve, reject) =>
    c.scrypt(password, Buffer.from(kdf.salt, "base64"), 64, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 256 * kdf.N * kdf.r }, (err, key) =>
      err ? reject(err) : resolve({ session: new Uint8Array(key.subarray(0, 32)), carte: new Uint8Array(key.subarray(32, 64)) })
    )
  );
}

/** Bloc chiffré AES-256-GCM (base64). */
export interface Sealed {
  iv: string;
  tag: string;
  data: string;
}

export function seal(value: unknown, key: Uint8Array): Sealed {
  const c = nodeCrypto();
  const iv = c.randomBytes(12);
  const cipher = c.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

/** Déchiffre un bloc ; lève une erreur si la clé (le mot de passe) est mauvaise ou le bloc modifié. */
export function unseal<T>(s: Sealed, key: Uint8Array): T {
  const d = nodeCrypto().createDecipheriv("aes-256-gcm", key, Buffer.from(s.iv, "base64"));
  d.setAuthTag(Buffer.from(s.tag, "base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(s.data, "base64")), d.final()]).toString("utf8")) as T;
}

// ------------------------------------------------------------------ note _Anonymisation.md

/** Contenu chiffré de la carte : dossier d'origine et correspondance des fichiers. */
export interface AnonCarte {
  /** Chemin du dossier d'affaire d'origine dans le coffre. */
  source: string;
  /**
   * Un élément par fichier copié : chemins relatifs (d'origine → copie anonymisée) et empreintes SHA-256 des deux
   * contenus au moment de la copie (ou de la dernière restitution) : la restitution dans le dossier n'a lieu que si la
   * copie a changé depuis et que l'original, lui, n'a pas changé (returnStatus).
   */
  fichiers: CarteFichier[];
  /** Restitutions dans le dossier d'origine : date et heure, chemins (relatifs au dossier) écrits. */
  restitutions?: { date: string; fichiers: string[] }[];
  /** Jetons de variante de casse → texte d'origine (voir withCaseVariants). */
  variantes: Record<string, string>;
}

export interface CarteFichier {
  source: string;
  copie: string;
  /** Empreinte de l'original (absente : copie faite avant cette version). */
  hashSource?: string;
  /** Empreinte de la copie anonymisée. */
  hashCopie?: string;
}

/** Empreinte SHA-256 (hexadécimal) d'un texte. (fonction pure, testée) */
export function sha256(text: string): string {
  return nodeCrypto().createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Notes de la copie qui seraient perdues à sa suppression : modifiées depuis la copie (ou la dernière restitution),
 * ou ajoutées dans le bac à sable. `current` : chemin relatif à la copie → empreinte actuelle. (fonction pure, testée)
 */
export function unreturnedNotes(fichiers: CarteFichier[], current: Map<string, string>): string[] {
  const byCopy = new Map(fichiers.map((f) => [f.copie, f]));
  return [...current]
    .filter(([rel, h]) => {
      const e = byCopy.get(rel);
      return !e || (e.hashCopie !== undefined && e.hashCopie !== h);
    })
    .map(([rel]) => rel)
    .sort();
}

/** Sort d'une note de la copie à la restitution dans le dossier d'origine. */
export type ReturnStatus = "restituer" | "nouveau" | "non-modifie" | "cible-modifiee" | "cible-absente" | "cible-existe" | "identique" | "sans-empreinte";

export const RETURN_LABELS: Record<ReturnStatus, string> = {
  restituer: "modifiée dans le bac à sable : à restituer",
  nouveau: "nouvelle note du bac à sable : à créer dans le dossier",
  "non-modifie": "non modifiée dans le bac à sable depuis la copie",
  "cible-modifiee": "l'original a été modifié dans le dossier depuis la copie : non restituée",
  "cible-absente": "l'original n'existe plus dans le dossier (déplacé, renommé ?) : non restituée",
  "cible-existe": "nouvelle note, mais une note du même nom existe déjà dans le dossier : non restituée",
  identique: "identique à l'original une fois dé-anonymisée",
  "sans-empreinte": "copie faite avant le suivi des modifications : à reporter à la main",
};

/** Éléments comparés pour une note de la copie (empreintes, ou null si le fichier est absent). */
export interface ReturnCheck {
  /** Entrée de la carte (note copiée à l'anonymisation), ou null pour une note créée depuis dans le bac à sable. */
  entry: CarteFichier | null;
  /** Empreinte actuelle de la note du bac à sable. */
  copie: string;
  /** Empreinte actuelle de la note cible dans le dossier, ou null si elle n'existe pas. */
  cible: string | null;
  /** Empreinte du texte dé-anonymisé. */
  restaure: string;
}

/**
 * Restituer ou non une note : seulement si elle a été modifiée dans le bac à sable depuis la copie ET que l'original
 * n'a pas été modifié dans le dossier depuis ; une note nouvelle seulement si la cible n'existe pas. (fonction pure,
 * testée)
 */
export function returnStatus(c: ReturnCheck): ReturnStatus {
  if (!c.entry) return c.cible === null ? "nouveau" : "cible-existe";
  if (!c.entry.hashCopie || !c.entry.hashSource) return "sans-empreinte";
  if (c.copie === c.entry.hashCopie) return "non-modifie";
  if (c.cible === null) return "cible-absente";
  if (c.cible !== c.entry.hashSource) return "cible-modifiee";
  if (c.restaure === c.cible) return "identique";
  return "restituer";
}

/** Tout ce qu'il faut pour dé-anonymiser (sauf le mot de passe). */
export interface AnonManifest {
  format: number;
  /** Date et heure de l'anonymisation (locale avec décalage). */
  dateAnonymisation: string;
  /** Identifiant de la session stella (dans chaque jeton). */
  session: string;
  langue: string;
  /** Moteur : « @stll/anonymize x.y.z ». */
  moteur: string;
  /** Numéro de dossier du cabinet (conservé en clair dans la copie), ou vide. */
  numeroDossier: string;
  nombreFichiers: number;
  nombreRemplacements: number;
  kdf: KdfParams;
  /** Archive chiffrée de la session stella (`toEncryptedArchive`), base64. */
  archive: string;
  /** Carte chiffrée (AnonCarte). */
  carte: Sealed;
}

const JSON_FENCE = /```json\n([\s\S]*?)\n```/;

/** Note `_Anonymisation.md` : propriétés lisibles + bloc JSON complet (seule source lue à la restauration). (fonction pure, testée) */
export function buildManifestNote(m: AnonManifest): string {
  return [
    "---",
    "type: anonymisation",
    `numero_dossier: ${m.numeroDossier ?? ""}`,
    `date_anonymisation: ${m.dateAnonymisation}`,
    `session: ${m.session}`,
    `langue: ${m.langue}`,
    `moteur: "${m.moteur}"`,
    `fichiers: ${m.nombreFichiers}`,
    `remplacements: ${m.nombreRemplacements}`,
    "---",
    "",
    "# Anonymisation",
    "",
    `Copie anonymisée du dossier ${m.numeroDossier || "(sans numéro)"} le ${m.dateAnonymisation} (${m.nombreFichiers} fichier(s), ${m.nombreRemplacements} remplacement(s)).`,
    "Le numéro de dossier est conservé en clair ; le reste du nom du dossier est anonymisé.",
    `Chaque jeton (\`PERSON_1_${m.session}\`…) remplace le nom d'une personne du dossier d'origine ; organisations, dates, adresses et numéros sont conservés.`,
    "",
    "Dictionnaire de dé-anonymisation ci-dessous : chiffré avec le mot de passe des réglages du plugin (« Anonymisation »).",
    "**Ne pas modifier ni supprimer ce bloc** : sans lui, la copie ne peut plus être dé-anonymisée.",
    "Pour dé-anonymiser : clic droit sur ce dossier (ou un de ses fichiers) → « Dé-anonymiser » : les notes modifiées ici retournent dans le dossier de ce numéro (10 Dossiers).",
    "",
    "```json",
    JSON.stringify(m, null, 2),
    "```",
    "",
  ].join("\n");
}

/** Lit le bloc JSON de la note ; null si absent ou illisible. (fonction pure, testée) */
export function parseManifestNote(text: string): AnonManifest | null {
  const m = JSON_FENCE.exec(text.replace(/\r\n/g, "\n"));
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]) as AnonManifest;
    return v && typeof v.session === "string" && typeof v.archive === "string" && v.kdf && v.carte ? v : null;
  } catch {
    return null;
  }
}

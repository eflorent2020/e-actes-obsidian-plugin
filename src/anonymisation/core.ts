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
export const ANON_FORMAT = 5;
/**
 * Sous-dossier de la copie : fiches de « 40 Personnes » liées au dossier, anonymisées, pour le contexte. Jamais
 * restituées dans le dossier d'affaire (isContextPath).
 */
export const PEOPLE_DIR = "_Personnes liées";

/** Chemin (relatif à la copie) dans les fiches de personnes de contexte ? (fonction pure, testée) */
export function isContextPath(rel: string): boolean {
  return rel === PEOPLE_DIR || rel.startsWith(`${PEOPLE_DIR}/`);
}
/** Langue des documents pour stella. */
export const ANON_LANGUAGE = "fr";

// ------------------------------------------------------------------ noms connus de l'affaire

/** Civilités et titres retirés d'un nom (comparaison en minuscules, sans point final). */
const CIVILITES = new Set(["monsieur", "madame", "mademoiselle", "m", "mme", "mlle", "mr", "me", "maître", "maitre", "docteur", "dr", "pr", "professeur"]);
/** Mots de liaison d'un nom, jamais remplacés seuls. */
const PARTICULES = new Set(["de", "du", "des", "la", "le", "les", "d", "l", "van", "von", "der", "den", "y", "épouse", "epouse", "ép", "ep", "née", "nee", "veuve", "vve", "et"]);
/** Mots d'un intitulé de dossier qui ne sont pas des noms (« Chadet - Dettes », « Accueil »). */
/** Mots de liaison d'un nom écrit en minuscules (« dupont épouse martin », « durand et fils ») : jamais des noms. */
const LIAISONS = new Set(["et", "ou", "c", "contre", "épouse", "epouse", "époux", "epoux", "veuve", "veuf", "née", "nee", "né", "ne", "dit", "dite", "fils", "fille", "consorts"]);
const NON_NOMS = new Set(["nous", "vous", "moi", "accueil", "succession", "dettes", "divorce", "location", "bureau", "sci", "sarl", "sas", "sa", "eurl", "syndicat", "cour", "appel"]);
/** Formules et fonctions que stella prend parfois pour un nom (« Bien cordialement », « Votre dévouée »). */
const POLITESSE = new Set([
  "bien", "cordialement", "codialement", "bien-cordialement", "dévoué", "dévouée", "dévoués", "sincèrement", "salutations", "respectueusement",
  "confraternellement", "amicalement", "bonjour", "bonsoir", "merci", "bonne", "journée", "cher", "chère", "chers", "confrère", "consœur",
  "consoeur", "avocat", "avocate", "tribunal", "juge", "greffe", "votre", "vos", "nos", "notre",
]);

/**
 * Mots d'un nom de personne à remplacer partout : « Me Jean-Pierre de La Tour » → Jean-Pierre, Jean, Pierre, Tour
 * (civilités, particules, formules de politesse et initiales retirées ; un mot composé donne aussi ses parties ;
 * un mot doit commencer par une majuscule). `sure` : nom DÉCLARÉ par le dossier (intitulé, fiche, partie), pas deviné :
 * écrit tout en minuscules (« dupont c. durand », fiche « dupont »), ses mots sont gardés quand même — sinon le nom
 * passerait en clair ; un nom qui a des majuscules garde la règle (« épouse » dans « Claire Dupont épouse Martin »
 * n'est pas un nom). (fonction pure, testée)
 */
export function nameTokens(fullName: string, sure = false): string[] {
  const out: string[] = [];
  const words = fullName.split(/[\s,;()"«»]+/).map((raw) => raw.replace(/^[.'’-]+|[.'’-]+$/g, ""));
  const lowercaseOnly = sure && !words.some((w) => /^\p{Lu}/u.test(w));
  const keep = (w: string) => {
    const low = w.toLowerCase();
    return (
      w.length >= 2 &&
      !CIVILITES.has(low) &&
      !PARTICULES.has(low) &&
      !POLITESSE.has(low) &&
      !(lowercaseOnly && (LIAISONS.has(low) || NON_NOMS.has(low))) &&
      (lowercaseOnly || /^\p{Lu}/u.test(w)) &&
      /^[\p{L}'’-]+$/u.test(w)
    );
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
    const first = nameTokens(part, true)[0];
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
  for (const n of sure) for (const t of nameTokens(n, true)) map.set(t.toLowerCase(), { t, sur: true });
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
      out.push({ start: s, end: e, label: "person", score: 1, providerId: "alex", detectionId: `${idPrefix}${out.length}` });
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

/** Identifiant de session : 4 caractères (lettre puis lettres / chiffres), dans les jetons de stella (`[PERSON_k3f9_1]`). */
export function newSessionId(rand: () => number = Math.random): string {
  const letters = "abcdefghijkmnpqrstuvwxyz";
  const chars = letters + "23456789";
  let id = letters[Math.floor(rand() * letters.length)];
  while (id.length < 4) id += chars[Math.floor(rand() * chars.length)];
  return id;
}

/** Jetons d'une session au format de stella : `[PERSON_k3f9_1]` (variante de casse : `[PERSON_k3f9_1_2]`). */
export const placeholderRe = (sid: string) => new RegExp(`\\[([A-Z][A-Z_]*)_${escapeRe(sid)}_(\\d+)(?:_\\d+)?\\]`, "g");

/** Étiquettes des jetons de stella (en capitales) : jetons des copies au format 3 (`PERSON_7_k3f9`, legacyRe). */
const LABEL_KEYS = [
  "PERSON", "ORGANIZATION", "PHONE_NUMBER", "ADDRESS", "COUNTRY", "EMAIL_ADDRESS", "DATE_OF_BIRTH", "DATE",
  "BANK_ACCOUNT_NUMBER", "IBAN", "TAX_IDENTIFICATION_NUMBER", "IDENTITY_CARD_NUMBER", "BIRTH_NUMBER",
  "NATIONAL_IDENTIFICATION_NUMBER", "SOCIAL_SECURITY_NUMBER", "REGISTRATION_NUMBER", "CASE_NUMBER",
  "CREDIT_CARD_NUMBER", "PASSPORT_NUMBER", "CRYPTO", "MONETARY_AMOUNT", "LAND_PARCEL", "MISC", "IP_ADDRESS",
  "MAC_ADDRESS", "URL",
];
const legacyRe = (sid: string) => new RegExp(`(?<![A-Za-z0-9])(${LABEL_KEYS.join("|")})_(\\d+)(?:_(\\d+))?_${escapeRe(sid)}`, "g");

/**
 * Jetons écrits dans le bac à sable : trigramme de la personne + numéro, `EFL_2` (Emmanuel FLORENT), variante de
 * casse `EFL_2b`, `EFL_2c`… Copies du format 4 : `PERSONNE_2`, toujours lues.
 */
const displayRe = /(PERSONNE|[A-Z]{3})_(\d+)([a-z]*)(_?)/g;

/**
 * Trigramme d'un nom : initiale du premier mot + deux premières lettres du dernier (« Emmanuel FLORENT » → EFL),
 * trois premières lettres d'un nom seul (« Dupont » → DUP) ; civilités et particules retirées, sans accents ; un
 * mot ne donne jamais toutes ses lettres ; complété par X. (fonction pure, testée)
 */
export function trigram(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[\s,;()"«»]+/)
    .map((w) => w.replace(/[^A-Za-z]/g, ""))
    .filter((w) => w && !CIVILITES.has(w.toLowerCase()) && !PARTICULES.has(w.toLowerCase()))
    .map((w) => w.toUpperCase());
  // un mot ne donne jamais toutes ses lettres (« Bnp » → BNX, « Li » → LXX) : le trigramme ne révèle pas un nom court
  const part = (w: string, n: number) => w.slice(0, Math.min(n, Math.max(1, w.length - 1)));
  const t = words.length >= 2 ? words[0][0] + part(words[words.length - 1], 2) : part(words[0] ?? "", 3);
  return (t + "XXX").slice(0, 3);
}

/** Numéro de variante (2, 3…) ↔ lettres (b, c… z, aa, ab…). (fonctions pures, testées) */
export function variantLetters(k: number): string {
  let s = "";
  for (let n = k; n > 0; n = Math.floor(n / 26)) {
    n--;
    s = String.fromCharCode(97 + (n % 26)) + s;
  }
  return s;
}
function variantNumber(letters: string): number {
  let n = 0;
  for (const c of letters) n = n * 26 + (c.charCodeAt(0) - 96);
  return n;
}

/**
 * Jetons de stella → jetons du bac à sable : `[PERSON_k3f9_7]` → `EFL_7`, variante `[PERSON_k3f9_7_2]` → `EFL_7b`
 * (`tri` : trigramme de la personne du jeton n°). Sans crochets ni caractère spécial pour Markdown ou YAML. Un jeton
 * suivi d'une lettre, d'un chiffre ou d'un souligné reçoit un `_` de séparation (`EFL_7_2024`, `EFL_7__1.eml`),
 * retiré à la restauration : la lecture reste sans ambiguïté. Les autres étiquettes (non remplacées : personsOnly)
 * restent au format de stella. (fonction pure, testée)
 */
export function toDisplay(text: string, sid: string, tri: (n: string) => string): string {
  const re = new RegExp(`\\[PERSON_${escapeRe(sid)}_(\\d+)(?:_(\\d+))?\\]`, "g");
  return text.replace(re, (m: string, n: string, k: string | undefined, offset: number, whole: string) => {
    const next = whole.charAt(offset + m.length);
    return `${tri(n)}_${n}${k ? variantLetters(Number(k)) : ""}${/[\p{L}\p{N}_]/u.test(next) ? "_" : ""}`;
  });
}

/**
 * Jetons du bac à sable → jetons de stella (avant la restauration) : `EFL_7` → `[PERSON_k3f9_7]`, `EFL_7b` →
 * `[PERSON_k3f9_7_2]` (le `_` de séparation éventuel est retiré). `expect` : trigramme attendu pour un jeton de la
 * session (null s'il est inconnu) ; un jeton inconnu, ou dont le trigramme ne correspond pas (texte d'origine
 * « IMG_1234 », jeton venu d'une autre copie), reste tel quel. `PERSONNE_7` (format 4) : numéro seul vérifié.
 * Formats antérieurs : `PERSON_7_k3f9`, `(PERSON_k3f9_7)`, `[PERSON_k3f9_7]`. (fonction pure, testée)
 */
export function fromDisplay(text: string, sid: string, expect: (placeholder: string) => string | null): string {
  return text
    .replace(displayRe, (m: string, label: string, n: string, letters: string) => {
      const k = letters ? variantNumber(letters) : 0;
      if (letters && (k < 2 || variantLetters(k) !== letters)) return m;
      const ph = `[PERSON_${sid}_${n}${k ? `_${k}` : ""}]`;
      const t = expect(ph);
      return t !== null && (label === "PERSONNE" || label === t) ? ph : m;
    })
    .replace(legacyRe(sid), (_m, label: string, n: string, k: string | undefined) => `[${label}_${sid}_${n}${k ? `_${k}` : ""}]`)
    .replace(new RegExp(`\\(([A-Z][A-Z_]*_${escapeRe(sid)}_\\d+(?:_\\d+)?)\\)`, "g"), "[$1]");
}

/**
 * Trigramme attendu pour un jeton de stella : `originals` = jeton de base → texte d'origine (dictionnaire de la
 * session) ; un jeton de variante doit figurer dans `variantes`. (fonction pure, testée)
 */
export function expectedTrigram(originals: ReadonlyMap<string, string>, variantes: { has(k: string): boolean }): (ph: string) => string | null {
  return (ph) => {
    const base = ph.replace(/^(\[PERSON_[^_\]]+_\d+)_\d+\]$/, "$1]");
    if (base !== ph && !variantes.has(ph)) return null;
    const orig = originals.get(base);
    return orig === undefined ? null : trigram(orig);
  };
}

/** Nombre de jetons restés dans un texte restauré (jetons inconnus) : `PERSONNE_n` et formats antérieurs. (fonction pure, testée) */
export function countPlaceholders(text: string, sid: string): number {
  const nouveaux = (text.match(/PERSONNE_\d+/g) ?? []).length;
  return nouveaux + (fromDisplay(text, sid, () => null).match(placeholderRe(sid)) ?? []).length;
}

/** Le texte d'origine contient-il une chaîne lue comme un jeton de la session au retour (`EFL_3` déjà présent) ? */
export function hasDisplayToken(text: string, sid: string, expect: (placeholder: string) => string | null): boolean {
  return fromDisplay(text, sid, expect) !== text;
}

/**
 * Nom de fichier ou de dossier anonymisé (jetons déjà au format du bac à sable, `EFL_1`) : caractères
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

/**
 * Nom ramené à `maxBytes` octets UTF-8 (limite du système de fichiers : 143 avec eCryptfs — home chiffré —,
 * 255 ailleurs) : tronqué à une frontière de caractère, extension courte conservée (`.md`), suffixe
 * « ~xxxxxxxx » (empreinte du nom complet) pour départager deux noms longs différents. La carte de la copie
 * retrouvera le nom d'origine. (fonction pure, testée)
 */
export function clampSegment(seg: string, maxBytes: number): string {
  const s = safeSegment(seg);
  const bytes = (t: string) => new TextEncoder().encode(t).length;
  if (bytes(s) <= maxBytes) return s;
  const ext = /\.[a-z0-9]{1,5}$/i.exec(s)?.[0] ?? "";
  const base = ext ? s.slice(0, s.length - ext.length) : s;
  const suffix = ` ~${sha256(s).slice(0, 8)}`;
  const budget = maxBytes - bytes(ext) - bytes(suffix);
  if (budget < 1) return truncateUtf8(s, maxBytes);
  return (truncateUtf8(base, budget).replace(/[. ]+$/, "") || "_") + suffix + ext;
}

/** Troncature à une frontière de caractère UTF-8 (jamais de demi-caractère). */
function truncateUtf8(text: string, maxBytes: number): string {
  let out = "";
  let n = 0;
  for (const ch of text) {
    const b = new TextEncoder().encode(ch).length;
    if (n + b > maxBytes) break;
    out += ch;
    n += b;
  }
  return out;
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

/**
 * Anonymiser à nouveau vers une copie existante du même nom : « mettre-a-jour » (les notes nouvelles ou modifiées
 * seulement, avec le dictionnaire de la copie : notesToAnonymize) si rien ne serait perdu ;
 * bloquer si le dictionnaire manque (« sans-dictionnaire ») ou est illisible (« dictionnaire-illisible »), ou si des
 * notes modifiées ou ajoutées attendent la dé-anonymisation (« notes-en-attente », `pending`). (fonction pure, testée)
 */
export function copyReuse(hasManifest: boolean, pending: string[] | null): "mettre-a-jour" | "sans-dictionnaire" | "dictionnaire-illisible" | "notes-en-attente" {
  if (!hasManifest) return "sans-dictionnaire";
  if (pending === null) return "dictionnaire-illisible";
  return pending.length ? "notes-en-attente" : "mettre-a-jour";
}

/**
 * Notes du dossier à anonymiser dans une copie existante : les nouvelles (absentes de la carte), et celles modifiées
 * depuis la date d'anonymisation (`since`, ms) dont le contenu a vraiment changé (empreinte) : une note seulement
 * ouverte n'est pas refaite. Les autres gardent leur copie. (fonction pure, testée)
 */
export function notesToAnonymize(notes: { rel: string; mtime: number; hash: string }[], fichiers: CarteFichier[], since: number): string[] {
  const bySource = new Map(fichiers.map((f) => [f.source, f]));
  return notes
    .filter((n) => {
      const e = bySource.get(n.rel);
      if (!e) return true;
      if (Number.isFinite(since) && n.mtime <= since) return false;
      return e.hashSource !== n.hash;
    })
    .map((n) => n.rel);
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
  /** Fiches de personnes liées copiées dans `_Personnes liées/` (absent : copie antérieure). */
  personnesLiees?: number;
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
    ...(m.personnesLiees ? [`Les fiches des personnes liées au dossier (${m.personnesLiees}) sont dans \`${PEOPLE_DIR}/\`, anonymisées, pour le contexte : elles ne sont jamais restituées.`] : []),
    "Le numéro de dossier est conservé en clair ; le reste du nom du dossier est anonymisé.",
    `Chaque jeton (\`EFL_1\` : trigramme et numéro de la personne ; variante de casse \`EFL_1b\`…) remplace le nom d'une personne du dossier d'origine ; organisations, dates, adresses et numéros sont conservés.`,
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

// ------------------------------------------------------------------ courriels et téléphones

/** Étiquettes de stella remplacées : personnes, adresses de courriel, numéros de téléphone ; le reste est gardé. */
export const REPLACED_LABELS = ["person", "email address", "phone number"] as const;

/** Adresse de courriel. */
const EMAIL_RE = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
/** Numéro de téléphone français : 0X ou +33 / 0033, puis quatre paires (espaces, points, tirets ou rien). */
const PHONE_RE = /(?<![\p{L}\p{N}+])(?:(?:\+|00)33[\s.-]?(?:\(0\)[\s.-]?)?[1-9]|0[1-9])(?:[\s.-]?\d{2}){4}(?![\p{N}])/gu;

/**
 * Courriels et téléphones du texte, ajoutés aux détections de stella (qui en rate : « tél. 06 12 34 56 78 »).
 * (fonction pure, testée)
 */
export function contactDetections(text: string, idPrefix = "c"): CallerDetection[] {
  const out: CallerDetection[] = [];
  const add = (re: RegExp, label: string) => {
    for (const m of text.matchAll(re)) {
      const start = m.index ?? 0;
      out.push({ start, end: start + m[0].length, label, score: 1, providerId: "alex", detectionId: `${idPrefix}${label[0]}${start}` });
    }
  };
  add(EMAIL_RE, "email address");
  add(PHONE_RE, "phone number");
  return out;
}

/**
 * Texte remis à stella : les points d'un numéro de téléphone (« 04.78.12.34.56 », que stella refuse comme téléphone)
 * deviennent des espaces, même longueur (positions inchangées). L'écriture d'origine revient au retour : le passage
 * diffère du texte retenu pour son jeton, il reçoit un jeton de variante (withCaseVariants). (fonction pure, testée)
 */
export function stellaFriendly(text: string): string {
  return text.replace(PHONE_RE, (m) => m.replace(/\./g, " "));
}

/**
 * Jetons de stella des courriels et téléphones → jetons du bac à sable, lisibles et sans confusion possible avec un
 * jeton de personne (`EFL_7`) : `[EMAIL_ADDRESS_k3f9_3]` → `courriel-3@anonyme.invalid` (forme d'adresse : l'assistant
 * y reconnaît un courriel ; domaine réservé .invalid), `[PHONE_NUMBER_k3f9_3]` → `TEL-3` ; variante `_2` → lettre `b`.
 * (fonction pure, testée)
 */
export function contactsToDisplay(text: string, sid: string): string {
  const s = escapeRe(sid);
  const v = (k: string | undefined) => (k ? variantLetters(Number(k)) : "");
  return text
    .replace(new RegExp(`\\[EMAIL_ADDRESS_${s}_(\\d+)(?:_(\\d+))?\\]`, "g"), (_m, n: string, k?: string) => `courriel-${n}${v(k)}@anonyme.invalid`)
    .replace(new RegExp(`\\[PHONE_NUMBER_${s}_(\\d+)(?:_(\\d+))?\\]`, "g"), (_m, n: string, k?: string) => `TEL-${n}${v(k)}`);
}

/** Inverse de contactsToDisplay, avant la restauration. (fonction pure, testée) */
export function contactsFromDisplay(text: string, sid: string): string {
  const ph = (label: string, n: string, letters: string) => {
    const k = letters ? variantNumber(letters) : 0;
    return letters && (k < 2 || variantLetters(k) !== letters) ? null : `[${label}_${sid}_${n}${k ? `_${k}` : ""}]`;
  };
  return text
    .replace(/courriel-(\d+)([a-z]*)@anonyme\.invalid/g, (m, n: string, l: string) => ph("EMAIL_ADDRESS", n, l) ?? m)
    .replace(/(?<![\p{L}\p{N}_-])TEL-(\d+)([a-z]*)(?![\p{L}\p{N}])/gu, (m, n: string, l: string) => ph("PHONE_NUMBER", n, l) ?? m);
}

// ------------------------------------------------------------------ noms des en-têtes de courriel

/** Pronoms écrits dans les propriétés de personne (`de: nous`) : jamais des noms. */
const PRONOMS = new Set(["nous", "vous", "moi", "nous-mêmes", "nous-memes"]);

/** Valeur de propriété « personne » qui n'est pas un nom (`nous`). (fonction pure, testée) */
export const isPronoun = (v: string): boolean => PRONOMS.has(v.trim().toLowerCase());

/**
 * Noms des en-têtes de courriel : « Margaux Rotivel <margaux@…> » (aussi `\<…>` du Markdown, guillemets), comme
 * l'écrivent Gmail, Outlook et les notes de correspondance. Un à quatre mots qui commencent par une majuscule
 * (« Romane <…> », prénom composé, particule « de » admise) devant l'adresse ; les formules et fonctions
 * (« Accueil », « Contact »…) sont écartées ensuite par nameTokens. (fonction pure, testée)
 */
export function mailHeaderNames(text: string): string[] {
  const word = "\\p{Lu}[\\p{L}'’-]+";
  const re = new RegExp(`(?<![\\p{L}\\p{N}])["«]?((?:${word})(?:[ \\u00a0]+(?:(?:de|du|des|d'|le|la)[ \\u00a0]+)?${word}){0,3})["»]?[ \\u00a0]*\\\\?<[^<>\\s@]+@[^<>\\s]+>`, "gu");
  const out = new Set<string>();
  for (const m of text.matchAll(re)) out.add(m[1].replace(/ /g, " "));
  return [...out];
}

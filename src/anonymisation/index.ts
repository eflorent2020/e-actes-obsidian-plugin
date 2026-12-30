import { App, Modal, Notice, Setting, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import type AlexPlugin from "../main";
import { inFolder } from "../agenda";
import { absPath } from "../core/paths";
import {
  ANON_FORMAT,
  PEOPLE_DIR,
  isContextPath,
  ANON_LANGUAGE,
  ANON_NOTE,
  AnonCarte,
  AnonManifest,
  CarteFichier,
  RETURN_LABELS,
  ReturnStatus,
  buildManifestNote,
  caseNumberForms,
  caseNumberOf,
  casesWithNumber,
  clampSegment,
  countPlaceholders,
  hasDisplayToken,
  deriveKeys,
  copyReuse,
  confirmedNames,
  intituleMaybeNames,
  intituleNames,
  isPronoun,
  mailHeaderNames,
  isoLocal,
  notesToAnonymize,
  newKdf,
  newSessionId,
  parseManifestNote,
  returnStatus,
  safeSegment,
  seal,
  sha256,
  unreturnedNotes,
  uniqueTokens,
  unseal,
} from "./core";
import { StellaPipeline, StellaSession, anonymisedLabels, stellaLabel, stellaPipeline, stellaRequested } from "./stella";
import { digitizeAllPieces, isDigitized } from "../ocr";
import { PIECE_NOTE } from "../schema";
import { Redactor, newRedactor, redact, redactorExpect, restore } from "./redactor";

/**
 * Bac à sable (« 15 Bac à sable ») : copie anonymisée d'un dossier d'affaire, et retour (dé-anonymisation).
 *
 * - « Anonymiser » (clic droit sur UN dossier d'affaire de « 10 Dossiers ») : copie les notes Markdown (.md
 *   seulement) dans `15 Bac à sable/<numéro> <intitulé anonymisé> - anonymisé/` (toujours le même dossier pour un
 *   dossier d'affaire), texte et noms de
 *   fichiers anonymisés par stella (@stll/anonymize) dans UNE session (même personne = même jeton dans tout le
 *   dossier). Sont remplacés les PERSONNES, COURRIELS et TÉLÉPHONES (anonymisedLabels) : organisations, dates,
 *   adresses postales, autres numéros… restent tels quels ; le numéro de dossier du cabinet aussi. Les noms connus de
 *   l'affaire (intitulé, fiches de 40 Personnes liées et prénoms des enfants, parties du _Dossier.md sauf `nous`,
 *   noms des en-têtes de courriel « Prénom Nom <adresse> », personnes détectées par stella) sont
 *   ajoutés aux détections de stella, pour qu'un nom de famille seul (« Dupont c. Dupont ») soit aussi remplacé.
 *   `_Anonymisation.md` reçoit le dictionnaire chiffré (mot de passe des réglages) et la date et l'heure.
 *   Anonymiser à nouveau met la copie existante à jour (updateCopy) seulement si aucune note modifiée ou ajoutée
 *   n'attend la dé-anonymisation (copyReuse, pendingNotes) ; sinon un message le signale, rien n'est écrasé. Seules
 *   les notes nouvelles ou modifiées depuis la date d'anonymisation sont anonymisées (notesToAnonymize), avec le
 *   dictionnaire de la copie : les noms gardent leurs jetons.
 * - « Dé-anonymiser » (clic droit dans une copie) : restitue dans le dossier d'affaire de « 10 Dossiers » qui porte le
 *   numéro de la copie (2025-022…, conservé en clair ; le dossier est retrouvé même renommé) les notes MODIFIÉES dans le bac à sable depuis la copie, seulement si l'original n'a pas été modifié depuis (empreintes
 *   de la carte, returnStatus) ; une note nouvelle seulement si la cible n'existe pas. Liste soumise à l'utilisateur
 *   (fenêtre de confirmation) avant toute écriture ; les empreintes de la carte sont ensuite mises à jour.
 * - « Supprimer la copie » (clic droit sur le dossier d'une copie) : après confirmation, la copie part dans la
 *   corbeille d'Obsidian ; la fenêtre signale les notes modifiées ou ajoutées pas encore dé-anonymisées.
 *   À l'intérieur d'une copie, sous-dossiers et notes gardent l'entrée native « Supprimer » (ui/context-menu.ts) ;
 *   le dictionnaire `_Anonymisation.md` ne peut pas être supprimé ainsi.
 */

/** Propriétés dont la valeur est une personne (dossier, procédure, correspondance). */
const PERSON_KEYS = ["client", "clients_associes", "partie_adverse", "avocat_adverse", "autres_adverses", "tiers", "avocat_charge", "de", "a", "cc"];

const isCaseFolder = (plugin: AlexPlugin, f: TAbstractFile): f is TFolder =>
  f instanceof TFolder && f.parent?.path === normalizePath(plugin.settings.casesFolder);

/** « Anonymiser » : sur un dossier d'affaire (enfant direct de « 10 Dossiers »), un seul à la fois. */
export function canAnonymize(plugin: AlexPlugin, f: TAbstractFile): f is TFolder {
  return isCaseFolder(plugin, f);
}

/** Copie anonymisée contenant `f` (dossier qui porte `_Anonymisation.md`, dans le bac à sable), ou null. */
export function anonRootOf(app: App, sandbox: string, f: TAbstractFile): TFolder | null {
  if (!inFolder(f.path, normalizePath(sandbox))) return null;
  for (let d: TFolder | null = f instanceof TFolder ? f : f.parent; d && d.path !== "/"; d = d.parent) {
    if (app.vault.getAbstractFileByPath(`${d.path}/${ANON_NOTE}`) instanceof TFile) return d;
    if (d.path === normalizePath(sandbox)) break;
  }
  return null;
}

function markdownFiles(folder: TFolder): TFile[] {
  const out: TFile[] = [];
  const walk = (f: TAbstractFile) => {
    if (f instanceof TFile && f.extension === "md") out.push(f);
    else if (f instanceof TFolder) f.children.forEach(walk);
  };
  walk(folder);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Texte d'une valeur de propriété : `[[chemin|alias]]` → nom de la note et alias. */
function linkTexts(v: unknown): string[] {
  const vals = Array.isArray(v) ? v : [v];
  const out: string[] = [];
  for (const x of vals) {
    if (typeof x !== "string" || !x.trim()) continue;
    const m = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]$/.exec(x.trim());
    if (!m) out.push(x);
    else {
      out.push(m[1].split("/").pop() ?? m[1]);
      if (m[2]) out.push(m[2]);
    }
  }
  return out;
}

/** Racines des fiches de personnes : « 40 Personnes » et ses archives. */
const peopleRoots = (plugin: AlexPlugin) => [normalizePath(plugin.settings.peopleFolder), normalizePath(`${plugin.settings.archivesFolder}/Personnes`)];

/** Fiches de personnes (notes de « 40 Personnes » ou de ses archives) liées depuis les notes du dossier. */
function linkedPeople(plugin: AlexPlugin, files: TFile[]): TFile[] {
  const { app } = plugin;
  const roots = peopleRoots(plugin);
  const out = new Map<string, TFile>();
  for (const f of files)
    for (const target of Object.keys(app.metadataCache.resolvedLinks[f.path] ?? {})) {
      const t = app.vault.getAbstractFileByPath(target);
      if (t instanceof TFile && t.extension === "md" && roots.some((r) => inFolder(target, r))) out.set(t.path, t);
    }
  return [...out.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/** Chemin d'une fiche dans la copie : `_Personnes liées/<sous-dossier de 40 Personnes>/<fiche>.md` (avant anonymisation). */
function peopleRel(plugin: AlexPlugin, f: TFile): string {
  const root = peopleRoots(plugin).find((r) => inFolder(f.path, r));
  return `${PEOPLE_DIR}/${root ? f.path.slice(root.length + 1) : f.name}`;
}

/** Propriétés d'identité d'une fiche de personne, ajoutées aux noms à remplacer (prénoms des enfants compris). */
const IDENTITY_KEYS = ["prenom", "nom", "nom_naissance", ...[1, 2, 3, 4, 5].map((n) => `enfant_${n}_prenoms`)];

/**
 * Noms connus de l'affaire : intitulé, fiches de personnes liées (nom, identité, prénoms des enfants), propriétés
 * « personne » des notes (sauf les pronoms : `de: nous`), et les noms des en-têtes de courriel des textes
 * (« Margaux Rotivel <…> », que stella ne détecte pas sans civilité).
 */
function caseNames(plugin: AlexPlugin, folder: TFolder, files: TFile[], people: TFile[], texts: string[]): string[] {
  const { app } = plugin;
  const names: string[] = [...intituleNames(folder.name)];
  for (const p of people) {
    names.push(p.basename);
    const fm = app.metadataCache.getFileCache(p)?.frontmatter;
    if (fm) {
      for (const k of IDENTITY_KEYS) if (typeof fm[k] === "string") names.push(fm[k]);
      if (typeof fm.prenom === "string" && typeof fm.nom === "string") names.push(`${fm.prenom} ${fm.nom}`);
    }
  }
  for (const f of files) {
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (fm) for (const k of PERSON_KEYS) names.push(...linkTexts(fm[k]).filter((v) => !isPronoun(v)));
  }
  for (const t of texts) names.push(...mailHeaderNames(t));
  return names;
}

const tick = () => new Promise((r) => window.setTimeout(r, 0));

/**
 * Limite de longueur d'un nom sur le système de fichiers du coffre : eCryptfs (home chiffré, noms chiffrés)
 * n'accepte que 143 octets par nom, 255 ailleurs. Marge de 8 octets pour le « (2) » des doublons (freePath).
 */
function segmentLimit(app: App): number {
  const ECRYPTFS_MAGIC = 0xf15f;
  try {
    const base = (app.vault.adapter as { getBasePath?: () => string }).getBasePath?.();
    if (base) {
      const fs = require("fs") as typeof import("fs");
      if (fs.statfsSync(base).type === ECRYPTFS_MAGIC) return 143 - 8;
    }
  } catch {
    /* système de fichiers inconnu : limite usuelle */
  }
  return 255 - 8;
}

/** Chemin libre : « nom », sinon « nom (2) », « nom (3) »… */
function freePath(app: App, path: string): string {
  if (!app.vault.getAbstractFileByPath(path)) return path;
  const dot = path.lastIndexOf(".");
  const slash = path.lastIndexOf("/");
  const [base, ext] = dot > slash ? [path.slice(0, dot), path.slice(dot)] : [path, ""];
  for (let i = 2; ; i++) if (!app.vault.getAbstractFileByPath(`${base} (${i})${ext}`)) return `${base} (${i})${ext}`;
}

async function ensureFolder(app: App, path: string): Promise<void> {
  const parts = normalizePath(path).split("/");
  for (let i = 1; i <= parts.length; i++) {
    const p = parts.slice(0, i).join("/");
    if (!app.vault.getAbstractFileByPath(p)) await app.vault.createFolder(p);
  }
}

async function writeNote(app: App, path: string, content: string): Promise<string> {
  const dir = path.slice(0, path.lastIndexOf("/"));
  if (dir) await ensureFolder(app, dir);
  const p = freePath(app, path);
  await app.vault.create(p, content);
  return p;
}


function password(plugin: AlexPlugin): string | null {
  const pw = plugin.settings.anonymisationPassword;
  if (pw) return pw;
  new Notice("Anonymisation : mot de passe des copies pas encore créé ; redémarrez Obsidian puis réessayez.");
  return null;
}

/**
 * Moteur chargé d'avance (≈ 1 s et 160 Mo de mémoire au premier usage) : l'anonymisation démarre aussitôt. Sans effet
 * s'il est déjà chargé ; un échec est ignoré (le chargement normal le refera et l'affichera).
 */
export function preloadEngine(plugin: AlexPlugin, why: string): void {
  if (stellaRequested(ANON_LANGUAGE)) return;
  const t0 = performance.now();
  stellaPipeline(ANON_LANGUAGE).then(
    () => void plugin.log("info", "anonymisation", `moteur préchargé (${why}) en ${Math.round(performance.now() - t0)} ms`),
    () => undefined
  );
}

/**
 * Préchargement différé, sans toucher au démarrage : 20 s après le chargement du coffre, quand Obsidian est inactif, et
 * seulement si ce poste est connecté au compte alex-app.fr (un coffre sans compte ne paie pas la mémoire du moteur).
 */
export function schedulePreload(plugin: AlexPlugin): void {
  plugin.app.workspace.onLayoutReady(() => {
    const id = window.setTimeout(() => {
      const run = () =>
        void plugin.account.isSignedIn().then((on) => {
          if (on) preloadEngine(plugin, "après le chargement du coffre");
        });
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 10000 });
      else run();
    }, 20000);
    plugin.register(() => window.clearTimeout(id));
  });
}

/** Personnes détectées par stella seule (premier passage) : leurs noms complètent la liste des noms connus. */
function detectedPersons(pipeline: StellaPipeline, texts: string[]): string[] {
  const out: string[] = [];
  for (const t of texts) if (t.trim()) for (const e of pipeline.redactText(t).resolvedEntities) if (e.label === "person") out.push(e.text);
  return out;
}

/** Clic droit sur un dossier d'affaire → « Anonymiser » : copie anonymisée dans le bac à sable. */
/** Pièces du dossier (notes `_Piece.md` de type piece) sans date de numérisation (`numerise_a`). */
function undigitizedPieces(plugin: AlexPlugin, files: TFile[]): TFile[] {
  return files.filter((f) => {
    if (f.name !== PIECE_NOTE) return false;
    const fm = plugin.app.metadataCache.getFileCache(f)?.frontmatter;
    return fm?.type === "piece" && !isDigitized(fm);
  });
}

/**
 * Clic droit sur un dossier d'affaire → « Anonymiser » : vérifie d'abord que toutes les pièces ont une date de
 * numérisation (sinon fenêtre : numériser, anonymiser quand même, annuler), puis fait la copie anonymisée.
 */
export async function anonymizeCase(plugin: AlexPlugin, folder: TFolder, skipDigitizeCheck = false): Promise<void> {
  const { app, settings: s } = plugin;
  if (!canAnonymize(plugin, folder)) return void new Notice("Anonymisation : choisir un dossier d'affaire de « 10 Dossiers ».");
  const pw = password(plugin);
  if (!pw) return;
  const files = markdownFiles(folder);
  if (!files.length) return void new Notice(`« ${folder.name} » : aucune note Markdown à anonymiser.`);
  if (!skipDigitizeCheck) {
    const missing = undigitizedPieces(plugin, files);
    if (missing.length) return void new UndigitizedModal(plugin, folder, missing).open();
  }
  const notice = new Notice(`Anonymisation de « ${folder.name} » : chargement du moteur…`, 0);
  let destRoot: string | null = null;
  let complete = false;
  try {
    const pipeline = await stellaPipeline(ANON_LANGUAGE);
    const texts = await Promise.all(files.map((f) => app.vault.read(f)));
    const rels = files.map((f) => f.path.slice(folder.path.length + 1));
    // fiches des personnes liées : copiées aussi (contexte), jamais restituées
    const people = linkedPeople(plugin, files);
    const peopleTexts = await Promise.all(people.map((f) => app.vault.read(f)));
    const peopleRels = people.map((f) => peopleRel(plugin, f));

    notice.setMessage(`Anonymisation de « ${folder.name} » : recherche des noms…`);
    await tick();
    const guessed = detectedPersons(pipeline, [folder.name, ...rels, ...texts, ...peopleRels, ...peopleTexts]);
    const tokens = uniqueTokens([...caseNames(plugin, folder, files, people, texts), ...confirmedNames(intituleMaybeNames(folder.name), guessed)], guessed);

    const now = new Date();
    const sid = newSessionId();
    const numero = caseNumberOf(folder.name);
    const red: Redactor = newRedactor(pipeline.createRedactionSession(sid), sid, tokens, caseNumberForms(numero), anonymisedLabels());
    const limit = segmentLimit(app);
    let count = 0;
    const seg = (x: string, id: string) => {
      const r = redact(red, x, id);
      count += r.count;
      return clampSegment(r.text, limit);
    };
    // nom stable de la copie : numéro de dossier en clair en tête, toujours le même dossier pour un dossier d'affaire
    const copyName = clampSegment(`${seg(folder.name, "d")} - anonymisé`, limit);
    const destPath = normalizePath(`${s.sandboxFolder}/${copyName}`);
    const existing = app.vault.getAbstractFileByPath(destPath);
    if (existing instanceof TFolder) {
      const hasManifest = app.vault.getAbstractFileByPath(`${destPath}/${ANON_NOTE}`) instanceof TFile;
      const pending = hasManifest ? await pendingNotes(plugin, existing) : null;
      const decision = copyReuse(hasManifest, pending);
      if (decision !== "mettre-a-jour") {
        notice.hide();
        const why =
          decision === "sans-dictionnaire"
            ? `« ${destPath} » existe déjà sans dictionnaire (« ${ANON_NOTE} ») : supprimez ce dossier d'abord.`
            : decision === "dictionnaire-illisible"
              ? `le dictionnaire de « ${existing.name} » est illisible (mot de passe des réglages ?) : supprimez la copie d'abord.`
              : `des notes modifiées ou ajoutées dans « ${existing.name} » attendent la dé-anonymisation (détail au journal) : dé-anonymisez d'abord, ou supprimez la copie.`;
        if (decision === "notes-en-attente") await plugin.log("warn", "anonymisation", `${folder.path} : copie existante conservée, notes non restituées : ${pending?.join(", ")}`);
        return void new Notice(`Anonymisation impossible : ${why}`, 15000);
      }
      notice.setMessage(`Anonymisation de « ${folder.name} » : mise à jour de la copie…`);
      await updateCopy(plugin, existing, pipeline, pw, { folder, files, texts, rels, people, peopleTexts, peopleRels, tokens, numero, limit });
      notice.hide();
      return;
    } else if (existing) {
      notice.hide();
      return void new Notice(`Anonymisation impossible : « ${destPath} » existe déjà (fichier).`, 10000);
    }
    destRoot = destPath;
    const carte: AnonCarte = { source: folder.path, fichiers: [], variantes: {} };
    const collisions: string[] = [];
    for (let i = 0; i < files.length; i++) {
      if (i % 20 === 0) {
        notice.setMessage(`Anonymisation de « ${folder.name} » : ${i} / ${files.length} note(s)…`);
        await tick();
      }
      const relAnon = rels[i]
        .split("/")
        .map((part, j, all) => (j === all.length - 1 ? seg(part.replace(/\.md$/, ""), `f${i}.`) + ".md" : seg(part, `f${i}.${j}.`)))
        .join("/");
      const body = redact(red, texts[i], `t${i}.`);
      count += body.count;
      const written = await writeNote(app, `${destRoot}/${relAnon}`, body.text);
      carte.fichiers.push({ source: rels[i], copie: written.slice(destRoot.length + 1), hashSource: sha256(texts[i]), hashCopie: sha256(body.text) });
    }

    const anonPath = (rel: string, i: string) =>
      rel
        .split("/")
        .map((part, j, all) => (j === all.length - 1 ? seg(part.replace(/\.md$/, ""), `${i}.`) + ".md" : seg(part, `${i}.${j}.`)))
        .join("/");
    for (let i = 0; i < people.length; i++) {
      const body = redact(red, peopleTexts[i], `pt${i}.`);
      count += body.count;
      await writeNote(app, `${destRoot}/${anonPath(peopleRels[i], `p${i}`)}`, body.text);
    }

    // texte d'origine déjà lu comme un jeton de la session (« EFL_3 ») : il serait remplacé au retour
    const expect = redactorExpect(red);
    for (let i = 0; i < files.length; i++) if (hasDisplayToken(texts[i], sid, expect) || hasDisplayToken(rels[i], sid, expect)) collisions.push(rels[i]);

    carte.variantes = Object.fromEntries(red.variantes);
    notice.setMessage(`Anonymisation de « ${folder.name} » : chiffrement du dictionnaire…`);
    const kdf = newKdf();
    const keys = await deriveKeys(pw, kdf);
    const manifest: AnonManifest = {
      format: ANON_FORMAT,
      dateAnonymisation: isoLocal(now),
      session: sid,
      langue: ANON_LANGUAGE,
      moteur: stellaLabel(),
      nombreFichiers: files.length,
      personnesLiees: people.length,
      nombreRemplacements: count,
      numeroDossier: numero ?? "",
      kdf,
      archive: Buffer.from(red.session.toEncryptedArchive(keys.session)).toString("base64"),
      carte: seal(carte, keys.carte),
    };
    await writeNote(app, `${destRoot}/${ANON_NOTE}`, buildManifestNote(manifest));
    complete = true;
    notice.hide();
    new Notice(`Copie anonymisée : ${files.length} note(s), ${people.length} fiche(s) de personne liée(s), ${count} remplacement(s) → « ${destRoot} ».`, 8000);
    if (collisions.length) {
      new Notice(`⚠ ${collisions.length} note(s) contiennent déjà un texte de la forme d'un jeton (« EFL_3 ») : il serait pris pour un jeton au retour. Voir le journal.`, 15000);
      await plugin.log("warn", "anonymisation", `texte de la forme d'un jeton déjà présent : ${collisions.join(", ")}`);
    }
    await plugin.log("info", "anonymisation", `${folder.path} → ${destRoot} (${files.length} notes, session ${sid})`);
  } catch (e) {
    notice.hide();
    // copie partielle (pas de dictionnaire écrit) : inutilisable, retirée pour ne pas laisser un faux bac à sable
    if (destRoot && !complete) {
      try {
        await app.vault.adapter.rmdir(destRoot, true);
        await plugin.log("info", "anonymisation", `copie partielle retirée : ${destRoot}`);
      } catch {
        /* copie partielle laissée en place */
      }
    }
    new Notice(`Anonymisation impossible : ${(e as Error).message}`, 10000);
    await plugin.log("error", "anonymisation", folder.path, e);
  }
}

/** Écrit une note à ce chemin : la remplace si elle existe (mise à jour d'une copie), la crée sinon. */
async function putNote(app: App, path: string, content: string): Promise<string> {
  const f = app.vault.getAbstractFileByPath(path);
  if (f instanceof TFile) {
    await app.vault.modify(f, content);
    return path;
  }
  return writeNote(app, path, content);
}

interface CaseSnapshot {
  folder: TFolder;
  files: TFile[];
  texts: string[];
  rels: string[];
  people: TFile[];
  peopleTexts: string[];
  peopleRels: string[];
  tokens: ReturnType<typeof uniqueTokens>;
  numero: string | null;
  limit: number;
}

/**
 * Anonymiser à nouveau un dossier dont la copie existe (rien n'attend la dé-anonymisation) : seules les notes nouvelles
 * ou modifiées depuis la date d'anonymisation sont anonymisées (notesToAnonymize), avec le dictionnaire de la copie
 * (même session : un nom garde son jeton, un nouveau nom s'y ajoute). Les fiches des personnes liées (contexte) sont
 * refaites ; la date d'anonymisation, le dictionnaire et la carte sont mis à jour. Une note retirée du dossier garde sa
 * copie (à supprimer à la main, ou supprimer la copie pour tout refaire).
 */
async function updateCopy(plugin: AlexPlugin, root: TFolder, pipeline: StellaPipeline, pw: string, c: CaseSnapshot): Promise<void> {
  const { app } = plugin;
  const manifestFile = app.vault.getAbstractFileByPath(`${root.path}/${ANON_NOTE}`) as TFile;
  const manifest = parseManifestNote(await app.vault.read(manifestFile));
  if (!manifest) throw new Error(`« ${manifestFile.path} » : dictionnaire illisible.`);
  const keys = await deriveKeys(pw, manifest.kdf);
  const carte = unseal<AnonCarte>(manifest.carte, keys.carte);
  const session = pipeline.restoreEncryptedRedactionSession({
    archive: new Uint8Array(Buffer.from(manifest.archive, "base64")),
    key: keys.session,
    expectedSessionId: manifest.session,
  });
  const sid = manifest.session;
  const red: Redactor = newRedactor(session, sid, c.tokens, caseNumberForms(c.numero), anonymisedLabels());
  for (const [k, v] of Object.entries(carte.variantes ?? {})) red.variantes.set(k, v);
  let count = 0;
  const seg = (x: string, id: string) => {
    const r = redact(red, x, id);
    count += r.count;
    return clampSegment(r.text, c.limit);
  };
  const anonPath = (rel: string, i: string) =>
    rel
      .split("/")
      .map((part, j, all) => (j === all.length - 1 ? seg(part.replace(/\.md$/, ""), `${i}.`) + ".md" : seg(part, `${i}.${j}.`)))
      .join("/");

  const since = Date.parse(manifest.dateAnonymisation);
  const hashes = c.texts.map((t) => sha256(t));
  const todo = new Set(notesToAnonymize(c.files.map((f, i) => ({ rel: c.rels[i], mtime: f.stat.mtime, hash: hashes[i] })), carte.fichiers, since));
  const bySource = new Map(carte.fichiers.map((f) => [f.source, f]));
  const collisions: string[] = [];
  const expect = redactorExpect(red);
  let done = 0;
  for (let i = 0; i < c.files.length; i++) {
    if (!todo.has(c.rels[i])) continue;
    const body = redact(red, c.texts[i], `u${i}.`);
    count += body.count;
    const entry = bySource.get(c.rels[i]);
    // une note déjà copiée garde son chemin dans la copie ; une nouvelle en reçoit un
    const written = entry
      ? await putNote(app, `${root.path}/${entry.copie}`, body.text)
      : await writeNote(app, `${root.path}/${anonPath(c.rels[i], `f${i}`)}`, body.text);
    const fresh: CarteFichier = { source: c.rels[i], copie: written.slice(root.path.length + 1), hashSource: hashes[i], hashCopie: sha256(body.text) };
    if (entry) Object.assign(entry, fresh);
    else carte.fichiers.push(fresh);
    if (hasDisplayToken(c.texts[i], sid, expect) || hasDisplayToken(c.rels[i], sid, expect)) collisions.push(c.rels[i]);
    done++;
  }
  // fiches des personnes liées : contexte, refaites à chaque fois (elles ne sont jamais restituées)
  for (let i = 0; i < c.people.length; i++) {
    const body = redact(red, c.peopleTexts[i], `pt${i}.`);
    count += body.count;
    await putNote(app, `${root.path}/${anonPath(c.peopleRels[i], `p${i}`)}`, body.text);
  }

  const before = manifest.dateAnonymisation;
  carte.variantes = Object.fromEntries(red.variantes);
  const updated: AnonManifest = {
    ...manifest,
    dateAnonymisation: isoLocal(new Date()),
    moteur: stellaLabel(),
    nombreFichiers: c.files.length,
    personnesLiees: c.people.length,
    nombreRemplacements: manifest.nombreRemplacements + count,
    archive: Buffer.from(session.toEncryptedArchive(keys.session)).toString("base64"),
    carte: seal(carte, keys.carte),
  };
  await app.vault.modify(manifestFile, buildManifestNote(updated));
  const gone = carte.fichiers.filter((f) => !c.rels.includes(f.source)).length;
  new Notice(
    done
      ? `Copie anonymisée mise à jour : ${done} note(s) nouvelle(s) ou modifiée(s) depuis le ${before.slice(0, 16).replace("T", " à ")}, mêmes jetons → « ${root.path} ».`
      : `« ${c.folder.name} » : la copie anonymisée est à jour (aucune note nouvelle ou modifiée depuis le ${before.slice(0, 16).replace("T", " à ")}).`,
    8000
  );
  if (collisions.length) {
    new Notice(`⚠ ${collisions.length} note(s) contiennent déjà un texte de la forme d'un jeton (« EFL_3 ») : il serait pris pour un jeton au retour. Voir le journal.`, 15000);
    await plugin.log("warn", "anonymisation", `texte de la forme d'un jeton déjà présent : ${collisions.join(", ")}`);
  }
  await plugin.log("info", "anonymisation", `${c.folder.path} → ${root.path} : mise à jour, ${done} note(s) anonymisée(s)${gone ? `, ${gone} note(s) retirée(s) du dossier gardée(s) dans la copie` : ""} (session ${sid})`);
}

/** Copie du bac à sable ouverte : dictionnaire déchiffré, session stella restaurée, notes visées. */
interface OpenCopy {
  root: TFolder;
  manifestFile: TFile;
  manifest: AnonManifest;
  carte: AnonCarte;
  carteKey: Uint8Array;
  session: StellaSession;
  variantes: Record<string, string>;
  /** Notes visées par le clic droit (la note, ou toutes celles du dossier cliqué), sans `_Anonymisation.md`. */
  files: TFile[];
}

/** Ouvre la copie contenant `target` (mot de passe des réglages) ; lève une erreur lisible sinon. */
async function openCopy(plugin: AlexPlugin, target: TAbstractFile, notice: Notice): Promise<OpenCopy> {
  const { app, settings: s } = plugin;
  const root = anonRootOf(app, s.sandboxFolder, target);
  if (!root) throw new Error(`aucune note « ${ANON_NOTE} » trouvée pour « ${target.path} ».`);
  const pw = plugin.settings.anonymisationPassword;
  if (!pw) throw new Error("renseigner le mot de passe dans les réglages du plugin (section « Anonymisation »).");
  const manifestFile = app.vault.getAbstractFileByPath(`${root.path}/${ANON_NOTE}`) as TFile;
  const manifest = parseManifestNote(await app.vault.read(manifestFile));
  if (!manifest) throw new Error(`« ${manifestFile.path} » : dictionnaire illisible (bloc JSON modifié ?).`);
  notice.setMessage("Dé-anonymisation : ouverture du dictionnaire…");
  const keys = await deriveKeys(pw, manifest.kdf);
  let carte: AnonCarte;
  try {
    carte = unseal<AnonCarte>(manifest.carte, keys.carte);
  } catch {
    throw new Error("mot de passe incorrect (réglages du plugin, section « Anonymisation »).");
  }
  const pipeline = await stellaPipeline(manifest.langue || ANON_LANGUAGE);
  const session = pipeline.restoreEncryptedRedactionSession({
    archive: new Uint8Array(Buffer.from(manifest.archive, "base64")),
    key: keys.session,
    expectedSessionId: manifest.session,
  });
  const all =
    target instanceof TFile ? (target.extension === "md" && target.path !== manifestFile.path ? [target] : []) : markdownFiles(target as TFolder).filter((f) => f.path !== manifestFile.path);
  // fiches de personnes de contexte (_Personnes liées/) : jamais restituées
  const files = all.filter((f) => !isContextPath(f.path.slice(root.path.length + 1)));
  if (!files.length) throw new Error(all.length ? `les fiches de « ${PEOPLE_DIR} » servent de contexte : elles ne sont pas restituées.` : "aucune note à dé-anonymiser.");
  return { root, manifestFile, manifest, carte, carteKey: keys.carte, session, variantes: carte.variantes ?? {}, files };
}

/** Chemin d'origine (relatif au dossier d'affaire) d'une note de la copie : carte, sinon jetons du nom restaurés. */
function originalRel(c: OpenCopy, rel: string, entry: CarteFichier | undefined): string {
  return (
    entry?.source ??
    rel
      .split("/")
      .map((part) => safeSegment(restore(c.session, c.manifest.session, c.variantes, part)))
      .join("/")
  );
}

// ------------------------------------------------------------------ restitution dans le dossier d'origine

/** Une note de la copie examinée pour la restitution. */
interface ReturnItem {
  copy: TFile;
  /** Chemin dans le coffre de la note cible (dossier d'affaire). */
  targetPath: string;
  /** Chemin relatif au dossier d'affaire. */
  rel: string;
  status: ReturnStatus;
  /** Texte dé-anonymisé à écrire. */
  text: string;
  /** Empreintes observées (copie, cible) : la cible est relue juste avant l'écriture. */
  hashCopie: string;
  hashCible: string | null;
  unknown: number;
  entry: CarteFichier | null;
}

const WRITABLE: ReturnStatus[] = ["restituer", "nouveau"];

/** Dossier d'affaire de « 10 Dossiers » portant le numéro de la copie (sinon, pour une copie sans numéro, le dossier d'origine). */
function targetCase(plugin: AlexPlugin, c: OpenCopy): TFolder {
  const { app, settings: s } = plugin;
  const numero = c.manifest.numeroDossier || caseNumberOf(c.carte.source.split("/").pop() ?? "") || "";
  const root = app.vault.getAbstractFileByPath(normalizePath(s.casesFolder));
  if (!numero) {
    const f = app.vault.getAbstractFileByPath(c.carte.source);
    if (f instanceof TFolder) return f;
    throw new Error(`copie sans numéro de dossier, et dossier d'origine « ${c.carte.source} » introuvable.`);
  }
  const folders = root instanceof TFolder ? root.children.filter((x): x is TFolder => x instanceof TFolder) : [];
  const found = casesWithNumber(folders.map((f) => f.name), numero);
  if (found.length === 1) return folders.find((f) => f.name === found[0]) as TFolder;
  if (!found.length) throw new Error(`aucun dossier ${numero} dans « ${s.casesFolder} » (archivé ?).`);
  throw new Error(`plusieurs dossiers ${numero} dans « ${s.casesFolder} » : ${found.join(", ")}.`);
}

/**
 * Clic droit dans une copie → « Dé-anonymiser » : examine les notes visées, soumet la liste à
 * l'utilisateur, puis écrit les notes choisies dans le dossier d'affaire d'origine.
 */
export async function returnToCase(plugin: AlexPlugin, target: TAbstractFile): Promise<void> {
  const { app } = plugin;
  const notice = new Notice("Dé-anonymisation…", 0);
  try {
    const c = await openCopy(plugin, target, notice);
    const caseFolder = targetCase(plugin, c);
    const byCopy = new Map(c.carte.fichiers.map((f) => [f.copie, f]));
    const items: ReturnItem[] = [];
    for (let i = 0; i < c.files.length; i++) {
      if (i % 20 === 0) {
        notice.setMessage(`Dé-anonymisation : ${i} / ${c.files.length} note(s) examinée(s)…`);
        await tick();
      }
      const copy = c.files[i];
      const relCopy = copy.path.slice(c.root.path.length + 1);
      const entry = byCopy.get(relCopy) ?? null;
      const rel = originalRel(c, relCopy, entry ?? undefined);
      const targetPath = normalizePath(`${caseFolder.path}/${rel}`);
      const copyText = await app.vault.read(copy);
      const text = restore(c.session, c.manifest.session, c.variantes, copyText);
      const tf = app.vault.getAbstractFileByPath(targetPath);
      const hashCible = tf instanceof TFile ? sha256(await app.vault.read(tf)) : tf ? "dossier" : null;
      const hashCopie = sha256(copyText);
      const status = returnStatus({ entry, copie: hashCopie, cible: hashCible, restaure: sha256(text) });
      items.push({ copy, targetPath, rel, status, text, hashCopie, hashCible, unknown: countPlaceholders(text, c.manifest.session), entry });
    }
    notice.hide();
    new ReturnModal(plugin, c, caseFolder, items).open();
  } catch (e) {
    notice.hide();
    new Notice(`Dé-anonymisation impossible : ${(e as Error).message}`, 10000);
    await plugin.log("error", "anonymisation", `restitution ${target.path}`, e);
  }
}

/** Écrit les notes choisies, met à jour les empreintes de la carte et la note `_Anonymisation.md`. */
async function writeReturn(plugin: AlexPlugin, c: OpenCopy, caseFolder: TFolder, chosen: ReturnItem[]): Promise<{ written: string[]; skipped: string[] }> {
  const { app } = plugin;
  const written: string[] = [];
  const skipped: string[] = [];
  for (const it of chosen) {
    const tf = app.vault.getAbstractFileByPath(it.targetPath);
    // relu juste avant l'écriture : la cible ne doit pas avoir changé depuis l'examen
    const now = tf instanceof TFile ? sha256(await app.vault.read(tf)) : tf ? "dossier" : null;
    if (now !== it.hashCible) {
      skipped.push(it.rel);
      continue;
    }
    if (tf instanceof TFile) await app.vault.process(tf, () => it.text);
    else await writeNote(app, it.targetPath, it.text);
    written.push(it.rel);
    const entry = it.entry ?? { source: it.rel, copie: it.copy.path.slice(c.root.path.length + 1) };
    entry.hashSource = sha256(it.text);
    entry.hashCopie = it.hashCopie;
    if (!it.entry) c.carte.fichiers.push(entry);
  }
  if (written.length) {
    (c.carte.restitutions ??= []).push({ date: isoLocal(new Date()), fichiers: written });
    c.manifest.carte = seal(c.carte, c.carteKey);
    await app.vault.process(c.manifestFile, () => buildManifestNote(c.manifest));
    await plugin.log("info", "anonymisation", `restitution ${c.root.path} → ${caseFolder.path} : ${written.length} note(s)${skipped.length ? `, ${skipped.length} écartée(s)` : ""}`);
  }
  return { written, skipped };
}

/** Fenêtre de confirmation : notes à restituer (cochées, décochables) et notes écartées avec leur motif. */
class ReturnModal extends Modal {
  private selected: Set<ReturnItem>;

  constructor(private plugin: AlexPlugin, private c: OpenCopy, private caseFolder: TFolder, private items: ReturnItem[]) {
    super(plugin.app);
    this.selected = new Set(items.filter((it) => WRITABLE.includes(it.status)));
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(`Dé-anonymiser dans « ${this.caseFolder.name} » ?`);
    el.createEl("p", {
      cls: "lcm-muted",
      text: `Copie anonymisée le ${this.c.manifest.dateAnonymisation}. Seules les notes modifiées dans le bac à sable depuis la copie sont restituées, et seulement si l'original n'a pas été modifié depuis dans le dossier.`,
    });
    const writable = this.items.filter((it) => WRITABLE.includes(it.status));
    if (writable.length) {
      el.createEl("h4", { text: `À restituer (${writable.length})` });
      for (const it of writable) {
        const notes = [RETURN_LABELS[it.status]];
        if (/(^|\/)Actes\//.test(it.rel)) notes.push("⚠ acte : vérifier avant de remplacer");
        if (it.unknown) notes.push(`⚠ ${it.unknown} jeton(s) inconnu(s) laissé(s) tel(s) quel(s)`);
        new Setting(el)
          .setName(it.rel)
          .setDesc(notes.join(" — "))
          .addToggle((t) => t.setValue(true).onChange((v) => (v ? this.selected.add(it) : this.selected.delete(it))));
      }
    } else el.createEl("p", { text: "Aucune note à restituer." });
    const others = this.items.filter((it) => !WRITABLE.includes(it.status));
    if (others.length) {
      const det = el.createEl("details");
      det.createEl("summary", { text: `Non restituées (${others.length})` });
      const ul = det.createEl("ul");
      for (const it of others.slice(0, 200)) ul.createEl("li", { text: `${it.rel} : ${RETURN_LABELS[it.status]}` });
      if (others.length > 200) ul.createEl("li", { text: `… et ${others.length - 200} autre(s)` });
    }
    const buttons = new Setting(el).addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()));
    if (writable.length)
      buttons.addButton((b) =>
        b
          .setButtonText("Restituer")
          .setCta()
          .onClick(async () => {
            b.setDisabled(true);
            try {
              const { written, skipped } = await writeReturn(this.plugin, this.c, this.caseFolder, [...this.selected]);
              const warn = skipped.length ? ` ${skipped.length} note(s) écartée(s) : modifiée(s) entre-temps dans le dossier.` : "";
              new Notice(`Dé-anonymisation : ${written.length} note(s) restituée(s) dans « ${this.caseFolder.name} ».${warn}`, 10000);
              this.close();
              this.plugin.scheduleSync();
            } catch (e) {
              await this.plugin.log("error", "anonymisation", `restitution ${this.c.root.path}`, e);
              new Notice(`Restitution impossible : ${(e as Error).message}`, 10000);
              b.setDisabled(false);
            }
          })
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ------------------------------------------------------------------ suppression d'une copie

/** Dossier d'une copie du bac à sable (il porte `_Anonymisation.md`) : « Supprimer la copie » y est proposé. */
export function isCopyRoot(app: App, sandbox: string, f: TAbstractFile): f is TFolder {
  return f instanceof TFolder && inFolder(f.path, normalizePath(sandbox)) && app.vault.getAbstractFileByPath(`${f.path}/${ANON_NOTE}`) instanceof TFile;
}

/**
 * Notes de la copie pas encore dé-anonymisées (modifiées ou ajoutées), d'après les empreintes de la carte ; null si
 * la carte ne peut pas être lue (mot de passe, note modifiée).
 */
async function pendingNotes(plugin: AlexPlugin, root: TFolder): Promise<string[] | null> {
  const { app } = plugin;
  try {
    const manifestFile = app.vault.getAbstractFileByPath(`${root.path}/${ANON_NOTE}`) as TFile;
    const manifest = parseManifestNote(await app.vault.read(manifestFile));
    if (!manifest || !plugin.settings.anonymisationPassword) return null;
    const keys = await deriveKeys(plugin.settings.anonymisationPassword, manifest.kdf);
    const carte = unseal<AnonCarte>(manifest.carte, keys.carte);
    const current = new Map<string, string>();
    for (const f of markdownFiles(root)) {
      const rel = f.path.slice(root.path.length + 1);
      if (f.path !== manifestFile.path && !isContextPath(rel)) current.set(rel, sha256(await app.vault.read(f)));
    }
    return unreturnedNotes(carte.fichiers, current);
  } catch {
    return null;
  }
}

/** Clic droit sur le dossier d'une copie → « Supprimer la copie » : confirmation, puis corbeille. */
export function deleteCopy(plugin: AlexPlugin, root: TFolder): void {
  new DeleteCopyModal(plugin, root).open();
}

/** Pièces sans date de numérisation avant l'anonymisation : les numériser, anonymiser quand même, ou annuler. */
class UndigitizedModal extends Modal {
  constructor(private plugin: AlexPlugin, private folder: TFolder, private missing: TFile[]) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText(`Anonymiser — ${this.folder.name}`);
    const el = this.contentEl;
    el.createEl("p", {
      text: `${this.missing.length} pièce(s) sans date de numérisation (« numerise_a ») : leur texte ne sera pas dans la copie anonymisée. Les numériser d'abord ?`,
    });
    const d = el.createEl("details");
    d.createEl("summary", { text: "Pièces non numérisées" });
    const ul = d.createEl("ul");
    for (const f of this.missing) ul.createEl("li", { text: f.parent?.name ?? f.path });
    new Setting(el)
      .addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()))
      .addButton((b) =>
        b.setButtonText("Anonymiser quand même").onClick(() => {
          this.close();
          void anonymizeCase(this.plugin, this.folder, true);
        })
      )
      .addButton((b) =>
        b
          .setButtonText("Numériser les pièces…")
          .setCta()
          .onClick(() => {
            this.close();
            void digitizeAllPieces(this.plugin, this.folder.name);
          })
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

class DeleteCopyModal extends Modal {
  constructor(private plugin: AlexPlugin, private root: TFolder) {
    super(plugin.app);
  }

  async onOpen(): Promise<void> {
    const el = this.contentEl;
    this.titleEl.setText(`Supprimer la copie « ${this.root.name} » ?`);
    const count = markdownFiles(this.root).length - 1;
    el.createEl("p", { text: `Copie anonymisée du bac à sable : ${count} note(s) et le dictionnaire « ${ANON_NOTE} ». Le dossier d'origine n'est pas touché.` });
    const info = el.createDiv();
    info.createEl("p", { cls: "lcm-muted", text: "Recherche des notes modifiées dans la copie…" });
    el.createEl("p", { cls: "lcm-muted", text: "La copie part dans la corbeille définie dans les réglages d'Obsidian (récupérable)." });
    new Setting(el)
      .addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText("Supprimer")
          .setWarning()
          .onClick(async () => {
            b.setDisabled(true);
            const path = this.root.path;
            try {
              await this.app.fileManager.trashFile(this.root);
              await this.plugin.log("info", "anonymisation", `copie supprimée : ${path}`);
              new Notice(`Copie « ${this.root.name} » supprimée (corbeille).`);
              this.close();
            } catch (e) {
              await this.plugin.log("error", "anonymisation", `suppression impossible : ${path}`, e);
              new Notice(`Suppression impossible : ${(e as Error).message}`);
              b.setDisabled(false);
            }
          })
      );
    const pending = await pendingNotes(this.plugin, this.root);
    info.empty();
    if (pending === null) info.createEl("p", { cls: "lcm-muted", text: "Notes modifiées dans la copie : impossible de le vérifier (dictionnaire illisible ou mot de passe différent)." });
    else if (!pending.length) info.createEl("p", { cls: "lcm-muted", text: "Aucune note modifiée ou ajoutée dans la copie depuis la dernière dé-anonymisation." });
    else {
      const box = info.createDiv({ cls: "lcm-errors" });
      box.createEl("strong", { text: `${pending.length} note(s) modifiée(s) ou ajoutée(s) dans la copie, pas encore dé-anonymisée(s) : elles seront perdues (utiliser d'abord « Dé-anonymiser »).` });
      const ul = box.createEl("ul");
      for (const r of pending.slice(0, 8)) ul.createEl("li", { text: r });
      if (pending.length > 8) ul.createEl("li", { text: `… et ${pending.length - 8} autre(s)` });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

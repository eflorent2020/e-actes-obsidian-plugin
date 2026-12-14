import { App, Notice, TAbstractFile, TFile, TFolder, normalizePath } from "obsidian";
import type EActesPlugin from "../main";
import { inFolder } from "../agenda";
import { absPath } from "../core/paths";
import {
  ANON_FORMAT,
  ANON_LANGUAGE,
  ANON_NOTE,
  AnonCarte,
  AnonManifest,
  bracketPlaceholders,
  buildManifestNote,
  caseNumberForms,
  caseNumberOf,
  countPlaceholders,
  deriveKeys,
  folderStamp,
  confirmedNames,
  intituleMaybeNames,
  intituleNames,
  isoLocal,
  newKdf,
  newSessionId,
  parseManifestNote,
  safeSegment,
  seal,
  uniqueTokens,
  unseal,
} from "./core";
import { StellaPipeline, personsOnly, stellaLabel, stellaPipeline } from "./stella";
import { Redactor, newRedactor, redact, restore } from "./redactor";

/**
 * Bac à sable (« 15 Bac à sable ») : copie anonymisée d'un dossier d'affaire, et retour (dé-anonymisation).
 *
 * - « Anonymiser » (clic droit sur UN dossier d'affaire de « 10 Dossiers ») : copie les notes Markdown (.md
 *   seulement) dans `15 Bac à sable/<numéro> <intitulé anonymisé> - anonymisé <date heure>/`, texte et noms de
 *   fichiers anonymisés par stella (@stll/anonymize) dans UNE session (même personne = même jeton dans tout le
 *   dossier). Seules les PERSONNES sont remplacées : organisations, dates, adresses, numéros… restent tels quels ;
 *   le numéro de dossier du cabinet aussi. Les noms connus de
 *   l'affaire (intitulé, fiches de 40 Personnes liées, parties du _Dossier.md, personnes détectées par stella) sont
 *   ajoutés aux détections de stella, pour qu'un nom de famille seul (« Dupont c. Dupont ») soit aussi remplacé.
 *   `_Anonymisation.md` reçoit le dictionnaire chiffré (mot de passe des réglages) et la date et l'heure.
 * - « Dé-anonymiser » (clic droit dans une copie du bac à sable) : restaure les notes (y compris celles ajoutées
 *   depuis, par exemple par un assistant) dans `00 A classer/<date heure> Dé-anonymisé <dossier>/`. Rien n'est
 *   écrasé : ni le dossier d'origine, ni la copie.
 */

/** Propriétés dont la valeur est une personne (dossier, procédure, correspondance). */
const PERSON_KEYS = ["client", "clients_associes", "partie_adverse", "avocat_adverse", "autres_adverses", "tiers", "avocat_charge", "de", "a", "cc"];

const isCaseFolder = (plugin: EActesPlugin, f: TAbstractFile): f is TFolder =>
  f instanceof TFolder && f.parent?.path === normalizePath(plugin.settings.casesFolder);

/** « Anonymiser » : sur un dossier d'affaire (enfant direct de « 10 Dossiers »), un seul à la fois. */
export function canAnonymize(plugin: EActesPlugin, f: TAbstractFile): f is TFolder {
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

/** Noms connus de l'affaire : intitulé, fiches de personnes liées, propriétés « personne » des notes. */
function caseNames(plugin: EActesPlugin, folder: TFolder, files: TFile[]): string[] {
  const { app, settings: s } = plugin;
  const names: string[] = [...intituleNames(folder.name)];
  const peopleRoots = [normalizePath(s.peopleFolder), normalizePath(`${s.archivesFolder}/Personnes`)];
  for (const f of files) {
    for (const target of Object.keys(app.metadataCache.resolvedLinks[f.path] ?? {}))
      if (peopleRoots.some((r) => inFolder(target, r))) names.push(target.split("/").pop()!.replace(/\.md$/, ""));
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (fm) for (const k of PERSON_KEYS) names.push(...linkTexts(fm[k]));
  }
  return names;
}

const tick = () => new Promise((r) => window.setTimeout(r, 0));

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

const pluginDir = (plugin: EActesPlugin) => absPath(plugin.app, plugin.manifest.dir ?? "");

function password(plugin: EActesPlugin): string | null {
  const pw = plugin.settings.anonymisationPassword;
  if (pw) return pw;
  new Notice("Anonymisation : renseigner le mot de passe dans les réglages du plugin (section « Anonymisation »).");
  return null;
}

/** Personnes détectées par stella seule (premier passage) : leurs noms complètent la liste des noms connus. */
function detectedPersons(pipeline: StellaPipeline, texts: string[]): string[] {
  const out: string[] = [];
  for (const t of texts) if (t.trim()) for (const e of pipeline.redactText(t).resolvedEntities) if (e.label === "person") out.push(e.text);
  return out;
}

/** Clic droit sur un dossier d'affaire → « Anonymiser » : copie anonymisée dans le bac à sable. */
export async function anonymizeCase(plugin: EActesPlugin, folder: TFolder): Promise<void> {
  const { app, settings: s } = plugin;
  if (!canAnonymize(plugin, folder)) return void new Notice("Anonymisation : choisir un dossier d'affaire de « 10 Dossiers ».");
  const pw = password(plugin);
  if (!pw) return;
  const files = markdownFiles(folder);
  if (!files.length) return void new Notice(`« ${folder.name} » : aucune note Markdown à anonymiser.`);
  const notice = new Notice(`Anonymisation de « ${folder.name} » : chargement du moteur…`, 0);
  try {
    const pipeline = await stellaPipeline(pluginDir(plugin), ANON_LANGUAGE);
    const texts = await Promise.all(files.map((f) => app.vault.cachedRead(f)));
    const rels = files.map((f) => f.path.slice(folder.path.length + 1));

    notice.setMessage(`Anonymisation de « ${folder.name} » : recherche des noms…`);
    await tick();
    const guessed = detectedPersons(pipeline, [folder.name, ...rels, ...texts]);
    const tokens = uniqueTokens([...caseNames(plugin, folder, files), ...confirmedNames(intituleMaybeNames(folder.name), guessed)], guessed);

    const now = new Date();
    const sid = newSessionId();
    const numero = caseNumberOf(folder.name);
    const red: Redactor = newRedactor(pipeline.createRedactionSession(sid), sid, tokens, caseNumberForms(numero), personsOnly());
    let count = 0;
    const seg = (x: string, id: string) => {
      const r = redact(red, x, id);
      count += r.count;
      return safeSegment(r.text);
    };
    // nom de la copie : numéro de dossier en clair en tête, puis la date et l'heure (plusieurs copies d'un même dossier)
    const destRoot = freePath(app, normalizePath(`${s.sandboxFolder}/${seg(folder.name, "d")} - anonymisé ${folderStamp(now)}`));
    const carte: AnonCarte = { source: folder.path, fichiers: [], variantes: {} };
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
      carte.fichiers.push({ source: rels[i], copie: written.slice(destRoot.length + 1) });
    }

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
      nombreRemplacements: count,
      numeroDossier: numero ?? "",
      kdf,
      archive: Buffer.from(red.session.toEncryptedArchive(keys.session)).toString("base64"),
      carte: seal(carte, keys.carte),
    };
    await writeNote(app, `${destRoot}/${ANON_NOTE}`, buildManifestNote(manifest));
    notice.hide();
    new Notice(`Copie anonymisée : ${files.length} note(s), ${count} remplacement(s) → « ${destRoot} ».`, 8000);
    await plugin.log("info", "anonymisation", `${folder.path} → ${destRoot} (${files.length} notes, session ${sid})`);
  } catch (e) {
    notice.hide();
    new Notice(`Anonymisation impossible : ${(e as Error).message}`, 10000);
    await plugin.log("error", "anonymisation", folder.path, e);
  }
}

/** Clic droit dans une copie du bac à sable → « Dé-anonymiser » : notes restaurées dans « 00 A classer ». */
export async function deanonymize(plugin: EActesPlugin, target: TAbstractFile): Promise<void> {
  const { app, settings: s } = plugin;
  const root = anonRootOf(app, s.sandboxFolder, target);
  if (!root) return void new Notice(`Dé-anonymisation : aucune note « ${ANON_NOTE} » trouvée pour « ${target.path} ».`);
  const pw = password(plugin);
  if (!pw) return;
  const manifestFile = app.vault.getAbstractFileByPath(`${root.path}/${ANON_NOTE}`) as TFile;
  const manifest = parseManifestNote(await app.vault.read(manifestFile));
  if (!manifest) return void new Notice(`« ${manifestFile.path} » : dictionnaire illisible (bloc JSON modifié ?).`);
  const notice = new Notice("Dé-anonymisation : ouverture du dictionnaire…", 0);
  try {
    const keys = await deriveKeys(pw, manifest.kdf);
    let carte: AnonCarte;
    try {
      carte = unseal<AnonCarte>(manifest.carte, keys.carte);
    } catch {
      throw new Error("mot de passe incorrect (réglages du plugin, section « Anonymisation »).");
    }
    const pipeline = await stellaPipeline(pluginDir(plugin), manifest.langue || ANON_LANGUAGE);
    const session = pipeline.restoreEncryptedRedactionSession({
      archive: new Uint8Array(Buffer.from(manifest.archive, "base64")),
      key: keys.session,
      expectedSessionId: manifest.session,
    });
    const byCopy = new Map(carte.fichiers.map((f) => [f.copie, f.source]));
    const variantes = carte.variantes ?? {};
    const files =
      target instanceof TFile ? (target.extension === "md" && target.path !== manifestFile.path ? [target] : []) : markdownFiles(target as TFolder).filter((f) => f.path !== manifestFile.path);
    if (!files.length) throw new Error("aucune note à dé-anonymiser.");

    const now = new Date();
    const sourceName = carte.source.split("/").pop() ?? carte.source;
    const destRoot = freePath(app, normalizePath(`${s.inboxFolder}/${folderStamp(now)} Dé-anonymisé ${sourceName}`));
    let unknown = 0;
    for (let i = 0; i < files.length; i++) {
      if (i % 20 === 0) {
        notice.setMessage(`Dé-anonymisation : ${i} / ${files.length} note(s)…`);
        await tick();
      }
      const rel = files[i].path.slice(root.path.length + 1);
      const relOrig =
        byCopy.get(rel) ??
        rel
          .split("/")
          .map((part) => safeSegment(restore(session, variantes, bracketPlaceholders(part, manifest.session))))
          .join("/");
      const text = restore(session, variantes, await app.vault.cachedRead(files[i]));
      unknown += countPlaceholders(text, manifest.session);
      await writeNote(app, `${destRoot}/${relOrig}`, text);
    }
    notice.hide();
    const warn = unknown ? ` ⚠ ${unknown} jeton(s) inconnu(s) laissé(s) tel(s) quel(s).` : "";
    new Notice(`Dé-anonymisation : ${files.length} note(s) → « ${destRoot} » (anonymisé le ${manifest.dateAnonymisation}).${warn}`, 10000);
    await plugin.log("info", "anonymisation", `dé-anonymisation ${target.path} → ${destRoot} (${files.length} notes)`);
  } catch (e) {
    notice.hide();
    new Notice(`Dé-anonymisation impossible : ${(e as Error).message}`, 10000);
    await plugin.log("error", "anonymisation", `dé-anonymisation ${target.path}`, e);
  }
}

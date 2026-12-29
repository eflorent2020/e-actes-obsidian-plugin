import { App, MarkdownView, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import { compareText } from "./locale";
import type AlexPlugin from "./main";
import { caseLink, caseLinkFull, caseOfPath, inFolder } from "./agenda";
import { normalizeDate } from "./dates";
import { ensurePerson, notesIn, sourceFolder } from "./dossier";
import { ListSuggest } from "./suggest";
import { LcmSettings } from "./settings";
import { proposedValues } from "./catalogues";
import { NewProcedureModal, listProcedures, procFolderFromLink, procOfPath, procRoot, procedureLabel, procedureLink } from "./procedure";
import { ACTES_DIR, ACTE_NOTE, BORDEREAU_NOTE, CORRESPONDANCE_DIR, CORRESPONDANCE_FOLDER_NOTE, CORRESPONDANCE_NOTE, FACTURATION_DIR, FACTURES_DIR, FACTURE_NOTE, FieldDef, REGLEMENTS_DIR, TEMPS_NOTE, NoteType, PIECES_DIR, PIECE_NOTE, PROCEDURES_DIR, SCHEMA, appliesTo, emptyValue, fileFormat, fieldIssues, fieldsOf, meetsRequiredWhen, requiredKeys } from "./schema";
import { mainFileCandidate, pieceFilesOf } from "./pieces";

/**
 * Contrôle des propriétés des notes, piloté par `schema.ts` :
 *  1. emplacement : `dossier` / `procedure` doivent correspondre au dossier (et à la procédure) où se trouve la note ;
 *  2. générique, pour tous les types : clés absentes, valeurs (obligatoire, liste, date, nombre, format), liens.
 * Corrections proposées dans un bandeau en haut de la note ; rien n'est écrit sans clic.
 * Non parcourus : archives (lecture seule), « 00 A classer ».
 */
export interface Anomaly {
  file: TFile;
  message: string;
  /** Propriété en cause (`cles` = clés absentes, `emplacement` = note mal rangée). */
  key: string;
  /** Affaire où se trouve la note. */
  caseFolder?: string;
  /** Correction sûre : clé → valeur à écrire (`undefined` : clé retirée). */
  fix?: Record<string, unknown>;
  /** Sinon, valeurs proposées pour `key` (liste fermée, procédures du dossier…). */
  choices?: { value: string; label: string }[];
  /** Lien vers une fiche : saisie avec autocomplétion sur les notes de ce dossier source (schéma `from`). */
  suggest?: { from: NonNullable<FieldDef["from"]>; allowText: boolean };
  /**
   * Note où se fait la correction, quand ce n'est pas la note signalée (ex. la fiche de l'avocat adverse, à qui manque
   * son barreau) : le bandeau propose un lien vers elle au lieu de « À corriger à la main ».
   */
  fixIn?: TFile;
}

/** Types de note qui portent une propriété `dossier`. */
const WITH_DOSSIER = new Set(["procedure", "acte", "bordereau", "piece", "echeance", "audience", "correspondance", "note", "chronologie", "facturation", "facture", "reglement", "temps"]);

/** Type(s) attendu(s) d'après l'emplacement de la note, ou null si l'emplacement n'impose rien. */
/** Notes d'un dossier d'acte : _Acte.md (acte), Bordereau des pièces.md (bordereau) ; Correspondances.md et le reste : libres. */
function acteNoteTypes(name: string): NoteType[] | null {
  if (name === ACTE_NOTE) return ["acte"];
  if (name === BORDEREAU_NOTE) return ["bordereau"];
  return null;
}

/**
 * Notes de Facturation/ : Factures/<facture>/_Facture.md (facture ; autres fichiers du dossier de la facture libres),
 * Règlements/<règlement>.md (reglement), Temps passés.md (temps) ; le reste (convention d'honoraires, anciennes
 * factures REDACTES) : facturation.
 */
function facturationNoteTypes(parts: string[], name: string): NoteType[] | null {
  if (parts[1] === FACTURES_DIR) return parts.length === 4 && name === FACTURE_NOTE ? ["facture"] : parts.length === 3 ? ["facturation"] : null;
  if (parts[1] === REGLEMENTS_DIR) return parts.length === 3 ? ["reglement"] : null;
  if (parts.length === 2 && name === TEMPS_NOTE) return ["temps"];
  return ["facturation"];
}

export function expectedTypes(path: string, s: LcmSettings): NoteType[] | null {
  const name = path.split("/").pop() as string;
  const caseFolder = caseOfPath(path, s);
  if (caseFolder) {
    const parts = path.slice(normalizePath(s.casesFolder).length + caseFolder.length + 2).split("/");
    const rel = parts.join("/");
    if (rel === "_Dossier.md") return ["dossier"];
    if (rel === "Chronologie.md") return ["chronologie"];
    if (parts[0] === PROCEDURES_DIR) {
      if (parts.length === 3 && name === "_Procédure.md") return ["procedure"];
      // Procédures/<procédure>/Actes/<acte>/ : actes de la procédure
      if (parts.length === 5 && parts[2] === ACTES_DIR) return acteNoteTypes(name);
      return null;
    }
    // Actes/<acte>/ : actes du dossier
    if (parts[0] === ACTES_DIR) return parts.length === 3 ? acteNoteTypes(name) : null;
    // Pièces/<pièce>/_Piece.md = pièce ; autres notes du sous-dossier (OCR en markdown…) libres
    if (parts[0] === PIECES_DIR) return parts.length === 3 && name === PIECE_NOTE ? ["piece"] : null;
    if (parts[0] === s.agendaSubfolder) return / Audience - /.test(` ${name}`) ? ["audience"] : / Échéance - /.test(` ${name}`) ? ["echeance"] : ["echeance", "audience"];
    // Correspondance/<correspondance>/_Correspondance.md = correspondance ; autres notes du dossier libres
    if (parts[0] === CORRESPONDANCE_DIR) return parts.length === 3 && name === CORRESPONDANCE_FOLDER_NOTE ? ["correspondance"] : null;
    if (parts[0] === "Notes") return ["note"];
    if (parts[0] === FACTURATION_DIR) return facturationNoteTypes(parts, name);
    return null;
  }
  if (inFolder(path, s.officeFolder)) return ["echeance"];
  if (inFolder(path, s.peopleFolder)) return ["personne"];
  if (inFolder(path, s.courtsFolder)) return ["juridiction"];
  return null;
}

/** `type` absent, inconnu du schéma ou incompatible avec l'emplacement : la note sortirait de l'agenda et des tableaux de bord. */
function typeCheck(s: LcmSettings, f: TFile, type: string): Anomaly | null {
  const exp = expectedTypes(f.path, s);
  const known = type in SCHEMA;
  if (known && (!exp || exp.includes(type as NoteType))) return null;
  const managed = !!caseOfPath(f.path, s) || [s.officeFolder, s.peopleFolder, s.courtsFolder].some((r) => inFolder(f.path, r));
  if (!exp && (!type || !managed)) return null; // emplacement libre et pas de type : rien à dire
  const candidates = exp ?? (Object.keys(SCHEMA) as NoteType[]);
  const choices = candidates.map((t) => ({ value: t, label: t }));
  if (known) {
    // type valide mais mal placé : note mal rangée OU mauvais type → pas de correction automatique
    const hearing = type === "audience" ? " Une audience relève toujours d'une procédure." : "";
    return { file: f, key: "type", choices, message: `type « ${type} » ne correspond pas à l'emplacement (attendu : ${candidates.join(" ou ")}) : change le type ou déplace la note.${hearing}` };
  }
  // type absent ou inconnu (faute de frappe) : correction automatique si un seul type est possible
  const ignored = " : la note est ignorée par l'agenda, les tableaux de bord et le contrôle.";
  const expected = exp ? ` (attendu : ${exp.join(" ou ")})` : "";
  const a: Anomaly = { file: f, key: "type", message: type ? `type « ${type} » inconnu du schéma${expected}${ignored}` : `« type » absent${expected}${ignored}` };
  if (candidates.length === 1) a.fix = { type: candidates[0] };
  else a.choices = choices;
  return a;
}
/** Types pour lesquels `procedure` est obligatoire. */
const PROC_REQUIRED = new Set(["audience"]); // un acte (et son bordereau) peut être hors procédure
/** Types sans `procedure` (une pièce appartient au dossier, pas à une procédure). */
const NO_PROCEDURE = new Set(["piece", "procedure", "facture", "reglement", "temps"]);

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const empty = (v: unknown): boolean => str(v) === "" || (Array.isArray(v) && v.length === 0);
/** Chemin du lien d'une valeur `[[chemin|alias]]`, ou null si la valeur n'est pas un lien. */
export const linkPathOf = (v: unknown): string | null => /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/.exec(str(v))?.[1]?.trim() ?? null;
const unquote = (s: string): string => s.replace(/^"|"$/g, "");

/** « 04/12/2026 », « 4-12-2026 », « 2026/12/04 », « 2026-12-04T10:00 » → « 2026-12-04 » (null si non reconnu). */
export function toIsoDate(v: unknown): string | null {
  const s = str(v);
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return normalizeDate(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:[T ].*)?$/.exec(s);
  return m ? normalizeDate(`${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`) : null;
}

/** Contrôles de tout le coffre (hors archives, boîte de réception et bac à sable). */
export function checkLinks(app: App, s: LcmSettings): Anomaly[] {
  const out: Anomaly[] = [];
  for (const f of app.vault.getMarkdownFiles()) out.push(...checkNote(app, s, f));
  return out.sort((a, b) => compareText(a.file.path, b.file.path));
}

/** Contrôles des notes d'une seule affaire (`10 Dossiers/<affaire>/`, sous-dossiers compris) ; [] si elle n'existe plus. */
export function checkCase(app: App, s: LcmSettings, caseFolder: string): Anomaly[] {
  const root = app.vault.getAbstractFileByPath(normalizePath(`${s.casesFolder}/${caseFolder}`));
  const out: Anomaly[] = [];
  const walk = (dir: TFolder): void => {
    for (const c of dir.children) {
      if (c instanceof TFolder) walk(c);
      else if (c instanceof TFile && c.extension === "md") out.push(...checkNote(app, s, c));
    }
  };
  if (root instanceof TFolder) walk(root);
  return out;
}

/** Contrôles d'une note : type, puis emplacement et propriétés. */
function checkNote(app: App, s: LcmSettings, f: TFile): Anomaly[] {
  if ([s.archivesFolder, s.inboxFolder, s.sandboxFolder].some((root) => inFolder(f.path, root))) return [];
  const fm = app.metadataCache.getFileCache(f)?.frontmatter;
  const type = str(fm?.type);
  const t = typeCheck(s, f, type);
  if (t) return [t]; // les autres contrôles dépendent du type : on attend qu'il soit corrigé
  if (!fm || !(type in SCHEMA)) return [];
  const loc = locationChecks(app, s, f, fm, type);
  return [...loc, ...fieldChecks(app, s, f, fm, type as NoteType, new Set(loc.map((a) => a.key)))];
}

/**
 * Contrôles gardés en mémoire par affaire : une passe ne recontrôle que les affaires modifiées (~150 notes en moyenne
 * au lieu des ~20 000 du coffre). Passe complète : au premier appel, ou quand `cases` est null (note modifiée hors
 * d'une affaire, intervalle, commande manuelle, reprise après pause, erreur). Limite assumée : une anomalie qui dépend
 * d'une note d'une AUTRE affaire n'est mise à jour qu'à la passe complète suivante (les liens contrôlés restent dans
 * l'affaire, sauf personnes et juridictions, hors affaire : passe complète).
 */
export class CheckCache {
  private byCase = new Map<string, Anomaly[]>();
  private outside: Anomaly[] = [];
  private ready = false;

  /** Anomalies de tout le coffre (non triées), en recontrôlant `cases` seulement, ou tout si null. */
  run(app: App, s: LcmSettings, cases: ReadonlySet<string> | null): Anomaly[] {
    if (cases === null || !this.ready) this.full(app, s);
    else for (const c of cases) this.setCase(c, checkCase(app, s, c));
    return [...this.outside, ...[...this.byCase.values()].flat()];
  }

  /** La prochaine passe sera complète. */
  invalidate(): void {
    this.ready = false;
  }

  private full(app: App, s: LcmSettings): void {
    this.byCase.clear();
    this.outside = [];
    for (const a of checkLinks(app, s)) {
      const c = caseOfPath(a.file.path, s);
      if (c === null) this.outside.push(a);
      else this.byCase.set(c, [...(this.byCase.get(c) ?? []), a]);
    }
    this.ready = true;
  }

  private setCase(caseFolder: string, anomalies: Anomaly[]): void {
    if (anomalies.length) this.byCase.set(caseFolder, anomalies);
    else this.byCase.delete(caseFolder);
  }
}

// ---------------------------------------------------------------- 1. emplacement (dossier / procédure)

/** Contexte d'une note contrôlée : la note, ses propriétés, son affaire, et la résolution de ses liens. */
interface LocCtx {
  app: App;
  s: LcmSettings;
  f: TFile;
  fm: Record<string, unknown>;
  type: string;
  /** Affaire où se trouve la note (non null : les notes hors affaire passent par officeChecks). */
  caseFolder: string;
  casesRoot: string;
  /** Note désignée par un lien `[[…]]` de propriété, ou null. */
  resolve: (v: unknown) => TFile | null;
  /** Type (propriété `type`) d'une note, "" si aucune. */
  typeOf: (t: TFile | null) => string;
}

/**
 * Lien de propriété qui doit mener à une note d'un type donné : anomalie « ne mène à aucune note » ou « n'est pas un… »,
 * sinon null avec la note trouvée. `label` : « un acte », « une échéance »…
 */
function linkTarget(c: LocCtx, key: string, expectedType: string, label: string, extra: Partial<Anomaly> = {}): { issue: Anomaly | null; target: TFile | null } {
  const v = c.fm[key];
  const t = c.resolve(v);
  const base = { file: c.f, key, caseFolder: c.caseFolder, ...extra };
  if (!t) return { issue: { ...base, message: `« ${key} » ne mène à aucune note (${str(v)}).` }, target: null };
  if (c.typeOf(t) !== expectedType) return { issue: { ...base, fix: undefined, message: `« ${key} » pointe vers une note qui n'est pas ${label} (${t.basename}).` }, target: null };
  return { issue: null, target: t };
}

/** Notes du cabinet (hors affaire) : pas de dossier, pas d'audience. */
function officeChecks(s: LcmSettings, f: TFile, fm: Record<string, unknown>, type: string): Anomaly[] {
  if (!inFolder(f.path, s.officeFolder) || !WITH_DOSSIER.has(type)) return [];
  if (type === "audience")
    return [{ file: f, key: "emplacement", message: "Audience dans l'agenda du cabinet : une audience relève toujours d'une procédure. Déplace-la dans le dossier concerné." }];
  return str(fm.dossier) ? [{ file: f, key: "dossier", message: "Note du cabinet rattachée à un dossier : déplace-la dans ce dossier, ou vide « dossier »." }] : [];
}

/** _Dossier.md : à la racine de l'affaire, numéro identique au préfixe du dossier. */
function dossierNoteChecks(c: LocCtx): Anomaly[] {
  const prefix = c.caseFolder.split(" ")[0];
  if (c.f.path !== `${c.casesRoot}/${c.caseFolder}/_Dossier.md`)
    return [{ file: c.f, key: "emplacement", message: "Note de type « dossier » ailleurs qu'en _Dossier.md à la racine d'une affaire." }];
  const num = str(c.fm.numero_dossier);
  if (num === prefix) return [];
  return [{ file: c.f, key: "numero_dossier", caseFolder: c.caseFolder, message: `numero_dossier « ${num || "vide"} » ≠ préfixe du dossier « ${prefix} ». Corrige l'un ou l'autre (un numéro ne se réutilise pas).` }];
}

/** `dossier` : le _Dossier.md de l'affaire où se trouve la note. */
function dossierLinkChecks(c: LocCtx): Anomaly[] {
  const D = { file: c.f, key: "dossier", caseFolder: c.caseFolder, fix: { dossier: unquote(c.type === "correspondance" ? caseLinkFull(c.caseFolder) : caseLink(c.caseFolder)) } };
  const v = c.fm.dossier;
  if (empty(v)) return [{ ...D, message: "« dossier » vide." }];
  if (!linkPathOf(v)) return [{ ...D, message: `« dossier » n'est pas un lien (« ${str(v)} »).` }];
  const t = c.resolve(v);
  if (!t) return [{ ...D, message: `« dossier » ne mène à aucune note (${str(v)}).` }];
  if (t.path === `${c.casesRoot}/${c.caseFolder}/_Dossier.md`) return [];
  const message = c.typeOf(t) === "dossier" ? `« dossier » pointe vers un autre dossier (${t.parent?.name}).` : `« dossier » pointe vers une note qui n'est pas un dossier (${t.basename}).`;
  return [{ ...D, message }];
}

/**
 * `avocat_adverse` (dossier, procédure) : la fiche liée doit avoir un barreau (variable {{avocat_adverse_barreau}}
 * des modèles d'actes). Lien vide ou cassé : rien ici (signalé par le contrôle des liens).
 */
function avocatBarreauChecks(c: LocCtx): Anomaly[] {
  if (empty(c.fm.avocat_adverse)) return [];
  const t = c.resolve(c.fm.avocat_adverse);
  if (!t || !missingBarreau(c.app.metadataCache.getFileCache(t)?.frontmatter)) return [];
  return [{ file: c.f, key: "avocat_adverse_barreau", caseFolder: c.caseFolder, fixIn: t, message: `Avocat adverse « ${t.basename} » : barreau non renseigné sur sa fiche (propriété « barreau », ex. Lyon).` }];
}

/** Fiche d'avocat sans barreau (propriété `barreau` absente ou vide). (fonction pure, testée) */
export const missingBarreau = (fm: Record<string, unknown> | null | undefined): boolean => empty(fm?.barreau);

/** _Procédure.md : seulement en Procédures/<procédure>/_Procédure.md. */
function procedureNoteChecks(c: LocCtx): Anomaly[] {
  if (procOfPath(c.f.path, c.s) && c.f.name === "_Procédure.md") return [];
  return [{ file: c.f, key: "emplacement", message: "Note de type « procedure » ailleurs que Procédures/<procédure>/_Procédure.md." }];
}

/** Pièce : note `_Piece.md` dans son sous-dossier ; fichier principal parmi les fichiers du dossier. */
function pieceChecks(c: LocCtx): Anomaly[] {
  const dir = c.f.path.slice(0, c.f.path.lastIndexOf("/"));
  const root = `${c.casesRoot}/${c.caseFolder}/${PIECES_DIR}/`;
  const inPieceFolder = dir.startsWith(root) && !dir.slice(root.length).includes("/");
  if (!inPieceFolder || c.f.name !== PIECE_NOTE)
    return [{ file: c.f, key: "emplacement", message: `Une pièce est une note « ${PIECE_NOTE} » dans son propre dossier : ${PIECES_DIR}/<AAAA-MM-JJ Description>/${PIECE_NOTE}.` }];
  const files = pieceFilesOf(c.app, dir);
  const asLink = (t: TFile) => `[[${t.path}|${t.name}]]`;
  const choices = files.filter((t) => fileFormat(t.name) !== "ocr").map((t) => ({ value: asLink(t), label: t.name }));
  if (empty(c.fm.fichier_principal)) {
    const cand = mainFileCandidate(files);
    return cand ? [{ file: c.f, key: "fichier_principal", message: "« fichier_principal » vide : choisis le fichier communiqué (en général le PDF).", fix: { fichier_principal: asLink(cand) }, choices }] : [];
  }
  const main = c.resolve(c.fm.fichier_principal);
  if (main && files.some((t) => t.path === main.path)) return [];
  return [{ file: c.f, key: "fichier_principal", message: `« fichier_principal » ne désigne pas un fichier de ce dossier (${str(c.fm.fichier_principal)}).`, choices }];
}

/** Pièce / correspondance : leur échéance liée (facultative) est une note de type « echeance ». */
function echeanceLinkChecks(c: LocCtx): Anomaly[] {
  if ((c.type !== "piece" && c.type !== "correspondance") || empty(c.fm.echeance)) return [];
  const { issue } = linkTarget(c, "echeance", "echeance", "une échéance");
  return issue ? [issue] : [];
}

/** Bordereau : son acte = le _Acte.md du même dossier d'acte ; ses pièces = des pièces de cette affaire. */
function bordereauChecks(c: LocCtx): Anomaly[] {
  const out: Anomaly[] = [];
  const dir = c.f.path.slice(0, c.f.path.lastIndexOf("/"));
  const folderName = dir.slice(dir.lastIndexOf("/") + 1);
  const acteNote = c.app.vault.getAbstractFileByPath(`${dir}/${ACTE_NOTE}`);
  const fix = acteNote instanceof TFile ? { acte: `[[${acteNote.path}|${folderName}]]` } : undefined;
  const { issue, target } = linkTarget(c, "acte", "acte", "un acte", { fix });
  if (issue) out.push(issue);
  else if (target && acteNote instanceof TFile && target.path !== acteNote.path)
    out.push({ file: c.f, key: "acte", caseFolder: c.caseFolder, message: `« acte » doit être l'acte de ce dossier (${folderName}).`, fix });
  const piecesRoot = `${c.casesRoot}/${c.caseFolder}/${PIECES_DIR}/`;
  const bad = (Array.isArray(c.fm.pieces) ? c.fm.pieces : []).filter((v) => {
    const t = c.resolve(v);
    return !t || c.typeOf(t) !== "piece" || !t.path.startsWith(piecesRoot);
  });
  if (bad.length) out.push({ file: c.f, key: "pieces", message: `« pieces » : ${bad.length} entrée(s) ne mènent pas à une pièce de ce dossier (${bad.map(str).join(", ")}).` });
  return out;
}

/** Correspondance : son acte (facultatif) est un acte de la même affaire. */
function correspondanceActeChecks(c: LocCtx): Anomaly[] {
  if (c.type !== "correspondance" || empty(c.fm.acte)) return [];
  const { issue, target } = linkTarget(c, "acte", "acte", "un acte");
  if (issue) return [issue];
  return target && caseOfPath(target.path, c.s) !== c.caseFolder ? [{ file: c.f, key: "acte", caseFolder: c.caseFolder, message: "« acte » pointe vers un acte d'un autre dossier." }] : [];
}

/**
 * Acte rangé dans le dossier (<dossier>/Actes/) alors que sa propriété `procedure` est remplie : il devrait être dans
 * le dossier Actes de sa procédure. Pas de correction automatique (règle 1 d'AGENTS.md : on ne touche pas à un acte).
 */
function actePlacementChecks(c: LocCtx): Anomaly[] {
  if (procOfPath(c.f.path, c.s) || empty(c.fm.procedure)) return [];
  const proc = procFolderFromLink(c.fm.procedure);
  const where = proc ? `${PROCEDURES_DIR}/${proc}/${ACTES_DIR}/` : `le dossier ${ACTES_DIR} de sa procédure`;
  return [{ file: c.f, key: "emplacement", caseFolder: c.caseFolder, message: `Acte rattaché à une procédure mais rangé dans le dossier : déplace son dossier dans ${where}.` }];
}

/** Anomalie « procedure » de base : correction (procédure où se trouve la note) ou choix (procédures de l'affaire). */
function procedureAnomaly(c: LocCtx, inProc: { procFolder: string } | null): Anomaly {
  const P: Anomaly = { file: c.f, key: "procedure", caseFolder: c.caseFolder, message: "" };
  if (inProc) P.fix = { procedure: unquote(procedureLink(c.caseFolder, inProc.procFolder)) };
  else P.choices = listProcedures(c.app, c.s, c.caseFolder).map((p) => ({ value: unquote(procedureLink(c.caseFolder, p.folder)), label: procedureLabel(p) }));
  return P;
}

/** `procedure` : une procédure de la même affaire ; celle où se trouve la note le cas échéant ; obligatoire pour une audience. */
function procedureLinkChecks(c: LocCtx): Anomaly[] {
  const inProc = procOfPath(c.f.path, c.s);
  const P = procedureAnomaly(c, inProc);
  const v = c.fm.procedure;
  if (empty(v)) {
    if (PROC_REQUIRED.has(c.type)) return [{ ...P, message: "« procedure » obligatoire pour une audience." }];
    return inProc ? [{ ...P, message: "Note rangée dans une procédure mais « procedure » vide." }] : [];
  }
  const t = c.resolve(v);
  if (!t) return [{ ...P, message: `« procedure » ne mène à aucune note (${str(v)}).` }];
  if (c.typeOf(t) !== "procedure") return [{ ...P, message: `« procedure » pointe vers une note qui n'est pas une procédure (${t.basename}).` }];
  const tCase = caseOfPath(t.path, c.s);
  if (tCase !== c.caseFolder) return [{ ...P, message: `« procedure » pointe vers une procédure d'un autre dossier (${tCase}).` }];
  const expected = inProc ? `${procRoot(c.s, c.caseFolder, inProc.procFolder)}/_Procédure.md` : null;
  return expected && t.path !== expected ? [{ ...P, message: `« procedure » ≠ procédure où se trouve la note (${inProc?.procFolder}).` }] : [];
}

/**
 * Emplacement : `dossier` / `procedure` = affaire et procédure où se trouve la note ; règles propres aux pièces,
 * bordereaux, correspondances ; notes du cabinet. Une fonction par règle, dans l'ordre d'application.
 */
function locationChecks(app: App, s: LcmSettings, f: TFile, fm: Record<string, unknown>, type: string): Anomaly[] {
  const caseFolder = caseOfPath(f.path, s);
  if (!caseFolder) return officeChecks(s, f, fm, type);
  const c: LocCtx = {
    app,
    s,
    f,
    fm,
    type,
    caseFolder,
    casesRoot: normalizePath(s.casesFolder),
    resolve: (v) => {
      const lp = linkPathOf(v);
      return lp ? app.metadataCache.getFirstLinkpathDest(lp, f.path) : null;
    },
    typeOf: (t) => (t ? str(app.metadataCache.getFileCache(t)?.frontmatter?.type) : ""),
  };
  if (type === "dossier") return [...dossierNoteChecks(c), ...avocatBarreauChecks(c)];
  if (!WITH_DOSSIER.has(type)) return [];
  const out = dossierLinkChecks(c);
  if (type === "procedure") return [...out, ...procedureNoteChecks(c), ...avocatBarreauChecks(c)];
  if (type === "piece") out.push(...pieceChecks(c));
  out.push(...echeanceLinkChecks(c));
  if (NO_PROCEDURE.has(type)) return out;
  if (type === "acte") out.push(...actePlacementChecks(c));
  if (type === "bordereau") out.push(...bordereauChecks(c));
  out.push(...correspondanceActeChecks(c), ...procedureLinkChecks(c));
  return out;
}

// ---------------------------------------------------------------- 2. générique (schéma)

/** `taken` : clés déjà signalées par le contrôle d'emplacement (pas de doublon). */
function fieldChecks(app: App, s: LcmSettings, f: TFile, fm: Record<string, unknown>, type: NoteType, taken: Set<string>): Anomaly[] {
  const out: Anomaly[] = [];
  const schema = SCHEMA[type];

  // clés absentes : une seule correction par note (une clé à requiredWhen n'est exigée que si sa condition est remplie)
  const missing = requiredKeys(type).filter(([k, f]) => !(k in fm) && !taken.has(k) && meetsRequiredWhen(f, fm) && appliesTo(f, fm));
  if (missing.length)
    out.push({ file: f, key: "cles", message: `Propriétés absentes : ${missing.map(([k]) => k).join(", ")}.`, fix: Object.fromEntries(missing.map(([k, d]) => [k, emptyValue(d)])) });

  // clés sans objet (onlyWhen non remplie, ex. état civil d'un avocat) : retirées si vides, jamais une valeur saisie
  const moot = fieldsOf(type).filter(([k, d]) => k in fm && !taken.has(k) && !appliesTo(d, fm) && empty(fm[k]));
  if (moot.length)
    out.push({ file: f, key: "sans-objet", message: `Propriétés sans objet ici (vides) : ${moot.map(([k]) => k).join(", ")}.`, fix: Object.fromEntries(moot.map(([k]) => [k, undefined])) });

  // valeurs : obligatoire, liste fermée, date, nombre, format
  for (const i of fieldIssues(type, fm)) {
    if (taken.has(i.key) || !(i.key in fm)) continue; // clé absente : déjà signalée ci-dessus
    const d = schema[i.key];
    const a: Anomaly = { file: f, key: i.key, message: i.message };
    if (d.kind === "enum" && d.values && (i.problem === "enum" || i.problem === "required")) a.choices = d.values.map((v) => ({ value: v, label: v }));
    if (d.kind === "link" && d.from) a.suggest = { from: d.from, allowText: !!d.allowText }; // ex. client obligatoire vide
    if (i.problem === "date") {
      const iso = toIsoDate(fm[i.key]);
      if (iso) a.fix = { [i.key]: iso };
    }
    out.push(a);
  }

  // valeurs proposées par un réglage (mode_honoraires) ou un catalogue (matiere) : une valeur hors de la liste est signalée
  for (const [k, d] of fieldsOf(type)) {
    if (taken.has(k) || empty(fm[k])) continue;
    const list = proposedValues(app, s, d);
    const v = str(fm[k]);
    if (!list || !list.length || list.includes(v)) continue;
    const where = d.valuesCatalogue ? "le catalogue" : "la liste des réglages";
    out.push({ file: f, key: k, message: `« ${k} » : « ${v} » n'est pas dans ${where}${list.length <= 8 ? ` (${list.join(", ")})` : ""}.`, choices: list.map((x) => ({ value: x, label: x })) });
  }

  // liens : cassés, vers le mauvais dossier source, ou texte au lieu d'un lien
  for (const [k, d] of fieldsOf(type)) {
    if (d.kind !== "link" || d.owner === "P" || k === "dossier" || k === "procedure" || taken.has(k) || empty(fm[k])) continue;
    const folder = d.from ? sourceFolder(s, d.from === "adverses" ? "people" : d.from) : null;
    const suggest = d.from ? { from: d.from, allowText: !!d.allowText } : undefined;
    const lp = linkPathOf(fm[k]);
    if (!lp) {
      if (d.allowText) continue;
      const cand = app.metadataCache.getFirstLinkpathDest(str(fm[k]), f.path);
      const ok = cand && cand.extension === "md" && (!folder || inFolder(cand.path, folder));
      out.push({ file: f, key: k, suggest, message: `« ${k} » n'est pas un lien (« ${str(fm[k])} »).`, fix: ok ? { [k]: `[[${cand.basename}]]` } : undefined });
      continue;
    }
    const t = app.metadataCache.getFirstLinkpathDest(lp, f.path);
    if (!t) out.push({ file: f, key: k, suggest, message: `« ${k} » : lien cassé (${str(fm[k])}).` });
    else if (folder && !inFolder(t.path, folder)) out.push({ file: f, key: k, suggest, message: `« ${k} » doit pointer vers une note de « ${folder} » (${t.basename}).` });
  }
  return out;
}

// ---------------------------------------------------------------- corrections

const show = (v: unknown): string => (v === undefined ? "(retirée)" : v === null ? "(vide)" : JSON.stringify(v));

/** Applique les corrections sûres ; renvoie le nombre de notes modifiées. */
export async function applyFixes(plugin: AlexPlugin, list: Anomaly[]): Promise<number> {
  const byFile = new Map<TFile, Record<string, unknown>>();
  for (const a of list) if (a.fix) byFile.set(a.file, { ...(byFile.get(a.file) ?? {}), ...a.fix });
  let n = 0;
  for (const [file, fix] of byFile) {
    try {
      await plugin.app.fileManager.processFrontMatter(file, (f: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(fix)) {
          if (v === undefined) delete f[k];
          else f[k] = v;
        }
      });
      n++;
      await plugin.log("info", "correction propriétés", `${file.path} : ${Object.keys(fix).join(", ")}`);
    } catch (e) {
      await plugin.log("error", "correction propriétés", file.path, e);
    }
  }
  return n;
}

// ---------------------------------------------------------------- bandeau dans la note

const BANNER = "lcm-note-banner";

/** Met à jour le bandeau de correction de toutes les notes ouvertes. */
export function renderBanners(plugin: AlexPlugin): void {
  plugin.app.workspace.iterateAllLeaves((leaf) => {
    if (leaf.view instanceof MarkdownView) renderBanner(plugin, leaf.view);
  });
}

/** Bandeau affiché en haut de la note (entre l'en-tête et le contenu), uniquement à l'écran. */
function renderBanner(plugin: AlexPlugin, view: MarkdownView): void {
  const file = view.file;
  const list = file ? plugin.anomalies.filter((a) => a.file.path === file.path) : [];
  const sig = list.map((a) => `${a.key}|${a.message}|${JSON.stringify(a.fix ?? {})}|${(a.choices ?? []).length}|${a.suggest?.from ?? ""}`).join("§");
  const old = view.containerEl.querySelector<HTMLElement>(`:scope > .${BANNER}`);
  if (old && old.dataset.sig === sig && old.dataset.path === file?.path) return; // inchangé : pas de clignotement
  old?.remove();
  if (!file || !list.length) return;

  const box = createDiv({ cls: BANNER });
  box.dataset.sig = sig;
  box.dataset.path = file.path;
  view.containerEl.insertBefore(box, view.contentEl);
  box.createDiv({ cls: "lcm-note-banner-title", text: `⚠ Propriétés à corriger (${list.length})` });

  const apply = async (fix: Record<string, unknown>) => {
    await applyFixes(plugin, [{ file, key: "", message: "", fix }]);
    plugin.scheduleSync();
  };

  for (const a of list) {
    const row = box.createDiv({ cls: "lcm-note-banner-row" });
    const text = row.createDiv({ cls: "lcm-note-banner-text" });
    text.createDiv({ text: a.message });
    const actions = row.createDiv({ cls: "lcm-note-banner-actions" });
    if (a.suggest) {
      renderSuggest(plugin, a, actions, apply);
      if (a.fix) actions.createEl("button", { text: `Corriger : ${show(a.fix[a.key])}` }).onclick = () => void apply(a.fix as Record<string, unknown>);
    } else if (a.fix) {
      text.createDiv({ cls: "lcm-muted", text: `Proposition : ${Object.entries(a.fix).map(([k, v]) => `${k}: ${show(v)}`).join(" ; ")}` });
      actions.createEl("button", { text: "Corriger", cls: "mod-cta" }).onclick = () => void apply(a.fix as Record<string, unknown>);
      if (a.choices && a.choices.length > 1) {
        // une autre valeur possible (ex. fichier principal parmi plusieurs fichiers)
        const sel = actions.createEl("select", { cls: "dropdown" });
        for (const c of a.choices) sel.createEl("option", { value: c.value, text: c.label });
        actions.createEl("button", { text: "Appliquer" }).onclick = () => void apply({ [a.key]: sel.value });
      }
    } else if (a.choices?.length) {
      const sel = actions.createEl("select", { cls: "dropdown" });
      for (const c of a.choices) sel.createEl("option", { value: c.value, text: c.label });
      actions.createEl("button", { text: "Appliquer", cls: "mod-cta" }).onclick = () => void apply({ [a.key]: sel.value });
    } else if (a.key === "procedure" && a.caseFolder) {
      text.createDiv({ cls: "lcm-muted", text: "Ce dossier n'a aucune procédure." });
      actions.createEl("button", { text: "Créer la procédure…" }).onclick = () => new NewProcedureModal(plugin, a.caseFolder as string).open();
    } else if (a.fixIn) {
      const target = a.fixIn;
      const hint = text.createDiv({ cls: "lcm-muted", text: "À corriger à la main dans " });
      const link = hint.createEl("a", { cls: "internal-link", text: target.basename, href: target.path });
      link.onclick = (e) => {
        e.preventDefault();
        void plugin.app.workspace.getLeaf(e.ctrlKey || e.metaKey).openFile(target);
      };
      hint.appendText(".");
      actions.createEl("button", { text: "Ouvrir la fiche" }).onclick = () => void plugin.app.workspace.getLeaf(false).openFile(target);
    } else {
      text.createDiv({ cls: "lcm-muted", text: "À corriger à la main." });
    }
  }
  const fixable = list.filter((a) => a.fix);
  if (fixable.length > 1)
    box.createDiv({ cls: "lcm-note-banner-actions" }).createEl("button", { text: `Tout corriger (${fixable.length})`, cls: "mod-cta" }).onclick = () =>
      void apply(Object.assign({}, ...fixable.map((a) => a.fix)));
}

/** Rôle donné à une fiche créée depuis le bandeau, selon le dossier source. */
const ROLE_OF: Partial<Record<NonNullable<FieldDef["from"]>, string>> = { clients: "client", avocats: "avocat" };

/**
 * Champ à autocomplétion sur les fiches du dossier source + « Appliquer ».
 * Nom inconnu : fiche créée (client, avocat) comme dans « Nouveau dossier », texte simple si le schéma l'accepte
 * (partie adverse), sinon refus (juridiction : la note doit exister).
 */
function renderSuggest(plugin: AlexPlugin, a: Anomaly, el: HTMLElement, apply: (fix: Record<string, unknown>) => Promise<void>): void {
  const { from, allowText } = a.suggest as NonNullable<Anomaly["suggest"]>;
  const s = plugin.settings;
  const folder = sourceFolder(s, from === "adverses" ? "people" : from);
  const names = () => notesIn(plugin.app, folder);
  const input = el.createEl("input", { type: "text", cls: "lcm-note-banner-input", attr: { placeholder: `Rechercher dans ${folder.split("/").pop()}…` } });
  new ListSuggest(plugin.app, input, names, () => undefined);
  el.createEl("button", { text: "Appliquer", cls: "mod-cta" }).onclick = async () => {
    const name = input.value.trim();
    if (!name) return void new Notice("Saisis ou choisis un nom.");
    const exists = names().includes(name);
    const role = ROLE_OF[from];
    if (!exists && !allowText && !role) return void new Notice(`« ${name} » n'existe pas dans ${folder} : crée d'abord la note.`);
    if (!exists && role) {
      await ensurePerson(plugin, { name, from: from as "clients" | "avocats", role });
      new Notice(`Fiche créée dans ${folder} : ${name}. Complète ses propriétés.`);
    }
    await apply({ [a.key]: exists || role ? `[[${name}]]` : name });
  };
}

/** Retire tous les bandeaux (déchargement du plugin). */
export function removeBanners(plugin: AlexPlugin): void {
  plugin.app.workspace.iterateAllLeaves((leaf) => {
    if (leaf.view instanceof MarkdownView) leaf.view.containerEl.querySelector(`:scope > .${BANNER}`)?.remove();
  });
}

// ---------------------------------------------------------------- correction en masse

/** Liste les anomalies du coffre (ou d'un dossier si `caseFolder` est fourni) ; corrige d'un clic celles qui ont une
 * correction sûre. Le clic droit « Corriger les propriétés… » passe le dossier courant pour ne traiter que lui. */
export class FixLinksModal extends Modal {
  constructor(private plugin: AlexPlugin, private caseFolder: string | null = null) {
    super(plugin.app);
  }

  onOpen(): void {
    this.render();
  }

  private render(): void {
    const el = this.contentEl;
    el.empty();
    const s = this.plugin.settings;
    this.titleEl.setText(this.caseFolder ? `Propriétés des notes — ${this.caseFolder}` : "Propriétés des notes");
    const all = checkLinks(this.app, s);
    const list = this.caseFolder ? all.filter((a) => caseOfPath(a.file.path, s) === this.caseFolder) : all;
    const fixable = list.filter((a) => a.fix);
    const manual = list.filter((a) => !a.fix);
    if (!list.length) {
      el.createEl("p", { text: this.caseFolder ? "✔ Aucune anomalie dans ce dossier : toutes les notes respectent le schéma." : "✔ Aucune anomalie : toutes les notes respectent le schéma." });
      new Setting(el).addButton((b) => b.setButtonText("Fermer").onClick(() => this.close()));
      return;
    }
    const group = (title: string, items: Anomaly[], hint: string) => {
      if (!items.length) return;
      el.createEl("h5", { text: `${title} (${items.length})` });
      el.createDiv({ cls: "lcm-muted", text: hint });
      const ul = el.createEl("ul", { cls: "lcm-summary" });
      for (const a of items) {
        const li = ul.createEl("li");
        const link = li.createEl("a", { text: a.file.path });
        link.onclick = () => {
          this.close();
          void this.app.workspace.getLeaf(false).openFile(a.file);
        };
        li.createDiv({ cls: "lcm-muted", text: a.fix ? `${a.message} → ${Object.entries(a.fix).map(([k, v]) => `${k}: ${show(v)}`).join(" ; ")}` : a.message });
      }
    };
    group("Corrigeables automatiquement", fixable, "Valeur déduite de l'emplacement ou du schéma. Les actes sont concernés aussi : vérifie la liste avant de corriger.");
    group("À traiter dans la note", manual, "Ouvre la note : le bandeau propose les valeurs possibles quand il y en a.");
    const nav = new Setting(el);
    nav.addButton((b) => b.setButtonText("Fermer").onClick(() => this.close()));
    if (fixable.length)
      nav.addButton((b) =>
        b
          .setButtonText(`Corriger ${new Set(fixable.map((a) => a.file.path)).size} note(s)`)
          .setCta()
          .onClick(async () => {
            const n = await applyFixes(this.plugin, fixable);
            new Notice(`✔ ${n} note(s) corrigée(s).`);
            this.plugin.scheduleSync();
            window.setTimeout(() => this.render(), 600); // laisse le cache se mettre à jour
          })
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

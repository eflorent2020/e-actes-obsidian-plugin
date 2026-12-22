import { App, TFile, TFolder, normalizePath } from "obsidian";
import { LcmSettings, parseNumberList } from "./settings";
import { addDays, diffDays, normalizeDate, parseUnit, todayISO, Unit } from "./dates";
import { appLocale, compareText } from "./locale";
import { STATUT_AUDIENCE, STATUT_ECHEANCE } from "./vocabulaire";

export type Kind = "echeance" | "audience";

export interface AgendaItem {
  file: TFile;
  kind: Kind;
  date: string | null;
  titre: string;
  statut: string;
  criticite: string;
  /** Objet de l'événement (agenda, ICS, Outlook) : libellé de l'action (échéance) ou `objet` (audience). */
  nature: string;
  rappels: number[];
  /** Case folder name (e.g. "2026-014 Dupont c. Dupont"), or null for office items. */
  caseFolder: string | null;
  caseLabel: string;
  /** Lien brut vers la procédure (propriété `procedure`), "" si aucune. */
  procedure: string;
  heure: string;
  juridiction: string;
  salle: string;
  aVerifier: boolean;
  debutAlerte: string | null;
  prochainRappel: string | null;
}

export interface CaseInfo {
  folder: string; // folder name
  path: string; // full folder path
  caseNote: TFile | null;
}

export interface DelaiType {
  code: string;
  libelle: string;
  duree: number;
  unite: Unit;
  depart: string;
  criticite: string;
  fondement: string;
}

/** Action du catalogue (une note `type: action` dans `60 Documentation/Actions/`, reprise de REDACTES ACTION). */
export interface ActionType {
  /** Valeur stockée dans la propriété `action`. */
  code: string;
  libelle: string;
  /** Action d'agenda (PLANNING de REDACTES). */
  agenda: boolean;
  /** Chemin de la note du catalogue (pour construire le lien `action`) ; absent pour un code libre. */
  path?: string;
}

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

/** "[[Path/Note|Alias]]" -> "Alias" (or "Note"). */
export function linkText(v: unknown): string {
  const s = str(v);
  const m = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(s);
  if (!m) return s;
  return m[2] ?? m[1].split("/").pop() ?? m[1];
}

export function isActive(item: AgendaItem): boolean {
  if (item.kind === "echeance") return item.statut === "" || item.statut === STATUT_ECHEANCE.A_FAIRE;
  return item.statut === "" || item.statut === STATUT_AUDIENCE.A_VENIR;
}

export function defaultRappels(s: LcmSettings, kind: Kind, criticite: string): number[] {
  if (kind === "audience") return s.rappelsAudience;
  if (criticite === "fatale") return s.rappelsFatale;
  if (criticite === "interne") return s.rappelsInterne;
  return s.rappelsImportante;
}

function parseRappels(v: unknown): number[] | null {
  if (Array.isArray(v)) {
    const out = v.map((x) => parseInt(String(x), 10)).filter((x) => isFinite(x) && x >= 0);
    return out.sort((a, b) => b - a);
  }
  if (typeof v === "number") return [v];
  if (typeof v === "string" && v.trim()) return parseNumberList(v);
  return null;
}

export function inFolder(path: string, folder: string): boolean {
  const f = normalizePath(folder);
  return f !== "" && (path === f || path.startsWith(f + "/"));
}

/** Case folder name for a path inside the cases folder, or null. */
export function caseOfPath(path: string, s: LcmSettings): string | null {
  const root = normalizePath(s.casesFolder);
  if (!inFolder(path, root)) return null;
  const rest = path.slice(root.length + 1);
  const i = rest.indexOf("/");
  return i > 0 ? rest.slice(0, i) : null;
}

export function listCases(app: App, s: LcmSettings): CaseInfo[] {
  const root = app.vault.getAbstractFileByPath(normalizePath(s.casesFolder));
  if (!(root instanceof TFolder)) return [];
  return root.children
    .filter((c): c is TFolder => c instanceof TFolder)
    .map((f) => {
      const note = app.vault.getAbstractFileByPath(`${f.path}/_Dossier.md`);
      return { folder: f.name, path: f.path, caseNote: note instanceof TFile ? note : null };
    })
    .sort((a, b) => compareText(b.folder, a.folder));
}

function titleFromName(basename: string): string {
  return basename
    .replace(/^\d{4}-\d{2}-\d{2}\s+/, "")
    .replace(/^(Échéance|Audience)\s+-\s+/, "");
}

export function collectItems(app: App, s: LcmSettings): AgendaItem[] {
  const items: AgendaItem[] = [];
  const today = todayISOCached();
  for (const file of app.vault.getMarkdownFiles()) {
    const caseFolder = caseOfPath(file.path, s);
    const isOffice = inFolder(file.path, s.officeFolder);
    if (!caseFolder && !isOffice) continue;
    const fm = app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm) continue;
    const type = str(fm.type);
    if (type !== "echeance" && type !== "audience") continue;
    const kind = type as Kind;
    const criticite = str(fm.criticite) || (kind === "echeance" ? "importante" : "");
    const date = normalizeDate(fm.date);
    const rappels = parseRappels(fm.rappels) ?? defaultRappels(s, kind, criticite);
    let debutAlerte: string | null = null;
    let prochainRappel: string | null = null;
    if (date) {
      const max = rappels.length ? Math.max(...rappels) : 0;
      debutAlerte = addDays(date, -max);
      const upcoming = rappels
        .map((r) => addDays(date, -r))
        .filter((d) => diffDays(d, today) >= 0)
        .sort();
      prochainRappel = upcoming[0] ?? date;
    }
    items.push({
      file,
      kind,
      date,
      titre: titleFromName(file.basename),
      statut: str(fm.statut),
      criticite,
      nature: linkText(fm.action) || str(fm.objet),
      rappels,
      caseFolder,
      caseLabel: caseFolder ?? "Cabinet",
      procedure: str(fm.procedure),
      heure: str(fm.heure),
      juridiction: linkText(fm.juridiction),
      salle: str(fm.salle),
      aVerifier: fm.date_a_verifier === true || str(fm.date_a_verifier) === "true",
      debutAlerte,
      prochainRappel,
    });
  }
  return items.sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
}

/**
 * Dates d'agenda recopiées dans _Dossier.md (propriétés calculées) pour un dossier :
 *  - prochaine_audience : audience « à venir » la plus proche, à partir d'aujourd'hui ;
 *  - prochaine_echeance : échéance « à faire » la plus proche, à partir d'aujourd'hui (les retards n'y sont plus) ;
 *  - echeance_en_retard : échéance « à faire » dépassée la plus ancienne.
 * Sans agenda daté, toutes valent null (plus de date périmée). (fonction pure, testée)
 */
export function caseAgendaDates(
  items: AgendaItem[],
  caseFolder: string,
  today: string
): { prochaine_audience: string | null; prochaine_echeance: string | null; echeance_en_retard: string | null } {
  const mine = items.filter((i) => i.caseFolder === caseFolder && i.date && isActive(i));
  const first = (list: AgendaItem[]) => list.map((i) => i.date as string).sort()[0] ?? null;
  return {
    prochaine_audience: first(mine.filter((i) => i.kind === "audience" && diffDays(i.date as string, today) >= 0)),
    prochaine_echeance: first(mine.filter((i) => i.kind === "echeance" && diffDays(i.date as string, today) >= 0)),
    echeance_en_retard: first(mine.filter((i) => i.kind === "echeance" && diffDays(i.date as string, today) < 0)),
  };
}

// today() is evaluated at most once a minute
let cachedToday = "";
let cachedAt = 0;
function todayISOCached(): string {
  const now = Date.now();
  if (now - cachedAt > 60000) {
    cachedToday = todayISO();
    cachedAt = now;
  }
  return cachedToday;
}

/** Parses the markdown table of the deadline catalogue. */
export function parseDelais(md: string): DelaiType[] {
  const out: DelaiType[] = [];
  for (const line of md.split(/\r?\n/)) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (cells.length < 7) continue;
    const [code, libelle, dureeS, uniteS, depart, criticite, fondement] = cells;
    const duree = parseInt(dureeS, 10);
    const unite = parseUnit(uniteS);
    if (!code || !isFinite(duree) || !unite || /^-+$/.test(code)) continue;
    out.push({ code, libelle, duree, unite, depart, criticite: criticite || "fatale", fondement });
  }
  return out;
}

/**
 * Action lue dans le frontmatter d'une note du catalogue (`type: action`). Code absent : nom de la note.
 * (fonction pure)
 */
export function actionFromFrontmatter(fm: Record<string, unknown> | undefined, basename: string): ActionType | null {
  if (!fm || fm.type !== "action") return null;
  const code = str(fm.code) || basename.trim();
  if (!code) return null;
  return { code, libelle: str(fm.libelle), agenda: fm.agenda === true || /^(true|oui|1)$/i.test(str(fm.agenda)) };
}

/** Délai lu dans le frontmatter d'une note du catalogue (`type: delai`) ; null si incomplet. (fonction pure) */
export function delaiFromFrontmatter(fm: Record<string, unknown> | undefined, basename: string): DelaiType | null {
  if (!fm || fm.type !== "delai") return null;
  const code = str(fm.code) || basename.trim();
  const duree = typeof fm.duree === "number" ? fm.duree : parseInt(str(fm.duree), 10);
  const unite = parseUnit(str(fm.unite));
  if (!code || !isFinite(duree) || !unite) return null;
  return { code, libelle: str(fm.libelle) || code, duree, unite, depart: str(fm.depart), criticite: str(fm.criticite) || "fatale", fondement: str(fm.fondement) };
}

/** Catalogue trié par code, codes en double ignorés (le premier gagne). (fonction pure) */
export function uniqueActions(list: (ActionType | null)[]): ActionType[] {
  const seen = new Set<string>();
  const out: ActionType[] = [];
  for (const a of list) {
    if (!a || seen.has(a.code.toUpperCase())) continue;
    seen.add(a.code.toUpperCase());
    out.push(a);
  }
  return out.sort((a, b) => a.code.localeCompare(b.code, appLocale()));
}

export function sanitizeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").trim();
}

export async function ensureFolder(app: App, path: string): Promise<void> {
  const p = normalizePath(path);
  if (!p || app.vault.getAbstractFileByPath(p)) return;
  const parent = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
  if (parent) await ensureFolder(app, parent);
  await app.vault.createFolder(p);
}

export async function createUniqueFile(app: App, folder: string, base: string, content: string): Promise<TFile> {
  await ensureFolder(app, folder);
  let path = normalizePath(`${folder}/${base}.md`);
  for (let i = 2; app.vault.getAbstractFileByPath(path); i++) {
    path = normalizePath(`${folder}/${base} (${i}).md`);
  }
  return app.vault.create(path, content);
}

/** Folder where agenda notes of a case (or the office) live. */
export function agendaFolderFor(s: LcmSettings, caseFolder: string | null): string {
  return caseFolder
    ? normalizePath(`${s.casesFolder}/${caseFolder}/${s.agendaSubfolder}`)
    : normalizePath(s.officeFolder);
}

export function caseLink(caseFolder: string | null): string {
  if (!caseFolder) return "";
  const num = caseFolder.split(" ")[0];
  return `"[[${caseFolder}/_Dossier|${num}]]"`;
}

/** Lien vers le dossier affiché avec le numéro ET le nom (« 2026-014 Dupont c. Dupont ») : propriété `dossier` d'une correspondance. (fonction pure, testée) */
export function caseLinkFull(caseFolder: string | null): string {
  return caseFolder ? `"[[${caseFolder}/_Dossier|${caseFolder}]]"` : "";
}

export const q = (s: string): string => JSON.stringify(s);

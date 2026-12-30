import { ButtonComponent, Modal, Notice, Setting, TFile, arrayBufferToBase64, normalizePath } from "obsidian";
import { AuthError } from "./auth/session";
import type AlexPlugin from "./main";
import { pieceMainFile } from "./mail";
import { isMailFile, mailToMarkdown, readMailFile } from "./mail-text";
import { pieceFileChoices } from "./pieces";
import { OCR_DEFAULT_LANGUAGE, OCR_LANGUAGES, ocrLanguageOf } from "./ocr-languages";
import { PIECES_DIR, PIECE_NOTE, toDatetime } from "./schema";

/**
 * Reconnaissance optique de caractères d'une pièce (clic droit → « Reconnaissance optique de caractères … ») :
 * un fichier de la pièce (par défaut son `fichier_principal`) est envoyé à l'API ocr.alex-app.fr
 * (POST /v1/convert, jeton DPoP du compte alex-app.fr : src/auth/, PLAN-auth.md T6) ; le Markdown renvoyé REMPLACE le corps
 * de `_Piece.md` (les propriétés sont conservées). Envoi sur action explicite de l'utilisateur seulement (secret
 * professionnel : le document quitte le poste).
 * Courriel (.eml, .reml, .msg, RFC 822 sans extension) : converti SUR LE POSTE (src/mail-text.ts), sans compte ni
 * envoi ; en-têtes, message et liste des pièces jointes écrits dans la note.
 */

/** Limites annoncées par GET /v1/capabilities (taille d'envoi ; le nombre de pages est contrôlé par le serveur). */
export const OCR_MAX_MB = 25;
const OCR_EXTENSIONS = ["pdf", "doc", "docx", "png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"];

export { OCR_DEFAULT_LANGUAGE, OCR_LANGUAGES, ocrLanguageOf };

/** Fichier accepté par l'API (PDF, Word .doc / .docx, images JPEG/PNG/BMP/TIFF/WebP). (fonction pure, testée) */
export function ocrSupported(name: string): boolean {
  const n = name.toLowerCase();
  return !/\.ocr\.json$/.test(n) && OCR_EXTENSIONS.includes(n.slice(n.lastIndexOf(".") + 1));
}

/** Longueur du bloc de propriétés en tête de note (« ---\n…\n---\n »), 0 s'il n'y en a pas. */
function frontmatterEnd(content: string): number {
  const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(content);
  return m ? m[0].length : 0;
}

/** La note a-t-elle du texte sous ses propriétés ? (fonction pure, testée) */
export function hasBody(content: string): boolean {
  return content.slice(frontmatterEnd(content)).trim() !== "";
}

/** Contenu de la note : propriétés inchangées, corps remplacé par `markdown`. (fonction pure, testée) */
export function replaceBody(content: string, markdown: string): string {
  const fm = content.slice(0, frontmatterEnd(content));
  const body = markdown.trim();
  return `${fm}${fm && !fm.endsWith("\n") ? "\n" : ""}${body ? `\n${body}\n` : ""}`;
}

/** Taille maximale (octets décodés) d'une image gardée dans la note ; au-delà, elle est retirée. */
export const OCR_MAX_INLINE_IMAGE = 64 * 1024;

/**
 * Images incorporées (`![…](data:image/…;base64,…)`) de plus de `max` octets (décodés) retirées du Markdown : un scan
 * pleine page en base64 alourdit la note de plusieurs Mo sans rien apporter au texte (le fichier source reste dans la
 * pièce). Les petites images (logos, signatures, tampons) sont gardées. (fonction pure, testée)
 */
export function stripLargeImages(markdown: string, max = OCR_MAX_INLINE_IMAGE): { markdown: string; removed: number } {
  let removed = 0;
  const out = markdown.replace(/!\[[^\]\n]*\]\(\s*data:image\/[\w.+-]+;base64,([A-Za-z0-9+/=\s]*)\)/g, (all, b64: string) => {
    const chars = b64.replace(/\s+/g, "").replace(/=+$/, "").length;
    if (Math.floor((chars * 3) / 4) <= max) return all;
    removed++;
    return "";
  });
  return { markdown: removed ? out.replace(/\n{3,}/g, "\n\n") : out, removed };
}

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_TOKEN: "accès refusé par le service : vérifier la date et l'heure de l'ordinateur, ou se reconnecter (réglages, section « Compte alex-app.fr »)",
  INSUFFICIENT_SCOPE: "le compte alex-app.fr n'a pas accès à l'OCR (abonnement)",
  USAGE_LIMIT_EXCEEDED: "quota mensuel de crédits épuisé",
  RATE_LIMIT_EXCEEDED: "trop de demandes : réessayer dans un instant",
  UNSUPPORTED_FORMAT: "format de fichier non pris en charge (PDF, Word ou image)",
  FILE_TOO_LARGE: `fichier trop volumineux (${OCR_MAX_MB} Mo au plus)`,
  DOCUMENT_TOO_MANY_PAGES: "document trop long pour l'OCR (nombre de pages limité)",
  PDF_ENCRYPTED: "PDF protégé par un mot de passe",
  INVALID_FILE: "fichier illisible ou endommagé",
  SERVER_BUSY: "service occupé : réessayer plus tard",
  OCR_TIMEOUT: "délai de traitement dépassé (document trop long ?)",
};

/** Message d'erreur en français d'une réponse non 200 de l'API. (fonction pure, testée) */
export function ocrErrorMessage(status: number, body: unknown): string {
  const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
  if (err?.code && ERROR_MESSAGES[err.code]) return ERROR_MESSAGES[err.code];
  return `erreur ${status}${err?.message ? ` : ${err.message}` : ""}`;
}

/** Tentatives automatiques après « service occupé » (503 SERVER_BUSY) ou « trop de demandes » (429 RATE_LIMIT_EXCEEDED). */
export const OCR_MAX_RETRIES = 4;

/** Délai sans Retry-After du service, par tentative (secondes). */
const RETRY_FALLBACK_S = [3, 8, 15, 30];

/**
 * Nouvelle tentative après un refus du service : délai en ms, ou null pour ne pas (ou plus) réessayer. Seuls
 * SERVER_BUSY (503) et RATE_LIMIT_EXCEEDED (429) sont retentés, jusqu'à OCR_MAX_RETRIES fois. Le délai indiqué par
 * le service (Retry-After, secondes) est suivi, plafonné à 120 s (au-delà : abandon, « réessayer plus tard ») ;
 * sans lui (ou illisible), RETRY_FALLBACK_S. (fonction pure, testée)
 */
export function ocrRetryDelay(status: number, body: unknown, retryAfter: string | null, attempt: number): number | null {
  const code = (body as { error?: { code?: string } } | null)?.error?.code;
  if (code !== "SERVER_BUSY" && code !== "RATE_LIMIT_EXCEEDED") return null;
  if (attempt >= OCR_MAX_RETRIES) return null;
  const s = retryAfter !== null && /^\d+(\.\d+)?$/.test(retryAfter.trim()) ? Number(retryAfter.trim()) : NaN;
  if (Number.isFinite(s)) return s > 120 ? null : Math.max(1, Math.ceil(s)) * 1000;
  return RETRY_FALLBACK_S[attempt] * 1000;
}

interface ConvertResult {
  markdown: string;
  document?: { page_count?: number };
  warnings?: { message: string; page_number?: number | null }[];
  usage?: { ocr_pages?: number; native_pages?: number; credits?: number };
}

/**
 * Convertit un fichier en Markdown par l'API ; lève une Error au message lisible en cas d'échec.
 * `language` : langue du document (par défaut, celle des réglages).
 */
export async function convertToMarkdown(plugin: AlexPlugin, file: TFile, language = plugin.settings.ocrLanguage): Promise<ConvertResult> {
  if (file.stat.size > OCR_MAX_MB * 1024 * 1024) throw new Error(ERROR_MESSAGES.FILE_TOO_LARGE);
  const data = await plugin.app.vault.readBinary(file);
  // images: "embed" : les images du document arrivent dans le Markdown (data:image/…;base64), affichées par
  // Obsidian sans fichier à part (avec « reference », le Markdown porterait des liens asset:… vides).
  const body = JSON.stringify({ file: { content: arrayBufferToBase64(data), filename: file.name }, options: { language: ocrLanguageOf(language), images: "embed" } });
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await plugin.account.fetch("ocr", "/v1/convert", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    } catch (e) {
      if (e instanceof AuthError) throw e;
      throw new Error(`service injoignable (${e instanceof Error ? e.message : String(e)})`);
    }
    let json: unknown = null;
    try {
      json = JSON.parse(res.text);
    } catch {
      /* réponse non JSON */
    }
    if (res.status === 200) {
      const out = json as ConvertResult | null;
      if (typeof out?.markdown !== "string") throw new Error("réponse inattendue du service");
      return out;
    }
    // service occupé / trop de demandes : nouvelle tentative après le délai indiqué (journal, pas de notice)
    const delay = ocrRetryDelay(res.status, json, res.header("retry-after"), attempt);
    if (delay === null) throw new Error(ocrErrorMessage(res.status, json));
    await plugin.log("info", "ocr", `${file.name} : ${ocrErrorMessage(res.status, json)} ; nouvelle tentative ${attempt + 1}/${OCR_MAX_RETRIES} dans ${Math.round(delay / 1000)} s`);
    await new Promise((r) => window.setTimeout(r, delay));
  }
}

/** Propriété de la pièce : date et heure de la dernière numérisation (texte reconnu écrit dans la note). */
export const DIGITIZED_KEY = "numerise_a";

/** Pose `numerise_a` (date et heure locales) sur la note de la pièce. */
async function markDigitized(plugin: AlexPlugin, note: TFile): Promise<void> {
  await plugin.app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
    fm[DIGITIZED_KEY] = toDatetime(new Date());
  });
}

/** La pièce a-t-elle déjà été numérisée (`numerise_a` renseignée) ? (fonction pure, testée) */
export function isDigitized(fm: Record<string, unknown> | null | undefined): boolean {
  const v = fm?.[DIGITIZED_KEY];
  return v !== undefined && v !== null && String(v).trim() !== "";
}

/**
 * OCR d'une pièce : `file` converti, corps de la note remplacé. Automatique (`auto`) : n'écrit que si la note n'a
 * toujours pas de texte (rien n'est écrasé sans le demander). Lève une Error en cas d'échec ; false si non écrit.
 */
export async function ocrPiece(plugin: AlexPlugin, note: TFile, file: TFile, auto = false, language = plugin.settings.ocrLanguage, quiet = false): Promise<boolean> {
  if (await isMailFile(plugin.app, file)) return mailPiece(plugin, note, file, auto, quiet);
  const lang = ocrLanguageOf(language);
  const r = await convertToMarkdown(plugin, file, lang);
  const { markdown, removed } = stripLargeImages(r.markdown);
  let written = false;
  await plugin.app.vault.process(note, (c) => {
    if (auto && hasBody(c)) return c;
    written = true;
    return replaceBody(c, markdown);
  });
  if (written) await markDigitized(plugin, note);
  const pages = r.document?.page_count ?? 0;
  const credits = r.usage?.credits ?? 0;
  const dropped = removed ? `, ${removed} image(s) de plus de ${OCR_MAX_INLINE_IMAGE / 1024} Ko retirée(s)` : "";
  await plugin.log("info", "ocr", `${auto ? "auto " : ""}${file.path} (${lang}) : ${pages} page(s), ${r.usage?.ocr_pages ?? 0} en OCR, ${credits} crédit(s)${dropped}${written ? "" : ", NON écrit (la note a déjà du texte)"}`);
  const warn = r.warnings?.length ? ` ${r.warnings.length} avertissement(s) : ${r.warnings.map((w) => w.message).join(" ; ")}` : "";
  const where = note.parent?.name ?? note.path;
  if (quiet) return written;
  if (written) new Notice(`OCR : texte reconnu écrit dans « ${where} » (${pages} page(s), ${credits} crédit(s)).${warn}`, warn ? 10000 : 5000);
  else new Notice(`OCR de « ${where} » non écrit : la note contient déjà du texte. Clic droit → « Reconnaissance optique de caractères … » pour le remplacer.`, 10000);
  return written;
}

/** Courriel de la pièce converti localement en Markdown, écrit comme le résultat d'un OCR (même règle `auto`). */
async function mailPiece(plugin: AlexPlugin, note: TFile, file: TFile, auto: boolean, quiet = false): Promise<boolean> {
  const m = await readMailFile(plugin.app, file);
  if (!m) throw new Error("courriel illisible");
  const md = mailToMarkdown(m, file.name);
  let written = false;
  await plugin.app.vault.process(note, (c) => {
    if (auto && hasBody(c)) return c;
    written = true;
    return replaceBody(c, md);
  });
  if (written) await markDigitized(plugin, note);
  await plugin.log("info", "ocr", `${auto ? "auto " : ""}${file.path} : courriel converti localement${written ? "" : ", NON écrit (la note a déjà du texte)"}`);
  const where = note.parent?.name ?? note.path;
  if (quiet) return written;
  if (written) new Notice(`Courriel « ${file.name} » converti sur ce poste et écrit dans « ${where} ».`, 5000);
  else new Notice(`Courriel de « ${where} » non écrit : la note contient déjà du texte. Clic droit → « Reconnaissance optique de caractères … » pour le remplacer.`, 10000);
  return written;
}

/**
 * Fichier à reconnaître automatiquement : le fichier principal s'il est accepté, sinon le premier accepté.
 * `ok` : par défaut, les formats du service d'OCR. (fonction pure, testée)
 */
export function autoOcrFile<T extends { path: string; name: string }>(files: T[], mainPath: string | null, ok: (f: T) => boolean = (f) => ocrSupported(f.name)): T | null {
  const keep = files.filter(ok);
  return keep.find((f) => f.path === mainPath) ?? keep[0] ?? null;
}

/**
 * Fichiers de la pièce traitables : courriels (conversion locale) et, si l'appareil est connecté au compte
 * alex-app.fr, formats du service d'OCR. `local` : chemins des courriels.
 */
export async function pieceOcrFiles(plugin: AlexPlugin, note: TFile): Promise<{ files: TFile[]; local: Set<string> }> {
  const withApi = await plugin.account.isSignedIn();
  const files: TFile[] = [];
  const local = new Set<string>();
  for (const f of pieceFileChoices(plugin.app, note)) {
    if (await isMailFile(plugin.app, f)) {
      files.push(f);
      local.add(f.path);
    } else if (withApi && ocrSupported(f.name)) files.push(f);
  }
  return { files, local };
}

/**
 * OCR automatique de chaque nouvelle pièce (`_Piece.md` créée dans « 10 Dossiers », par le plugin, à la main ou par
 * l'assistant) : courriel converti localement, toujours ; autres fichiers envoyés au service si l'appareil est connecté
 * au compte alex-app.fr et que l'OCR automatique est activé (réglage `ocrAuto`). Écouteur posé après le chargement du coffre (sinon chaque note
 * existante serait vue comme créée) ; une pièce à la fois (classement de plusieurs pièces jointes).
 */
export function registerAutoOcr(plugin: AlexPlugin): void {
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (path: string) => (queue = queue.then(() => autoOcr(plugin, path)).catch(() => undefined));
  plugin.app.workspace.onLayoutReady(() =>
    plugin.registerEvent(
      plugin.app.vault.on("create", (f) => {
        const s = plugin.settings;
        // fichier reçu de la sauvegarde (un autre poste) : pas une nouvelle pièce de ce poste (src/backup/)
        if (!(f instanceof TFile) || f.name !== PIECE_NOTE || plugin.ui.paused || plugin.backup.received(f.path)) return;
        // pièces des dossiers, et pièces à classer de « 00 A classer » (fichiers du Bureau, src/desktop-inbox.ts)
        if (!f.path.startsWith(normalizePath(s.casesFolder) + "/") && !f.path.startsWith(normalizePath(s.inboxFolder) + "/")) return;
        enqueue(f.path);
      })
    )
  );
}

/** Propriétés de la note lues par Obsidian (elles le sont peu après la création) ; null après ~5 s. */
async function frontmatterOf(plugin: AlexPlugin, note: TFile): Promise<Record<string, unknown> | null> {
  for (let i = 0; i < 25; i++) {
    const fm = plugin.app.metadataCache.getFileCache(note)?.frontmatter;
    if (fm) return fm;
    await new Promise((r) => window.setTimeout(r, 200));
  }
  return null;
}

async function autoOcr(plugin: AlexPlugin, path: string): Promise<void> {
  const note = plugin.app.vault.getAbstractFileByPath(path);
  if (!(note instanceof TFile)) return;
  const fm = await frontmatterOf(plugin, note);
  if (fm?.type !== "piece" || isDigitized(fm)) return;
  const { files, local } = await pieceOcrFiles(plugin, note);
  const auto = plugin.settings.ocrAuto ? files : files.filter((f) => local.has(f.path));
  const file = autoOcrFile(auto, pieceMainFile(plugin.app, note.path)?.path ?? null, () => true);
  if (!file) return; // pièce sans courriel ni (connecté, OCR automatique) fichier PDF / Word / image : rien à reconnaître
  const wait = new Notice(`${local.has(file.path) ? "Conversion du courriel" : "OCR"} de la nouvelle pièce « ${note.parent?.name ?? ""} » en cours…`, 0);
  try {
    await ocrPiece(plugin, note, file, true);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await plugin.log("error", "ocr", `auto ${file.path} : ${msg}`, e);
    new Notice(`OCR automatique de « ${note.parent?.name ?? ""} » impossible : ${msg}`, 10000);
  } finally {
    wait.hide();
  }
}

/** Fenêtre « Reconnaissance optique de caractères » : choix du fichier, avertissements, lancement. */
export class OcrModal extends Modal {
  private choice = "";
  private language = OCR_DEFAULT_LANGUAGE;
  private running = false;

  constructor(private plugin: AlexPlugin, private note: TFile) {
    super(plugin.app);
  }

  async onOpen(): Promise<void> {
    this.titleEl.setText(`Reconnaissance optique de caractères — ${this.note.parent?.name ?? ""}`);
    const el = this.contentEl;
    const { files, local } = await pieceOcrFiles(this.plugin, this.note);
    const withApi = await this.plugin.account.isSignedIn();
    if (!files.length) {
      el.createDiv({
        cls: "lcm-muted",
        text: withApi
          ? "Aucun fichier PDF, Word (.doc, .docx), image ou courriel (.eml, .reml, .msg) dans cette pièce."
          : "Aucun courriel (.eml, .reml, .msg) dans cette pièce. Pour un PDF, un document Word ou une image, se connecter au compte alex-app.fr (réglages, section « Compte alex-app.fr »).",
      });
      return;
    }
    const main = pieceMainFile(this.app, this.note.path);
    this.choice = (files.find((f) => f.path === main?.path) ?? files[0]).path;
    new Setting(el)
      .setName("Fichier")
      .setDesc("Par défaut, le fichier principal de la pièce. Une page scannée est reconnue par OCR ; un PDF texte est converti directement ; un courriel est converti sur ce poste.")
      .addDropdown((d) => {
        for (const f of files) d.addOption(f.path, local.has(f.path) ? `${f.name} (courriel)` : f.name);
        d.setValue(this.choice).onChange((v) => {
          this.choice = v;
          sync();
        });
      });
    this.language = ocrLanguageOf(this.plugin.settings.ocrLanguage);
    const lang = new Setting(el)
      .setName("Langue du document")
      .setDesc("Par défaut, celle des réglages (section « OCR »). Choix valable pour cette reconnaissance seulement.")
      .addDropdown((d) => {
        for (const l of OCR_LANGUAGES) d.addOption(l.code, l.label);
        d.setValue(this.language).onChange((v) => (this.language = ocrLanguageOf(v)));
      });
    const where = el.createEl("p", { cls: "setting-item-description" });
    const sync = () => {
      const isLocal = local.has(this.choice);
      lang.settingEl.toggle(!isLocal);
      where.setText(isLocal ? "Le courriel est converti sur ce poste : rien n'est envoyé." : "Le fichier est envoyé au service ocr.alex-app.fr pour traitement.");
    };
    sync();
    const content = await this.app.vault.cachedRead(this.note);
    el.createEl("p", {
      cls: "setting-item-description",
      text: hasBody(content)
        ? "⚠ Le texte de la note _Piece (sous les propriétés, observations comprises) sera remplacé par le texte reconnu. Les propriétés sont conservées."
        : "Le texte reconnu sera écrit dans la note _Piece, sous les propriétés.",
    });
    new Setting(el).addButton((b) =>
      b
        .setButtonText("Lancer la reconnaissance")
        .setCta()
        .onClick(async () => {
          b.setDisabled(true).setButtonText("Reconnaissance en cours…");
          await this.run();
          b.setDisabled(false).setButtonText("Lancer la reconnaissance");
        })
    );
  }

  private async run(): Promise<void> {
    if (this.running) return;
    const file = this.app.vault.getAbstractFileByPath(this.choice);
    if (!(file instanceof TFile)) return;
    this.running = true;
    const wait = new Notice(`OCR de « ${file.name} » en cours…`, 0);
    try {
      await ocrPiece(this.plugin, this.note, file, false, this.language);
      this.close();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await this.plugin.log("error", "ocr", `${file.path} : ${msg}`, e);
      new Notice(`OCR impossible : ${msg}`, 10000);
    } finally {
      wait.hide();
      this.running = false;
    }
  }
}

// ------------------------------------------------------------------ numériser toutes les pièces d'un dossier

/** Sort d'une pièce pour « Numériser toutes les pièces ». */
/** `connexion-requise` : un PDF ou une image, que seul le service du compte alex-app.fr reconnaît (poste non connecté). */
export type DigitizeStatus = "a-numeriser" | "deja-numerisee" | "texte-present" | "connexion-requise" | "sans-fichier";

/**
 * Seules les pièces sans `numerise_a` sont traitées ; une pièce sans fichier reconnaissable est laissée ; une note qui
 * a déjà du texte (observations, OCR antérieur à la propriété) n'est écrasée que si l'utilisateur coche « Écraser ».
 * (fonction pure, testée)
 */
export function digitizeStatus(p: { digitized: boolean; body: boolean; file: boolean; needsAccount?: boolean }): DigitizeStatus {
  if (p.digitized) return "deja-numerisee";
  if (!p.file) return p.needsAccount ? "connexion-requise" : "sans-fichier";
  return p.body ? "texte-present" : "a-numeriser";
}

/** Pièces traitées : celles à numériser, et celles qui ont déjà du texte si `overwrite`. (fonction pure, testée) */
export function digitizeSelection<T extends { status: DigitizeStatus }>(items: T[], overwrite: boolean): T[] {
  return items.filter((i) => i.status === "a-numeriser" || (overwrite && i.status === "texte-present"));
}

interface DigitizeItem {
  note: TFile;
  file: TFile | null;
  local: boolean;
  status: DigitizeStatus;
}

/** Notes `_Piece.md` de `Pièces/` du dossier, avec leur sort. */
async function digitizeItems(plugin: AlexPlugin, caseFolder: string): Promise<DigitizeItem[]> {
  const { app } = plugin;
  const root = normalizePath(`${plugin.settings.casesFolder}/${caseFolder}/${PIECES_DIR}`);
  const notes = app.vault.getFiles().filter((f) => f.name === PIECE_NOTE && f.path.startsWith(root + "/")).sort((a, b) => a.path.localeCompare(b.path));
  const out: DigitizeItem[] = [];
  const signedIn = await plugin.account.isSignedIn();
  for (const note of notes) {
    const fm = app.metadataCache.getFileCache(note)?.frontmatter;
    if (fm?.type !== "piece") continue;
    const digitized = isDigitized(fm);
    const found = digitized ? null : await pieceOcrFiles(plugin, note);
    const file = found ? autoOcrFile(found.files, pieceMainFile(app, note.path)?.path ?? null, () => true) : null;
    const body = !!file && hasBody(await app.vault.cachedRead(note));
    // poste non connecté : un PDF ou une image attendrait le service d'OCR du compte
    const needsAccount = !digitized && !file && !signedIn && pieceFileChoices(app, note).some((f) => ocrSupported(f.name));
    out.push({ note, file, local: !!file && !!found?.local.has(file.path), status: digitizeStatus({ digitized, body, file: !!file, needsAccount }) });
  }
  return out;
}

/** Clic droit sur un dossier d'affaire → « Numériser toutes les pièces … » : liste, confirmation, puis traitement. */
export async function digitizeAllPieces(plugin: AlexPlugin, caseFolder: string): Promise<void> {
  const items = await digitizeItems(plugin, caseFolder);
  if (!items.length) return void new Notice(`« ${caseFolder} » : aucune pièce.`);
  new DigitizeAllModal(plugin, caseFolder, items).open();
}

class DigitizeAllModal extends Modal {
  private overwrite = false;

  constructor(private plugin: AlexPlugin, private caseFolder: string, private items: DigitizeItem[]) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText(`Numériser les pièces — ${this.caseFolder}`);
    const el = this.contentEl;
    el.addClass("alex-digitize");
    const count = (st: DigitizeStatus) => this.items.filter((i) => i.status === st).length;
    const blocked = count("connexion-requise");

    // 1. ce qui empêche, avant tout : le poste n'est pas connecté
    if (blocked) {
      const warn = el.createDiv({ cls: "alex-digitize-signin" });
      warn.createEl("p", { text: "⚠ Ce poste n'est pas connecté à votre compte alex-app.fr." });
      warn.createEl("p", {
        cls: "setting-item-description",
        text: `${blocked} pièce(s) (PDF, images) attendent la reconnaissance de texte, qui passe par le compte. Sans connexion, seuls les courriels sont convertis.`,
      });
      new Setting(warn).addButton((b) =>
        b.setButtonText("Se connecter").setCta().onClick(async () => {
          b.setDisabled(true);
          await this.plugin.account.signIn();
          this.close();
          await digitizeAllPieces(this.plugin, this.caseFolder); // liste recalculée, une fois connecté
        })
      );
    }

    // 2. l'essentiel, en une phrase (mise à jour avec l'option « remplacer »)
    el.createEl("h4", { text: "L'essentiel" });
    const essentiel = el.createEl("p");

    // 3. le sort de chaque pièce : une ligne par statut, son nombre
    const table = el.createDiv({ cls: "alex-digitize-status" });
    const row = (icon: string, label: string, n: number) => {
      if (!n) return;
      const r = table.createDiv({ cls: "alex-digitize-row" });
      r.createSpan({ cls: "alex-digitize-icon", text: icon });
      r.createSpan({ text: label });
      r.createSpan({ cls: "alex-digitize-count", text: String(n) });
    };
    row("✓", "Prêtes à numériser", count("a-numeriser"));
    row("⚠", "En attente de connexion au compte", blocked);
    row("⏸", "Déjà numérisées (ignorées)", count("deja-numerisee"));
    row("✎", "Avec un texte déjà saisi", count("texte-present"));
    row("—", "Sans fichier à lire (ignorées)", count("sans-fichier"));
    if (count("texte-present"))
      new Setting(table)
        .setName("Remplacer ce texte par le texte reconnu")
        .setDesc("Décoché, ces pièces sont laissées telles quelles. Les propriétés des notes sont toujours conservées.")
        .addToggle((t) =>
          t.setValue(this.overwrite).onChange((v) => {
            this.overwrite = v;
            sync();
          })
        );

    // 4. où vont les fichiers
    el.createEl("h4", { text: "Où vont les fichiers" });
    const where = el.createEl("ul", { cls: "alex-digitize-where" });

    // 5. le détail, replié
    const details = el.createEl("details");
    details.createEl("summary", { text: "Voir la liste des pièces" });
    const list = details.createEl("ul");

    let go: ButtonComponent | null = null;
    new Setting(el)
      .addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()))
      .addButton((b) => {
        go = b.setCta().onClick(() => {
          const todo = digitizeSelection(this.items, this.overwrite);
          if (!todo.length) return;
          this.close();
          void runDigitize(this.plugin, this.caseFolder, todo);
        });
      });

    const sync = () => {
      const todo = digitizeSelection(this.items, this.overwrite);
      const sent = todo.filter((i) => !i.local).length;
      const local = todo.length - sent;
      essentiel.setText(
        todo.length
          ? `${todo.length} pièce(s) à numériser : le texte reconnu est écrit dans la note de chaque pièce, avec la date de numérisation.`
          : blocked
            ? `Connectez ce poste pour numériser ${blocked} pièce(s).`
            : "Aucune pièce à numériser dans ce dossier."
      );
      where.empty();
      if (sent) where.createEl("li", { text: `↑ ${sent} fichier(s) envoyé(s) au service de reconnaissance de texte d'alex-app.fr` });
      if (local) where.createEl("li", { text: `⌂ ${local} courriel(s) converti(s) sur ce poste, sans envoi` });
      if (!todo.length) where.createEl("li", { text: "Aucun fichier envoyé." });
      list.empty();
      for (const i of todo)
        list.createEl("li", { text: `${i.note.parent?.name ?? i.note.path} — ${i.file?.name ?? ""}${i.local ? " (courriel)" : ""}${i.status === "texte-present" ? " (texte remplacé)" : ""}` });
      details.toggle(todo.length > 0);
      go?.setButtonText(todo.length ? `Numériser ${todo.length} pièce(s)` : "Numériser").setDisabled(!todo.length);
    };
    sync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/**
 * Une pièce à la fois ; `numerise_a` est relue juste avant (rien n'est refait si une autre action l'a posée). Une
 * pièce « texte présent » (cochée) est écrasée ; les autres ne le sont jamais (texte apparu entre-temps conservé).
 */
async function runDigitize(plugin: AlexPlugin, caseFolder: string, todo: DigitizeItem[]): Promise<void> {
  const notice = new Notice(`Numérisation : 0 / ${todo.length}…`, 0);
  let done = 0;
  const failed: string[] = [];
  for (const [n, it] of todo.entries()) {
    notice.setMessage(`Numérisation de « ${caseFolder} » : ${n} / ${todo.length} — ${it.note.parent?.name ?? ""}…`);
    if (!it.file || isDigitized(plugin.app.metadataCache.getFileCache(it.note)?.frontmatter)) continue;
    try {
      if (await ocrPiece(plugin, it.note, it.file, it.status !== "texte-present", plugin.settings.ocrLanguage, true)) done++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      failed.push(`${it.note.parent?.name ?? it.note.path} : ${msg}`);
      await plugin.log("error", "ocr", `numérisation ${it.file.path} : ${msg}`, e);
      if (e instanceof AuthError || /quota|abonnement/.test(msg)) break; // compte, accès ou quota : inutile de continuer
    }
  }
  notice.hide();
  const head = `Numérisation de « ${caseFolder} » : ${done} pièce(s) numérisée(s)`;
  new Notice(failed.length ? `${head}, ${failed.length} échec(s) :\n${failed.slice(0, 5).join("\n")}${failed.length > 5 ? "\n… (voir le journal)" : ""}` : `${head}.`, failed.length ? 15000 : 6000);
  await plugin.log("info", "ocr", `${head} ; ${failed.length} échec(s)`);
}

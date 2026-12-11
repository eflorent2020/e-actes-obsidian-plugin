import { Modal, Notice, Setting, TFile, arrayBufferToBase64, normalizePath, requestUrl } from "obsidian";
import type FallkastenPlugin from "./main";
import { pieceMainFile } from "./mail";
import { pieceFileChoices } from "./pieces";
import { PIECE_NOTE } from "./schema";

/**
 * Reconnaissance optique de caractères d'une pièce (clic droit → « Reconnaissance optique de caractères … ») :
 * un fichier de la pièce (par défaut son `fichier_principal`) est envoyé à l'API ocr.e-actes.app
 * (POST /v1/convert, clé d'API des réglages en `Authorization: Bearer`) ; le Markdown renvoyé REMPLACE le corps
 * de `_Piece.md` (les propriétés sont conservées). Envoi sur action explicite de l'utilisateur seulement (secret
 * professionnel : le document quitte le poste).
 */

export const OCR_API = "https://ocr.e-actes.app";
/** Limites annoncées par GET /v1/capabilities (taille d'envoi ; le nombre de pages est contrôlé par le serveur). */
export const OCR_MAX_MB = 25;
const OCR_EXTENSIONS = ["pdf", "docx", "png", "jpg", "jpeg", "bmp", "tif", "tiff", "webp"];

/** Fichier accepté par l'API (PDF, DOCX, images JPEG/PNG/BMP/TIFF/WebP). (fonction pure, testée) */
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

const ERROR_MESSAGES: Record<string, string> = {
  API_KEY_MISSING: "clé d'API absente (réglages du plugin, section OCR)",
  API_KEY_INVALID: "clé d'API invalide (réglages du plugin, section OCR)",
  API_KEY_EXPIRED: "clé d'API expirée",
  API_KEY_REVOKED: "clé d'API révoquée",
  USER_INACTIVE: "compte OCR désactivé",
  USAGE_LIMIT_EXCEEDED: "quota mensuel de crédits épuisé",
  RATE_LIMIT_EXCEEDED: "trop de demandes : réessayer dans un instant",
  UNSUPPORTED_FORMAT: "format de fichier non pris en charge (PDF, DOCX ou image)",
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

interface ConvertResult {
  markdown: string;
  document?: { page_count?: number };
  warnings?: { message: string; page_number?: number | null }[];
  usage?: { ocr_pages?: number; native_pages?: number; credits?: number };
}

/** Convertit un fichier en Markdown par l'API ; lève une Error au message lisible en cas d'échec. */
export async function convertToMarkdown(plugin: FallkastenPlugin, file: TFile): Promise<ConvertResult> {
  const key = plugin.settings.ocrApiKey.trim();
  if (!key) throw new Error(ERROR_MESSAGES.API_KEY_MISSING);
  if (file.stat.size > OCR_MAX_MB * 1024 * 1024) throw new Error(ERROR_MESSAGES.FILE_TOO_LARGE);
  const data = await plugin.app.vault.readBinary(file);
  let res;
  try {
    res = await requestUrl({
      url: `${OCR_API}/v1/convert`,
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      contentType: "application/json",
      body: JSON.stringify({ file: { content: arrayBufferToBase64(data), filename: file.name }, options: { language: "fr" } }),
      throw: false,
    });
  } catch (e) {
    throw new Error(`service injoignable (${e instanceof Error ? e.message : String(e)})`);
  }
  let json: unknown = null;
  try {
    json = res.json;
  } catch {
    /* réponse non JSON */
  }
  if (res.status !== 200) throw new Error(ocrErrorMessage(res.status, json));
  const out = json as ConvertResult | null;
  if (typeof out?.markdown !== "string") throw new Error("réponse inattendue du service");
  return out;
}

/**
 * OCR d'une pièce : `file` converti, corps de la note remplacé. Automatique (`auto`) : n'écrit que si la note n'a
 * toujours pas de texte (rien n'est écrasé sans le demander). Lève une Error en cas d'échec ; false si non écrit.
 */
export async function ocrPiece(plugin: FallkastenPlugin, note: TFile, file: TFile, auto = false): Promise<boolean> {
  const r = await convertToMarkdown(plugin, file);
  let written = false;
  await plugin.app.vault.process(note, (c) => {
    if (auto && hasBody(c)) return c;
    written = true;
    return replaceBody(c, r.markdown);
  });
  const pages = r.document?.page_count ?? 0;
  const credits = r.usage?.credits ?? 0;
  await plugin.log("info", "ocr", `${auto ? "auto " : ""}${file.path} : ${pages} page(s), ${r.usage?.ocr_pages ?? 0} en OCR, ${credits} crédit(s)${written ? "" : ", NON écrit (la note a déjà du texte)"}`);
  const warn = r.warnings?.length ? ` ${r.warnings.length} avertissement(s) : ${r.warnings.map((w) => w.message).join(" ; ")}` : "";
  const where = note.parent?.name ?? note.path;
  if (written) new Notice(`OCR : texte reconnu écrit dans « ${where} » (${pages} page(s), ${credits} crédit(s)).${warn}`, warn ? 10000 : 5000);
  else new Notice(`OCR de « ${where} » non écrit : la note contient déjà du texte. Clic droit → « Reconnaissance optique de caractères … » pour le remplacer.`, 10000);
  return written;
}

/** Fichier à reconnaître automatiquement : le fichier principal s'il est accepté, sinon le premier accepté. (fonction pure, testée) */
export function autoOcrFile<T extends { path: string; name: string }>(files: T[], mainPath: string | null): T | null {
  const ok = files.filter((f) => ocrSupported(f.name));
  return ok.find((f) => f.path === mainPath) ?? ok[0] ?? null;
}

/**
 * OCR automatique de chaque nouvelle pièce (`_Piece.md` créée dans « 10 Dossiers », par le plugin, à la main ou par
 * l'assistant) quand une clé d'API est renseignée. Écouteur posé après le chargement du coffre (sinon chaque note
 * existante serait vue comme créée) ; une pièce à la fois (classement de plusieurs pièces jointes).
 */
export function registerAutoOcr(plugin: FallkastenPlugin): void {
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (path: string) => (queue = queue.then(() => autoOcr(plugin, path)).catch(() => undefined));
  plugin.app.workspace.onLayoutReady(() =>
    plugin.registerEvent(
      plugin.app.vault.on("create", (f) => {
        const s = plugin.settings;
        if (!(f instanceof TFile) || f.name !== PIECE_NOTE || plugin.ui.paused || !s.ocrApiKey.trim()) return;
        if (!f.path.startsWith(normalizePath(s.casesFolder) + "/")) return;
        enqueue(f.path);
      })
    )
  );
}

/** Propriétés de la note lues par Obsidian (elles le sont peu après la création) ; null après ~5 s. */
async function frontmatterOf(plugin: FallkastenPlugin, note: TFile): Promise<Record<string, unknown> | null> {
  for (let i = 0; i < 25; i++) {
    const fm = plugin.app.metadataCache.getFileCache(note)?.frontmatter;
    if (fm) return fm;
    await new Promise((r) => window.setTimeout(r, 200));
  }
  return null;
}

async function autoOcr(plugin: FallkastenPlugin, path: string): Promise<void> {
  const note = plugin.app.vault.getAbstractFileByPath(path);
  if (!(note instanceof TFile) || !plugin.settings.ocrApiKey.trim()) return;
  if ((await frontmatterOf(plugin, note))?.type !== "piece") return;
  const file = autoOcrFile(pieceFileChoices(plugin.app, note), pieceMainFile(plugin.app, note.path)?.path ?? null);
  if (!file) return; // pièce sans fichier PDF / DOCX / image : rien à reconnaître
  const wait = new Notice(`OCR de la nouvelle pièce « ${note.parent?.name ?? ""} » en cours…`, 0);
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
  private running = false;

  constructor(private plugin: FallkastenPlugin, private note: TFile) {
    super(plugin.app);
  }

  private files(): TFile[] {
    return pieceFileChoices(this.app, this.note).filter((f) => ocrSupported(f.name));
  }

  async onOpen(): Promise<void> {
    this.titleEl.setText(`Reconnaissance optique de caractères — ${this.note.parent?.name ?? ""}`);
    const el = this.contentEl;
    const files = this.files();
    if (!this.plugin.settings.ocrApiKey.trim()) {
      el.createDiv({ cls: "lcm-muted", text: "Aucune clé d'API : la renseigner dans les réglages du plugin, section « OCR »." });
      return;
    }
    if (!files.length) {
      el.createDiv({ cls: "lcm-muted", text: "Aucun fichier PDF, DOCX ou image dans cette pièce." });
      return;
    }
    const main = pieceMainFile(this.app, this.note.path);
    this.choice = (files.find((f) => f.path === main?.path) ?? files[0]).path;
    new Setting(el)
      .setName("Fichier")
      .setDesc("Par défaut, le fichier principal de la pièce. Une page scannée est reconnue par OCR ; un PDF texte est converti directement.")
      .addDropdown((d) => {
        for (const f of files) d.addOption(f.path, f.name);
        d.setValue(this.choice).onChange((v) => (this.choice = v));
      });
    el.createEl("p", { cls: "setting-item-description", text: `Le fichier est envoyé au service ocr.e-actes.app pour traitement.` });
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
      await ocrPiece(this.plugin, this.note, file);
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

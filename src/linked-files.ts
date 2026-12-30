import { Modal, Notice, Setting, TFile, normalizePath, requestUrl } from "obsidian";
import type { RequestUrlResponse } from "obsidian";
import type AlexPlugin from "./main";
import { attachmentLinks, folderAttachments, isFolderNote } from "./mail";
import { sanitizeFileName } from "./agenda";
import { openReply, replyTarget } from "./reply";

/**
 * Fichiers envoyés en lien dans un courriel reçu (Google Drive, Dropbox, OneDrive, lien direct vers un fichier) :
 * « Télécharger les fichiers en lien… » les enregistre dans le dossier de la correspondance, comme des pièces jointes
 * reçues (`pieces_jointes` mis à jour) : classés avec le courriel, puis « Ajouter comme pièce au dossier ».
 * Fonctionne dans « 00 A classer » comme dans la correspondance d'un dossier. Rien n'est envoyé.
 *
 * Sans mémoire (rien n'est écrit dans la note) : à chaque ouverture, un fichier est « déjà téléchargé » si un
 * fichier de son nom est dans le dossier du courriel, et chaque lien est vérifié (en-têtes seulement) : valide,
 * expiré ou supprimé, réservé (connexion demandée), ou non vérifiable.
 */

export interface LinkedFile {
  /** Lien tel qu'il figure dans le courriel. */
  url: string;
  /** Adresse de téléchargement ; vide si le service ne le permet pas (à ouvrir dans le navigateur). */
  download: string;
  /** Nom de fichier lu dans le courriel (texte du lien, ou à côté), sinon vide. */
  label: string;
  source: string;
}

const FILE_EXT = "pdf|docx?|xlsx?|odt|ods|odp|pptx?|rtf|txt|csv|jpe?g|png|gif|heic|tiff?|zip|rar|7z|msg|eml|mp3|m4a|wav|mp4|mov";
const FILE_NAME = new RegExp(`^[^<>\\n|]{1,150}\\.(${FILE_EXT})$`, "i");
const DIRECT = new RegExp(`\\.(${FILE_EXT})$`, "i");

/** Lien → adresse de téléchargement et service ; null si ce n'est pas un fichier. (fonction pure, testée) */
export function downloadOf(raw: string): { download: string; source: string } | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (host === "drive.google.com" || (host === "docs.google.com" && u.pathname.startsWith("/uc"))) {
    const id = /\/file\/d\/([\w-]{10,})/.exec(u.pathname)?.[1] ?? u.searchParams.get("id");
    if (!id || !/^[\w-]{10,}$/.test(id)) return null;
    // confirm=t : sans la page d'avertissement « fichier trop volumineux pour être analysé »
    return { download: `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, source: "Google Drive" };
  }
  if (host.endsWith("dropbox.com") && /^\/(s|scl\/fi|sh)\//.test(u.pathname)) {
    u.searchParams.set("dl", "1");
    return { download: u.toString(), source: "Dropbox" };
  }
  if (host === "1drv.ms" || host.endsWith("onedrive.live.com") || host.endsWith(".sharepoint.com")) {
    u.searchParams.set("download", "1");
    return { download: u.toString(), source: "OneDrive" };
  }
  if (host === "we.tl" || host.endsWith("wetransfer.com") || host.endsWith("smash.gg") || host === "fromsmash.com")
    return { download: "", source: "WeTransfer / Smash" };
  if (DIRECT.test(decodeURIComponent(u.pathname))) return { download: u.toString(), source: "lien direct" };
  return null;
}

/** Nom de fichier plausible lu autour d'un lien. */
const asFileName = (s: string): string => {
  const t = s.replace(/^[\s>*_-]+|[\s*_]+$/g, "").trim();
  return FILE_NAME.test(t) ? t : "";
};

/**
 * Fichiers en lien dans le texte d'un courriel, sans doublon. Nom : texte d'un lien Markdown, ou texte à côté du lien
 * sur la même ligne (« <lien>  Pièce 1.pdf », « Pièce 1.pdf <lien> »). (fonction pure, testée)
 */
export function findLinkedFiles(markdown: string): LinkedFile[] {
  const out: LinkedFile[] = [];
  const seen = new Set<string>();
  for (const line of markdown.split("\n")) {
    const re = /\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)|<?(https?:\/\/[^\s<>"')\]]+)>?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      const url = (m[2] ?? m[3]).replace(/[.,;]+$/, "");
      const d = downloadOf(url);
      if (!d) continue;
      const key = d.download || url;
      if (seen.has(key)) continue;
      seen.add(key);
      const after = line.slice(m.index + m[0].length).split(/<?https?:\/\//)[0];
      const before = line.slice(0, m.index).replace(/<?https?:\/\/\S+>?/g, "");
      const label = asFileName(m[1] ?? "") || asFileName(after) || asFileName(before);
      out.push({ url, download: d.download, label, source: d.source });
    }
  }
  return out;
}

/** Nom du fichier téléchargé : nom lu dans le courriel, sinon celui du serveur, sinon celui du lien. (fonction pure, testée) */
export function downloadedName(label: string, disposition: string, url: string, contentType: string, index: number): string {
  let name = label;
  if (!name && disposition) {
    const star = /filename\*\s*=\s*[^']*''([^;]+)/i.exec(disposition)?.[1];
    const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition)?.[1];
    try {
      name = star ? decodeURIComponent(star) : plain ?? "";
    } catch {
      name = plain ?? "";
    }
  }
  if (!name) {
    try {
      const last = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
      if (DIRECT.test(last)) name = last;
    } catch {
      /* lien illisible */
    }
  }
  name = sanitizeFileName(name.trim()) || `Fichier en lien ${index + 1}`;
  if (!/\.\w{2,5}$/.test(name)) {
    const ext = /pdf/i.test(contentType) ? "pdf" : /jpeg/i.test(contentType) ? "jpg" : /png/i.test(contentType) ? "png" : /zip/i.test(contentType) ? "zip" : "";
    if (ext) name += `.${ext}`;
  }
  return name;
}

// ------------------------------------------------------------------ dans le coffre

/** Courriel (dossier-correspondance) : sa note. */
export function correspondanceNote(plugin: AlexPlugin, file: TFile): boolean {
  return isFolderNote(file) && plugin.app.metadataCache.getFileCache(file)?.frontmatter?.type === "correspondance";
}

const counts = new Map<string, { mtime: number; files: LinkedFile[] }>();

/**
 * Fichiers en lien d'une correspondance, connus sans attendre (menu, en-tête) : undefined tant que la note n'a pas
 * été lue ; la lecture est alors lancée et `then` appelé quand elle est faite.
 */
export function knownLinkedFiles(plugin: AlexPlugin, note: TFile, then?: () => void): LinkedFile[] | undefined {
  const c = counts.get(note.path);
  if (c && c.mtime === note.stat.mtime) return c.files;
  void linkedFilesOf(plugin, note).then(() => then?.());
  return undefined;
}

export async function linkedFilesOf(plugin: AlexPlugin, note: TFile): Promise<LinkedFile[]> {
  const c = counts.get(note.path);
  if (c && c.mtime === note.stat.mtime) return c.files;
  const files = findLinkedFiles(await plugin.app.vault.cachedRead(note));
  counts.set(note.path, { mtime: note.stat.mtime, files });
  return files;
}

/** Nom libre dans le dossier : « Pièce 1.pdf », sinon « Pièce 1 (2).pdf »… */
function freeName(plugin: AlexPlugin, dir: string, name: string): string {
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let n = 1;
  let candidate = name;
  while (plugin.app.vault.getAbstractFileByPath(normalizePath(`${dir}/${candidate}`))) candidate = `${base} (${++n})${ext}`;
  return candidate;
}

/** État d'un lien d'après la réponse du service. (fonction pure, testée) */
export type LinkHealth = "ok" | "expired" | "private" | "unknown";
export function linkHealth(status: number, contentType: string): LinkHealth {
  if (status === 404 || status === 410) return "expired";
  if (status === 401 || status === 403) return "private";
  if (status >= 400 || status === 0) return "unknown";
  // une page web au lieu d'un fichier : connexion demandée, ou partage restreint
  return /text\/html/i.test(contentType) ? "private" : "ok";
}

const headerOf = (res: Pick<RequestUrlResponse, "headers">, k: string): string =>
  Object.entries(res.headers ?? {}).find(([h]) => h.toLowerCase() === k)?.[1] ?? "";

/** Vérifie un lien sans télécharger le fichier (HEAD) : son état, et le nom donné par le service. */
async function probe(f: LinkedFile, index: number): Promise<{ health: LinkHealth; name: string }> {
  try {
    const res = await requestUrl({ url: f.download, method: "HEAD", throw: false });
    const type = headerOf(res, "content-type");
    return { health: linkHealth(res.status, type), name: downloadedName(f.label, headerOf(res, "content-disposition"), f.url, type, index) };
  } catch {
    return { health: "unknown", name: downloadedName(f.label, "", f.url, "", index) };
  }
}

/** Télécharge un fichier ; son état et ses octets. */
async function fetchLinked(f: LinkedFile, index: number): Promise<{ health: LinkHealth; name: string; data: ArrayBuffer | null }> {
  const res = await requestUrl({ url: f.download, method: "GET", throw: false });
  const type = headerOf(res, "content-type");
  const health = linkHealth(res.status, type);
  if (health !== "ok" || !res.arrayBuffer.byteLength) return { health: health === "ok" ? "unknown" : health, name: "", data: null };
  return { health, name: downloadedName(f.label, headerOf(res, "content-disposition"), f.url, type, index), data: res.arrayBuffer };
}

/** Où en est un fichier en lien, pour le dialogue. */
export type LinkRow = {
  file: LinkedFile;
  /** Nom du fichier une fois téléchargé (courriel, sinon service). */
  name: string;
  state: "checking" | "new" | "present" | "expired" | "private" | "browser" | "unknown" | "downloading" | "done" | "failed";
  selected: boolean;
};

/** État d'un fichier : déjà là (par son nom), sinon d'après son lien. (fonction pure, testée) */
export function rowState(f: LinkedFile, name: string, present: boolean, health: LinkHealth | null): LinkRow["state"] {
  if (!f.download) return "browser";
  if (present) return "present";
  if (health === null) return "checking";
  return health === "ok" ? "new" : health;
}

/** Résumé en une ligne (« 2 à télécharger · 9 déjà téléchargés · 1 lien qui ne fonctionne plus »). (fonction pure, testée) */
export function rowsSummary(rows: Pick<LinkRow, "state">[]): string {
  const n = (...s: LinkRow["state"][]) => rows.filter((r) => s.includes(r.state)).length;
  const plural = (k: number, one: string, many: string) => `${k} ${k > 1 ? many : one}`;
  const parts: string[] = [];
  const todo = n("new", "unknown");
  if (todo) parts.push(plural(todo, "à télécharger", "à télécharger"));
  const have = n("present", "done");
  if (have) parts.push(plural(have, "déjà téléchargé", "déjà téléchargés"));
  const dead = n("expired", "private", "failed");
  if (dead) parts.push(plural(dead, "lien qui ne fonctionne plus", "liens qui ne fonctionnent plus"));
  const open = n("browser");
  if (open) parts.push(plural(open, "à ouvrir dans le navigateur", "à ouvrir dans le navigateur"));
  if (n("checking")) parts.push("vérification des liens…");
  return parts.join(" · ");
}

const STATE_TEXT: Record<LinkRow["state"], string> = {
  checking: "vérification…",
  new: "",
  present: "déjà téléchargé",
  expired: "lien expiré ou fichier supprimé",
  private: "accès réservé : le service demande une connexion",
  browser: "à ouvrir dans le navigateur",
  unknown: "lien non vérifiable (réseau ?) : le téléchargement sera tenté",
  downloading: "⏳ téléchargement…",
  done: "✅ téléchargé",
  failed: "❌ échec du téléchargement",
};

/**
 * « Télécharger les fichiers en lien » (legal design) : une phrase sur ce qui va se passer et un résumé chiffré ;
 * puis les fichiers par groupe, chacun avec son état en clair et, s'il y a lieu, quoi faire :
 * à télécharger (cochés) ; déjà téléchargés (ouvrir) ; liens qui ne fonctionnent plus (demander un nouveau lien à
 * l'expéditeur) ; à ouvrir dans le navigateur (WeTransfer…). Rien n'est mémorisé : tout est revérifié à l'ouverture.
 */
export class DownloadLinkedModal extends Modal {
  private rows: LinkRow[] = [];
  private running = false;
  private finished = false;

  constructor(private plugin: AlexPlugin, private note: TFile) {
    super(plugin.app);
  }

  private get dir(): string {
    return this.note.parent?.path ?? "";
  }

  private exists(name: string): boolean {
    return !!name && !!this.app.vault.getAbstractFileByPath(normalizePath(`${this.dir}/${name}`));
  }

  async onOpen(): Promise<void> {
    this.setTitle("Fichiers envoyés en lien");
    const files = await linkedFilesOf(this.plugin, this.note);
    this.rows = files.map((file, i) => {
      const name = file.label ? downloadedName(file.label, "", file.url, "", i) : "";
      const state = rowState(file, name, this.exists(name), null);
      return { file, name, state, selected: false };
    });
    this.render();
    // vérification des liens en parallèle (en-têtes seulement), ligne par ligne
    await Promise.all(
      this.rows.map(async (r, i) => {
        if (r.state !== "checking") return;
        const p = await probe(r.file, i);
        r.name = p.name;
        r.state = rowState(r.file, r.name, this.exists(r.name), p.health);
        r.selected = r.state === "new" || r.state === "unknown";
        this.render();
      })
    );
  }

  private render(): void {
    const el = this.contentEl;
    el.empty();
    el.addClass("lcm-linked");
    if (!this.rows.length) {
      el.createEl("p", { text: "Ce courriel ne contient aucun lien vers un fichier à télécharger." });
      return void new Setting(el).addButton((b) => b.setButtonText("Fermer").setCta().onClick(() => this.close()));
    }
    el.createEl("p", { text: "Les fichiers téléchargés sont joints à ce courriel, comme des pièces jointes reçues. Rien n'est envoyé." });
    el.createEl("p", { cls: "lcm-linked-summary", text: rowsSummary(this.rows) });

    this.group("À télécharger", ["checking", "new", "unknown", "downloading", "failed"], (li, r) => {
      const cb = li.createEl("input", { type: "checkbox" });
      cb.checked = r.selected;
      cb.disabled = this.running || r.state === "checking" || r.state === "downloading";
      cb.onchange = () => ((r.selected = cb.checked), this.render());
    });
    this.group("Déjà téléchargés", ["present", "done"], (li, r) => {
      li.createEl("a", { text: "Ouvrir", cls: "lcm-linked-open" }).onclick = () => void this.app.workspace.openLinkText(`${this.dir}/${r.name}`, this.note.path, true);
    });
    const dead = this.group("Liens qui ne fonctionnent plus", ["expired", "private"], (li, r) => {
      li.createEl("a", { text: "Essayer dans le navigateur", href: r.file.url, cls: "lcm-linked-open" });
    });
    if (dead) this.advice("Que faire : demandez à l'expéditeur de renvoyer ces fichiers (nouveau lien ou pièce jointe), puis téléchargez-les ou déposez-les dans le dossier du courriel.", true);
    const browser = this.group("À ouvrir dans le navigateur", ["browser"], (li, r) => {
      li.createEl("a", { text: "Ouvrir le lien", href: r.file.url, cls: "lcm-linked-open" });
    });
    if (browser) this.advice("Ce service ne permet pas le téléchargement direct : téléchargez le fichier depuis le navigateur, puis déposez-le dans le dossier du courriel.");
    if (this.finished && this.rows.some((r) => r.state === "done"))
      this.advice("Étape suivante : classez le courriel dans son dossier, puis clic droit sur un fichier → « Ajouter comme pièce au dossier ».");

    const n = this.rows.filter((r) => r.selected && ["new", "unknown", "failed"].includes(r.state)).length;
    const buttons = new Setting(el);
    if (dead && replyTarget(this.plugin, this.note))
      buttons.addButton((b) => b.setButtonText("Répondre à l'expéditeur").onClick(() => (this.close(), void openReply(this.plugin, this.note, false))));
    buttons.addButton((b) => b.setButtonText(n || this.running ? "Annuler" : "Fermer").setDisabled(this.running).onClick(() => this.close()));
    if (n || this.running)
      buttons.addButton((b) =>
        b
          .setButtonText(this.running ? "Téléchargement…" : n > 1 ? `Télécharger les ${n} fichiers` : "Télécharger le fichier")
          .setCta()
          .setDisabled(this.running)
          .onClick(() => void this.run())
      );
  }

  /** Un groupe de fichiers (titre, puis une ligne par fichier : nom, service, état) ; nombre de lignes. */
  private group(title: string, states: LinkRow["state"][], extra: (li: HTMLElement, r: LinkRow) => void): number {
    const rows = this.rows.filter((r) => states.includes(r.state));
    if (!rows.length) return 0;
    this.contentEl.createEl("h4", { text: `${title} (${rows.length})`, cls: "lcm-linked-title" });
    const ul = this.contentEl.createEl("ul", { cls: "lcm-linked-list" });
    for (const r of rows) {
      const li = ul.createEl("li");
      extra(li, r);
      const name = li.createSpan({ cls: "lcm-linked-name", text: r.name || "nom donné par le service" });
      name.title = r.file.url;
      li.createSpan({ cls: "lcm-linked-source", text: r.file.source });
      const state = STATE_TEXT[r.state];
      if (state) li.createSpan({ cls: `lcm-linked-state${["expired", "private", "failed"].includes(r.state) ? " mod-warning" : ""}`, text: state });
    }
    return rows.length;
  }

  private advice(text: string, warning = false): void {
    this.contentEl.createEl("p", { cls: `lcm-linked-advice${warning ? " mod-warning" : ""}`, text });
  }

  private async run(): Promise<void> {
    this.running = true;
    const todo = this.rows.filter((r) => r.selected && ["new", "unknown", "failed"].includes(r.state));
    for (const r of todo) r.state = "downloading";
    this.render();
    let ok = 0;
    for (const [i, r] of todo.entries()) {
      try {
        const got = await fetchLinked(r.file, i);
        if (!got.data) {
          // le lien a cessé de fonctionner depuis la vérification, ou ne donne pas de fichier
          r.state = got.health === "expired" || got.health === "private" ? got.health : "failed";
        } else {
          r.name = got.name;
          if (!this.exists(r.name)) await this.app.vault.createBinary(normalizePath(`${this.dir}/${r.name}`), got.data);
          r.state = "done";
          ok++;
        }
      } catch (e) {
        r.state = "failed";
        await this.plugin.log("warn", "courriel", `fichier en lien non téléchargé (${r.file.source}) : ${(e as Error).message}`);
      }
      r.selected = r.state === "failed";
      this.render();
    }
    if (ok) await this.app.fileManager.processFrontMatter(this.note, (f: Record<string, unknown>) => (f.pieces_jointes = attachmentLinks(folderAttachments(this.note))));
    this.running = false;
    this.finished = true;
    this.render();
    if (ok) new Notice(`📎 ${ok} fichier${ok > 1 ? "s" : ""} joint${ok > 1 ? "s" : ""} au courriel.`);
  }
}

/** Reste-t-il un fichier en lien à télécharger (par son nom ; sans nom connu : peut-être) ? En-tête du courriel. */
export function hasPendingLinks(plugin: AlexPlugin, note: TFile, files: LinkedFile[]): boolean {
  const dir = note.parent?.path ?? "";
  return files.some((f, i) => f.download && (!f.label || !plugin.app.vault.getAbstractFileByPath(normalizePath(`${dir}/${downloadedName(f.label, "", f.url, "", i)}`))));
}

import { AbstractInputSuggest, App, Modal, Notice, Setting, TFile, normalizePath } from "obsidian";
import type AlexPlugin from "./main";
import { ensureFolder, inFolder, sanitizeFileName } from "./agenda";
import { LcmSettings } from "./settings";
import { addSuggestField } from "./suggest";
import { SCHEMA, TYPES_JURIDICTION, asLink, renderFrontmatter } from "./schema";
import { OfficialCourt, ressortOf } from "./juridictions/annuaire-officiel";
import { allCours, existingCourt, importCourts, officialValues, searchOfficial } from "./juridictions/import";
import { AUDIENCES_A_VENIR, DOSSIERS_LIES, PROCEDURES_LIEES, linkedViewSection } from "./vues-liees";

/**
 * Annuaire : fiches personnes (40 Personnes/<catégorie>/) et juridictions (60 Documentation/Juridictions/).
 * Le contenu des notes est défini ici (le code fait foi) ; les propriétés viennent du schéma.
 */

/** Sous-dossiers de 40 Personnes/ et rôle par défaut de chacun. */
export const PEOPLE_FOLDERS: { folder: string; role: string }[] = [
  { folder: "Clients", role: "client" },
  { folder: "Parties adverses", role: "adverse" },
  { folder: "Avocats", role: "avocat" },
  { folder: "Experts et intervenants", role: "expert" },
];

/** Sous-dossier où ranger une personne selon son rôle. */
export function folderForRole(role: string): string {
  if (role === "client") return "Clients";
  if (role === "adverse") return "Parties adverses";
  if (role === "avocat") return "Avocats";
  return "Experts et intervenants";
}

/** Sous-dossier de 40 Personnes/ contenant un chemin (ex. « Avocats »), ou null. */
export function peopleSubfolderOf(path: string, s: LcmSettings): string | null {
  const root = normalizePath(s.peopleFolder);
  if (!inFolder(path, root) || path === root) return null;
  const sub = path.slice(root.length + 1).split("/")[0];
  return PEOPLE_FOLDERS.some((p) => p.folder === sub) ? sub : null;
}

/** Nom de fiche : « Me Martin » pour un avocat (préfixe ajouté s'il manque), sinon le nom tel quel. */
export function personFileName(name: string, role: string): string {
  const n = name.trim().replace(/\s+/g, " ");
  return role === "avocat" && !/^(Me|Maître)\s/i.test(n) ? `Me ${n}` : n.replace(/^Maître\s/i, "Me ");
}

/** Corps d'une fiche personne. */
export const personBody = (name: string): string => `\n# ${name}\n\n${linkedViewSection(DOSSIERS_LIES)}`;

/** Corps d'une fiche juridiction : titre, informations pratiques, usages, puis procédures et audiences à venir liées
 * en direct (vues-liees.ts). */
export const courtBody = (name: string): string =>
  `\n# ${name}\n\n## Informations pratiques\n- Accès / salle :\n- Parking :\n- Consignes :\n\n## Magistrats et usages\n\n${linkedViewSection(PROCEDURES_LIEES)}\n${linkedViewSection(AUDIENCES_A_VENIR)}`;

/** Crée la fiche d'une personne ; erreur si elle existe déjà. */
export async function createPerson(plugin: AlexPlugin, v: { name: string; role: string; folder?: string; values?: Record<string, string>; exactName?: boolean }): Promise<TFile> {
  const { app, settings: s } = plugin;
  // exactName : nom gardé tel quel (fiche nommée d'après la raison sociale du cabinet, sans « Me »)
  const name = sanitizeFileName(v.exactName ? v.name.trim().replace(/\s+/g, " ") : personFileName(v.name, v.role));
  if (!name) throw new Error("Nom manquant.");
  if (app.metadataCache.getFirstLinkpathDest(name, "")) throw new Error(`Une note « ${name} » existe déjà.`);
  const folder = normalizePath(`${s.peopleFolder}/${v.folder ?? folderForRole(v.role)}`);
  await ensureFolder(app, folder);
  const fm = renderFrontmatter("personne", { ...(v.values ?? {}), role: v.role });
  return app.vault.create(`${folder}/${name}.md`, `${fm}\n${personBody(name)}`);
}

/** Noms des fiches de juridiction (60 Documentation/Juridictions/), triés. */
export function courtNames(app: App, s: LcmSettings): string[] {
  const root = normalizePath(s.courtsFolder);
  return app.vault
    .getMarkdownFiles()
    .filter((f) => inFolder(f.path, root))
    .map((f) => f.basename)
    .sort((a, b) => a.localeCompare(b, "fr"));
}

/**
 * Champ « Juridiction » d'une fenêtre : autocomplétion sur les fiches de 60 Documentation/Juridictions (courtNames) ; saisie hors
 * liste refusée sauf si le schéma l'accepte (`allowText`) ; bouton « + » : nouvelle fiche, cherchée dans l'annuaire
 * officiel (NewCourtModal), aussitôt choisie. Renvoie le champ (pour y remettre une valeur).
 */
export function addCourtField(
  plugin: AlexPlugin,
  setting: Setting,
  opts: { value: string; free?: boolean; onChange: (name: string) => void }
): HTMLInputElement {
  const courts = courtNames(plugin.app, plugin.settings);
  const input = addSuggestField(plugin.app, setting, { values: () => courts, value: opts.value, free: opts.free, onChange: opts.onChange });
  setting.addExtraButton((b) =>
    b
      .setIcon("plus")
      .setTooltip("Nouvelle juridiction (recherche dans l'annuaire officiel)")
      .onClick(() =>
        new NewCourtModal(plugin, (f) => {
          if (!courts.includes(f.basename)) courts.push(f.basename);
          input.value = f.basename;
          opts.onChange(f.basename);
        }).open()
      )
  );
  return input;
}

/** Crée la fiche d'une juridiction ; erreur si elle existe déjà. */
export async function createCourt(plugin: AlexPlugin, v: { name: string; values?: Record<string, unknown> }): Promise<TFile> {
  const { app, settings: s } = plugin;
  const name = sanitizeFileName(v.name.trim().replace(/\s+/g, " "));
  if (!name) throw new Error("Nom manquant.");
  if (app.metadataCache.getFirstLinkpathDest(name, "")) throw new Error(`Une note « ${name} » existe déjà.`);
  const folder = normalizePath(s.courtsFolder);
  await ensureFolder(app, folder);
  const fm = renderFrontmatter("juridiction", v.values ?? {});
  return app.vault.create(`${folder}/${name}.md`, `${fm}\n${courtBody(name)}`);
}

// ---------------------------------------------------------------- suppression d'une fiche

/** Fiche de l'annuaire supprimable : note `personne` dans 40 Personnes/ ou `juridiction` dans 60 Documentation/Juridictions/. */
export function annuaireCardKind(app: App, s: LcmSettings, file: TFile): "personne" | "juridiction" | null {
  if (file.extension !== "md") return null;
  const type = String(app.metadataCache.getFileCache(file)?.frontmatter?.type ?? "");
  if (type === "personne" && inFolder(file.path, s.peopleFolder)) return "personne";
  if (type === "juridiction" && inFolder(file.path, s.courtsFolder)) return "juridiction";
  return null;
}

/** Notes qui pointent vers `file` (liens résolus d'Obsidian). */
export function referencesTo(app: App, file: TFile): string[] {
  const out: string[] = [];
  for (const [source, targets] of Object.entries(app.metadataCache.resolvedLinks)) if (source !== file.path && targets[file.path]) out.push(source);
  return out.sort();
}

/** Confirmation (suppression non intégrée à Obsidian) puis mise à la corbeille, selon les réglages d'Obsidian. */
export class DeleteCardModal extends Modal {
  constructor(private plugin: AlexPlugin, private file: TFile, private kind: "personne" | "juridiction") {
    super(plugin.app);
  }

  onOpen(): void {
    const el = this.contentEl;
    const refs = referencesTo(this.app, this.file);
    this.titleEl.setText(`Supprimer la fiche « ${this.file.basename} » ?`);
    el.createEl("p", { text: `Fiche ${this.kind === "personne" ? "personne" : "juridiction"} : ${this.file.path}` });
    if (refs.length) {
      const box = el.createDiv({ cls: "lcm-errors" });
      box.createEl("strong", { text: `Citée par ${refs.length} note(s) : leurs liens vers cette fiche deviendront cassés (signalés ensuite par le contrôle des propriétés).` });
      const ul = box.createEl("ul");
      for (const r of refs.slice(0, 8)) ul.createEl("li", { text: r });
      if (refs.length > 8) ul.createEl("li", { text: `… et ${refs.length - 8} autre(s)` });
    } else el.createEl("p", { cls: "lcm-muted", text: "Aucune note ne cite cette fiche." });
    el.createEl("p", { cls: "lcm-muted", text: "Le fichier part dans la corbeille définie dans les réglages d'Obsidian (récupérable)." });
    new Setting(el)
      .addButton((b) => b.setButtonText("Annuler").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText("Supprimer")
          .setWarning()
          .onClick(async () => {
            const name = this.file.basename;
            try {
              await this.app.fileManager.trashFile(this.file);
              await this.plugin.log("info", "annuaire", `fiche supprimée : ${this.file.path} (${refs.length} note(s) la citaient)`);
              new Notice(`Fiche « ${name} » supprimée.${refs.length ? ` ${refs.length} lien(s) à corriger.` : ""}`);
              this.close();
              this.plugin.scheduleSync();
            } catch (e) {
              await this.plugin.log("error", "annuaire", `suppression impossible : ${this.file.path}`, e);
              new Notice(`Suppression impossible : ${(e as Error).message}`);
            }
          })
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ---------------------------------------------------------------- fenêtres

abstract class FormModal extends Modal {
  protected values: Record<string, string> = {};
  protected errorsEl!: HTMLElement;

  /** `onCreated` : appelé avec la fiche créée, au lieu de l'ouvrir (création depuis un autre formulaire). */
  constructor(
    protected plugin: AlexPlugin,
    protected onCreated?: (file: TFile) => void
  ) {
    super(plugin.app);
  }

  protected text(el: HTMLElement, key: string, name: string, placeholder = "", focus = false): void {
    new Setting(el).setName(name).addText((t) => {
      t.setPlaceholder(placeholder).setValue(this.values[key] ?? "").onChange((x) => (this.values[key] = x.trim()));
      if (focus) window.setTimeout(() => t.inputEl.focus(), 0);
    });
  }

  /** Liste déroulante (vide par défaut) ; `link` : la valeur choisie est écrite en lien `[[…]]`. */
  protected choice(el: HTMLElement, key: string, name: string, options: string[], desc = "", link = false): void {
    new Setting(el)
      .setName(name)
      .setDesc(desc)
      .addDropdown((d) => {
        d.addOption("", "—");
        const cur = (this.values[key] ?? "").replace(/^\[\[|\]\]$/g, "");
        for (const o of cur && !options.includes(cur) ? [...options, cur] : options) d.addOption(o, o);
        d.setValue(cur).onChange((x) => {
          if (x) this.values[key] = link ? asLink(x) : x;
          else delete this.values[key];
        });
      });
  }

  protected async finish(create: () => Promise<TFile>): Promise<void> {
    this.errorsEl.empty();
    try {
      const note = await create();
      this.close();
      if (this.onCreated) this.onCreated(note);
      else await this.app.workspace.getLeaf(false).openFile(note);
      this.plugin.scheduleSync();
    } catch (e) {
      this.errorsEl.createDiv({ text: `⚠ ${(e as Error).message}` });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class NewPersonModal extends FormModal {
  private role: string;
  private folder: string;

  /** `name` : nom proposé (ex. l'avocat par défaut saisi dans les réglages, sans fiche encore). */
  constructor(plugin: AlexPlugin, folder: string | null, onCreated?: (file: TFile) => void, name?: string) {
    super(plugin, onCreated);
    if (name) this.values.name = name;
    this.folder = folder ?? "Clients";
    this.role = PEOPLE_FOLDERS.find((p) => p.folder === this.folder)?.role ?? "client";
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText("Nouvelle personne");
    this.text(el, "name", "Nom complet", "ex. Jean Dupont, Me Martin, SCP Notaires Lyon", true);
    new Setting(el)
      .setName("Rôle")
      .setDesc("Catégorie habituelle ; le rôle dans un dossier se lit dans le dossier ou la procédure.")
      .addDropdown((d) => {
        for (const r of SCHEMA.personne.role.values ?? []) d.addOption(r, r);
        d.setValue(this.role).onChange((r) => {
          this.role = r;
          this.folder = folderForRole(r);
          folderDrop?.setValue(this.folder);
        });
      });
    let folderDrop: { setValue: (v: string) => unknown } | null = null;
    new Setting(el).setName("Rangée dans").addDropdown((d) => {
      for (const p of PEOPLE_FOLDERS) d.addOption(p.folder, `${this.plugin.settings.peopleFolder}/${p.folder}`);
      d.setValue(this.folder).onChange((f) => (this.folder = f));
      folderDrop = d;
    });
    new Setting(el)
      .setName("Civilité")
      .setDesc("Obligatoire pour un client ou une partie adverse (liste fermée).")
      .addDropdown((d) => {
        d.addOption("", "(vide)");
        for (const c of SCHEMA.personne.civilite.values ?? []) d.addOption(c, c);
        d.setValue(this.values.civilite ?? "").onChange((c) => (this.values.civilite = c));
      });
    this.text(el, "email", "Email", "Utilisée par « Nouveau courriel » et l'import Outlook");
    this.text(el, "telephone", "Téléphone");
    this.text(el, "adresse", "Adresse");
    this.text(el, "cabinet", "Cabinet / structure", "Avocats, notaires, experts…");
    this.errorsEl = el.createDiv({ cls: "lcm-calc" });
    new Setting(el).addButton((b) =>
      b
        .setButtonText("Créer la fiche")
        .setCta()
        .onClick(() => {
          const { name, ...values } = this.values;
          void this.finish(() => createPerson(this.plugin, { name: name ?? "", role: this.role, folder: this.folder, values }));
        })
    );
  }
}

/** Résultats de l'annuaire officiel affichés (et ajoutés par « Ajouter les fiches ») au plus. */
const MAX_FOUND = 10;

/**
 * Phrase de synthèse d'une recherche : combien de juridictions, dont combien déjà dans les fiches ; au-delà de
 * l'affichage, inviter à préciser. (fonction pure, testée)
 */
export function foundSummary(shown: number, known: number, total: number): string {
  const what = `${shown} juridiction${shown > 1 ? "s" : ""} trouvée${shown > 1 ? "s" : ""}`;
  const split = known === 0 ? "toutes nouvelles" : known === shown ? (shown > 1 ? "toutes déjà dans vos fiches" : "déjà dans vos fiches") : `${shown - known} nouvelle${shown - known > 1 ? "s" : ""}, ${known} déjà dans vos fiches`;
  const more = total > shown ? ` (sur ${total} : précisez la recherche pour voir les autres)` : "";
  return `${what}${more} : ${split}.`;
}

/** Bouton : le nombre exact de fiches nouvelles créées (celles déjà là ne sont pas proposées). (fonction pure, testée) */
export function addAllLabel(fresh: number): string {
  return fresh === 1 ? "Ajouter la fiche" : `Ajouter les ${fresh} fiches`;
}

/** Champs de la fenêtre « Nouvelle juridiction » (les autres valeurs de l'annuaire sont écrites telles quelles). */
const FORM_KEYS = new Set(["type_juridiction", "formation", "juridiction_parente", "cour_appel", "adresse", "code_postal", "ville", "greffe", "telephone", "email", "site_internet", "horaires", "communication"]);

export class NewCourtModal extends FormModal {
  /** Valeurs venues de l'annuaire officiel sans champ dans la fenêtre (alias, identifiants, code INSEE…). */
  private official: Record<string, unknown> = {};
  private query = "";

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText("Nouvelle juridiction");
    this.officialSearch(el);
    this.text(el, "name", "Nom usuel court", "ex. JAF Lyon, TJ Lyon, CA Lyon - 2e ch. B", !this.values.name);
    this.choice(el, "type_juridiction", "Type", TYPES_JURIDICTION);
    this.text(el, "formation", "Formation", "ex. JAF, JEX, 2e ch. B");
    const courts = courtNames(this.app, this.plugin.settings);
    this.choice(el, "juridiction_parente", "Juridiction parente", courts, "Pour une formation : ex. TJ Lyon pour JAF Lyon.", true);
    this.choice(el, "cour_appel", "Cour d'appel (ressort)", courts, "", true);
    this.text(el, "adresse", "Adresse", "numéro et voie");
    this.text(el, "code_postal", "Code postal");
    this.text(el, "ville", "Ville");
    this.text(el, "greffe", "Greffe", "service");
    this.text(el, "telephone", "Téléphone");
    this.text(el, "email", "Email");
    this.text(el, "site_internet", "Site internet");
    this.text(el, "horaires", "Horaires");
    this.choice(el, "communication", "Communication électronique", SCHEMA.juridiction.communication.values ?? []);
    this.errorsEl = el.createDiv({ cls: "lcm-calc" });
    new Setting(el).addButton((b) =>
      b
        .setButtonText("Créer la fiche")
        .setCta()
        .onClick(() => {
          const { name, ...values } = this.values;
          void this.finish(() => createCourt(this.plugin, { name: name ?? "", values: { ...this.official, ...values } }));
        })
    );
  }

  /**
   * Recherche dans l'annuaire officiel (nom de la juridiction ou ville). Legal design : une phrase dit ce qui a été
   * trouvé (nouvelles fiches, fiches déjà là), chaque ligne son statut ; « Choisir » préremplit une fiche, « Ajouter
   * les N fiches » les crée toutes (celles déjà là sont complétées sans rien écraser : importCourts).
   */
  private officialSearch(el: HTMLElement): void {
    const results = el.createDiv();
    const run = async () => {
      if (this.query.trim().length < 2) return;
      results.empty();
      results.createDiv({ cls: "setting-item-description", text: "Recherche dans l'annuaire officiel…" });
      try {
        const found = await searchOfficial(this.query);
        results.empty();
        if (!found.length) return void results.createDiv({ cls: "setting-item-description", text: "Aucune juridiction trouvée." });
        this.renderFound(results, found);
      } catch (e) {
        results.empty();
        results.createDiv({ text: `⚠ ${(e as Error).message}` });
      }
    };
    new Setting(el)
      .setName("Annuaire officiel")
      .setDesc("Chercher par nom ou ville (ex. « tribunal judiciaire Lyon ») pour préremplir la fiche. Seul le texte saisi est envoyé à Service-Public.fr.")
      .addText((t) => {
        t.setPlaceholder("ex. prud'hommes Lyon").setValue(this.query).onChange((v) => (this.query = v));
        t.inputEl.addEventListener("keydown", (e) => e.key === "Enter" && void run());
      })
      .addButton((b) => b.setButtonText("Chercher").onClick(() => void run()));
    el.appendChild(results);
  }

  /**
   * Résultats : synthèse, une ligne par juridiction. Rien n'est proposé à la création de ce qui existe déjà : une
   * juridiction déjà dans les fiches s'ouvre (« Ouvrir »), les nouvelles se choisissent (« Choisir ») ou s'ajoutent
   * toutes (« Ajouter les N fiches »).
   */
  private renderFound(results: HTMLElement, found: OfficialCourt[]): void {
    const shown = found.slice(0, MAX_FOUND);
    const folder = this.plugin.settings.courtsFolder;
    const existing = new Map(shown.map((c) => [c, existingCourt(this.app, folder, c)]));
    const fresh = shown.filter((c) => !existing.get(c));
    results.createEl("p", { cls: "setting-item-description", text: foundSummary(shown.length, shown.length - fresh.length, found.length) });
    for (const c of shown) {
      const file = existing.get(c);
      const row = new Setting(results).setName(c.court).setDesc(`${c.nom} · ${file ? `déjà dans vos fiches (« ${file.basename} »)` : "nouvelle fiche"}`);
      if (file) row.addButton((b) => b.setButtonText("Ouvrir").onClick(() => (this.close(), void this.app.workspace.getLeaf().openFile(file))));
      else row.addButton((b) => b.setButtonText("Choisir").onClick(() => void this.pick(c)));
    }
    if (!fresh.length) return;
    new Setting(results).setDesc("Adresses à vérifier ensuite dans chaque fiche.").addButton((b) =>
      b
        .setButtonText(addAllLabel(fresh.length))
        .setCta()
        .onClick(async () => {
          this.close();
          await importCourts(this.plugin, fresh, await allCours().catch(() => []));
        })
    );
  }

  private async pick(c: OfficialCourt): Promise<void> {
    const ressort = ressortOf(c, await allCours().catch(() => []));
    const courName = ressort ? existingCourt(this.app, this.plugin.settings.courtsFolder, ressort)?.basename ?? ressort.court : null;
    const v = await officialValues(this.plugin, c, courName);
    this.official = {};
    this.values = { name: c.court };
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === "string" && FORM_KEYS.has(k)) {
        if (x) this.values[k] = x;
      } else this.official[k] = x;
    }
    this.contentEl.empty();
    this.onOpen();
  }
}

/** Nom de la fiche de l'avocat par défaut (réglage, sans [[ ]]). */
export const defaultLawyerName = (s: LcmSettings): string => s.avocatParDefaut.replace(/^\[\[|\]\]$/g, "").trim();

/** La fiche d'avocat de ce nom (40 Personnes/Avocats ; par défaut, celle de l'avocat par défaut), s'il y en a une. */
export function avocatFile(app: App, s: LcmSettings, name = defaultLawyerName(s)): TFile | null {
  if (!name) return null;
  const dir = normalizePath(`${s.peopleFolder}/Avocats`) + "/";
  return app.vault.getMarkdownFiles().find((f) => f.path.startsWith(dir) && f.basename === name) ?? null;
}

/** Fiches de 40 Personnes/Avocats (noms), triées. */
export function avocatNames(app: App, s: LcmSettings): string[] {
  const dir = normalizePath(`${s.peopleFolder}/Avocats`) + "/";
  return app.vault
    .getMarkdownFiles()
    .filter((f) => f.path.startsWith(dir))
    .map((f) => f.basename)
    .sort((a, b) => a.localeCompare(b));
}


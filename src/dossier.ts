import { AbstractInputSuggest, App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import { formatPersonName, missingIdentity, personIdentity } from "./person-name";
import type AlexPlugin from "./main";
import { ensureFolder, sanitizeFileName } from "./agenda";
import { personBody } from "./annuaire";
import { todayISO } from "./dates";
import { appLocale } from "./locale";
import { LcmSettings } from "./settings";
import { DOSSIER_SUBFOLDERS, FieldDef, SCHEMA, asLink, renderFrontmatter, stripFrontmatter, validate, withDefaults } from "./schema";
import { STATUT_AUDIENCE, STATUT_ECHEANCE } from "./vocabulaire";
import { catalogueCodes } from "./catalogues";
import { ensureTimeNote } from "./facturation";

// ---------------------------------------------------------------- dossiers sources des listes

export function sourceFolder(s: LcmSettings, from: NonNullable<FieldDef["from"]>): string {
  switch (from) {
    case "clients":
      return normalizePath(`${s.peopleFolder}/Clients`);
    case "adverses":
      return normalizePath(`${s.peopleFolder}/Parties adverses`);
    case "avocats":
      return normalizePath(`${s.peopleFolder}/Avocats`);
    case "intervenants":
      return normalizePath(`${s.peopleFolder}/Experts et intervenants`);
    case "courts":
      return normalizePath(s.courtsFolder);
    case "actions":
      return normalizePath(s.actionsFolder);
    case "modeles":
      return normalizePath(s.modelesFolder);
    case "actes":
      return normalizePath(s.actesFolder);
    default:
      return normalizePath(s.peopleFolder);
  }
}

/** Noms des notes d'un dossier (récursif), triés. */
export function notesIn(app: App, folder: string): string[] {
  const root = app.vault.getAbstractFileByPath(folder);
  if (!(root instanceof TFolder)) return [];
  const out: string[] = [];
  const walk = (f: TFolder) => {
    for (const c of f.children) {
      if (c instanceof TFolder) walk(c);
      else if (c instanceof TFile && c.extension === "md") out.push(c.basename);
    }
  };
  walk(root);
  return out.sort((a, b) => a.localeCompare(b, appLocale()));
}

/** Autocomplétion d'un champ texte sur une liste de noms (fiches personnes, juridictions…). */
export class NameSuggest extends AbstractInputSuggest<string> {
  constructor(app: App, private input: HTMLInputElement, private names: () => string[], private onPick: (v: string) => void) {
    super(app, input);
  }
  protected getSuggestions(query: string): string[] {
    const q = query.toLowerCase().trim();
    return this.names().filter((n) => n.toLowerCase().includes(q)).slice(0, 50);
  }
  renderSuggestion(value: string, el: HTMLElement): void {
    el.setText(value);
  }
  selectSuggestion(value: string): void {
    this.input.value = value;
    this.onPick(value);
    this.close();
  }
}

// ---------------------------------------------------------------- numérotation

const CASE_RE = /^(\d{4})-(\d{3,4})(?:\s|$)/;

/**
 * Numéros déjà pris pour une année : dossiers de 10 Dossiers, dossiers archivés (70 Archives, toute année),
 * propriété `numero_dossier` des notes _Dossier. (testée)
 */
export function takenNumbers(app: App, s: LcmSettings, year: string): Set<number> {
  const taken = new Set<number>();
  const add = (y: string, n: number) => y === year && n > 0 && taken.add(n);
  const scan = (folder: TFolder | null) => {
    for (const c of folder?.children ?? []) {
      const m = c instanceof TFolder ? CASE_RE.exec(c.name) : null;
      if (m) add(m[1], parseInt(m[2], 10));
    }
  };
  const cases = app.vault.getAbstractFileByPath(normalizePath(s.casesFolder));
  scan(cases instanceof TFolder ? cases : null);
  // dossiers archivés (lecture seule) : « 70 Archives/Dossiers/<année>/<dossier> » (AGENTS.md), ou l'ancien
  // « 70 Archives/<année>/<dossier> » ; on cherche les noms de dossier jusqu'à 3 niveaux sous les archives
  const arch = app.vault.getAbstractFileByPath(normalizePath(s.archivesFolder));
  const deep = (f: TFolder, depth: number) => {
    scan(f);
    if (depth > 0) for (const c of f.children) if (c instanceof TFolder && !CASE_RE.test(c.name)) deep(c, depth - 1);
  };
  if (arch instanceof TFolder) deep(arch, 2);
  for (const f of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (fm?.type !== "dossier") continue;
    const m = CASE_RE.exec(String(fm.numero_dossier ?? ""));
    if (m) add(m[1], parseInt(m[2], 10));
  }
  return taken;
}

/** Numéro proposé pour un nouveau dossier : plus grand numéro pris de l'année + 1 (1 si aucun) ; jamais un numéro pris. (fonction pure, testée) */
export function nextNumber(taken: Set<number>): number {
  let max = 0;
  for (const n of taken) if (n > max) max = n;
  return max + 1;
}

export const formatCaseNumber = (year: string, n: number): string => `${year}-${String(n).padStart(n > 999 ? 4 : 3, "0")}`;

/** Nom de famille pour l'intitulé : mot(s) en majuscules s'il y en a, sinon dernier mot. */
export function familyName(fullName: string): string {
  const name = fullName.replace(/^\[\[|\]\]$/g, "").replace(/^(M\.|Mme|Me|Maître)\s+/i, "").trim();
  const words = name.split(/\s+/).filter(Boolean);
  const upper = words.filter((w) => w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w));
  if (upper.length) return upper.map((w) => w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
  return words[words.length - 1] ?? "";
}

// ---------------------------------------------------------------- création

export interface PersonSpec {
  name: string;
  from: "clients" | "adverses" | "avocats";
  role: string;
}

/**
 * Fiche personne existante (par nom) ou créée : nom mis en forme (majuscule initiale : src/person-name.ts) et identité
 * renseignée (`civilite`, `prenom`, `nom`) ; une fiche existante voit seulement ses propriétés d'identité VIDES
 * complétées. Propriétés du schéma `personne`, corps défini ici (le code fait foi). Renvoie le nom de la fiche (lien).
 */
export async function ensurePerson(plugin: AlexPlugin, spec: PersonSpec): Promise<{ created: boolean; name: string }> {
  const { app, settings: s } = plugin;
  const name = sanitizeFileName(formatPersonName(spec.name));
  const id = personIdentity(name, spec.role);
  const existing = app.metadataCache.getFirstLinkpathDest(name, "");
  if (existing) {
    const missing = missingIdentity(app.metadataCache.getFileCache(existing)?.frontmatter, id);
    if (Object.keys(missing).length) await app.fileManager.processFrontMatter(existing, (fm: Record<string, unknown>) => Object.assign(fm, missing));
    return { created: false, name: existing.basename };
  }
  const folder = sourceFolder(s, spec.from);
  const values: Record<string, string> = { role: spec.role };
  for (const k of ["civilite", "prenom", "nom"] as const) if (id[k]) values[k] = id[k];
  const content = `${renderFrontmatter("personne", values)}\n${personBody(name)}`;
  await ensureFolder(app, folder);
  await app.vault.create(normalizePath(`${folder}/${name}.md`), content);
  return { created: true, name };
}

// ---------------------------------------------------------------- contenu des notes d'un dossier (le code fait foi, pas de modèle)

/**
 * Corps de _Dossier.md : vide (2026-12-15 : plus de « # Synthèse / **Résumé :** » ; 2026-12-05 : plus de tableau de
 * bord « Prochaines étapes / Agenda / Procédures / Pièces / Chronologie »). Les anciens dossiers sont nettoyés par
 * gabarits.ts (stripDossierTemplate) ; une synthèse écrite par l'utilisateur est conservée.
 */
export const DOSSIER_BODY = "";


export interface NewCaseValues {
  year: string;
  number: number;
  intitule: string;
  values: Record<string, string>;
}

/** Crée l'arborescence du dossier et renvoie la note _Dossier.md. */
/**
 * `avocat_charge` d'un nouveau dossier : valeur déjà saisie, sinon l'avocat par défaut (réglage) en lien si sa fiche
 * existe, sinon vide. (fonction pure, testée)
 */
export function defaultAvocatCharge(current: unknown, defaultName: string, exists: (name: string) => boolean): string {
  const cur = typeof current === "string" ? current.trim() : "";
  if (cur) return cur;
  const name = defaultName.trim();
  return name && exists(name) ? asLink(name) : "";
}

export async function createCase(plugin: AlexPlugin, v: NewCaseValues): Promise<TFile> {
  const { app, settings: s } = plugin;
  const numero = formatCaseNumber(v.year, v.number);
  const folderName = sanitizeFileName(`${numero} ${v.intitule}`);
  const root = normalizePath(`${s.casesFolder}/${folderName}`);
  if (app.vault.getAbstractFileByPath(root)) throw new Error(`Le dossier « ${folderName} » existe déjà.`);

  // personnes : client, partie adverse et avocat adverse en lien, fiche créée si absente (nom mis en forme, identité
  // renseignée : src/person-name.ts)
  const created: string[] = [];
  const fm: Record<string, unknown> = { ...v.values, numero_dossier: numero, intitule: v.intitule };
  for (const spec of [
    { key: "client", from: "clients", role: "client" },
    { key: "partie_adverse", from: "adverses", role: "adverse" },
    { key: "avocat_adverse", from: "avocats", role: "avocat" },
  ] as const) {
    const typed = (v.values[spec.key] ?? "").trim().replace(/^\[\[|\]\]$/g, "");
    if (!typed) continue;
    const r = await ensurePerson(plugin, { name: typed, from: spec.from, role: spec.role });
    if (r.created) created.push(r.name);
    fm[spec.key] = asLink(r.name);
  }
  // avocat du cabinet en charge : réglage « Avocat par défaut », si sa fiche existe toujours
  fm.avocat_charge = defaultAvocatCharge(fm.avocat_charge, s.avocatParDefaut, (n) => !!app.metadataCache.getFirstLinkpathDest(n, ""));

  // arborescence et note produites par le code (aucun modèle) ; pas de Chronologie.md (seuls les dossiers importés de
  // REDACTES en ont une ; le plugin n'y écrit rien)
  await ensureFolder(app, root);
  for (const sub of DOSSIER_SUBFOLDERS) await ensureFolder(app, normalizePath(`${root}/${sub.replace("{agenda}", s.agendaSubfolder)}`));
  const note = await app.vault.create(`${root}/_Dossier.md`, `${renderFrontmatter("dossier", fm)}\n${DOSSIER_BODY}`);
  await ensureTimeNote(plugin, folderName); // Facturation/Temps passés.md (type temps), tableau vide
  if (created.length) new Notice(`Fiche(s) créée(s) : ${created.join(", ")}. Complète leurs propriétés (email, adresse…).`);
  return note;
}

// ---------------------------------------------------------------- fenêtre

export class NewCaseModal extends Modal {
  private year = todayISO().slice(0, 4);
  private number = 1;
  private numberTouched = false;
  private intitule = "";
  private intituleTouched = false;
  private v: Record<string, string> = {};
  private intituleInput: HTMLInputElement | null = null;
  private numberInput: HTMLInputElement | null = null;
  private errorsEl!: HTMLElement;

  constructor(private plugin: AlexPlugin) {
    super(plugin.app);
    for (const [key, f] of Object.entries(SCHEMA.dossier)) if (typeof f.default === "string") this.v[key] = f.default;
    this.v.ouverture = todayISO();
    this.refreshNumber();
  }

  private refreshNumber(): void {
    if (this.numberTouched) return;
    this.number = nextNumber(takenNumbers(this.app, this.plugin.settings, this.year));
    if (this.numberInput) this.numberInput.value = String(this.number);
  }

  private refreshIntitule(): void {
    if (this.intituleTouched) return;
    const c = familyName(this.v.client ?? "");
    const a = familyName(this.v.partie_adverse ?? "");
    this.intitule = c && a ? `${c} c. ${a}` : c;
    if (this.intituleInput) this.intituleInput.value = this.intitule;
  }

  onOpen(): void {
    const el = this.contentEl;
    const s = this.plugin.settings;
    this.titleEl.setText("Nouveau dossier");

    new Setting(el)
      .setName("Numéro")
      .setDesc("Numéro suivant : plus grand numéro de l'année + 1 (10 Dossiers et Archives) ; un numéro déjà pris est refusé.")
      .addText((t) => {
        t.inputEl.size = 6;
        t.setValue(this.year).onChange((x) => {
          this.year = x.trim();
          if (/^\d{4}$/.test(this.year)) this.refreshNumber();
        });
      })
      .addText((t) => {
        this.numberInput = t.inputEl;
        t.inputEl.type = "number";
        t.inputEl.min = "1";
        t.setValue(String(this.number)).onChange((x) => {
          this.numberTouched = true;
          this.number = parseInt(x, 10);
        });
      });

    this.personField(el, "client", "Client", "Fiche dans Personnes/Clients ; créée si elle n'existe pas.", () => notesIn(this.app, sourceFolder(s, "clients")));
    this.personField(el, "partie_adverse", "Partie adverse", "Fiche dans Personnes/Parties adverses ; créée si elle n'existe pas.", () => notesIn(this.app, s.peopleFolder));
    this.personField(el, "avocat_adverse", "Avocat adverse", "Ex. « Me Martin » ; fiche créée dans Personnes/Avocats si absente.", () =>
      notesIn(this.app, sourceFolder(s, "avocats"))
    );

    new Setting(el)
      .setName("Intitulé")
      .setDesc("Client c. Adversaire, noms de famille uniquement.")
      .addText((t) => {
        this.intituleInput = t.inputEl;
        t.setValue(this.intitule).onChange((x) => {
          this.intituleTouched = true;
          this.intitule = x;
        });
      });

    this.enumField(el, "matiere", "Matière", catalogueCodes(this.app, s.matieresFolder));
    this.enumField(el, "statut", "Statut", SCHEMA.dossier.statut.values ?? []);
    new Setting(el).setName("Ouverture").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.v.ouverture).onChange((x) => (this.v.ouverture = x));
    });

    this.errorsEl = el.createDiv({ cls: "lcm-calc" });
    new Setting(el).addButton((b) => b.setButtonText("Créer le dossier").setCta().onClick(() => void this.submit()));
  }

  private personField(el: HTMLElement, key: string, name: string, desc: string, names: () => string[]): void {
    new Setting(el)
      .setName(name)
      .setDesc(desc)
      .addText((t) => {
        if (key === "client") window.setTimeout(() => t.inputEl.focus(), 0);
        const set = (x: string) => {
          this.v[key] = x.trim();
          this.refreshIntitule();
        };
        t.onChange(set);
        // en quittant le champ : majuscule initiale de chaque nom (« dupont » → « Dupont »), visible avant la création
        t.inputEl.addEventListener("blur", () => {
          const formatted = formatPersonName(t.inputEl.value);
          if (formatted === t.inputEl.value) return;
          t.setValue(formatted);
          set(formatted);
        });
        new NameSuggest(this.app, t.inputEl, names, set);
      });
  }

  /** Liste déroulante sur les valeurs du schéma ; « Autre… » si la liste est ouverte (`open`). */
  private enumField(el: HTMLElement, key: string, name: string, values: string[]): void {
    const f = SCHEMA.dossier[key];
    const setting = new Setting(el).setName(name);
    let other: HTMLInputElement | null = null;
    setting.addDropdown((d) => {
      if (!f.required) d.addOption("", "—");
      for (const x of values) d.addOption(x, x);
      if (f.open) d.addOption("__autre", "Autre…");
      d.setValue(this.v[key] ?? "").onChange((x) => {
        if (other) other.toggle(x === "__autre");
        this.v[key] = x === "__autre" ? other?.value.trim() ?? "" : x;
      });
    });
    if (f.open)
      setting.addText((t) => {
        other = t.inputEl;
        t.inputEl.hide();
        t.setPlaceholder("valeur libre").onChange((x) => (this.v[key] = x.trim()));
      });
  }

  private async submit(): Promise<void> {
    const s = this.plugin.settings;
    const errors: string[] = [];
    if (!/^\d{4}$/.test(this.year)) errors.push("Année invalide.");
    if (!isFinite(this.number) || this.number < 1) errors.push("Numéro invalide.");
    else if (takenNumbers(this.app, s, this.year).has(this.number)) errors.push(`Le numéro ${formatCaseNumber(this.year, this.number)} est déjà pris.`);
    if (!this.intitule.trim()) errors.push("Intitulé manquant.");
    const values = { ...this.v, numero_dossier: formatCaseNumber(this.year, this.number) };
    errors.push(...validate("dossier", withDefaults("dossier", values)));
    this.errorsEl.empty();
    if (errors.length) {
      for (const e of errors) this.errorsEl.createDiv({ text: `⚠ ${e}` });
      return;
    }
    try {
      const note = await createCase(this.plugin, {
        year: this.year,
        number: this.number,
        intitule: this.intitule.trim(),
        values: this.v,
      });
      this.close();
      await this.app.workspace.getLeaf(false).openFile(note);
      this.plugin.scheduleSync();
    } catch (e) {
      await this.plugin.log("error", "nouveau-dossier", "création impossible", e);
      this.errorsEl.createDiv({ text: `⚠ ${(e as Error).message}` });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

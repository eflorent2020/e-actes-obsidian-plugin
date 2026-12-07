import { AbstractInputSuggest, App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { ensureFolder, sanitizeFileName } from "./agenda";
import { personBody } from "./annuaire";
import { todayISO } from "./dates";
import { appLocale } from "./locale";
import { LcmSettings } from "./settings";
import { DOSSIER_SUBFOLDERS, FieldDef, SCHEMA, asLink, renderFrontmatter, stripFrontmatter, validate, withDefaults } from "./schema";
import { NewProcedureValues, createProcedure, procedureErrors, procedureFields } from "./procedure";
import { STATUT_AUDIENCE, STATUT_ECHEANCE } from "./vocabulaire";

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
 * propriétés `numero_dossier` et `numdos_legacy` (ancien numéro REDACTES) des notes _Dossier. (testée)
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
    const legacy = /^(\d{4})(\d{4})$/.exec(String(fm.numdos_legacy ?? "").trim());
    if (legacy) add(legacy[1], parseInt(legacy[2], 10));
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

/** Fiche personne existante (par nom) ou créée : propriétés du schéma `personne`, corps défini ici (le code fait foi). */
export async function ensurePerson(plugin: FallkastenPlugin, spec: PersonSpec): Promise<{ created: boolean }> {
  const { app, settings: s } = plugin;
  if (app.metadataCache.getFirstLinkpathDest(spec.name, "")) return { created: false };
  const folder = sourceFolder(s, spec.from);
  const content = `${renderFrontmatter("personne", { role: spec.role }, s.proprietesProposees)}\n${personBody(spec.name)}`;
  await ensureFolder(app, folder);
  await app.vault.create(normalizePath(`${folder}/${sanitizeFileName(spec.name)}.md`), content);
  return { created: true };
}

// ---------------------------------------------------------------- contenu des notes d'un dossier (le code fait foi, pas de modèle)

/**
 * Corps de _Dossier.md : la synthèse seulement (2026-12-05 : plus de tableau de bord « Prochaines étapes / Agenda /
 * Procédures / Pièces / Chronologie » ni de gabarit vide, comme l'import REDACTES). Les anciens dossiers sont
 * nettoyés par gabarits.ts (stripDossierTemplate).
 */
export const DOSSIER_BODY = `
# Synthèse

**Résumé :**
`;


export interface NewCaseValues {
  year: string;
  number: number;
  intitule: string;
  values: Record<string, string>;
  /** Première procédure (facultative : une affaire peut n'avoir aucune procédure). */
  procedure?: NewProcedureValues | null;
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

export async function createCase(plugin: FallkastenPlugin, v: NewCaseValues): Promise<TFile> {
  const { app, settings: s } = plugin;
  const numero = formatCaseNumber(v.year, v.number);
  const folderName = sanitizeFileName(`${numero} ${v.intitule}`);
  const root = normalizePath(`${s.casesFolder}/${folderName}`);
  if (app.vault.getAbstractFileByPath(root)) throw new Error(`Le dossier « ${folderName} » existe déjà.`);

  // personnes : client et avocat adverse en lien (fiche créée si absente) ; partie adverse en lien seulement si une fiche existe
  const created: string[] = [];
  const fm: Record<string, unknown> = { ...v.values, numero_dossier: numero, intitule: v.intitule };
  for (const spec of [
    { key: "client", from: "clients", role: "client" },
    { key: "avocat_adverse", from: "avocats", role: "avocat" },
  ] as const) {
    const name = (v.values[spec.key] ?? "").trim();
    if (!name) continue;
    if ((await ensurePerson(plugin, { name, from: spec.from, role: spec.role })).created) created.push(name);
    fm[spec.key] = asLink(name);
  }
  const adv = (v.values.partie_adverse ?? "").trim();
  fm.partie_adverse = adv && app.metadataCache.getFirstLinkpathDest(adv, "") ? asLink(adv) : adv;
  // avocat du cabinet en charge : réglage « Avocat par défaut », si sa fiche existe toujours
  fm.avocat_charge = defaultAvocatCharge(fm.avocat_charge, s.avocatParDefaut, (n) => !!app.metadataCache.getFirstLinkpathDest(n, ""));

  // arborescence et note produites par le code (aucun modèle) ; pas de Chronologie.md (2026-12-05 : seuls les dossiers
  // importés de REDACTES en ont une, avec l'historique de l'agenda ; les ajouts de lignes l'ignorent si elle manque)
  await ensureFolder(app, root);
  for (const sub of DOSSIER_SUBFOLDERS) await ensureFolder(app, normalizePath(`${root}/${sub.replace("{agenda}", s.agendaSubfolder)}`));
  const note = await app.vault.create(`${root}/_Dossier.md`, `${renderFrontmatter("dossier", fm, s.proprietesProposees)}\n${DOSSIER_BODY}`);
  if (v.procedure) {
    const avocat = typeof fm.avocat_adverse === "string" ? fm.avocat_adverse : "";
    await createProcedure(plugin, folderName, { ...v.procedure, avocat_adverse: avocat });
  }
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
  private proc: NewProcedureValues = { nature: "", juridiction: "", numero_rg: "", date_saisine: todayISO(), role_client: "", chambre: "" };
  private intituleInput: HTMLInputElement | null = null;
  private numberInput: HTMLInputElement | null = null;
  private errorsEl!: HTMLElement;

  constructor(private plugin: FallkastenPlugin) {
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
    this.personField(el, "partie_adverse", "Partie adverse", "Lien si une fiche existe, sinon texte simple.", () => notesIn(this.app, s.peopleFolder));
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

    this.enumField(el, "matiere", "Matière", SCHEMA.dossier.matiere.values ?? []);
    this.enumField(el, "statut", "Statut", SCHEMA.dossier.statut.values ?? []);
    new Setting(el).setName("Ouverture").addText((t) => {
      t.inputEl.type = "date";
      t.setValue(this.v.ouverture).onChange((x) => (this.v.ouverture = x));
    });

    new Setting(el)
      .setName("Première procédure (facultatif)")
      .setDesc("Laisser la nature vide pour une affaire sans procédure (conseil, amiable). Le n° RG appartient à la procédure ; d'autres procédures s'ajoutent avec « Nouvelle procédure ».")
      .setHeading();
    procedureFields(this.app, s, el, this.proc, notesIn(this.app, sourceFolder(s, "courts")));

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
    errors.push(...validate("dossier", withDefaults("dossier", values), s.proprietesProposees));
    const withProcedure = this.proc.nature.trim() !== "";
    if (withProcedure) errors.push(...procedureErrors(this.proc, "nouveau", s.proprietesProposees));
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
        procedure: withProcedure ? this.proc : null,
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

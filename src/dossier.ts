import { AbstractInputSuggest, App, Modal, Notice, Setting, TFile, TFolder, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { caseLink, ensureFolder, sanitizeFileName } from "./agenda";
import { personBody } from "./annuaire";
import { todayISO } from "./dates";
import { LcmSettings } from "./settings";
import { DOSSIER_SUBFOLDERS, FieldDef, SCHEMA, asLink, renderFrontmatter, stripFrontmatter, validate } from "./schema";
import { NewProcedureValues, createProcedure, procedureErrors, procedureFields } from "./procedure";

// ---------------------------------------------------------------- dossiers sources des listes

export function sourceFolder(s: LcmSettings, from: NonNullable<FieldDef["from"]>): string {
  switch (from) {
    case "clients":
      return normalizePath(`${s.peopleFolder}/Clients`);
    case "adverses":
      return normalizePath(`${s.peopleFolder}/Parties adverses`);
    case "avocats":
      return normalizePath(`${s.peopleFolder}/Avocats`);
    case "courts":
      return normalizePath(s.courtsFolder);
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
  return out.sort((a, b) => a.localeCompare(b, "fr"));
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

/** Numéros déjà pris pour une année : 10 Dossiers, 70 Archives/Dossiers/<toute année>, propriétés des _Dossier, réservations. */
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
  // réservations « AAAA-NNN » : tous les numéros jusqu'à NNN sont pris (ex. numérotation REDACTES non reprise)
  for (const r of s.numerosReserves.split(/[,; ]+/)) {
    const m = /^(\d{4})-(\d{1,4})$/.exec(r.trim());
    if (m && m[1] === year) for (let i = 1; i <= parseInt(m[2], 10); i++) taken.add(i);
  }
  return taken;
}

export function firstFreeNumber(taken: Set<number>): number {
  let n = 1;
  while (taken.has(n)) n++;
  return n;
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

/** Corps de _Dossier.md : synthèse et tableaux de bord (agenda, procédures, pièces). */
export const DOSSIER_BODY = `
# Synthèse

**Résumé :**

**Objectifs du client :**

**Points clés :**

## Prochaines étapes
- [ ]

## Agenda
\`\`\`base
filters:
  and:
    - 'file.inFolder(this.file.folder + "/Agenda")'
views:
  - type: table
    name: Prochaines
    filters:
      and:
        - '(type == "echeance" && statut == "à faire") || (type == "audience" && statut == "à venir")'
        - 'note.date >= today()'
    order:
      - date
      - file.name
      - type
      - heure
      - criticite
    sort:
      - property: date
        direction: ASC
  - type: table
    name: En retard
    filters:
      and:
        - 'type == "echeance"'
        - 'statut == "à faire"'
        - 'note.date < today()'
    order:
      - date
      - file.name
      - criticite
    sort:
      - property: date
        direction: ASC
  - type: table
    name: Agenda du dossier
    order:
      - date
      - file.name
      - type
      - criticite
      - statut
    sort:
      - property: date
        direction: ASC
\`\`\`

## Procédures
Chaque procédure a son n° RG et ses actes (un sous-dossier chacun, avec leur bordereau de pièces le cas échéant).
\`\`\`base
filters:
  and:
    - 'type == "procedure"'
    - 'file.inFolder(this.file.folder + "/Procédures")'
views:
  - type: table
    name: Procédures du dossier
    order:
      - file.folder
      - nature
      - juridiction
      - numero_rg
      - role_client
      - statut
      - date_saisine
    sort:
      - property: date_saisine
        direction: ASC
\`\`\`

## Pièces
Un sous-dossier par pièce dans \`Pièces/\` : la note \`_Piece.md\` et les fichiers (PDF, images, tableurs…, conversions OCR). Une pièce n'a pas de numéro : il est donné par le bordereau de chaque acte qui la communique.
\`\`\`base
filters:
  and:
    - 'type == "piece"'
    - 'file.inFolder(this.file.folder + "/Pièces")'
views:
  - type: table
    name: Pièces du dossier
    order:
      - file.folder
      - partie
      - description
      - date_document
      - formats
      - fichier_principal
      - file.backlinks
    sort:
      - property: partie
        direction: DESC
      - property: date_document
        direction: ASC
\`\`\`

## Chronologie
Voir [[Chronologie]].
`;

/** Chronologie.md d'un nouveau dossier : première ligne = ouverture. */
export const chronologieContent = (caseFolder: string, ouverture: string): string =>
  `---\ntype: chronologie\ndossier: ${caseLink(caseFolder)}\n---\n\n# Chronologie\n\n- **${ouverture}** Ouverture du dossier.\n`;

export interface NewCaseValues {
  year: string;
  number: number;
  intitule: string;
  values: Record<string, string>;
  /** Première procédure (facultative : une affaire peut n'avoir aucune procédure). */
  procedure?: NewProcedureValues | null;
}

/** Crée l'arborescence du dossier et renvoie la note _Dossier.md. */
export async function createCase(plugin: FallkastenPlugin, v: NewCaseValues): Promise<TFile> {
  const { app, settings: s } = plugin;
  const numero = formatCaseNumber(v.year, v.number);
  const folderName = sanitizeFileName(`${numero} ${v.intitule}`);
  const root = normalizePath(`${s.casesFolder}/${folderName}`);
  if (app.vault.getAbstractFileByPath(root)) throw new Error(`Le dossier « ${folderName} » existe déjà.`);

  // personnes : client et avocat adverse en lien (fiche créée si absente) ; partie adverse en lien seulement si une fiche existe
  const created: string[] = [];
  const fm: Record<string, unknown> = { ...v.values, numero_dossier: numero };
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

  // arborescence et notes produites par le code (aucun modèle)
  const ouverture = String(fm.ouverture ?? todayISO());
  await ensureFolder(app, root);
  for (const sub of DOSSIER_SUBFOLDERS) await ensureFolder(app, normalizePath(`${root}/${sub.replace("{agenda}", s.agendaSubfolder)}`));
  const note = await app.vault.create(`${root}/_Dossier.md`, `${renderFrontmatter("dossier", fm, s.proprietesProposees)}\n${DOSSIER_BODY}`);
  await app.vault.create(`${root}/Chronologie.md`, chronologieContent(folderName, ouverture));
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
    this.number = firstFreeNumber(takenNumbers(this.app, this.plugin.settings, this.year));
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
      .setDesc("Premier numéro libre de l'année (10 Dossiers, Archives, numéros réservés).")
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
    errors.push(...validate("dossier", values, s.proprietesProposees));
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

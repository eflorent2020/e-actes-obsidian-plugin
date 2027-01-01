import { App, Modal, Notice, Setting, TFile } from "obsidian";
import type AlexPlugin from "./main";
import {
  agendaFolderFor,
  caseLink,
  createUniqueFile,
  DelaiType,
  defaultRappels,
  linkText,
  listCases,
  q,
  sanitizeFileName,
} from "./agenda";
import { computeDeadline, DeadlineResult, formatDate, normalizeDate, nonWorkingReason, parseUnit, todayISO, Unit, weekdayName } from "./dates";
import { parseNumberList } from "./settings";
import { NewProcedureModal, defaultProcedure, listProcedures, procedureDropdown, procedureJuridiction, procedureLink } from "./procedure";
import { STATUT_AUDIENCE, STATUT_ECHEANCE } from "./vocabulaire";
import { addCourtField } from "./annuaire";
import { SCHEMA } from "./schema";
import { addSuggestField, openOnClick } from "./suggest";
import { ActionSuggest, actionOfValue, echeanceName } from "./action-picker";
import type { ActionType } from "./agenda";

const defaultProc = (plugin: AlexPlugin, caseFolder: string | null): string | null =>
  defaultProcedure(listProcedures(plugin.app, plugin.settings, caseFolder))?.folder ?? null;

const CRITICITES = ["fatale", "importante", "interne"];

function dateInput(setting: Setting, value: string, onChange: (v: string) => void): HTMLInputElement {
  let el: HTMLInputElement | null = null;
  setting.addText((t) => {
    t.inputEl.type = "date";
    t.setValue(value).onChange(onChange);
    el = t.inputEl;
  });
  return el as unknown as HTMLInputElement;
}

const CABINET = "Cabinet (hors dossier)";

/** Dossier de l'échéance ou de l'audience : saisie avec suggestions (numéro ou nom), « Cabinet » ou champ vide = hors dossier. */
function caseField(plugin: AlexPlugin, setting: Setting, value: string | null, onChange: (v: string | null) => void): void {
  openOnClick(
    addSuggestField(plugin.app, setting, {
      values: () => [CABINET, ...listCases(plugin.app, plugin.settings).map((c) => c.folder)],
      value: value ?? CABINET,
      placeholder: "Choisir un dossier ▾",
      onChange: (v) => onChange(v && v !== CABINET ? v : null),
    })
  );
}

async function openFile(app: App, file: TFile): Promise<void> {
  await app.workspace.getLeaf(false).openFile(file);
}

// ---------------------------------------------------------------------------

export class EcheanceModal extends Modal {
  private caseFolder: string | null;
  private procFolder: string | null;
  private libelle = "";
  private action = "";
  private actions: ActionType[] = [];
  private mode: "date" | "calcul" = "date";
  private date = "";
  private delaiCode = "";
  private duree = 15;
  private unite: Unit = "jours";
  private depart = todayISO();
  private criticite = "importante";
  private rappels: number[];
  private delais: DelaiType[] = [];
  private result: DeadlineResult | null = null;
  private body!: HTMLElement;
  /** Retour du lien de l'action vers la saisie : rouvrir l'autocomplétion. */
  private reopenAction = false;

  constructor(private plugin: AlexPlugin, caseFolder: string | null) {
    super(plugin.app);
    this.caseFolder = caseFolder;
    this.procFolder = defaultProc(plugin, caseFolder);
    this.rappels = defaultRappels(plugin.settings, "echeance", this.criticite);
  }

  async onOpen(): Promise<void> {
    [this.delais, this.actions] = await Promise.all([this.plugin.loadDelais(), this.plugin.loadActions()]);
    this.titleEl.setText("Nouvelle action");
    this.body = this.contentEl.createDiv();
    this.render();
  }

  private render(): void {
    const el = this.body;
    el.empty();
    const s = new Setting(el).setName("Dossier");
    caseField(this.plugin, s, this.caseFolder, (v) => {
      this.caseFolder = v;
      this.procFolder = defaultProc(this.plugin, v);
      this.render();
    });
    if (this.caseFolder) {
      const ps = new Setting(el).setName("Procédure").setDesc("Vide si l'échéance ne relève d'aucune procédure (ex. relance, prescription avant action).");
      procedureDropdown(this.app, this.plugin.settings, ps, this.caseFolder, this.procFolder, (v) => (this.procFolder = v));
    }

    const picked = actionOfValue(this.actions, this.action);
    const actionSetting = new Setting(el)
      .setName("Action")
      .setDesc(this.actions.length ? "Lien vers une action du catalogue (tape un code ou un libellé)." : `Catalogue des actions introuvable (${this.plugin.settings.actionsFolder}) : saisie libre.`);
    if (picked) {
      // action choisie : un lien (son libellé), pas le texte du lien ; un clic rouvre l'autocomplétion
      const chip = actionSetting.controlEl.createEl("a", { cls: "internal-link lcm-action-chip", text: picked.libelle || picked.code, href: "#" });
      chip.setAttr("title", `${picked.code} — cliquer pour choisir une autre action`);
      chip.onclick = (e) => {
        e.preventDefault();
        this.action = "";
        this.reopenAction = true;
        this.render();
      };
    } else
      actionSetting.addText((t) => {
        t.setPlaceholder("ex. CCLS").setValue(this.action).onChange((v) => (this.action = v.trim()));
        if (!this.action) window.setTimeout(() => {
          t.inputEl.focus(); // premier champ ; une fois l'action choisie, le curseur passe au libellé
          if (this.reopenAction) t.inputEl.dispatchEvent(new Event("input")); // retour depuis le lien : liste rouverte
          this.reopenAction = false;
        }, 0);
        new ActionSuggest(this.app, t.inputEl, () => this.actions, (a) => {
          // le lien est posé dans la valeur par l'autocomplétion (événement input) ; l'action choisie s'affiche comme
          // un lien (le nom de la note sera « <action> - <libellé> »)
          window.setTimeout(() => this.render(), 0);
        });
      });
    new Setting(el).setName("Libellé").addText((t) => {
      t.setPlaceholder("ex. Conclusions n°2").setValue(this.libelle).onChange((v) => (this.libelle = v));
      if (this.action) window.setTimeout(() => t.inputEl.focus(), 0);
    });

    new Setting(el).setName("Date").addDropdown((d) =>
      d
        .addOption("date", "Date connue")
        .addOption("calcul", "Calculer à partir d'un délai")
        .setValue(this.mode)
        .onChange((v) => {
          this.mode = v as "date" | "calcul";
          this.render();
        })
    );

    if (this.mode === "date") {
      const ds = new Setting(el).setName("Date de l'échéance");
      const warn = el.createDiv({ cls: "lcm-calc" });
      const showWarn = () => {
        warn.empty();
        const r = this.date ? nonWorkingReason(this.date, this.plugin.settings.alsaceMoselle) : null;
        if (r) warn.setText(`⚠ Le ${formatDate(this.date)} est un ${r}.`);
      };
      dateInput(ds, this.date, (v) => {
        this.date = v;
        showWarn();
      });
      showWarn();
    } else {
      new Setting(el).setName("Délai").addDropdown((d) => {
        d.addOption("", "Personnalisé");
        for (const x of this.delais) d.addOption(x.code, `${x.libelle} (${x.duree} ${x.unite})`);
        d.setValue(this.delaiCode).onChange((v) => {
          this.delaiCode = v;
          const x = this.delais.find((y) => y.code === v);
          if (x) {
            this.duree = x.duree;
            this.unite = x.unite;
            this.criticite = CRITICITES.includes(x.criticite) ? x.criticite : "fatale";
            this.rappels = defaultRappels(this.plugin.settings, "echeance", this.criticite);
            if (!this.libelle) this.libelle = x.libelle;
          }
          this.render();
        });
      });
      if (!this.delaiCode) {
        new Setting(el)
          .setName("Durée")
          .addText((t) => {
            t.inputEl.type = "number";
            t.setValue(String(this.duree)).onChange((v) => {
              this.duree = parseInt(v, 10);
              this.recompute();
            });
          })
          .addDropdown((d) =>
            d
              .addOptions({ jours: "jours", semaines: "semaines", mois: "mois", ans: "ans" })
              .setValue(this.unite)
              .onChange((v) => {
                this.unite = parseUnit(v) ?? "jours";
                this.recompute();
              })
          );
      }
      const x = this.delais.find((y) => y.code === this.delaiCode);
      const ds = new Setting(el).setName("Point de départ").setDesc(x?.depart ?? "Date de l'acte ou de l'événement qui fait courir le délai");
      dateInput(ds, this.depart, (v) => {
        this.depart = v;
        this.recompute();
      });
      el.createDiv({ cls: "lcm-calc", attr: { id: "lcm-calc" } });
      this.recompute();
    }

    let rappelsInput: HTMLInputElement | null = null;
    new Setting(el).setName("Criticité").addDropdown((d) => {
      for (const c of CRITICITES) d.addOption(c, c);
      d.setValue(this.criticite).onChange((v) => {
        this.criticite = v;
        this.rappels = defaultRappels(this.plugin.settings, "echeance", v);
        if (rappelsInput) rappelsInput.value = this.rappels.join(", ");
      });
    });
    new Setting(el).setName("Rappels (jours avant)").addText((t) => {
      rappelsInput = t.inputEl;
      t.setValue(this.rappels.join(", ")).onChange((v) => (this.rappels = parseNumberList(v)));
    });

    new Setting(el).addButton((b) => b.setButtonText("Créer").setCta().onClick(() => void this.submit()));
  }

  private recompute(): void {
    const box = this.body.querySelector("#lcm-calc");
    this.result = computeDeadline(this.depart, this.duree, this.unite, this.plugin.settings.alsaceMoselle);
    if (!box) return;
    box.empty();
    if (!this.result) {
      box.setText("Renseigne une durée et un point de départ.");
      return;
    }
    box.createEl("div", { text: `→ ${weekdayName(this.result.final)} ${formatDate(this.result.final)}`, cls: "lcm-calc-date" });
    box.createEl("div", { text: this.result.explication });
    box.createEl("div", { text: "Délais de distance non inclus. La note sera créée avec « date à vérifier ».", cls: "lcm-muted" });
  }

  private async submit(): Promise<void> {
    const computed = this.mode === "calcul";
    const date = computed ? this.result?.final ?? "" : normalizeDate(this.date) ?? "";
    if (!date) return void new Notice("Date de l'échéance manquante ou invalide.");
    if (!this.libelle.trim() && !this.action.trim()) return void new Notice("Action ou libellé manquant.");

    const fm = [
      "---",
      "type: echeance",
      `dossier: ${caseLink(this.caseFolder)}`,
      `procedure: ${procedureLink(this.caseFolder, this.procFolder)}`,
      `action: ${this.action ? q(this.action) : ""}`,
      `date: ${date}`,
      `point_de_depart: ${computed ? this.depart : ""}`,
      `criticite: ${this.criticite}`,
      `rappels: [${this.rappels.join(", ")}]`,
      `statut: ${STATUT_ECHEANCE.A_FAIRE}`,
      "fait_le:",
    ];
    if (computed) fm.push("date_a_verifier: true");
    // note sobre : pas de titre (le nom, libellé de l'action, suffit ; la date est dans les propriétés, l'explorateur
    // trie Agenda/ par `date` : src/ui/case-view.ts), ni section Notes ; les vues
    // Correspondance / Pièces sont ajoutées quand on en rattache une (src/actions/agenda-actions.ts)
    fm.push("---", "");
    if (computed && this.result) {
      fm.push(
        "> [!warning] Date calculée automatiquement, à vérifier",
        `> ${this.result.explication}.`,
        "> Délais de distance non inclus. Une fois vérifiée, lance la commande « Confirmer la date calculée ».",
        ""
      );
    }

    // « <action> - <libellé> » ; action saisie librement (hors catalogue) : son texte
    const free = this.action.trim() && !this.action.trim().startsWith("[[") ? { code: this.action.trim(), libelle: "", agenda: true } : null;
    const base = echeanceName(actionOfValue(this.actions, this.action) ?? free, this.libelle);
    const file = await createUniqueFile(this.app, agendaFolderFor(this.plugin.settings, this.caseFolder), base, fm.join("\n"));
    this.close();
    await openFile(this.app, file);
    this.plugin.scheduleSync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ---------------------------------------------------------------------------

export interface AudienceDefaults {
  caseFolder: string | null;
  procFolder?: string | null;
  objet?: string;
  date?: string;
  heure?: string;
  juridiction?: string;
  salle?: string;
  renvoiDe?: TFile;
}

export class AudienceModal extends Modal {
  private d: Required<Omit<AudienceDefaults, "renvoiDe">>;

  constructor(private plugin: AlexPlugin, defaults: AudienceDefaults, private onCreated?: (file: TFile, date: string) => Promise<void>) {
    super(plugin.app);
    const procFolder = defaults.procFolder !== undefined ? defaults.procFolder : defaultProc(plugin, defaults.caseFolder);
    this.d = {
      caseFolder: defaults.caseFolder,
      procFolder,
      objet: defaults.objet ?? "",
      date: defaults.date ?? "",
      heure: defaults.heure ?? "",
      juridiction: defaults.juridiction ?? this.caseJuridiction(defaults.caseFolder, procFolder),
      salle: defaults.salle ?? "",
    };
    this.renvoiDe = defaults.renvoiDe ?? null;
  }
  private renvoiDe: TFile | null;

  /** Juridiction de la procédure choisie ; à défaut, ancienne propriété `juridiction` du dossier. */
  private caseJuridiction(caseFolder: string | null, procFolder: string | null): string {
    if (!caseFolder) return "";
    const fromProc = procedureJuridiction(this.app, this.plugin.settings, caseFolder, procFolder);
    if (fromProc) return fromProc;
    const c = listCases(this.app, this.plugin.settings).find((x) => x.folder === caseFolder);
    const fm = c?.caseNote ? this.app.metadataCache.getFileCache(c.caseNote)?.frontmatter : undefined;
    return linkText(fm?.juridiction);
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText(this.renvoiDe ? "Renvoi : nouvelle audience" : "Nouvelle audience");
    if (!this.renvoiDe) {
      const s = new Setting(el).setName("Dossier");
      caseField(this.plugin, s, this.d.caseFolder, (v) => {
        this.d.caseFolder = v;
        this.d.procFolder = defaultProc(this.plugin, v);
        this.d.juridiction = this.caseJuridiction(v, this.d.procFolder);
        this.contentEl.empty();
        this.onOpen();
      });
    }
    // une audience relève toujours d'une procédure (aussi pour un renvoi d'une ancienne audience sans procédure)
    if (this.d.caseFolder) {
      const procs = listProcedures(this.app, this.plugin.settings, this.d.caseFolder);
      if (!procs.length) {
        el.createDiv({
          cls: "lcm-calc",
          text: "⚠ Ce dossier n'a aucune procédure. Une audience relève toujours d'une procédure (juridiction saisie, n° RG) : crée d'abord la procédure.",
        });
        new Setting(el).addButton((b) =>
          b
            .setButtonText("Créer la procédure…")
            .setCta()
            .onClick(() => {
              this.close();
              new NewProcedureModal(this.plugin, this.d.caseFolder).open();
            })
        );
        return;
      }
      if (!this.d.procFolder || !procs.some((p) => p.folder === this.d.procFolder)) {
        this.d.procFolder = (defaultProcedure(procs) ?? procs[0]).folder;
        this.d.juridiction = this.caseJuridiction(this.d.caseFolder, this.d.procFolder);
      }
      const ps = new Setting(el).setName("Procédure").setDesc("Obligatoire : la juridiction est reprise de la procédure.");
      procedureDropdown(
        this.app,
        this.plugin.settings,
        ps,
        this.d.caseFolder,
        this.d.procFolder,
        (v) => {
          this.d.procFolder = v;
          this.d.juridiction = this.caseJuridiction(this.d.caseFolder, v);
          if (jurInput) jurInput.value = this.d.juridiction;
        },
        false
      );
    }
    // listes du schéma (audience.objet : liste ouverte ; audience.juridiction : fiche de 60 Documentation/Juridictions)
    const objet = SCHEMA.audience.objet;
    addSuggestField(this.app, new Setting(el).setName("Objet"), {
      values: () => objet.values ?? [],
      value: this.d.objet,
      placeholder: "plaidoirie, mise en état, AOMP…",
      free: !!objet.open,
      onChange: (v) => (this.d.objet = v),
    });
    dateInput(new Setting(el).setName("Date"), this.d.date, (v) => (this.d.date = v));
    new Setting(el).setName("Heure").addText((t) => {
      t.inputEl.type = "time";
      t.setValue(this.d.heure).onChange((v) => (this.d.heure = v));
    });
    const jurSetting = new Setting(el).setName("Juridiction").setDesc("Reprise de la procédure ; à choisir parmi les juridictions.");
    const jurInput: HTMLInputElement = addCourtField(this.plugin, jurSetting, {
      value: this.d.juridiction,
      free: !!SCHEMA.audience.juridiction.allowText,
      onChange: (v) => (this.d.juridiction = v),
    });
    new Setting(el).setName("Salle").addText((t) => t.setValue(this.d.salle).onChange((v) => (this.d.salle = v)));
    new Setting(el).addButton((b) => b.setButtonText("Créer").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    const date = normalizeDate(this.d.date);
    if (!date) return void new Notice("Date d'audience manquante ou invalide.");
    if (!this.d.caseFolder) return void new Notice("Choisis un dossier.");
    if (!this.d.procFolder) return void new Notice("Une audience relève toujours d'une procédure : choisis-la (ou crée-la avec « Nouvelle procédure »).");
    const objet = this.d.objet.trim() || "audience";
    const jur = this.d.juridiction.trim();
    const lines = [
      "---",
      "type: audience",
      `dossier: ${caseLink(this.d.caseFolder)}`,
      `procedure: ${procedureLink(this.d.caseFolder, this.d.procFolder)}`,
      `date: ${date}`,
      `heure: ${this.d.heure ? q(this.d.heure) : ""}`,
      `juridiction: ${jur ? q(`[[${jur}]]`) : ""}`,
      `salle: ${this.d.salle ? q(this.d.salle) : ""}`,
      `objet: ${q(objet)}`,
      `rappels: [${this.plugin.settings.rappelsAudience.join(", ")}]`,
      `statut: ${STATUT_AUDIENCE.A_VENIR}`,
      "renvoi_au:",
    ];
    if (this.renvoiDe) lines.push(`renvoi_de: ${q(`[[${this.renvoiDe.basename}]]`)}`);
    lines.push(
      "---",
      "",
      `# ${objet.charAt(0).toUpperCase()}${objet.slice(1)}`,
      "",
      "## Préparation",
      "- [ ] Relire le dossier et les dernières écritures",
      "- [ ] Vérifier le bordereau de pièces",
      "- [ ] Prévenir le client",
      "",
      "## Compte rendu",
      ""
    );
    const base = sanitizeFileName(`${date} Audience - ${objet}`);
    const file = await createUniqueFile(this.app, agendaFolderFor(this.plugin.settings, this.d.caseFolder), base, lines.join("\n"));
    if (this.onCreated) await this.onCreated(file, date);
    this.close();
    await openFile(this.app, file);
    this.plugin.scheduleSync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

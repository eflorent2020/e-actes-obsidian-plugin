import { App, Modal, Notice, Setting, TFile, normalizePath } from "obsidian";
import type EActesPlugin from "../main";
import { createUniqueFile } from "../agenda";
import { renderFrontmatter } from "../schema";
import { catalogueCodes, catalogueFileName, catalogueFiles, parseCatalogueLinks } from "../catalogues";
import type { Tool } from "../mcp/protocol";
import { tool } from "../mcp/tools";
import { FICHE_ACTION, ficheMarkdownLink, isDecisionId, loadFiche, resolveSource } from "./fiche";
import { caOf, cityOf, declaredCodes, tjOf } from "./local";
import * as jl from "../mcp/judilibre";
import { fold } from "../references/parse";
import { PROCEDURE_NOTE } from "../schema";

/**
 * Fiches de jurisprudence du cabinet (catalogue « jurisprudence », 60 Documentation/Jurisprudence/) : une note par
 * décision, créée depuis Judilibre par la fenêtre « Nouvelle fiche de jurisprudence » ou par l'assistant (outil MCP
 * creer_fiche_jurisprudence). Une décision déjà en fiche n'est jamais recréée (propriété source_id). L'assistant
 * consulte ces fiches en premier : sans appel à PISTE.
 */

/** Fiche existante pour cette décision Judilibre, ou null. */
export function ficheOf(app: App, folder: string, sourceId: string): TFile | null {
  return catalogueFiles(app, folder).find((f) => app.metadataCache.getFileCache(f)?.frontmatter?.source_id === sourceId) ?? null;
}

export interface CreateResult {
  file: TFile;
  created: boolean;
  /** Matières saisies absentes du catalogue (ignorées). */
  unknown: string[];
}

/** Crée la fiche de la décision `input` (id, pourvoi, ECLI, RG ; Conseil d'État : numéro ou CETATEXT), ou renvoie celle qui existe déjà. */
export async function createFiche(plugin: EActesPlugin, input: string, matieres = "", commentaire = ""): Promise<CreateResult> {
  const { app, settings: s } = plugin;
  const client = plugin.droitMcp.client;
  const { source, id } = await resolveSource(client, input);
  const existing = ficheOf(app, s.jurisprudenceFolder, id);
  if (existing) return { file: existing, created: false, unknown: [] };
  const fiche = await loadFiche(client, source, id, commentaire);
  const { links, unknown } = parseCatalogueLinks(matieres, s.matieresFolder, catalogueCodes(app, s.matieresFolder));
  const fm = renderFrontmatter("jurisprudence", { ...fiche.values, matieres: links, tags: [] });
  const file = await createUniqueFile(app, normalizePath(s.jurisprudenceFolder), catalogueFileName(fiche.code), `${fm}\n${fiche.body}`);
  await plugin.log("info", "jurisprudence", `fiche créée : ${fiche.code}`);
  return { file, created: true, unknown };
}

/** Liens « fiche » du rapport de vérification des références (src/references/report.ts). */
export function ficheLinkFor(plugin: EActesPlugin): (id: string) => string {
  const vault = plugin.app.vault.getName();
  return (id) => ficheMarkdownLink(vault, id, ficheOf(plugin.app, plugin.settings.jurisprudenceFolder, id)?.path ?? null);
}

/**
 * Lien « créer la fiche » du rapport : obsidian://e-actes-fiche?vault=…&id=<identifiant Judilibre>. Crée la fiche
 * (ou trouve celle qui existe) et l'ouvre. Seul un identifiant Judilibre est accepté.
 */
export function registerJurisprudence(plugin: EActesPlugin): void {
  // identifiant Judilibre ou CETATEXT (Conseil d'État) seulement : un lien venu d'ailleurs ne peut rien faire d'autre
  plugin.registerObsidianProtocolHandler(FICHE_ACTION, async (params) => {
    if (!isDecisionId(params.id)) return void new Notice("Lien de fiche de jurisprudence invalide.");
    const notice = new Notice("Création de la fiche de jurisprudence…", 0);
    try {
      const r = await createFiche(plugin, params.id);
      notice.hide();
      new Notice(r.created ? "Fiche de jurisprudence créée." : "Cette décision a déjà sa fiche : ouverture.");
      await plugin.app.workspace.getLeaf(false).openFile(r.file);
    } catch (e) {
      notice.hide();
      new Notice(`Fiche non créée : ${(e as Error).message}`, 0);
      await plugin.log("error", "jurisprudence", "fiche non créée depuis le rapport", e);
    }
  });
}

/** Fenêtre « Nouvelle fiche de jurisprudence » : décision (numéro, ECLI, id) et matières. */
export class NewJurisprudenceModal extends Modal {
  private input = "";
  private matieres = "";
  private errorsEl!: HTMLElement;

  constructor(private plugin: EActesPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText("Nouvelle fiche de jurisprudence");
    new Setting(el)
      .setName("Décision")
      .setDesc("Numéro de pourvoi (18-19.080), ECLI, RG de cour d'appel (21/01234), identifiant Judilibre, ou décision du Conseil d'État (« CE 423456 », CETATEXT…).")
      .addText((t) => {
        t.onChange((v) => (this.input = v));
        window.setTimeout(() => t.inputEl.focus(), 0);
      });
    new Setting(el)
      .setName("Matières")
      .setDesc("Codes du catalogue des matières, séparés par des virgules (facultatif).")
      .addText((t) => t.onChange((v) => (this.matieres = v)));
    this.errorsEl = el.createDiv({ cls: "lcm-calc" });
    new Setting(el).addButton((b) => b.setButtonText("Créer la fiche").setCta().onClick(() => void this.submit()));
  }

  private async submit(): Promise<void> {
    this.errorsEl.empty();
    if (!this.input.trim()) return void this.errorsEl.createDiv({ text: "⚠ Indiquer la décision." });
    try {
      const r = await createFiche(this.plugin, this.input, this.matieres);
      this.close();
      if (!r.created) new Notice("Cette décision a déjà sa fiche : ouverture.");
      if (r.unknown.length) new Notice(`Matières inconnues, ignorées : ${r.unknown.join(", ")}`, 8000);
      await this.app.workspace.getLeaf(false).openFile(r.file);
    } catch (e) {
      this.errorsEl.createDiv({ text: `⚠ ${(e as Error).message}` });
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/**
 * Juridiction d'une procédure du coffre (`chemin` : la procédure, son _Procédure.md ou un fichier qu'elle contient)
 * ou désignée par son nom (`juridiction` : fiche de 50 Juridictions, ou nom libre) → nom et ville.
 */
function juridictionOf(plugin: EActesPlugin, chemin?: string, juridiction?: string): { name: string; ville?: string; codes: { ca: string | null; tj: string | null } } {
  const { app, settings: s } = plugin;
  const fmOf = (f: TFile) => app.metadataCache.getFileCache(f)?.frontmatter;
  const courtNote = (text: string): TFile | null => {
    const linked = app.metadataCache.getFirstLinkpathDest(text.replace(/^\[\[|\]\]$/g, "").split("|")[0], "");
    if (linked) return linked;
    return app.vault.getMarkdownFiles().find((f) => f.path.startsWith(`${normalizePath(s.courtsFolder)}/`) && fold(f.basename) === fold(text)) ?? null;
  };
  // codes Judilibre déclarés : fiche, juridiction parente, cour d'appel (de la fiche puis de la parente)
  const codesOf = (note: TFile | null) => {
    const fm = note ? fmOf(note) : undefined;
    const ref = (v: unknown) => (typeof v === "string" && v.trim() ? courtNote(v) : null);
    const parent = ref(fm?.juridiction_parente);
    const pfm = parent ? fmOf(parent) : undefined;
    const ca = ref(fm?.cour_appel) ?? ref(pfm?.cour_appel);
    return declaredCodes([fm?.code_judilibre, pfm?.code_judilibre, ca ? fmOf(ca)?.code_judilibre : undefined]);
  };
  if (chemin) {
    let f = app.vault.getAbstractFileByPath(normalizePath(chemin));
    let proc: TFile | null = null;
    for (let d = f instanceof TFile ? f.parent : f; d && d.path !== "/" && !proc; d = d.parent) {
      const n = app.vault.getAbstractFileByPath(`${d.path}/${PROCEDURE_NOTE}`);
      if (n instanceof TFile) proc = n;
    }
    if (!proc) throw new Error(`« ${chemin} » : aucune procédure (${PROCEDURE_NOTE}) trouvée.`);
    const link = String(fmOf(proc)?.juridiction ?? "").trim();
    if (!link) throw new Error("La procédure n'a pas de juridiction (propriété « juridiction »).");
    f = courtNote(link);
    const name = f instanceof TFile ? f.basename : link.replace(/^\[\[|\]\]$/g, "").split("|").pop()!;
    return { name, ville: f instanceof TFile ? String(fmOf(f)?.ville ?? "") : undefined, codes: codesOf(f instanceof TFile ? f : null) };
  }
  if (!juridiction?.trim()) throw new Error("Indiquer la procédure (chemin) ou la juridiction.");
  const note = courtNote(juridiction);
  return { name: note?.basename ?? juridiction, ville: note ? String(fmOf(note)?.ville ?? "") : undefined, codes: codesOf(note) };
}

/** Outil MCP creer_fiche_jurisprudence. */
export function jurisprudenceTools(plugin: EActesPlugin): Tool[] {
  return [
    tool<{ decision: string; matieres?: string; commentaire?: string }>(
      "creer_fiche_jurisprudence",
      "Créer une fiche de jurisprudence",
      `Enregistre une décision (Judilibre, ou Conseil d'État via Légifrance) comme fiche du cabinet dans ${plugin.settings.jurisprudenceFolder}/ (propriétés, sommaire, textes appliqués, texte intégral, lien), ou renvoie la fiche existante. À proposer pour une décision utile au cabinet ; les fiches se consultent ensuite sans appel à PISTE.`,
      {
        decision: { type: "string", required: true, description: "Identifiant Judilibre, numéro de pourvoi (18-19.080), ECLI, RG de cour d'appel, ou Conseil d'État : « CE 423456 » ou identifiant CETATEXT…" },
        matieres: { type: "string", description: "Codes du catalogue des matières, séparés par des virgules." },
        commentaire: { type: "string", description: "Apport de la décision pour le cabinet (section « Notes du cabinet »), sans nom de client." },
      },
      async (a) => {
        const r = await createFiche(plugin, a.decision, a.matieres ?? "", a.commentaire ?? "");
        const warn = r.unknown.length ? `\nMatières inconnues, ignorées : ${r.unknown.join(", ")}.` : "";
        return `${r.created ? "Fiche créée" : "Fiche déjà existante"} : ${r.file.path}${warn}`;
      }
    ),
    tool<{ question: string; procedure?: string; juridiction?: string; date_debut?: string; taille?: number }>(
      "jurisprudence_locale",
      "Jurisprudence locale",
      "Décisions de la cour d'appel et du tribunal judiciaire de la ville d'une procédure (ou d'une juridiction nommée) sur une question de droit : pratique locale des juges du fond. La procédure est lue dans le coffre ; seuls la juridiction (code Judilibre) et la question partent vers PISTE. Deux appels au plus (trois la première fois : liste des tribunaux). Question en mots-clés, sans nom ni fait du dossier.",
      {
        question: { type: "string", required: true, description: "Question de droit en mots-clés (ex. « prestation compensatoire durée du mariage »)." },
        procedure: { type: "string", description: "Chemin de la procédure dans le coffre (son dossier ou _Procédure.md) : sa juridiction est utilisée." },
        juridiction: { type: "string", description: "À défaut de procédure : nom de la fiche de juridiction (« JAF Lyon ») ou ville." },
        date_debut: { type: "string", date: true },
        taille: { type: "integer", minimum: 1, maximum: 20, description: "Décisions par juridiction (défaut 5)." },
      },
      async (a) => {
        const j = juridictionOf(plugin, a.procedure, a.juridiction);
        const ville = cityOf(j.name, j.ville);
        const client = plugin.droitMcp.client;
        // codes déclarés dans les fiches d'abord ; sinon déduits de la ville (taxonomie lue seulement si besoin)
        const tj = j.codes.tj ?? tjOf(ville, await jl.tribunauxJudiciaires(client));
        return jl.locale(client, { question: a.question, ville, ca: j.codes.ca ?? caOf(ville), tj, date_debut: a.date_debut, taille: a.taille });
      }
    ),
  ];
}

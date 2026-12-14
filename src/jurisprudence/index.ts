import { App, Modal, Notice, Setting, TFile, normalizePath } from "obsidian";
import type EActesPlugin from "../main";
import { createUniqueFile } from "../agenda";
import { renderFrontmatter } from "../schema";
import { catalogueCodes, catalogueFileName, catalogueFiles, parseCatalogueLinks } from "../catalogues";
import type { Tool } from "../mcp/protocol";
import { tool } from "../mcp/tools";
import { FICHE_ACTION, buildFiche, fetchDecision, ficheMarkdownLink, isDecisionId, resolveDecisionId } from "./fiche";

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

/** Crée la fiche de la décision `input` (id, pourvoi, ECLI, RG), ou renvoie celle qui existe déjà. */
export async function createFiche(plugin: EActesPlugin, input: string, matieres = "", commentaire = ""): Promise<CreateResult> {
  const { app, settings: s } = plugin;
  const client = plugin.droitMcp.client;
  const id = await resolveDecisionId(client, input);
  const existing = ficheOf(app, s.jurisprudenceFolder, id);
  if (existing) return { file: existing, created: false, unknown: [] };
  const fiche = buildFiche(await fetchDecision(client, id), commentaire);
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
      .setDesc("Numéro de pourvoi (18-19.080), ECLI, RG de cour d'appel (21/01234) ou identifiant Judilibre.")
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

/** Outil MCP creer_fiche_jurisprudence. */
export function jurisprudenceTools(plugin: EActesPlugin): Tool[] {
  return [
    tool<{ decision: string; matieres?: string; commentaire?: string }>(
      "creer_fiche_jurisprudence",
      "Créer une fiche de jurisprudence",
      `Enregistre une décision de Judilibre comme fiche du cabinet dans ${plugin.settings.jurisprudenceFolder}/ (propriétés, sommaire, textes appliqués, texte intégral, lien), ou renvoie la fiche existante. À proposer pour une décision utile au cabinet ; les fiches se consultent ensuite sans appel à PISTE.`,
      {
        decision: { type: "string", required: true, description: "Identifiant Judilibre, numéro de pourvoi (18-19.080), ECLI ou RG de cour d'appel." },
        matieres: { type: "string", description: "Codes du catalogue des matières, séparés par des virgules." },
        commentaire: { type: "string", description: "Apport de la décision pour le cabinet (section « Notes du cabinet »), sans nom de client." },
      },
      async (a) => {
        const r = await createFiche(plugin, a.decision, a.matieres ?? "", a.commentaire ?? "");
        const warn = r.unknown.length ? `\nMatières inconnues, ignorées : ${r.unknown.join(", ")}.` : "";
        return `${r.created ? "Fiche créée" : "Fiche déjà existante"} : ${r.file.path}${warn}`;
      }
    ),
  ];
}

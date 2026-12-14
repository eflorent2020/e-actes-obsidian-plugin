import { Modal, Notice, Setting, normalizePath } from "obsidian";
import type EActesPlugin from "../main";
import { createUniqueFile, sanitizeFileName } from "../agenda";
import { todayISO } from "../dates";
import { renderFrontmatter } from "../schema";
import { catalogueFiles } from "../catalogues";
import { estimatedCalls, verifyReferences } from "./verify";
import { DelaiInfo, delaiRow, renderDelaisReport, uniqueRefs } from "./delais-report";

/**
 * Commande « Contrôler les fondements du catalogue des délais » : chaque délai de 60 Documentation/Délais, ses
 * articles vérifiés dans Légifrance (version actuelle) ; rapport dans une note « AAAA-MM-JJ Contrôle des fondements
 * des délais » de 60 Documentation. Les délais ne sont jamais modifiés (le calcul des échéances en dépend).
 */

/** Délais du catalogue (notes `type: delai`). */
export function catalogueDelais(plugin: EActesPlugin): DelaiInfo[] {
  const { app, settings: s } = plugin;
  return catalogueFiles(app, s.delaisFolder)
    .map((f) => ({ f, fm: app.metadataCache.getFileCache(f)?.frontmatter }))
    .filter(({ fm }) => fm?.type === "delai")
    .map(({ f, fm }) => ({ path: f.path, code: String(fm?.code ?? f.basename), libelle: String(fm?.libelle ?? ""), fondement: String(fm?.fondement ?? "") }));
}

export class CheckDelaisModal extends Modal {
  constructor(private plugin: EActesPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText("Contrôler les fondements des délais");
    const delais = catalogueDelais(this.plugin);
    const refs = uniqueRefs(delais);
    const empty = delais.filter((d) => !d.fondement.trim()).length;
    el.createEl("p", { text: `${delais.length} délai(s) dans ${this.plugin.settings.delaisFolder} ; ${refs.length} article(s) distinct(s) cité(s)${empty ? ` ; ${empty} délai(s) sans fondement` : ""}.` });
    el.createEl("p", {
      cls: "setting-item-description",
      text: `Chaque article est vérifié une fois dans Légifrance (version en vigueur aujourd'hui) : ${estimatedCalls(refs)} appel(s) au plus, moins si déjà en cache. Le rapport est créé dans 60 Documentation ; les délais ne sont pas modifiés.`,
    });
    new Setting(el).addButton((b) => b.setButtonText("Contrôler et créer le rapport").setCta().onClick(() => void this.run(delais)));
  }

  private async run(delais: DelaiInfo[]): Promise<void> {
    this.close();
    const p = this.plugin;
    const notice = new Notice("Contrôle des délais…", 0);
    try {
      const refs = uniqueRefs(delais);
      const date = todayISO();
      const verdicts = await verifyReferences(p.droitMcp.client, refs, { date, onProgress: (d, t) => notice.setMessage(`Contrôle des délais… ${d}/${t} article(s)`) });
      const rows = delais.map((d) => delaiRow(d, verdicts));
      const now = new Date();
      const report = renderDelaisReport(rows, { date, checkedAt: `${date} à ${String(now.getHours()).padStart(2, "0")}h${String(now.getMinutes()).padStart(2, "0")}`, articles: refs.length });
      const title = sanitizeFileName(`${date} Contrôle des fondements des délais`);
      const doc = p.settings.delaisFolder.split("/").slice(0, -1).join("/") || "60 Documentation";
      const fm = renderFrontmatter("documentation", { tags: ["controle-delais"] });
      const file = await createUniqueFile(p.app, normalizePath(doc), title, `${fm}\n# ${title}\n\n${report}\n`);
      notice.hide();
      await p.log("info", "references", `contrôle des délais : ${rows.length} délai(s), ${refs.length} article(s)`);
      await p.app.workspace.getLeaf(false).openFile(file);
    } catch (e) {
      notice.hide();
      new Notice(`Contrôle impossible : ${(e as Error).message}`, 0);
      await p.log("error", "references", "contrôle des délais impossible", e);
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

import { App, Modal, Notice, Setting, TFile, normalizePath, requestUrl } from "obsidian";
import type EActesPlugin from "../main";
import { inFolder } from "../agenda";
import { todayISO } from "../dates";
import { fold } from "../references/parse";
import { createCourt } from "../annuaire";
import { caOf, tjOf } from "../jurisprudence/local";
import * as jl from "../mcp/judilibre";
import { AnnuaireRecord, OfficialCourt, departementQueries, normalizeDepartement, ressortOf, searchQuery, toOfficialCourt } from "./annuaire-officiel";

/**
 * Fiches de juridiction depuis l'annuaire officiel (annuaire-officiel.ts) :
 *  - « Nouvelle juridiction » : recherche par nom, la fiche est préremplie (NewCourtModal, src/annuaire.ts) ;
 *  - « Importer les juridictions d'un département » : toutes les juridictions du département (et les cours d'appel de
 *    leur ressort), cochées ; une fiche existante (même identifiant, même nom, ou nom officiel en alias) est
 *    seulement COMPLÉTÉE (propriétés vides remplies, rien n'est écrasé).
 * Code Judilibre : déduit pour une cour d'appel ; pour un tribunal judiciaire, lu dans la taxonomie Judilibre si
 * PISTE est configuré (sinon laissé vide).
 */

async function getJson(url: string): Promise<{ results?: AnnuaireRecord[]; message?: string }> {
  const r = await requestUrl({ url, method: "GET", throw: false });
  if (r.status !== 200) throw new Error(`annuaire officiel : HTTP ${r.status}`);
  return r.json;
}

const officials = (d: { results?: AnnuaireRecord[] }) => (d.results ?? []).map(toOfficialCourt).filter((c): c is OfficialCourt => !!c);

/** Juridictions dont le nom contient les mots saisis. */
export async function searchOfficial(text: string): Promise<OfficialCourt[]> {
  return officials(await getJson(searchQuery(text)));
}

/** Cours d'appel et cours administratives d'appel (avec leur ressort), chargées une fois par session. */
let coursCache: Promise<OfficialCourt[]> | null = null;
export function allCours(): Promise<OfficialCourt[]> {
  coursCache ??= getJson(departementQueries("01").cours).then(officials);
  coursCache.catch(() => (coursCache = null));
  return coursCache;
}

/** Juridictions d'un département, plus la cour (d'appel / administrative d'appel) du ressort de chacune. */
export async function departementCourts(dep: string): Promise<{ courts: OfficialCourt[]; cours: OfficialCourt[] }> {
  const [local, cours] = await Promise.all([getJson(departementQueries(dep).courts).then(officials), allCours()]);
  const ressorts = new Map<string, OfficialCourt>();
  for (const c of local) {
    const r = ressortOf(c, cours);
    if (r) ressorts.set(r.id, r);
  }
  const sorted = [...ressorts.values(), ...local].sort((a, b) => a.court.localeCompare(b.court, "fr"));
  return { courts: sorted, cours };
}

/** Code Judilibre « tjNNNNN » d'un tribunal judiciaire (taxonomie lue une fois), ou "" (PISTE absent, erreur). */
async function tjCode(plugin: EActesPlugin, c: OfficialCourt, cache: { tax?: Record<string, unknown> | null }): Promise<string> {
  if (c.serviceType !== "tgi" || !plugin.settings.pisteClientId) return "";
  try {
    if (cache.tax === undefined) cache.tax = await jl.tribunauxJudiciaires(plugin.droitMcp.client);
    return (cache.tax && tjOf(c.ville, cache.tax)) || "";
  } catch {
    cache.tax = null;
    return "";
  }
}

/** Propriétés de la fiche d'une juridiction officielle ; `courName` : nom de la fiche de la cour du ressort. */
export async function officialValues(plugin: EActesPlugin, c: OfficialCourt, courName: string | null, cache: { tax?: Record<string, unknown> | null } = {}): Promise<Record<string, unknown>> {
  const judilibre = c.serviceType === "cour_appel" ? caOf(c.ville) ?? "" : await tjCode(plugin, c, cache);
  return {
    type_juridiction: c.type_juridiction,
    ...(c.serviceType === "te" ? { formation: "tribunal pour enfants" } : {}),
    cour_appel: courName ? `[[${courName}]]` : "",
    ville: c.ville,
    code_insee: c.code_insee,
    telephone: c.telephone,
    email: c.email,
    site_internet: c.site_internet,
    horaires: c.horaires,
    communication: c.communication,
    id_annuaire: c.id,
    code_judilibre: judilibre,
    mis_a_jour_le: todayISO(),
    alias: [c.nom],
  };
}

/** Fiche existante d'une juridiction officielle : même `id_annuaire`, même nom (usuel ou officiel), ou alias. */
export function existingCourt(app: App, courtsFolder: string, c: OfficialCourt): TFile | null {
  const root = normalizePath(courtsFolder);
  const names = new Set([fold(c.nom), fold(c.court)]);
  for (const f of app.vault.getMarkdownFiles()) {
    if (!inFolder(f.path, root)) continue;
    const fm = app.metadataCache.getFileCache(f)?.frontmatter ?? {};
    if (fm.id_annuaire === c.id || names.has(fold(f.basename))) return f;
    const alias = Array.isArray(fm.alias) ? fm.alias : [];
    if (alias.some((a: unknown) => names.has(fold(String(a))))) return f;
  }
  return null;
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);

/** Complète une fiche existante : seules les propriétés vides sont remplies ; le nom officiel est ajouté aux alias. */
async function completeCourt(app: App, file: TFile, values: Record<string, unknown>): Promise<void> {
  await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(values)) {
      if (k === "alias") {
        const cur = Array.isArray(fm.alias) ? fm.alias.map(String) : [];
        for (const a of v as string[]) if (!cur.some((x) => fold(x) === fold(a))) cur.push(a);
        fm.alias = cur;
      } else if (k === "mis_a_jour_le") fm[k] = v;
      else if (isEmpty(fm[k]) && !isEmpty(v)) fm[k] = v;
    }
  });
}

/** Fenêtre « Importer les juridictions d'un département ». */
export class ImportDepartementModal extends Modal {
  private dep = "";
  private rows: { c: OfficialCourt; existing: TFile | null; checked: boolean }[] = [];
  private cours: OfficialCourt[] = [];
  private listEl!: HTMLElement;

  constructor(private plugin: EActesPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    const el = this.contentEl;
    this.titleEl.setText("Importer les juridictions d'un département");
    el.createEl("p", {
      cls: "setting-item-description",
      text: "Annuaire officiel de l'administration (Service-Public.fr) : seul le numéro du département est envoyé. L'annuaire ne donne pas l'adresse des juridictions : à compléter dans chaque fiche.",
    });
    new Setting(el)
      .setName("Département")
      .setDesc("ex. 69, 01, 2A, 974")
      .addText((t) => {
        t.setPlaceholder("69").onChange((v) => (this.dep = v));
        t.inputEl.addEventListener("keydown", (e) => e.key === "Enter" && void this.load());
        window.setTimeout(() => t.inputEl.focus(), 0);
      })
      .addButton((b) => b.setButtonText("Chercher").onClick(() => void this.load()));
    this.listEl = el.createDiv();
  }

  private async load(): Promise<void> {
    const dep = normalizeDepartement(this.dep);
    this.listEl.empty();
    if (!dep) return void this.listEl.createDiv({ text: "⚠ Département invalide (ex. 69, 01, 2A, 974)." });
    this.listEl.createDiv({ text: "Recherche dans l'annuaire officiel…" });
    try {
      const { courts, cours } = await departementCourts(dep);
      this.cours = cours;
      this.rows = courts.map((c) => {
        const existing = existingCourt(this.app, this.plugin.settings.courtsFolder, c);
        return { c, existing, checked: true };
      });
      this.render(dep);
    } catch (e) {
      this.listEl.empty();
      this.listEl.createDiv({ text: `⚠ ${(e as Error).message}` });
    }
  }

  private render(dep: string): void {
    this.listEl.empty();
    if (!this.rows.length) return void this.listEl.createDiv({ text: `Aucune juridiction trouvée pour le département ${dep}.` });
    for (const r of this.rows) {
      new Setting(this.listEl)
        .setName(r.c.court)
        .setDesc(`${r.c.nom} · ${r.existing ? `compléter la fiche « ${r.existing.basename} » (rien n'est écrasé)` : "nouvelle fiche"}`)
        .addToggle((t) => t.setValue(r.checked).onChange((v) => (r.checked = v)));
    }
    new Setting(this.listEl).addButton((b) =>
      b
        .setButtonText("Importer")
        .setCta()
        .onClick(() => void this.run())
    );
  }

  private async run(): Promise<void> {
    const rows = this.rows.filter((r) => r.checked);
    this.close();
    if (!rows.length) return;
    const notice = new Notice(`Import des juridictions : 0 / ${rows.length}…`, 0);
    const cache: { tax?: Record<string, unknown> | null } = {};
    // nom de fiche de chaque cour (existante ou créée dans cet import), pour le lien `cour_appel`
    const nameOf = (c: OfficialCourt) => existingCourt(this.app, this.plugin.settings.courtsFolder, c)?.basename ?? c.court;
    let created = 0;
    let completed = 0;
    const errors: string[] = [];
    const ordered = [...rows].sort((a, b) => Number(b.c.ressort.length > 0) - Number(a.c.ressort.length > 0)); // cours d'abord
    for (const [i, r] of ordered.entries()) {
      try {
        const ressort = ressortOf(r.c, this.cours);
        const values = await officialValues(this.plugin, r.c, ressort ? nameOf(ressort) : null, cache);
        const existing = existingCourt(this.app, this.plugin.settings.courtsFolder, r.c);
        if (existing) {
          await completeCourt(this.app, existing, values);
          completed++;
        } else {
          await createCourt(this.plugin, { name: r.c.court, values });
          created++;
        }
      } catch (e) {
        errors.push(`${r.c.court} : ${(e as Error).message}`);
      }
      notice.setMessage(`Import des juridictions : ${i + 1} / ${rows.length}…`);
    }
    notice.hide();
    await this.plugin.log(errors.length ? "warn" : "info", "juridictions", `import : ${created} créée(s), ${completed} complétée(s)${errors.length ? ` ; échecs : ${errors.join(" ; ")}` : ""}`);
    new Notice(`Juridictions : ${created} fiche(s) créée(s), ${completed} complétée(s)${errors.length ? `, ${errors.length} échec(s) (journal.log)` : ""}. Adresses à compléter.`, 10000);
    this.plugin.scheduleSync();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

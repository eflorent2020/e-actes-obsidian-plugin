import { App, Notice, normalizePath } from "obsidian";
import type FallkastenPlugin from "../main";
import type { LcmSettings } from "../settings";
import { PEOPLE_FOLDERS } from "../annuaire";
import { vocabTokens } from "../vocabulaire";
import agendaBase from "./templates/Agenda.base";
import audiencesBase from "./templates/Audiences.base";
import correspondanceBase from "./templates/Correspondance.base";
import echeancesBase from "./templates/Échéances.base";
import proceduresBase from "./templates/Procédures.base";
import roleBase from "./templates/Rôle.base";
import delaisMd from "./templates/Délais.md";
import { parseDelais } from "../agenda";
import { CATALOGUES, catalogueBasePath, catalogueFileName, delaiBody } from "../catalogues";
import { renderFrontmatter } from "../schema";

/**
 * Structure « système » du coffre : dossiers racine numérotés et leur contenu par défaut.
 *
 * Au démarrage (et par la commande « Initialiser la structure du coffre »), tout élément ABSENT est créé ; rien
 * d'existant n'est jamais modifié, déplacé ni écrasé. Sur un coffre vide, le plugin installe donc l'arborescence
 * complète ; sur un coffre existant, il ne rajoute que ce qui manque.
 *
 * Les chemins viennent des réglages (un dossier renommé est suivi). Les modèles sont de vrais fichiers dans
 * `templates/` (embarqués dans main.js) ; `{{casesFolder}}` et `{{officeFolder}}` y sont remplacés par les réglages.
 * « 70 Archives » : le dossier et ses sous-dossiers vides (Agenda Cabinet, Dossiers, Personnes/<catégories>) ;
 * jamais de fichier dedans (règle 2 d'AGENTS.md).
 */

export interface InitItem {
  kind: "folder" | "file";
  path: string;
  content?: string;
  /**
   * Contenu de départ : créé seulement si ce dossier vient d'être créé dans la même passe (coffre neuf, dossier
   * absent). Un élément que l'utilisateur a supprimé n'est donc jamais recréé au démarrage suivant.
   */
  seedOf?: string;
}

/**
 * Délais de départ (une note chacun) : lignes du tableau du modèle templates/Délais.md (catalogue d'origine, à vérifier).
 * (fonction pure)
 */
export function delaiSeeds(): { name: string; content: string }[] {
  return parseDelais(delaisMd).map((d) => {
    const v = { code: d.code, libelle: d.libelle, duree: d.duree, unite: d.unite, depart: d.depart, criticite: d.criticite, fondement: d.fondement, tags: [] };
    return { name: catalogueFileName(d.code), content: `${renderFrontmatter("delai", v, false)}\n\n${delaiBody(v)}` };
  });
}

/** Tableaux de bord créés à côté de celui de l'agenda (nom de fichier → modèle). */
const DASHBOARDS: [string, string][] = [
  ["Rôle.base", roleBase],
  ["Procédures.base", proceduresBase],
  ["Échéances.base", echeancesBase],
  ["Audiences.base", audiencesBase],
  ["Correspondance.base", correspondanceBase],
];

/** Sous-dossiers de la documentation (créés vides). */
export const DOCUMENTATION_SUBFOLDERS = ["Modèles"];

/** Sous-dossiers des archives (créés vides ; le contenu y est déplacé par l'utilisateur ou sur sa demande). */
export const ARCHIVE_SUBFOLDERS = ["Agenda Cabinet", "Dossiers", "Personnes"];

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

/**
 * Remplace les variables d'un modèle : `{{clé}}` par la valeur du réglage, `{{STATUT_ECHEANCE.A_FAIRE}}` par la
 * valeur du vocabulaire (src/vocabulaire.ts). Une variable inconnue reste telle quelle. (fonction pure)
 */
export function renderTemplate(t: string, s: LcmSettings): string {
  const vocab = vocabTokens();
  return t.replace(/\{\{([\w.]+)\}\}/g, (m, k: string) => {
    if (k in vocab) return vocab[k];
    const v = (s as unknown as Record<string, unknown>)[k];
    return typeof v === "string" ? v : m;
  });
}

/** Liste ordonnée (parents d'abord) des dossiers et fichiers système attendus. (fonction pure) */
export function vaultSpec(s: LcmSettings): InitItem[] {
  const n = (p: string) => normalizePath(p);
  const items: InitItem[] = [];
  const folder = (p: string) => p && items.push({ kind: "folder", path: n(p) });
  const file = (p: string, t: string) => items.push({ kind: "file", path: n(p), content: renderTemplate(t, s) });

  folder(s.inboxFolder);
  folder(s.casesFolder);

  const dash = dirOf(n(s.sidebarDashboard)) || "20 Tableaux de bord";
  folder(dash);
  file(s.sidebarDashboard, agendaBase);
  for (const [name, t] of DASHBOARDS) file(`${dash}/${name}`, t);

  folder(s.officeFolder);

  folder(s.peopleFolder);
  for (const { folder: sub } of PEOPLE_FOLDERS) folder(`${s.peopleFolder}/${sub}`);

  folder(s.courtsFolder);

  const doc = dirOf(n(s.delaisFolder)) || "60 Documentation";
  folder(doc);
  for (const sub of DOCUMENTATION_SUBFOLDERS) folder(`${doc}/${sub}`);
  // catalogues (src/catalogues.ts : actions, délais, fiches de personnes) : le dossier et sa vue .base à côté ;
  // délais de départ seulement dans un dossier neuf (les actions viennent de l'import REDACTES ou de la saisie)
  for (const c of CATALOGUES) {
    const dir = n(c.folder(s) || "");
    if (!dir || dir === "/") continue;
    folder(dir);
    file(catalogueBasePath(dir), c.baseTemplate.split("{{catalogueFolder}}").join(dir));
    if (c.id === "delais") for (const d of delaiSeeds()) items.push({ kind: "file", path: n(`${dir}/${d.name}.md`), content: d.content, seedOf: dir });
  }

  folder(s.archivesFolder);
  for (const sub of ARCHIVE_SUBFOLDERS) folder(`${s.archivesFolder}/${sub}`);
  for (const { folder: sub } of PEOPLE_FOLDERS) folder(`${s.archivesFolder}/Personnes/${sub}`);

  // dédoublonne (deux réglages peuvent désigner le même dossier) en gardant le premier
  const seen = new Set<string>();
  return items.filter((it) => !seen.has(it.path.toLowerCase()) && seen.add(it.path.toLowerCase()));
}

/** Crée les éléments absents. Renvoie les chemins créés et les échecs (jamais d'exception). */
export async function ensureVaultStructure(app: App, s: LcmSettings): Promise<{ created: string[]; failed: string[] }> {
  const created: string[] = [];
  const failed: string[] = [];
  const exists = (p: string) => app.vault.getAbstractFileByPath(p) !== null;
  const createdNow = new Set<string>();
  for (const it of vaultSpec(s)) {
    if (exists(it.path)) continue;
    if (it.seedOf && !createdNow.has(it.seedOf)) continue; // contenu de départ : seulement dans un dossier neuf
    try {
      // parents manquants (chemin de réglage imbriqué) : créés au passage
      const parts = it.path.split("/");
      for (let i = 1; i < parts.length; i++) {
        const parent = parts.slice(0, i).join("/");
        if (!exists(parent)) {
          await app.vault.createFolder(parent);
          created.push(parent + "/");
        }
      }
      if (it.kind === "folder") {
        await app.vault.createFolder(it.path);
        createdNow.add(it.path);
      }
      else await app.vault.create(it.path, it.content ?? "");
      created.push(it.kind === "folder" ? it.path + "/" : it.path);
    } catch (e) {
      // ex. même nom avec une autre casse sous Windows : on n'écrase rien
      failed.push(`${it.path} (${(e as Error).message})`);
    }
  }
  return { created, failed };
}

/** Commande + lancement (appelé par main.ts après la réparation des réglages). */
export class VaultInit {
  constructor(private plugin: FallkastenPlugin) {}

  register(): void {
    this.plugin.addCommand({
      id: "initialiser-structure",
      name: "Initialiser la structure du coffre (dossiers système manquants)",
      callback: () => void this.run(true),
    });
  }

  /** `verbose` : notice même si rien n'a été créé (commande). */
  async run(verbose: boolean): Promise<void> {
    const p = this.plugin;
    const { created, failed } = await ensureVaultStructure(p.app, p.settings);
    if (created.length) await p.log("info", "structure", `créé : ${created.join(" ; ")}`);
    if (failed.length) await p.log("warn", "structure", `non créé : ${failed.join(" ; ")}`);
    if (created.length || failed.length) {
      const lines = [
        created.length ? `${created.length} élément(s) créé(s) :\n${created.map((c) => `• ${c}`).join("\n")}` : "",
        failed.length ? `Non créé(s) :\n${failed.map((f) => `• ${f}`).join("\n")}` : "",
      ].filter(Boolean);
      new Notice(`Fallkasten : structure du coffre\n${lines.join("\n")}`, failed.length ? 0 : 12000);
    } else if (verbose) {
      new Notice("Fallkasten : structure du coffre complète, rien à créer.");
    }
  }
}

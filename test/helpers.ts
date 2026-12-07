import type { AgendaItem } from "../src/agenda";
import type { TFile } from "obsidian";

/** Élément d'agenda de test : valeurs neutres, à surcharger. */
export function agendaItem(over: Partial<AgendaItem> & { path?: string }): AgendaItem {
  const { path = "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/x.md", ...rest } = over;
  return {
    file: { path } as unknown as TFile,
    kind: "echeance",
    date: null,
    titre: "Titre",
    statut: "",
    criticite: "importante",
    nature: "",
    rappels: [],
    caseFolder: "2026-014 Dupont c. Dupont",
    caseLabel: "2026-014",
    procedure: "",
    heure: "",
    juridiction: "",
    salle: "",
    aVerifier: false,
    debutAlerte: null,
    prochainRappel: null,
    ...rest,
  };
}

// ---------------------------------------------------------------- coffre factice (contrôles, création de notes…)

import { TFile as TFileClass, TFolder as TFolderClass } from "obsidian";
import type { App } from "obsidian";

/** Note (avec propriétés) ou fichier (sans) d'un coffre factice. */
export type FakeEntry = { fm?: Record<string, unknown> };

/**
 * Coffre factice : arborescence TFile / TFolder (parent, children) déduite des chemins, `metadataCache` qui
 * renvoie les propriétés données et résout les liens comme Obsidian (chemin exact, chemin + .md, puis nom de note).
 */
export function fakeVault(entries: Record<string, FakeEntry>): { app: App; file: (path: string) => TFile } {
  const folders = new Map<string, TFolderClass>();
  const files = new Map<string, TFileClass & { fm?: Record<string, unknown> }>();
  const folder = (path: string): TFolderClass => {
    const known = folders.get(path);
    if (known) return known;
    const name = path.split("/").pop() ?? "";
    const f = Object.assign(new TFolderClass(), { path, name, children: [] as unknown[] }) as TFolderClass & { children: unknown[]; parent?: TFolderClass };
    folders.set(path, f);
    if (path) {
      const parent = folder(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
      f.parent = parent;
      (parent as unknown as { children: unknown[] }).children.push(f);
    }
    return f;
  };
  for (const [path, e] of Object.entries(entries)) {
    const name = path.split("/").pop() ?? "";
    const dot = name.lastIndexOf(".");
    const parent = folder(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
    const f = Object.assign(new TFileClass(), { path, name, basename: dot > 0 ? name.slice(0, dot) : name, extension: dot > 0 ? name.slice(dot + 1) : "", parent, fm: e.fm });
    files.set(path, f);
    (parent as unknown as { children: unknown[] }).children.push(f);
  }
  const resolve = (link: string): TFileClass | null =>
    files.get(link) ?? files.get(`${link}.md`) ?? [...files.values()].find((f) => f.path.endsWith(`/${link}.md`) || f.path.endsWith(`/${link}`) || f.basename === link) ?? null;
  const app = {
    vault: {
      getMarkdownFiles: () => [...files.values()].filter((f) => f.extension === "md"),
      getAbstractFileByPath: (p: string) => files.get(p) ?? folders.get(p) ?? null,
    },
    metadataCache: {
      getFileCache: (f: { fm?: Record<string, unknown> }) => (f.fm ? { frontmatter: f.fm } : null),
      getFirstLinkpathDest: (link: string) => resolve(link),
    },
  } as unknown as App;
  return { app, file: (p: string) => files.get(p) as unknown as TFile };
}

# Architecture technique : export DOCX professionnel pour Obsidian

Avec tes choix, je partirais sur une architecture DOCX-first, éditable nativement dans Microsoft Word, avec Pandoc comme moteur complémentaire de conversion.

L'objectif n'est pas de reproduire une capture visuelle de ta note Obsidian dans Word. Il est de produire un véritable document bureautique professionnel :

- Titres reconnus par Word (Heading 1, Heading 2, etc.).
- Sommaire automatique et navigation par sections.
- Tableaux Word réellement éditables.
- Images intégrées au document.
- En-têtes et pieds de page personnalisables.
- Numérotation automatique des pages.
- Styles Word cohérents et modifiables.
- Équations, blocs de code et callouts convertis intelligemment.
- Possibilité de modifier entièrement le résultat dans Word ou LibreOffice.

Je recommande une architecture avec trois niveaux :

1. Obsidian Adapter : récupère et prépare le contenu réel de la note.
2. Document Intermediate Representation (IR) : transforme la note en document structuré indépendant du format final.
3. Export Engines : génèrent le DOCX et le PDF à partir de cette représentation.

Le point essentiel est de ne pas faire dépendre le moteur DOCX du HTML généré par Obsidian. Le HTML restera principalement destiné au PDF.

## 1. Choix technologiques

Je retiendrais cette stack :

| Couche | Technologie | Rôle |
| --- | --- | --- |
| Plugin | TypeScript | Architecture générale |
| API Obsidian | `obsidian` | Accès au Vault et aux notes |
| Prétraitement | TypeScript | Résolution des syntaxes Obsidian |
| Modèle intermédiaire | AST personnalisé | Structure commune |
| DOCX principal | Pandoc | Conversion professionnelle |
| DOCX complémentaire | `docx` npm | Génération et enrichissement natifs |
| PDF | Electron | HTML → PDF |
| Métadonnées PDF | `pdf-lib` | Bookmarks et métadonnées |
| Validation | Vitest | Tests unitaires et intégration |

Documentation :

- [Obsidian Developer Documentation](<https://docs.obsidian.md/?utm_source=chatgpt.com>)
- [Pandoc User's Guide](<https://pandoc.org/MANUAL.html?utm_source=chatgpt.com>)
- [docx – Documentation TypeScript](<https://docx.js.org/?utm_source=chatgpt.com>)
- [pdf-lib](<https://www.npmjs.com/package/pdf-lib?utm_source=chatgpt.com>)

### Pourquoi Pandoc comme moteur principal DOCX ?

Pandoc possède un avantage important : il sait générer un DOCX à partir d'une structure Markdown enrichie, avec un modèle Word de référence.

Son paramètre `--reference-doc` permet de reprendre les styles, les marges, le format de page et les propriétés du document Word. Tu peux donc concevoir un véritable modèle Word professionnel, que tes utilisateurs pourront personnaliser.

Pandoc User’s Guide

+1

Je ferais cependant une distinction :

- Pandoc : moteur principal de génération DOCX.
- docx npm : moteur TypeScript complémentaire pour des fonctionnalités spécifiques ou des documents construits directement en objets Word.

Je ne chercherais pas à faire systématiquement passer chaque document par les deux moteurs. Cela ajouterait de la complexité sans bénéfice systématique.

## 2. Architecture détaillée

Voici l'organisation que je recommande pour le projet.

text

```text
obsidian-rich-export/
│
├── manifest.json
├── package.json
├── esbuild.config.mjs
├── tsconfig.json
│
├── src/
│   ├── main.ts
│   │
│   ├── core/
│   │   ├── ExportManager.ts
│   │   ├── ExportContext.ts
│   │   ├── ExportResult.ts
│   │   └── errors.ts
│   │
│   ├── obsidian/
│   │   ├── NoteReader.ts
│   │   ├── FrontmatterParser.ts
│   │   ├── WikilinkResolver.ts
│   │   └── EmbedResolver.ts
│   │
│   ├── document/
│   │   ├── DocumentModel.ts
│   │   ├── MarkdownParser.ts
│   │   ├── DocumentBuilder.ts
│   │   └── DocumentNormalizer.ts
│   │
│   ├── transformers/
│   │   ├── CalloutTransformer.ts
│   │   ├── MermaidTransformer.ts
│   │   ├── MathTransformer.ts
│   │   ├── ImageTransformer.ts
│   │   └── LinkTransformer.ts
│   │
│   ├── exporters/
│   │   ├── Exporter.ts
│   │   ├── docx/
│   │   │   ├── PandocExporter.ts
│   │   │   ├── DocxJsExporter.ts
│   │   │   └── ReferenceDocManager.ts
│   │   │
│   │   └── pdf/
│   │       ├── HtmlRenderer.ts
│   │       └── PdfExporter.ts
│   │
│   ├── templates/
│   │   ├── TemplateManager.ts
│   │   └── presets/
│   │       ├── professional/
│   │       ├── technical/
│   │       ├── academic/
│   │       └── minimal/
│   │
│   ├── settings/
│   │   ├── Settings.ts
│   │   └── SettingsTab.ts
│   │
│   └── utils/
│       ├── FileUtils.ts
│       ├── ProcessUtils.ts
│       └── Logger.ts
│
└── tests/
    ├── document/
    ├── transformers/
    └── exporters/
```

Cette structure sépare bien les responsabilités : les composants Obsidian ne connaissent pas Pandoc, et Pandoc ne connaît pas Obsidian.

## 3. Modèle intermédiaire du document

C'est la pièce maîtresse du projet.

Il faut éviter de construire directement du DOCX à partir de chaînes Markdown.

Je te propose un modèle qui pourra évoluer :

typescript

```typescript

export interface DocumentModel {
  metadata: DocumentMetadata;
  blocks: DocumentBlock[];
  layout: DocumentLayout;
}

export interface DocumentMetadata {
  title: string;
  subtitle?: string;
  author?: string;
  date?: string;
  subject?: string;
  keywords?: string[];
}

export interface DocumentLayout {
  pageSize: "A4" | "Letter";
  orientation: "portrait" | "landscape";

  margins: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  };

  header?: string;
  footer?: string;

  pageNumbers: boolean;
  toc: boolean;
}

export type DocumentBlock =
  | HeadingBlock
  | ParagraphBlock
  | ListBlock
  | TableBlock
  | ImageBlock
  | CodeBlock
  | CalloutBlock
  | MathBlock
  | QuoteBlock
  | PageBreakBlock;

export interface HeadingBlock {
  type: "heading";
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  id?: string;
}

export interface ParagraphBlock {
  type: "paragraph";
  content: InlineContent[];
}

export interface InlineContent {
  type: "text" | "bold" | "italic" | "code" | "link";
  text: string;
  href?: string;
}

export interface ListBlock {
  type: "list";
  ordered: boolean;
  items: string[];
}

export interface TableBlock {
  type: "table";
  headers: string[];
  rows: string[][];
}

export interface ImageBlock {
  type: "image";
  path: string;
  alt?: string;
  caption?: string;
  width?: number;
}

export interface CodeBlock {
  type: "code";
  language?: string;
  value: string;
}

export interface CalloutBlock {
  type: "callout";
  kind: string;
  title?: string;
  content: DocumentBlock[];
}

export interface MathBlock {
  type: "math";
  value: string;
  display: boolean;
}

export interface QuoteBlock {
  type: "quote";
  content: string;
}

export interface PageBreakBlock {
  type: "pagebreak";
}
```

Ce modèle est volontairement indépendant du moteur d'export.

Une évolution importante que je prévoirais dès le départ : conserver les identifiants de blocs, les références internes, les légendes d'images et les informations de provenance. Cela facilitera les liens internes et les références croisées dans les futures versions.

## 4. Le pipeline d'export DOCX

Voici le flux exact que j'implémenterais.

1. Sélection de la note
   Récupération du fichier actif ou sélection de plusieurs notes.
2. Lecture et résolution Obsidian
   Frontmatter, wikilinks, embeds, liens internes, pièces jointes.
3. Transformation du contenu
   Callouts, Mermaid, mathématiques, tableaux, blocs de code.
4. Construction du DocumentModel
   Création de la hiérarchie des titres, paragraphes, images et tableaux.
5. Normalisation
   Contrôle des styles, ressources, métadonnées et paramètres de page.
6. Conversion Pandoc
   DocumentModel → Markdown enrichi → DOCX.
7. Contrôle du résultat
   Vérification du fichier, taille, extension et validité ZIP/OOXML.
8. Enregistrement
   Export dans le Vault ou dans un emplacement choisi par l'utilisateur.

### Gestion des syntaxes Obsidian

C'est une étape importante : Pandoc ne comprend pas nativement toutes les extensions propres à Obsidian.

Je recommande cette stratégie :

| Syntaxe | Transformation |
| --- | --- |
| `[[Ma note]]` | Hyperlien Word |
| `![[image.png]]` | Image intégrée |
| `![[Autre note]]` | Inclusion du contenu |
| `> [!note]` | Encadré Word stylisé |
| ```` ```mermaid ```` | Diagramme SVG/PNG |
| `$...$` | Équation |
| `$$...$$` | Équation centrée |
| `%% commentaire %%` | Suppression |
| `#tag` | Conservation ou métadonnée |
| Dataview | Résultat statique si rendu disponible |

Pour les wikilinks, je déconseille de simplement remplacer les doubles crochets par des liens Markdown. Il faut d'abord résoudre la destination réelle dans le Vault.

Pour les embeds, prévois une protection contre les références circulaires.

### Traitement des images

Les images doivent être copiées dans un répertoire temporaire d'export.

Exemple :

text

```text
export-temp/
├── document.md
├── assets/
│   ├── diagram-01.svg
│   ├── screenshot-01.png
│   └── photo-01.jpg
└── output.docx
```

Pandoc pourra ensuite les intégrer au DOCX.

Attention : les chemins doivent être relatifs au document temporaire, et les ressources doivent rester disponibles jusqu'à la fin du processus.

### Traitement des équations

Pandoc est particulièrement intéressant ici.

Il peut convertir les mathématiques vers le format Office Math (OMML), permettant d'obtenir des équations éditables dans Word plutôt que de simples captures d'écran.

Pour Mermaid, en revanche, je prévoirais un rendu en SVG ou PNG : le diagramme restera visuellement exploitable, mais pas directement éditable comme un diagramme Word natif.

## 5. Squelette TypeScript : implémentation

Passons au code.

### A. Dépendances

Installation :

bash

```bash
npm install docx jszip gray-matter unified remark-parse remark-gfm remark-math
npm install --save-dev typescript esbuild @types/node vitest
```

Pandoc est installé séparément, ou fourni comme binaire optionnel selon la plateforme.

Pour une première version desktop :

json

```json
{
  "id": "rich-export",
  "name": "Rich Export",
  "version": "0.1.0",
  "minAppVersion": "1.5.0",
  "description": "Export Obsidian notes to editable DOCX and PDF.",
  "author": "Your Name",
  "isDesktopOnly": true
}
```

Le paramètre `isDesktopOnly` est nécessaire puisque nous utiliserons Node.js et les processus externes. Obsidian précise cette contrainte dans sa documentation.

Developer Documentation

+1

### B. Configuration du plugin

`src/settings/Settings.ts`

typescript

```typescript

export type ExportEngine = "pandoc" | "docx-js";

export interface PluginSettings {
  docxEngine: ExportEngine;

  pandocPath: string;

  referenceDocx: string;

  outputFolder: string;

  defaultTemplate: string;

  includeMetadata: boolean;
  generateToc: boolean;
  includePageNumbers: boolean;

  exportImages: boolean;
  exportMermaid: boolean;
  exportMath: boolean;
}

export const DEFAULT_SETTINGS: PluginSettings = {
  docxEngine: "pandoc",

  pandocPath: "pandoc",

  referenceDocx: "templates/professional.docx",

  outputFolder: "Exports",

  defaultTemplate: "professional",

  includeMetadata: true,
  generateToc: true,
  includePageNumbers: true,

  exportImages: true,
  exportMermaid: true,
  exportMath: true
};
```

### C. Lecture de la note Obsidian

`src/obsidian/NoteReader.ts`

typescript

```typescript

import {
  App,
  TFile,
  parseYaml
} from "obsidian";

export interface NoteContent {
  file: TFile;
  markdown: string;
  metadata: Record<string, unknown>;
}

export class NoteReader {
  constructor(private app: App) {}

  async read(file: TFile): Promise<NoteContent> {
    const markdown = await this.app.vault.read(file);

    const cache = this.app.metadataCache.getFileCache(file);

    const metadata = cache?.frontmatter ?? {};

    return {
      file,
      markdown,
      metadata
    };
  }
}
```

Ici, on récupère le Markdown original et les métadonnées. Il est préférable de conserver le contenu source intact et de travailler sur une copie pendant la préparation.

### D. Construction du modèle

`src/document/DocumentBuilder.ts`

typescript

```typescript

import matter from "gray-matter";

import {
  DocumentModel,
  DocumentBlock
} from "./DocumentModel";

export class DocumentBuilder {

  build(markdown: string): DocumentModel {

    const parsed = matter(markdown);

    const metadata = parsed.data;

    const blocks: DocumentBlock[] = [];

    const lines = parsed.content.split("\n");

    for (const line of lines) {

      const heading = line.match(/^(#{1,6})\s+(.+)$/);

      if (heading) {
        blocks.push({
          type: "heading",
          level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6,
          text: heading[2]
        });

        continue;
      }

      if (line.trim() === "") {
        continue;
      }

      blocks.push({
        type: "paragraph",
        content: [{
          type: "text",
          text: line
        }]
      });
    }

    return {
      metadata: {
        title: String(metadata.title ?? "Sans titre"),
        author: metadata.author
          ? String(metadata.author)
          : undefined,
        date: metadata.date
          ? String(metadata.date)
          : undefined
      },

      blocks,

      layout: {
        pageSize: "A4",
        orientation: "portrait",

        margins: {
          top: 20,
          bottom: 20,
          left: 25,
          right: 25
        },

        pageNumbers: true,
        toc: true
      }
    };
  }
}
```

Ce premier parseur est volontairement simplifié : il ne faut pas le considérer comme un parseur Markdown complet.

Pour la vraie version, utilise `unified` avec `remark-parse` et `remark-gfm`, puis développe des plugins de transformation pour les syntaxes Obsidian. Cela évitera les problèmes classiques des expressions régulières avec les listes imbriquées, les blocs de code et les tableaux.

### E. Interface commune des moteurs

`src/exporters/Exporter.ts`

typescript

```typescript

import { DocumentModel } from "../document/DocumentModel";

export interface ExportOptions {
  outputPath: string;
  template?: string;
}

export interface Exporter {
  export(
    document: DocumentModel,
    options: ExportOptions
  ): Promise<string>;
}
```

Cette interface permet d'ajouter un moteur sans modifier le gestionnaire d'export.

### F. Moteur Pandoc

`src/exporters/docx/PandocExporter.ts`

Voici le cœur de l'implémentation.

typescript

````typescript

import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  DocumentModel
} from "../../document/DocumentModel";

import {
  Exporter,
  ExportOptions
} from "../Exporter";

export class PandocExporter implements Exporter {

  constructor(
    private pandocPath: string,
    private referenceDocx?: string
  ) {}

  async export(
    document: DocumentModel,
    options: ExportOptions
  ): Promise<string> {

    const tempDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "obsidian-export-")
    );

    try {

      const markdown = this.toMarkdown(document);

      const inputPath = path.join(tempDir, "input.md");

      await fs.writeFile(
        inputPath,
        markdown,
        "utf8"
      );

      const args = [
        inputPath,
        "--from=markdown+pipe_tables+tex_math_dollars",
        "--to=docx",
        `--output=${options.outputPath}`
      ];

      const reference = options.template ?? this.referenceDocx;

      if (reference) {
        args.push(`--reference-doc=${reference}`);
      }

      if (document.layout.toc) {
        args.push("--toc");
        args.push("--toc-depth=3");
      }

      await this.runPandoc(args, tempDir);

      const stat = await fs.stat(options.outputPath);

      if (stat.size === 0) {
        throw new Error("DOCX vide.");
      }

      return options.outputPath;

    } finally {

      await fs.rm(tempDir, {
        recursive: true,
        force: true
      });

    }
  }

  private runPandoc(
    args: string[],
    cwd: string
  ): Promise<void> {

    return new Promise((resolve, reject) => {

      const child = spawn(
        this.pandocPath,
        args,
        {
          cwd,
          shell: false,
          windowsHide: true
        }
      );

      let stderr = "";

      child.stderr.on("data", data => {
        stderr += data.toString();
      });

      child.on("error", reject);

      child.on("close", code => {

        if (code === 0) {
          resolve();
        } else {
          reject(
            new Error(
              `Pandoc error (${code}): ${stderr}`
            )
          );
        }

      });

    });
  }

  private toMarkdown(
    document: DocumentModel
  ): string {

    const lines: string[] = [];

    lines.push("---");
    lines.push(`title: "${document.metadata.title}"`);

    if (document.metadata.author) {
      lines.push(`author: "${document.metadata.author}"`);
    }

    lines.push("---");
    lines.push("");

    for (const block of document.blocks) {

      switch (block.type) {

        case "heading":
          lines.push(
            `${"#".repeat(block.level)} ${block.text}`
          );
          break;

        case "paragraph":
          lines.push(
            block.content.map(item => item.text).join("")
          );
          break;

        case "code":
          lines.push(
            `\`\`\`${block.language ?? ""}`,
            block.value,
            "```"
          );
          break;

        case "quote":
          lines.push(
            ...block.content.split("\n").map(line => `> ${line}`)
          );
          break;

        case "pagebreak":
          lines.push("\\newpage");
          break;

        default:
          // Les autres types seront gérés
          // par les transformateurs dédiés.
          break;
      }

      lines.push("");
    }

    return lines.join("\n");
  }
}
````

Trois points à compléter avant production :

- Les images et tableaux doivent être sérialisés dans le Markdown et les ressources copiées dans le répertoire temporaire.
- Les chaînes du frontmatter doivent être échappées correctement : ne jamais interpoler directement des métadonnées utilisateur dans du YAML.
- Le chemin du modèle Word doit être résolu vers un chemin absolu. Le chemin de configuration ne doit pas être interprété depuis le répertoire courant de Pandoc.

Il faudra également prévoir une limite de temps, une taille maximale des sorties d'erreur et une annulation propre du processus.

### G. Moteur alternatif docx npm

Je garderais ce moteur pour les cas où tu veux contrôler directement la structure OOXML.

Par exemple, pour construire un document avec un vrai titre Word, un tableau natif et des sections :

`src/exporters/docx/DocxJsExporter.ts`

\<CodeBlock language="typescript" editable\> import { Document, Paragraph, HeadingLevel, Packer, TextRun, Table, TableRow, TableCell, WidthType } from "docx";

import { promises as fs } from "node:fs";

import { Exporter, ExportOptions } from "../Exporter";

import { DocumentModel } from "../../document/DocumentModel";

export class DocxJsExporter implements Exporter {

async export( model: DocumentModel, options: ExportOptions ): Promise\<string\> {

const children: Paragraph\[\] = \[\];

for (const block of model.blocks) {

if (block.type === "heading") {

const levels = \[ HeadingLevel.HEADING\_1, HeadingLevel.HEADING\_2, HeadingLevel.HEADING\_3, HeadingLevel.HEADING\_4, HeadingLevel.HEADING\_5, HeadingLevel.HEADING\_6 \];

children.push( new Paragraph({ text: block.text, heading: levels\[block.level - 1\] }) );

} else if (block.type === "paragraph") {

children.push( new Paragraph({ children: block.content.map( item =\> new TextRun({ text: item.text, bold: item.type === "bold", italics: item.type === "italic" }) ) }) );

}

}

const doc = new Document({

title: model.metadata.title, creator: model.metadata.author ?? "Obsidian",

sections: \[{ properties: { page: { size: { width: 11906, height: 16838 } } },

children }\]

});

const buffer = await Packer.toBuffer(doc);

await fs.writeFile(options.outputPath, buffer);

return options.outputPath; } } \</CodeBlock\>

La bibliothèque prend aussi en charge les tableaux, images, en-têtes et pieds de page. \<Cite refs={\["turn231769search2","turn231769search17"\]}/\>

## 6. Gestionnaire central d'export

`src/core/ExportManager.ts`

Il orchestre le processus sans connaître les détails internes de chaque moteur.

\<CodeBlock language="typescript" editable\> import { App, TFile } from "obsidian";

import { NoteReader } from "../obsidian/NoteReader"; import { DocumentBuilder } from "../document/DocumentBuilder";

import { PandocExporter } from "../exporters/docx/PandocExporter"; import { DocxJsExporter } from "../exporters/docx/DocxJsExporter";

import { PluginSettings } from "../settings/Settings";

import path from "node:path"; import { promises as fs } from "node:fs";

export class ExportManager {

private reader: NoteReader; private builder: DocumentBuilder;

constructor( private app: App, private settings: PluginSettings ) { this.reader = new NoteReader(app); this.builder = new DocumentBuilder(); }

async exportDocx(file: TFile): Promise\<string\> {

const note = await this.reader.read(file);

const model = this.builder.build(note.markdown);

const exporter = this.settings.docxEngine === "pandoc" ? new PandocExporter( this.settings.pandocPath, this.settings.referenceDocx ) : new DocxJsExporter();

const outputFolder = path.join( this.app.vault.adapter.basePath, this.settings.outputFolder );

await fs.mkdir(outputFolder, { recursive: true });

const outputPath = path.join( outputFolder, `$DIL0.docx` );

return exporter.export(model, { outputPath }); } } \</CodeBlock\>

Pour une version de production, ajoute une étape de validation du document ZIP/OOXML avec `jszip`, ainsi qu'une politique de remplacement des fichiers existants (confirmation ou nom incrémental).

## 7. Intégration dans main.ts

`src/main.ts`

\<CodeBlock language="typescript" editable\> import { Plugin, Notice, TFile } from "obsidian";

import { DEFAULT\_SETTINGS, PluginSettings } from "./settings/Settings";

import { ExportManager } from "./core/ExportManager";

export default class RichExportPlugin extends Plugin {

settings\!: PluginSettings;

async onload() {

await this.loadSettings();

this.addCommand({ id: "export-current-note-docx", name: "Export current note to DOCX",

callback: async () =\> {

const file = this.app.workspace.getActiveFile();

if (\!file || file.extension \!== "md") { new Notice("No Markdown note selected."); return; }

await this.exportFile(file); } });

this.addCommand({ id: "export-current-note-pdf", name: "Export current note to PDF",

callback: async () =\> {

new Notice( "PDF exporter not implemented yet." );

} });

this.addSettingTab( new RichExportSettingTab(this.app, this) ); }

async exportFile(file: TFile) {

try {

const manager = new ExportManager( this.app, this.settings );

new Notice("Generating DOCX...");

const result = await manager.exportDocx(file);

new Notice(`DOCX exported: $DIL0`);

} catch (error) {

console.error("Rich Export:", error);

new Notice( `Export failed: $DIL0` );

} }

async loadSettings() {

this.settings = Object.assign( {}, DEFAULT\_SETTINGS, await this.loadData() );

}

async saveSettings() { await this.saveData(this.settings); } } \</CodeBlock\>

Il faudra naturellement ajouter l'import et l'implémentation de `RichExportSettingTab`, non inclus ici.

## 8. Le modèle Word : un élément stratégique

Je te conseille de consacrer du temps à la création de plusieurs fichiers `.reference.docx`.

\<box gap={3}\> \<row align=start gap={3}\> \<AsyncImage query="Microsoft Word professional corporate report document layout blue headings" aspectRatio="3:4" maxWidth="104px"/\> \<box flex="1" gap={1}\> \*\*Professional\*\*

Document d'entreprise, rapports, propositions, comptes rendus.

- Couleurs sobres - Page de garde - En-têtes et pieds de page - Hiérarchie visuelle claire \</box\> \</row\> \<divider color="subtle"/\> \<row align=start gap={3}\> \<AsyncImage query="technical documentation Microsoft Word document code blocks tables layout" aspectRatio="3:4" maxWidth="104px"/\> \<box flex="1" gap={1}\> Technical

Documentation informatique, spécifications, architecture.

- Police monospace pour le code - Tableaux techniques - Encadrés d'avertissement - Liens cliquables \</box\> \</row\> \<divider color="subtle"/\> \<row align=start gap={3}\> \<AsyncImage query="academic thesis report Microsoft Word layout serif typography" aspectRatio="3:4" maxWidth="104px"/\> \<box flex="1" gap={1}\> Academic

Mémoires, recherches, documentation scientifique.

- Typographie classique - Sommaire hiérarchique - Citations et bibliographie - Légendes et numérotation \</box\> \</row\> \<divider color="subtle"/\> \<row align=start gap={3}\> \<AsyncImage query="minimalist modern white document Word typography layout" aspectRatio="3:4" maxWidth="104px"/\> \<box flex="1" gap={1}\> Minimal

Notes, synthèses, documents simples.

- Peu de couleurs - Marges confortables - Titres discrets - Mise en page légère \</box\> \</row\> \</box\>

L'avantage de Pandoc est que tu peux personnaliser ces modèles dans Word ou LibreOffice sans avoir à modifier le code du plugin. \<Cite refs={\["turn231769search4","turn231769search7"\]}/\>

## 9. Points techniques à ne pas négliger

Voici les précautions que je mettrais dans le cahier des charges :

| Sujet | Recommandation |
| --- | --- |
| Installation Pandoc | Détection automatique + configuration manuelle |
| Sécurité | `spawn()` sans shell, arguments séparés |
| Fichiers temporaires | Répertoire unique et nettoyage garanti |
| Images | Copie locale et chemins relatifs |
| Wikilinks | Résolution via MetadataCache et Vault |
| Embeds | Détection des cycles |
| Mermaid | Rendu avant conversion |
| Mathématiques | OMML quand possible |
| Sommaire | Champs Word actualisables |
| Numéros de page | Champs Word PAGE / NUMPAGES |
| Compatibilité | Tests Word et LibreOffice |
| Gros documents | Annulation et progression |

Un point particulier : Pandoc peut générer un sommaire DOCX, mais il faut distinguer le sommaire généré du champ Word actualisable. Je prévoirais un mécanisme d'actualisation des champs à l'ouverture du document.

Pour Obsidian, utilise aussi correctement le cycle de vie des composants lorsque tu fais appel à `MarkdownRenderer.render`. La documentation recommande de rattacher le rendu à un composant propriétaire pour éviter les fuites de ressources. \<Cite refs={\["turn231769search1","turn231769search11"\]}/\>

## 10. Plan de développement recommandé

Je ne développerais pas toutes les fonctionnalités simultanément.

\<box border radius="lg" padding={3} gap={3}\> \<list connector="solid" marker="number" gap={3}\> \<list-item\> \<row align="center" justify="between"\> \*\*Phase 1 – MVP DOCX\*\* \<badge color="success"\>Priorité 1\</badge\> \</row\> - Export d'une note. - Titres et paragraphes. - Gras, italique, listes. - Tableaux. - Images. - Modèle Word professionnel. \</list-item\> \<list-item\> \*\*Phase 2 – Obsidian\*\*

- Wikilinks.
- Embeds.
- Callouts.
- Frontmatter.
- Blocs de code.
- Résolution des pièces jointes. \</list-item\> \<list-item\> Phase 3 – Documents avancés

- Sommaire.
- En-têtes et pieds de page.
- Pagination.
- Mermaid.
- Mathématiques.
- Notes de bas de page. \</list-item\> \<list-item\> Phase 4 – PDF

- Rendu HTML Obsidian.
- Styles CSS d'impression.
- Electron `printToPDF`.
- En-têtes et pieds de page.
- Gestion des premières pages. \</list-item\> \<list-item\> Phase 5 – Fonctionnalités professionnelles

- Export de dossiers entiers. - Fusion de plusieurs notes. - Modèles personnalisés. - Configuration par frontmatter. - Prévisualisation. - Export par lots. \</list-item\> \</list\> \</box\>

## 11. Mon conseil final : trois décisions structurantes

Avant de commencer le développement complet, je fixerais trois règles d'architecture :

1. Pandoc est le moteur DOCX de référence. `docx` npm est disponible pour des besoins spécialisés, pas comme étape obligatoire.
2. Le DocumentModel est indépendant des moteurs. C'est lui qui garantit la cohérence entre les exports DOCX et PDF.
3. Les fonctionnalités Obsidian sont transformées explicitement. Ne jamais supposer que le Markdown standard ou le HTML suffit à préserver leur sens.

Une dernière précision : Pandoc doit être testé avec les extensions Markdown et les filtres nécessaires à ton modèle de document. Il ne faut pas considérer le squelette fourni comme un convertisseur complet de l'AST : le sérialiseur devra progressivement prendre en charge chaque type de bloc.

## 12. Prochaine étape : construire le véritable MVP

Je te propose de commencer par un projet compilable, plutôt que d'ajouter immédiatement toutes les fonctionnalités.

\<box border radius="lg" padding={3} gap={2}\> \*\*Livrable initial recommandé\*\*

\<badge color="success"\>MVP 0.1\</badge\>

- Plugin Obsidian TypeScript fonctionnel.
- Commande « Exporter en DOCX ».
- Détection de Pandoc.
- Lecture du Markdown et du frontmatter.
- Conversion titres, paragraphes, listes, tableaux et images.
- Modèle Word professionnel A4.
- Enregistrement dans le dossier `Exports`.
- Gestion des erreurs et des dépendances manquantes.

\<divider color="subtle"/\> Critère de réussite

Une note Obsidian contenant des titres, des tableaux, des images et des blocs de code produit un document Word éditable, avec une hiérarchie de styles correcte et une mise en page cohérente. \</box\>

Je commencerais par ce MVP avec Pandoc, `remark` et TypeScript, puis j'ajouterais le moteur PDF sans remettre en cause l'architecture.

C'est le meilleur moyen de construire un véritable plugin d'export documentaire, plutôt qu'un simple convertisseur Markdown.
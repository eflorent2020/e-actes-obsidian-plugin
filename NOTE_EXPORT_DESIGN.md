# Acte export (Word / PDF): critique of NOTE_EXPORT.md and design

Goal: two icons in the header of `_Acte.md` (top right, next to the wand), "Export as Word" and "Export as PDF".
Reference note: `10 Dossiers/2025-022 Briche - Divorce/Actes/2026-12-06 Requête n°2 (nous)/_Acte.md`.

---

## Part 1: Critique of NOTE_EXPORT.md

The three-layer split (adapter, intermediate model, engines) is the right idea and should stay. Most of the rest
describes a generic "Rich Export" plugin for technical writing. It does not fit Fallkasten or its documents.

### 1. Wrong scope: generic note export, not legal acts

Mermaid, math, callouts, code blocks, TOC, Dataview, academic/technical presets, folder batch export: an
assignation or a requête uses none of them. What an acte **does** need is missing:

| Needed for an acte | In NOTE_EXPORT.md? |
|---|---|
| Centred title (`<center><h2>…</h2></center>` in the reference note) | No: raw HTML is not handled at all |
| Bold + italic combined (`_**[date] à [heures]**_`) | No: `InlineContent.type` is one value, so marks cannot combine |
| Underline (`<u>`) | No |
| Intentional blank space (spaces for the bailiff to fill in, around "J'AI," / "HUISSIER…") | No: lost by Markdown and by Pandoc |
| Firm letterhead, footer "page X / Y", case reference | Only generic header/footer strings |
| Unresolved `{{variables}}` from the wand templates | No: a lawyer must not file an act with `{{adverse_nom}}` still in it |
| Removing the plugin's internal link ("Fichier de l'acte") | No |
| Do not overwrite the filed PDF of the acte | No: outputs go to `Exports/` at the vault root |

**→ Scope it to actes.** Support exactly what an acte uses, plus ordinary Markdown (headings, paragraphs, lists,
tables, emphasis, line breaks). Ignore everything else, and log what was ignored.

### 2. Pandoc as the main engine is the wrong choice here

- **Not installed** on this machine (`pandoc: command not found`). On the firm's Windows PCs it would have to be
  installed and configured on every workstation. A missing dependency means a dead button.
- **Contradicts the IR.** The document builds an engine-independent model and then *serialises it back to
  Markdown* (`toMarkdown`) so Pandoc can parse it again. You either let Pandoc read the source (and drop the IR) or
  you render the IR natively. Doing both loses fidelity twice and gains nothing.
- **`child_process.spawn` needs Node**, but `manifest.json` has `isDesktopOnly: false`. The design would force the
  whole plugin to be desktop only, or the export would quietly break on mobile.
- **Temporary directories in `os.tmpdir()`** leave client documents on disk if Obsidian crashes. That conflicts
  with the confidentiality rule (AGENTS.md rule 6).
- **Two DOCX engines** ("Pandoc primary, docx npm complementary") means two serialisers to maintain for the same
  model. Pick one.

**→ No Pandoc, and no `docx` npm either: fill the firm's own Word template.** The firm already has a template
(`60 Documentation/Modèles/Présentations/standard.docx`) with a letterhead, footer, "Page X sur Y" and styles. The
right engine opens that `.docx` (with JSZip, pure JavaScript), replaces the body with paragraphs that use the
template's own styles, and saves the result. That needs no installation, works on every platform including
mobile, and runs in memory with no temp files. It is also the one real advantage of Pandoc's `--reference-doc`,
without Pandoc. `docx` npm builds documents from nothing and cannot reuse an existing file's headers and footers,
so it is not needed either (see §2.5).

### 3. The data model cannot represent the reference note

- `InlineContent { type: "text" | "bold" | "italic" … }`: one type per run, so `_**x**_` cannot be expressed.
  Runs need a **set of marks**.
- `HeadingBlock.text: string`, `ListBlock.items: string[]`, `TableBlock.rows: string[][]`: no formatting inside
  headings, list items or cells, and no nested lists.
- No **alignment** (centre/justify), which every French act title uses.
- No line break inside a paragraph, and no deliberate empty paragraph.
- `metadata.title` is read from a frontmatter `title`, which `_Acte.md` does not have. The title is the **acte
  folder name**. The case metadata worth using (dossier, procédure, RG, juridiction) is ignored.

### 4. The parsing strategy has the cost backwards

The skeleton parses line by line with regular expressions (the document admits this) and plans unified/remark
later. remark would add five dependencies, and it still returns raw HTML (`<center>`) as opaque strings that need
a second parser. The document also rejects reusing Obsidian's HTML "because HTML is for the PDF". That is not a
reason. Obsidian's `MarkdownRenderer` already resolves wikilinks, embeds, raw HTML and GFM tables into
**standard** elements (`p, h1–h6, strong, em, u, ul/ol/li, table, br, div[style=text-align]`), and those are
stable.

**→ Source = DOM from `MarkdownRenderer.render`, walked into the IR.** The walker is written against a minimal
node interface (`tagName`, `childNodes`, `textContent`, `getAttribute`, `style.textAlign`) so the tests can pass
hand-built trees. That keeps the rule "pure logic separated from Obsidian, tested in `test/`" (DESIGN.md) without
adding jsdom.

### 5. Output location and naming ignore the vault conventions

- `Exports/` at the vault root breaks the convention that everything about an acte lives in its folder. It would
  also put client documents next to system folders.
- The acte folder already holds **the acte's own file** (`<acte name>.pdf`: the filed, served or signed version).
  An export named `<acte name>.pdf` would **overwrite the filed document**. AGENTS.md rule 1 says an acte is never
  modified without asking. That has to be enforced by the design, not left to luck.

### 6. Architecture and settings do not match this codebase

- About 30 files across `core/ obsidian/ document/ transformers/ exporters/ templates/ utils/`. Fallkasten has
  one module per theme plus one file per UI feature (`src/ui/*.ts`, `UiFeature`), and puts commands in
  `actions/commands.ts`.
- 12 settings (engine, pandoc path, TOC, page numbers, Mermaid, math…). Each one is a branch to test, and most do
  not apply to an acte. Two are needed (§2.6).
- The "Phase 4 PDF" plan (Electron `printToPDF`) does not mention that it relies on an undocumented Obsidian
  internal. Under DESIGN.md that has to be registered in `ui/diagnostic.ts` and `scripts/obsidian-internals.json`.

### 7. The document itself needs cleaning

It is a chat transcript pasted as-is: `utm_source=chatgpt.com` links, `$DIL0` placeholders, `<CodeBlock>`,
`<Cite refs=…>`, `<box>/<badge>` markup, "Developer Documentation +1", and stray "text"/"typescript" lines. Keep
it as the source of the idea, and treat this file as the design.

### What to keep from it

- The three layers and the rule "engines know nothing about Obsidian".
- An IR shared by DOCX and PDF, so both outputs have the same content.
- Explicit handling of Obsidian syntax, with embed cycle protection.
- Validation of the output (size and opens correctly), and up-to-date Word fields (`updateFields`) for the
  template's page numbers.

---

## Part 2: Design

### 2.0 The firm's Word template drives the result

The firm's template `60 Documentation/Modèles/Présentations/standard.docx` (inspected 2026-12-07) contains:

| Part | Content | Plugin's rule |
|---|---|---|
| `header1.xml` (first page) | Full letterhead: firm name, bar, toque, address, phone, email, website | **Kept verbatim** |
| `header2.xml` (next pages) | Shorter header: firm name, bar, toque | **Kept verbatim** |
| `footer1/2.xml` | Address, phone, SIREN, "Page {PAGE} sur {NUMPAGES}" fields | **Kept verbatim** |
| `sectPr` | A4, margins 3.2 / 2.5 / 2.4 / 2.5 cm, `titlePg` (different first page) | **Kept verbatim** |
| `styles.xml`, `numbering.xml`, theme, fonts | `Title`, `Subtitle`, `Heading1–9`, `Normal`, `BodyText`, `ListBullet(2,3)`, `ListNumber(2,3)` with their numbering | **Used**: every generated paragraph refers to these style ids |
| Body (`document.xml`) | Sample text in brackets ("[Titre du document]", "[Le contenu du document vient ici…]") | **Discarded and replaced** by the acte |

Consequences:
- **The plugin never builds a header, a footer or page numbers.** All of that belongs to the template, and the
  firm changes it in Word without touching the plugin. That removes the `exportFooter` setting and all page layout
  code.
- **Nothing depends on the template's sample text.** No `{{contenu}}` marker is required: the whole body is
  replaced and only the final `sectPr` is kept. A firm member can rewrite the sample text, change the logo, add a
  template, and the export still works.
- **Style ids are read from the template, not assumed.** If a style is missing (for example a template without
  `ListBullet2`), the export falls back to the nearest one (`ListBullet`, then `Normal`) and logs it.
- Several templates can sit in the folder (for example `standard.docx`, a template for the court, one without a
  letterhead for the bailiff). The user **chooses one at each export** (§2.1).

### 2.1 User experience

```
 _Acte.md header (top right)        [ W ] [ PDF ] [ wand ]  [ Edit ] [ ⋮ ]
```

- Icons (Lucide, built into Obsidian): `file-text` "Exporter en Word (.docx)" and `file-down` "Exporter en PDF".
  They sit to the left of the wand (`addAction` prepends, see §2.7).
- Click → **template picker** (`SuggestModal`):
  - lists the `.docx` / `.dotx` files of the templates folder (setting, default
    `60 Documentation/Modèles/Présentations`), sorted by name;
  - **the last template used is preselected at the top**, so the usual case is click, then Enter;
  - a last entry "Sans modèle (mise en page simple)" uses a minimal template embedded in the plugin (A4, Times 12,
    no letterhead). It is also the automatic choice when the folder is empty.
- Export runs → notice "Exporté : <file>" (click: reveal the file).
  - **Unresolved `{{variables}}`** → confirmation dialog listing them ("Exporter quand même ?"), default button
    *Annuler*.
  - The acte is **never modified**. Export only reads the note and writes a new file.
- The PDF icon goes through the same picker, since the PDF is produced from the Word file (§2.5).
- Commands with the same behaviour: "Exporter l'acte en Word", "Exporter l'acte en PDF" (new ids in
  `actions/commands.ts`).
- Hidden when the plugin is paused, like the wand. PDF icon: desktop only, and only when a converter is found
  (§2.5).

### 2.2 Output: location, name, overwrite rule

- Folder: **the acte folder** (next to `_Acte.md`).
- Name: `<acte folder name> (projet).docx` / `.pdf`, e.g. `2026-12-06 Requête n°2 (nous) (projet).docx`.
  - The suffix keeps the export from ever colliding with the acte's own file `<acte folder name>.pdf` (the filed,
    served or signed version).
  - If it exists: overwrite **only** the previous `(projet)` export, after a confirmation. The acte's own file is
    never a target.
- Promoting a draft to "the acte's file" (renaming it to `<acte>.pdf`) stays a manual action by the user, per
  AGENTS.md rule 1.
- Windows 260-character path limit: check the full path before writing. If it is too long, fall back to
  `<acte date> <nature> (projet).docx` and show a notice.

### 2.3 Pipeline

```
_Acte.md ──read──▶ markdown ──prepare (pure)──▶ markdown'
                                                   │ MarkdownRenderer.render (owner = Component, unloaded after)
                                                   ▼
                                                 DOM ──walk (pure, minimal node interface)──▶ ActeDocument (IR)
                                                                                      │
                     chosen template .docx (vault, binary) ──────────┐                │
                                                                     ▼                ▼
                                                     fill (pure): template zip + IR → .docx bytes
                                                                     │
                              ┌──────────────────────────────────────┴───────────────┐
                              ▼                                                      ▼
            writeBinary(<acte>/<name> (projet).docx)              convert .docx → .pdf (Word or LibreOffice)
                                                                   → writeBinary(<acte>/<name> (projet).pdf)
```

**prepare (pure, tested)**, applied to the note text:
1. Remove the frontmatter (`stripFrontmatter`, already in `schema.ts`).
2. Remove the internal line "Fichier de l'acte …" and the placeholder `ajouter le contenu de l'acte ici`
   (`ACTE_BODY`).
3. Remove `%% comments %%`.
4. **Keep intentional blank space**: a line containing only spaces (as typed for the bailiff blanks) becomes
   `&nbsp;`, which renders as an empty paragraph. Truly empty lines keep their Markdown meaning (paragraph
   separator). *Check this rule with the user on 2–3 real actes before fixing it.*
5. Collect `{{variables}}` still present, using the same regular expression as `resolvePlaceholders` in
   `modeles.ts`, shared rather than copied.

**walk (pure, tested)**: DOM → IR. Wikilinks become plain text (their alias), since internal vault links mean
nothing in Word. External links become hyperlinks. Images embedded with `![[…]]` are read from the vault as bytes.
Note embeds (`![[other note]]`) are already expanded by the renderer. Its depth limit covers cycles, which still
needs a test on a self-embed. Unknown elements are flattened to their text and logged.

### 2.4 Intermediate model (`src/export/model.ts`)

```ts
export interface ActeDocument {
  meta: { title: string; subject?: string };   // docProps/core.xml only; the header/footer are the template's
  blocks: Block[];
}

export type Align = "left" | "center" | "right" | "justify";

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; runs: Run[]; align?: Align }
  | { kind: "paragraph"; runs: Run[]; align?: Align }          // runs: [] = intentional empty paragraph
  | { kind: "list"; ordered: boolean; start?: number; items: Block[][] }   // an item holds blocks → nesting
  | { kind: "table"; header: Run[][]; rows: Run[][][] }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "image"; data: Uint8Array; mime: string; width?: number; alt?: string }
  | { kind: "pagebreak" }                                        // `<div style="page-break-after:always">`
  | { kind: "rule" };

export interface Run {
  text: string;                 // "\n" = line break (<br>)
  bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean;
  superscript?: boolean;        // "1<sup>er</sup>"
  href?: string;
}
```

`meta.title` = acte folder name. `meta.subject` = "<dossier> – <procédure>" taken from the frontmatter links.
They go into the document properties (`docProps/core.xml`), so Word shows them under File → Info. They do not
appear on the page.

### 2.5 Engines

**DOCX = template filling (`src/export/docx-fill.ts`)**, about 300 lines, with JSZip as the only new dependency
(about 100 KB in `main.js`):

1. Open the template zip. Read the style ids in `styles.xml` and the numbering ids that `ListBullet*` and
   `ListNumber*` point to.
2. Build the body XML from the IR, one function per block kind (each under the cognitive complexity threshold,
   `bin/cccc`):

   | IR | WordprocessingML |
   |---|---|
   | heading n | `<w:p><w:pStyle w:val="Heading{n}"/>` + `<w:jc>` if aligned |
   | paragraph | `Normal` (or `BodyText` if present) + `<w:jc>`; empty runs → empty paragraph |
   | list (depth d) | `ListBullet{d}` / `ListNumber{d}` (numbering comes from the style); restart a numbered list with a new `w:num` that has a `lvlOverride/startOverride` |
   | table | `<w:tbl>` with `TableGrid` if present, otherwise explicit borders; first row `tblHeader` |
   | run marks | `<w:b/> <w:i/> <w:u w:val="single"/> <w:strike/> <w:vertAlign w:val="superscript"/>`; `\n` → `<w:br/>`; text with `xml:space="preserve"` and XML escaping |
   | link | `<w:hyperlink r:id>` + relationship added to `document.xml.rels` |
   | image | file in `word/media/`, relationship, content type, `<w:drawing>` inline, width capped to the text width |
   | pagebreak | `<w:br w:type="page"/>` |
3. Replace everything inside `<w:body>` **except the last `<w:sectPr>`**, so headers, footers, margins and the
   different first page are kept exactly.
4. Set `docProps/core.xml` (title, subject, created/modified = now). **Not** `w:updateFields`: it makes Word ask
   "update the fields?" at every opening, and PAGE / NUMPAGES in headers and footers are recomputed anyway.
5. **`.dotx` template**: change the main content type in `[Content_Types].xml` from `template.main+xml` to
   `document.main+xml`. Otherwise Word refuses to open the `.docx`.
6. Generate the zip into memory → `writeBinary`. Validate: the zip reopens and `word/document.xml` parses.

All of steps 2–5 are pure (bytes in, bytes out) and tested against a fixture: a copy of `standard.docx` with the
client-free sample body, stored in `test/fixtures/`.

**PDF = conversion of the exported DOCX (`src/export/pdf.ts`)**, desktop only.

This is the main change from the first draft. Since the letterhead lives in the Word template, an HTML/Electron PDF
could not reproduce it (it would need a second copy of the header in CSS, out of sync as soon as the firm edits the
template). Converting the `.docx` gives a PDF **identical to the Word file**:
- **Windows (the firm's PCs)**: Word through PowerShell COM (`Documents.Open` → `SaveAs2(path, 17)`). Office is
  already required by the Outlook features, and the plugin already runs PowerShell the same way (`mail.ts`
  `runScriptRaw`). Add a `-Mode pdf` to `scripts/windows/outlook-envoi.ps1`, or a small sibling script
  `word-pdf.ps1`.
- **Linux / macOS**: LibreOffice `soffice --headless --convert-to pdf --outdir <tmp>` (installed on this machine).
- Detection at first use (Word COM available, or `soffice` on the PATH or in its usual install folders). Neither
  found → PDF icon disabled, tooltip "Word ou LibreOffice requis pour le PDF".
- The intermediate `.docx` is written to a private temp folder (`os.tmpdir()`/`fk-<random>`). It is deleted in a
  `finally` block, and leftovers older than one hour are removed at the next start. This is the only temp file in
  the design, and it is the price of having the same PDF as Word. If the user also wants the Word file, they export
  it with the Word icon.
- Rejected: Electron `printToPDF` (cannot reproduce the template's letterhead), Obsidian's built-in PDF export (no
  control over the name or folder, adds `_Acte` as a title), pdf-lib/pdfmake (a second renderer).

### 2.6 Settings (in the existing settings tab)

| Setting | Default | Role |
|---|---|---|
| `presentationsFolder` | `60 Documentation/Modèles/Présentations` | Folder of the Word templates offered at export |
| `lastExportTemplate` (internal, `data.json`) | empty | Preselected in the picker |
| `sofficePath` | empty = detection | Only if LibreOffice is installed somewhere unusual |

Add `presentationsFolder` to `PATH_KEYS` (path tracking when the folder is renamed), like `modelesFolder`.

**Folder name (settled 2026-12-07)**: `Modèles/Présentations/` (plural, as created by `vault-init`). The template was
moved there and the empty singular folder removed.

### 2.7 Code layout (follows DESIGN.md)

```
src/export/
  model.ts         IR types
  prepare.ts       markdown pre-pass + unresolved variables          (pure, tested)
  walk.ts          DOM (minimal node interface) → IR                  (pure, tested)
  docx-fill.ts     template zip + IR → .docx bytes                    (pure, tested on a fixture)
  pdf.ts           .docx → .pdf: Word COM (Windows) / soffice; detection
  naming.ts        output name, collision with the acte's own file, 260-character fallback (pure, tested)
  template-picker.ts   SuggestModal of the templates, last one first, "Sans modèle"
  index.ts         exportActe(plugin, file, "docx" | "pdf"): pick, read, render, fill, confirm, write, notice
  default-template.docx   minimal built-in template (embedded with the esbuild "binary" loader)
src/ui/acte-header.ts    replaces ui/acte-wizard.ts: ONE UiFeature that renders the acte header actions
                         in a fixed order [docx][pdf][wand]
src/actions/commands.ts  + "export-acte-docx", "export-acte-pdf"
scripts/windows/word-pdf.ps1   (or a -Mode pdf in the existing script)
test/export-*.test.ts, test/fixtures/standard-sample.docx
```

**Why merge the wand and the export icons into one feature**: `view.addAction` prepends, and the current
`render()` only adds a button when it is missing. With three independent features the order would depend on
registration and re-render timing (pause and resume, settings change). A single feature removes its buttons and
re-adds them in a defined order. The eligibility test stays `acteNoteOf(...)`, the existing helper.

No undocumented Obsidian internals are used (`MarkdownRenderer`, `SuggestModal`, `addAction`, `writeBinary` are
public API). So `ui/diagnostic.ts` and `check-obsidian` need no change.

### 2.8 Errors and journal

- Every export logs one line to `journal.log` (acte path, template, format, duration, style fallbacks, ignored
  elements). No document content is logged.
- Errors (template unreadable or not a `.docx`, converter failure, write failure) → notice with the reason.
  Nothing partial is left behind: the file is written once, from a finished buffer.

### 2.9 Delivery plan

1. **MVP Word**: prepare + walk + IR + template filling with `standard.docx`, picker, header icons, naming,
   confirmations. Success: the Briche requête exports on the firm's letterhead (full header on page 1, short header
   after, "Page X sur Y"), with the centred title, combined bold/italic and blank spaces kept, and opens in Word and
   LibreOffice.
2. **PDF** through Word COM / LibreOffice, with detection.
3. Images and hyperlinks (relationships, media), the `GUIDE_UTILISATEUR.md` section and the DESIGN.md entry.
4. Later, if useful: export of the bordereau (`Bordereau des pièces.md`) with the same pipeline (its table is
   already in the IR).

### Decisions (2026-12-07)

1. A line containing only spaces = an empty paragraph (bailiff blanks). Yes.
2. Draft suffix `(projet)`. Yes.
3. Templates folder: `Modèles/Présentations/` (plural).
4. The first centred heading of the acte takes the template's `Title` style. Yes.

### Implementation status (2026-12-07)

Done: phases 1 and 2 (Word export with template picker, PDF by conversion), plus hyperlinks. Code in `src/export/`,
header in `src/ui/acte-header.ts`, commands `exporter-acte-docx` / `exporter-acte-pdf`, settings
`presentationsFolder`, `lastExportTemplate`, `sofficePath`, tests in `test/export.test.ts`. Checked end to end on
the real `standard.docx` (LibreOffice render: letterhead, Title style, blanks, lists, table, "Page 1 sur 1"; all XML
parts well-formed).

Not done yet: images (ignored and reported in the notice), Word COM path not yet tried on a Windows PC.

### PDF converter chain (2026-12-07, replaces the "rejected Electron" point of §2.5)

At export time the first available converter is used, and the next one takes over if it fails (the notice names
the converter and any failure):
1. **Microsoft Word** (Windows): presence read from the registry (`HKCR\Word.Application\CurVer`, cached), then
   `scripts/windows/word-pdf.ps1`. Exact rendering.
2. **LibreOffice** headless (any OS, isolated profile). Very close rendering.
3. **Simplified rendering** (`pdf-html.ts` + `pdf-electron.ts`): the acte IR is laid out in HTML using the template's
   page size, margins, first-page letterhead (rich, at the top of page 1), next-page header and footer (CSS `@page`
   margin boxes, with `counter(page)` / `counter(pages)` taken from the template's PAGE / NUMPAGES fields), default
   font (plus its metric-compatible free twin: Cambria → Caladea, Calibri → Carlito…) and the Title / Heading styles'
   colour and size. Printed by a hidden Electron window (`window.electron.remote`, an undocumented internal registered
   in diagnostic and check-obsidian). Close to Word but not identical, so **the user confirms before such an export**.

Checked with headless Chrome 158 on the real template: letterhead on page 1, short header from page 2, "Page N sur 3".
Not yet tried inside Obsidian itself (Electron 43 here, so margin boxes are supported).

Still to consider: Word on macOS (AppleScript), the same as Windows but through `osascript`.

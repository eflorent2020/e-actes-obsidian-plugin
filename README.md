<p align="center">
  <img src="assets/banner.svg" alt="e-actes.app — case management for law firms, inside Obsidian" width="100%">
</p>

# e-actes.app

An [Obsidian](https://obsidian.md) plugin that turns a vault into a case management system for a law firm,
built around French legal practice: family court (JAF), written submissions (*conclusions*), exhibits and exhibit
lists (*pièces* and *bordereaux*), court docket numbers (RG), procedural deadlines (articles 641 and 642 of the
French Code of Civil Procedure), hearings, reminders and Outlook correspondence.

The vault stays the single source of truth: every case, procedure, filing, exhibit and deadline is a Markdown note
with typed properties. The plugin creates those notes, checks them, and keeps the derived data (next hearing,
reminders, calendar) up to date.

> The user interface and the in-depth documentation are in **French**.

Requires the **Claudian** and **Templater** plugins.

## Your data stays yours

> **No telemetry. No ads. No e-actes server, no account, no cloud.**

- **Your files, on your disk** – every case is plain Markdown in your Obsidian vault: readable without the plugin,
  without Obsidian, in twenty years. No database, no proprietary format, no lock-in.
- **No telemetry, no tracking, no ads** – the plugin never reports anything about you, your cases or your usage.
- **No server of ours** – the plugin runs entirely inside Obsidian on your computer. Nothing leaves it unless you
  use a feature that needs it, and only to the service that feature names:
  - your own mail server (IMAP / SMTP) or Outlook, your own git server for backups;
  - Légifrance / Judilibre (PISTE): only legal references and legal questions, never case content;
  - the OCR service `ocr.e-actes.app`: only the document you choose to digitise, when you ask for it;
  - the official directory of the French administration (Service-Public.fr): only a court name or a département
    number, when you search or import courts.
- **Professional secrecy by design** – anonymisation runs locally; by default the AI assistant only sees anonymised
  copies; passwords and API keys stay in the plugin's settings file, which is never backed up or committed.

## Features

### 1. Built AI-first: everything is a note

Every case, procedure, filing, exhibit, deadline, hearing, email and person is a **Markdown note with typed
properties**, in a predictable folder layout. Nothing is hidden in a database: an AI assistant reads and writes the
firm's files exactly as a lawyer does, and every change stays visible, reviewable and versioned.

- **Assistant-ready vault** – the plugin maintains `AGENTS.md` / `CLAUDE.md` at the vault root: the firm's rules
  (never modify a filed act, never renumber an exhibit, never invent case law, professional secrecy…), the folder
  layout and the property schema, so that an assistant such as [Claudian](https://github.com/YishenTu/claudian)
  (Claude Code inside Obsidian) works by the firm's conventions from the first message.
- **Skills** – a *critique-conclusions* skill (review our submissions before filing, or prepare the answer to the
  opponent's): structure, references, contrary or more recent case law, consistency with the exhibit list and
  deadlines; the result is a note in the case's `Notes/` folder.
- **Legal tools for the assistant** – a local MCP server (see 4) gives it Légifrance and Judilibre.
- **Guard-rails** – by default the assistant can only read and write the anonymised sandbox and the
  documentation folder (permission rules written by the plugin), never the real case files.
- **Vault backup with git** – the whole vault is committed on every Obsidian start and close and pushed to the
  firm's own git server; built in, nothing to install.

### 2. Anonymisation sandbox

Right-click a case → **Anonymise**: an anonymised copy of its notes is created in `15 Bac à sable/`, where the
assistant can work without seeing any client name.

- Only **person names** are replaced, by stable tokens built from initials (`Jean DUPONT` → `JDU_1`, the same token
  everywhere in the case); dates, addresses, courts and amounts stay readable. The case number is kept.
- The re-identification dictionary is **encrypted** with a password and stored in the copy.
- **De-anonymise** writes back to the original case only the notes changed in the sandbox, and only if the original
  has not changed since; the user confirms the list first.
- Engine: [stella](https://github.com/stella/anonymize) (WebAssembly build, bundled in `main.js`): nothing to
  install, the same on Windows, macOS and Linux, entirely local.

### 3. OCR integration

- Right-click an exhibit → **Optical character recognition**, or **Digitise all exhibits** of a case: scans and PDFs
  are sent to the `ocr.e-actes.app` service (API key required) and the recognised text, as Markdown, becomes the
  body of the exhibit's note — searchable, quotable, and readable by the assistant. A `numerise_a` property records
  when each exhibit was digitised; with an API key, new exhibits are recognised automatically.
- Emails filed as exhibits (`.eml`, `.msg`) are converted **locally**, without any network call.
- Recognition language selectable (French by default).

### 4. Légifrance and Judilibre integration

Through the French government's [PISTE](https://piste.gouv.fr) APIs (free account and application required):

- **Reference checking** – in the sandbox, right-click a filing or an exhibit → **Check legal references**: every
  cited code article (`art. 1240 C. civ.`, `article L. 1132-1 du code du travail`) is checked in Légifrance in the
  version in force on the filing's date, and every cited decision (`Cass. 2e civ., 23 janv. 2020, n° 18-19.080`,
  court of appeal docket numbers, Conseil d'État) in Judilibre, with chamber and date mismatches flagged. Only the
  references are sent, never the text. The report is a note.
- **Case-law notes** – one note per decision in `60 Documentation/Jurisprudence/` (summary, applied texts, full
  text, firm's comments), created from a decision number or from a verification report.
- **For the assistant** (MCP server running inside Obsidian on `127.0.0.1`, declared in `.mcp.json`): search and read
  Légifrance and Judilibre, decisions applying a given article, case law on a legal question (published and most
  recent), case law of the procedure's local court of appeal and judicial court.
- **Deadline catalogue audit** – checks that the legal basis of every procedural deadline is still in force.
- Responses are cached locally (SQLite) to spare the API quota.

### Case management

- **Cases and procedures** – one folder per case (`2026-014 Client v. Opponent`), several procedures per case
  (one docket number each: summary proceedings, merits, appeal, enforcement…), with their filings.
- **Exhibits and exhibit lists** – exhibits belong to the case and have no number of their own; each filing's
  exhibit list numbers them, and a number is never reused once communicated.
- **Deadlines and hearings** – one note per date, computed from the firm's deadline catalogue with French public
  holidays and the 641/642 rules (computed dates are flagged *to be checked* until the lawyer confirms them);
  dashboards (Obsidian Bases) for the agenda, deadlines, hearings, overdue items and items in their alert period;
  each case shows its next hearing, next deadline and oldest overdue deadline.
- **Reminders (alarms)** – every deadline and hearing has its own reminders, in days before the date (defaults,
  adjustable in the settings: deadlines the day before and on the day, hearings the day before). When a reminder is
  due, a notice appears (click: open the note); an overdue deadline is reminded every day as *overdue*; many at once
  are grouped in one notice that opens the dashboard. The status bar keeps a live count of overdue deadlines,
  deadlines of the week and emails waiting to be sent; *Check reminders now* shows everything in its alert period.
- **Calendar export** – `agenda.ics` (RFC 5545) is regenerated on every change, with active deadlines and hearings
  (and those of the last 30 days) and **one alarm per reminder**: import or subscribe to it in any calendar app; its
  location is a setting and may be outside the vault (for example a synced folder, to see the agenda on a phone).
  With **Outlook** (Windows), deadlines and hearings also become appointments of a dedicated *e-actes.app*
  calendar, created, updated and removed automatically while Outlook is open, with the note's next reminder
  (9:00 on the day for an all-day deadline); other appointments are never touched. Dates are always changed in the
  notes, never in the calendar.
- **Files from the desktop** – the plugin creates an `A classer e-actes` folder on the user's desktop (Windows,
  macOS, Linux; location and on/off in the settings). Files dropped there — scans, PDFs, photos, even in sub-folders
  — are imported, each as an **exhibit to file** in `00 A classer` (note with document date, metadata and SHA-256
  fingerprint), and **digitised** (OCR) — at the same time as the mail import, when `00 A classer` is opened. The
  originals move to an `Importés` sub-folder: nothing is deleted or imported twice. Right-click → *File the exhibit
  in a case* moves it to the case's exhibits.
- **Correspondence** – with **Outlook** (Windows) or any **IMAP / SMTP** mail server: import of a mail folder into
  the vault (one folder per email, attachments included, duplicates detected by Message-ID), filing into cases with a
  suggested case, replies that keep the thread, and outgoing emails drafted in a note — with SMTP, the user sees the
  final message and clicks *Send* (a copy goes to the IMAP *Sent* folder); with Outlook, the message is prepared as
  a draft. The plugin never sends anything on its own. From a filing, *New correspondence* links the email to it
  and can attach the filing's PDF.
- **Document templates** – a template is a note in `60 Documentation/Modèles/Actes/` whose text uses the identity of
  the case's client (and of the opponent, with the `adverse_` prefix). For example:

  ```markdown
  {{civilite}} {{prenom}} {{nom}}, {{ne_le}} {{date_naissance}} à {{naissance_ville}} ({{naissance_region}}),
  de nationalité {{nationalite}}, {{profession}}, demeurant {{domicile_adresse_ligne1}},
  {{domicile_code_postal}} {{domicile_ville}},

  CONTRE

  {{adverse_civilite}} {{adverse_prenom}} {{adverse_nom}}, {{adverse_ne_le}} {{adverse_date_naissance}} …
  ```

  applied to a filing with the wand button of its header, becomes
  *"Madame Marie Dupont, née le 15 novembre 1959 à Lyon (Rhône), de nationalité française, infirmière, demeurant
  12 rue de la République, 69002 Lyon, CONTRE Monsieur Jean Dupont, né le 1er mars 1958 …"*: values come from
  the person notes linked to the case, dates are written out, and a value still missing stays as `{{…}}` with a
  notice. The filing's properties are kept; the filing can then be exported to Word or PDF with the firm's Word
  template.
- **Property checks** – every note is checked against a schema; problems are shown in a banner with one-click
  fixes.
- **Easy onboarding** – on first run, the system folders (`00 A classer` … `70 Archives`) and default dashboards are
  created if missing; nothing existing is ever modified.
- **Interface tweaks** – case search and "new case" button in the file explorer, reverse-sorted case list,
  "open case only" eye toggle, collapsed note properties (command), pause switch.

## Installation

The plugin is **desktop only** (Windows, macOS, Linux): it uses Node.js features of the Obsidian desktop app.

- **Obsidian community plugins** (once published): Settings → Community plugins → Browse → *e-actes.app*.
- **Manual install (zip)**: download `e-actes-X.Y.Z.zip` from the
  [latest release](https://github.com/eflorent2020/e-actes-obsidian-plugin/releases/latest) and unzip it into
  `<vault>/.obsidian/plugins/` (it contains an `e-actes/` folder). Then enable **e-actes.app** in Settings →
  Community plugins.

Everything is in `main.js`, including the anonymisation engine (WebAssembly build of
[stella](https://github.com/stella/anonymize) and its dictionaries): nothing else to install, the same plugin on
every system.
- **Development**:

```bash
cd <vault>/.obsidian/plugins
git clone git@github.com:eflorent2020/e-actes-obsidian-plugin.git e-actes
cd e-actes
npm install
npm run build        # type check + tests + main.js
```

`main.js` is a build output and is not committed: run `npm run build` after every clone or pull. Scripts, branches
and releases: [`DEVELOPER.md`](DEVELOPER.md).

## Documentation (French)

- [`GUIDE_UTILISATEUR.md`](GUIDE_UTILISATEUR.md) – day-to-day use
- [`DEVELOPER.md`](DEVELOPER.md) – development: npm scripts, branches and releases (git flow), Obsidian internals checks
- [`DESIGN.md`](DESIGN.md) – data flow, code organisation and maintenance rules
- [`src/schema.ts`](src/schema.ts) – note property schema (executable reference)

## Disclosures

As required by the Obsidian developer policies:

- **Network use** — only when the corresponding feature is configured or used: Légifrance and Judilibre public APIs
  through PISTE (`piste.gouv.fr`, legal references only, never case content); the OCR service `ocr.e-actes.app`
  (an API key is required; documents are sent only when the user runs OCR); the user's own IMAP/SMTP mail server;
  the user's own git server for the vault backup (the whole vault is pushed there: use a private, trusted server).
- **Local server** — an MCP server for the Claudian assistant listens on `127.0.0.1` only, protected by a token.
- **Files outside the vault** — files dropped in the `A classer e-actes` folder on the user's desktop (or the folder
  chosen in the settings) are imported into the vault and the originals moved to its `Importés` sub-folder; the
  official directory of French administration (Service-Public.fr, no account) is queried with a court name or a
  département number only, when you search or import courts; Outlook
  integration (Windows) runs PowerShell scripts shipped with the plugin;
  Word/PDF export may call LibreOffice or Word if installed; temporary files are written to the system temp folder.
- **Other plugins** — requires Claudian and Templater; writes `.mcp.json`, `.claude/` settings and `AGENTS.md`
  in the vault for the assistant.
- **No telemetry, no ads.** Settings, including passwords and API keys, are stored in the plugin's `data.json`.

## License

[GPL-3.0](LICENSE). Bundled third-party packages and data keep their own licenses — notably the anonymisation
engine [`@stll/anonymize-wasm`](https://github.com/stella/anonymize) (Apache-2.0), whose dictionaries include
GeoNames (CC BY 4.0) and Office for National Statistics (OGL v3) data, and [isomorphic-git](https://isomorphic-git.org)
(MIT): see [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) (regenerated with `npm run notices`, also shipped in
the release zip).

## Confidentiality

This repository contains **code only**. Client data lives in the vault, outside the plugin folder. The files the
plugin writes into its own folder (`data.json` for settings and shown reminders, `journal.log`) may contain client
names and paths: they are excluded by `.gitignore` and must never be committed.

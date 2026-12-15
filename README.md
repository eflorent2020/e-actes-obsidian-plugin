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

## Features

- **Cases and procedures** – one folder per case (`2026-014 Client v. Opponent`), several procedures per case
  (one docket number each: summary proceedings, merits, appeal, enforcement…), with their filings.
- **Exhibits and exhibit lists** – exhibits belong to the case and have no number of their own; each filing's
  exhibit list numbers them, and a number is never reused once communicated.
- **Deadlines and hearings** – one note per date, computed with French public holidays and the 641/642 rules
  (dates are flagged *to be checked* until confirmed), reminders, dashboards (Obsidian Bases), `.ics` export and
  sync to an Outlook calendar.
- **Correspondence** – Outlook import, filing into cases, and drafting outgoing emails that the user reviews and
  sends from Outlook (the plugin never sends anything itself).
- **Property checks** – every note is checked against a schema; problems are shown in a banner with one-click
  fixes.
- **Document templates** – a wand button in a filing's header (`_Acte.md`) applies a template from the models
  folder: the body is replaced (properties kept), with `{{prenom}}`/`{{nom}}` filled from the case's client record.
- **Vault setup** – on first run, the system folders (`00 A classer` … `70 Archives`) and default dashboards are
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

`main.js` is a build output and is not committed: run `npm run build` after every clone or pull.

## Scripts

| Command | Purpose |
|---|---|
| `npm run build` | TypeScript check, doc references, tests, then bundle `main.js` (any failure blocks the build) |
| `npm test` | unit tests of the pure functions (`test/`) |
| `npm run check-docs` | checks that every file named in code comments and docs exists (also run by `npm run build`) |
| `npm run smoke-export` | end-to-end export test outside Obsidian: sample acte → Word template → XML check → PDF via LibreOffice if installed (`-- --builtin` for the built-in template, `-- file.docx` for another) |
| `npm run smoke-piste` | live test of the PISTE APIs used by the MCP server (credentials from `data.json`): Judilibre search / decision / taxonomy (`-- --legifrance` adds Légifrance, `-- --record` saves raw responses to `test/fixtures/piste/` for the tests) |
| `npm run check-version` | checks that `package.json`, `package-lock.json`, `manifest.json` and `versions.json` agree (also run by CI) |
| `npm run version-bump -- patch\|minor\|major\|beta` | bumps the version in those files (used by the `release-start` workflow) |
| `npm run package-release` | builds the release files into `release/` (plugin files and the installation zip) |
| `npm run notices` | regenerates `THIRD-PARTY-NOTICES.md` from the production dependencies |
| `npm run check-obsidian` | after an Obsidian update: checks that the undocumented Obsidian internals the plugin relies on are still there (`--latest` checks the newest release before updating) |

## Branches and releases (git flow)

- `main`: released code only, one tag per version (`X.Y.Z`, no `v` prefix as Obsidian requires); `develop`:
  next version; `feature/*` from and into `develop`; `release/X.Y.Z` and `hotfix/X.Y.Z` into `main`.
- **CI** (`.github/workflows/ci.yml`): `npm run build` and version checks on every push and pull request; the
  built plugin is attached to pull requests.
- **Start a release**: Actions → *release-start* → Run workflow (type `release` from `develop` or `hotfix` from
  `main`; bump `patch`, `minor`, `major` or `beta`). It creates the branch, bumps the version and opens the pull
  request to `main`.
- **Publish**: merging that pull request runs *release* (`.github/workflows/release.yml`): tag, GitHub release
  (`main.js`, `manifest.json`, `styles.css` for the Obsidian store and BRAT, plus the installation zip; a
  `-beta.N` version is a pre-release), and a pull request merging `main` back into `develop`.

## Documentation (French)

- [`GUIDE_UTILISATEUR.md`](GUIDE_UTILISATEUR.md) – day-to-day use
- [`DESIGN.md`](DESIGN.md) – data flow, code organisation and maintenance rules
- [`src/schema.ts`](src/schema.ts) – note property schema (executable reference)

## Disclosures

As required by the Obsidian developer policies:

- **Network use** — only when the corresponding feature is configured or used: Légifrance and Judilibre public APIs
  through PISTE (`piste.gouv.fr`, legal references only, never case content); the OCR service `ocr.e-actes.app`
  (an API key is required; documents are sent only when the user runs OCR); the user's own IMAP/SMTP mail server;
  the user's own git server for the vault backup (the whole vault is pushed there: use a private, trusted server).
- **Local server** — an MCP server for the Claudian assistant listens on `127.0.0.1` only, protected by a token.
- **Files outside the vault** — Outlook integration (Windows) runs PowerShell scripts shipped with the plugin;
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

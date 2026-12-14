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
  "open case only" eye toggle, collapsed note properties (Alt+P), pause switch.

## Installation (development)

```bash
cd <vault>/.obsidian/plugins
git clone git@github.com:eflorent2020/fallkasten.git e-actes
cd e-actes
npm install
npm run build        # type check + tests + main.js
```

Then enable **e-actes.app** in Obsidian (Settings → Community plugins).

`main.js` is a build output and is not committed: run `npm run build` after every clone or pull.

## Scripts

| Command | Purpose |
|---|---|
| `npm run build` | TypeScript check, doc references, tests, then bundle `main.js` (any failure blocks the build) |
| `npm test` | unit tests of the pure functions (`test/`) |
| `npm run check-docs` | checks that every file named in code comments and docs exists (also run by `npm run build`) |
| `npm run smoke-export` | end-to-end export test outside Obsidian: sample acte → Word template → XML check → PDF via LibreOffice if installed (`-- --builtin` for the built-in template, `-- file.docx` for another) |
| `npm run smoke-piste` | live test of the PISTE APIs used by the MCP server (credentials from `data.json`): Judilibre search / decision / taxonomy (`-- --legifrance` adds Légifrance, `-- --record` saves raw responses to `test/fixtures/piste/` for the tests) |
| `npm run check-obsidian` | after an Obsidian update: checks that the undocumented Obsidian internals the plugin relies on are still there (`--latest` checks the newest release before updating) |

GitHub Actions (`.github/workflows/build.yml`) runs `npm run build` on every push and pull request.

## Documentation (French)

- [`GUIDE_UTILISATEUR.md`](GUIDE_UTILISATEUR.md) – day-to-day use
- [`DESIGN.md`](DESIGN.md) – data flow, code organisation and maintenance rules
- [`src/schema.ts`](src/schema.ts) – note property schema (executable reference)

## Confidentiality

This repository contains **code only**. Client data lives in the vault, outside the plugin folder. The files the
plugin writes into its own folder (`data.json` for settings and shown reminders, `journal.log`) may contain client
names and paths: they are excluded by `.gitignore` and must never be committed.

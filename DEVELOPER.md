<p align="center">
  <img src="assets/banner.svg" alt="alex-app.fr — case management for law firms, inside Obsidian" width="100%">
</p>

# Notes for developers

## Scripts

| Command | Purpose |
|---|---|
| `npm run build` | TypeScript check, doc references, tests, then bundle `main.js` (any failure blocks the build) |
| `npm test` | unit tests of the pure functions (`test/`) |
| `npm run check-docs` | checks that every file named in code comments and docs exists (also run by `npm run build`) |
| `npm run smoke-export` | end-to-end export test outside Obsidian: sample acte → Word template → XML check → PDF via LibreOffice if installed (`-- --builtin` for the built-in template, `-- file.docx` for another) |
| `npm run smoke-auth` | live check of the alex-app.fr account and services, without an account (`-- --local`: local stack; `SITE_AUTH=user:password` while the site is private): OAuth metadata, JWKS, the plugin's DPoP proof accepted by the token endpoint, the `alex-assistant` client, `/autoriser`, the 401 challenges of mcp (DPoP and Bearer) and ocr |
| `"authEnvironment": "local"` in `data.json` → `settings` | points the alex-app.fr account at the local stack (`http://localhost:8085/api`, mcp `:8090`, ocr `:8000`; `src/auth/config.ts`); not in the settings tab; reload the plugin after the change |
| `npm run check-version` | checks that `package.json`, `package-lock.json`, `manifest.json` and `versions.json` agree (also run by CI) |
| `npm run version-bump -- patch\|minor\|major\|beta\|current` | bumps the version in those files (used by the `release-start` workflow) |
| `npm run package-release` | builds the release files into `release/` (plugin files and the installation zip) |
| `npm run package-starter-vault` | builds the downloadable **starter vaults** into `release/`, in two variants: `alex-coffre-<v>.zip` and `alex-coffre-accessible-<v>.zip` (plus the stable names `alex-coffre.zip`, `alex-coffre-accessible.zip`; a plugin with `"variants": ["accessible"]` in `starter-vault.json` — Accessibility Enhancer — goes only into the accessible one): `.obsidian/` with Alex, Templater, Print and Copilot enabled, each third-party plugin with its `LICENSE` in its folder; nothing at the vault root. Third-party plugins are pinned in `starter-vault.json` and **sha256-checked** (a changed upstream file fails the release). To bump one: change its `tag`, then `node scripts/package-starter-vault.mjs --print-hashes <id>` and copy the hashes. `--cache <dir>` reads `<dir>/<id>/` instead of downloading. Run by the release workflow after `package-release`. |
| `npm run notices` | regenerates `THIRD-PARTY-NOTICES.md` from the production dependencies |
| `npm run check-obsidian` | after an Obsidian update: checks that the undocumented Obsidian internals the plugin relies on are still there (`--latest` checks the newest release before updating) |

## Branches and releases (git flow)

| Branch | Role |
|---|---|
| `main` | released code only; every commit on `main` is a tagged version (`X.Y.Z`, **no `v` prefix**, as Obsidian requires) |
| `develop` | integration of the next version |
| `feature/<name>` | one feature: branched from `develop`, merged back into `develop` by pull request |
| `release/X.Y.Z` | release freeze (version number, last-minute fixes): merged into `main` |
| `hotfix/X.Y.Z` | urgent fix branched from `main`: merged into `main` (and back into `develop`) |

`main` requires a pull request and a green CI; `develop` requires a green CI.

- **CI** (`.github/workflows/ci.yml`): `npm run build` and version checks on every push and pull request; the
  built plugin (`main.js`, `manifest.json`, `styles.css`) is attached to pull requests to try it before merging.
  On pull requests and dispatched runs, `Git flow branch rules` rejects merges outside git flow (`feature/`, `feat/`,
  `fix/`, `chore/`, `perf/`, `docs/`, `dependabot/` → `develop`; `release/*`, `hotfix/*` → `main`; `main` →
  `develop`); `Workflow lint` runs actionlint. Dependabot (npm, GitHub Actions) targets `develop`. Same rules and
  release workflows as alex-app.fr, mcp.alex-app.fr and ocr.alex-app.fr.
- **Repository settings**: `main` and `develop` protected (pull request, checks `build`, `Git flow branch rules`,
  `Workflow lint`), merge commits only (a squash would break the back-merges), merged branches deleted.

### Publishing a version

1. Features are developed on `feature/<name>` (from `develop`) and merged into `develop` by pull request. Label
   pull requests `nouveauté` (feature), `correction` (fix) or `documentation`: release notes are grouped by these
   labels (`.github/release.yml`).
2. Actions → **release-start** → Run workflow: type `release` (from `develop`) or `hotfix` (from `main`), bump
   `minor`, `patch`, `major`, `beta` or `current` (release the version already declared). The workflow creates `release/X.Y.Z`, bumps the version
   (`scripts/version-bump.mjs`: `package.json`, `package-lock.json`, `manifest.json`, `versions.json`), runs the CI
   and opens the pull request to `main`.
3. Last-minute fixes go on the `release/X.Y.Z` branch (no new features).
4. Merge the pull request: the **release** workflow (`.github/workflows/release.yml`) checks the versions, builds,
   tests, tags `X.Y.Z` and publishes the GitHub release — `main.js`, `manifest.json`, `styles.css` (Obsidian store,
   BRAT) and `alex-plugin-X.Y.Z.zip` (manual install, with `LICENSE` and `THIRD-PARTY-NOTICES.md`); a `X.Y.Z-beta.N`
   version is published as a pre-release. It then deletes the release branch, runs the CI on `main` (the checks of the
   next pull request, which `GITHUB_TOKEN` cannot trigger) and opens the pull request merging `main` back into
   `develop`: merge it.

Locally: `npm run check-version`, `npm run version-bump -- beta`, `npm run package-release` (after `npm run build`).

## Checking Obsidian internals (`npm run check-obsidian`)

In a terminal, from the plugin folder (`.obsidian/plugins/alex`):

| Command | What is checked |
|---|---|
| `npm run check-obsidian` | the Obsidian version installed on this computer (the most recent one found) |
| `npm run check-obsidian -- --all` | every version found on this computer |
| `npm run check-obsidian -- --latest` | the latest published version, **before** updating (downloaded from GitHub) |
| `npm run check-obsidian -- --version 1.15.1` | a specific published version (downloaded) |
| `npm run check-obsidian -- <path>\obsidian-x.y.z.asar` | a specific archive |

The script looks in Obsidian's code for the names the plugin depends on (list: `scripts/obsidian-internals.json`)
and prints `OK` or `ABSENT`, with the affected feature and the source file to adapt. Exit code: 0 = everything is
present, 1 = at least one item is missing, 2 = Obsidian not found.

Limitation: it detects that a name has **disappeared**, not that its behaviour has changed; the diagnostic run at
startup tests the version actually running. No vault data is sent (`--latest` and `--version` only download
Obsidian's public archive).

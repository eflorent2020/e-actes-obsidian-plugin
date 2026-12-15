# Notes for developers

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

## Vérification des API Obsidian (`npm run check-obsidian`)

Dans un terminal, depuis le dossier du plugin (`.obsidian/plugins/e-actes`) :

| Commande | Ce qui est vérifié |
|---|---|
| `npm run check-obsidian` | la version d'Obsidian installée sur ce poste (la plus récente trouvée) |
| `npm run check-obsidian -- --all` | toutes les versions trouvées sur ce poste |
| `npm run check-obsidian -- --latest` | la dernière version publiée, **avant** de mettre à jour (téléchargée depuis GitHub) |
| `npm run check-obsidian -- --version 1.15.1` | une version publiée précise (téléchargée) |
| `npm run check-obsidian -- <chemin>\obsidian-x.y.z.asar` | une archive précise |

Le script cherche dans le code d'Obsidian les noms dont dépend le plugin (liste :
`scripts/obsidian-internals.json`) et affiche `OK` ou `ABSENT` avec la fonction touchée et le fichier source à
adapter. Code de sortie : 0 = tout est présent, 1 = au moins un élément absent, 2 = Obsidian introuvable.

Limite : il détecte qu'un nom a **disparu**, pas qu'il a changé de comportement ; le diagnostic au démarrage teste,
lui, la version réellement lancée. Aucune donnée du coffre n'est envoyée (`--latest` et `--version` ne font que
télécharger l'archive publique d'Obsidian).

## Publier une version (gitflow)

1. Les fonctions sont développées sur `feature/<nom>` (depuis `develop`) et fusionnées dans `develop` par pull request.
2. Actions → **release-start** → Run workflow : type `release` (depuis `develop`) ou `hotfix` (depuis `main`),
   montée `minor`, `patch`, `major` ou `beta`. Le workflow crée `release/X.Y.Z`, monte la version
   (`scripts/version-bump.mjs`), lance la CI et ouvre la pull request vers `main`.
3. Corrections de dernière minute : sur la branche `release/X.Y.Z`. Étiqueter les pull requests (`nouveauté`,
   `correction`, `documentation`) : les notes de version en dépendent (`.github/release.yml`).
4. Fusionner la pull request : le workflow **release** publie la release `X.Y.Z` (fichiers pour la boutique et zip
   `scripts/package-release.mjs`) et ouvre le report `main` → `develop`, à fusionner.

En local : `npm run check-version`, `npm run version-bump -- beta`, `npm run package-release` (après `npm run build`).

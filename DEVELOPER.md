# Notes for developers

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
4. Fusionner la pull request : le workflow **release** publie la release `X.Y.Z` (fichiers pour la boutique et zips
   `scripts/package-release.mjs`) et ouvre le report `main` → `develop`, à fusionner.

En local : `npm run check-version`, `npm run version-bump -- beta`, `npm run package-release` (après `npm run build`).

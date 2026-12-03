# Fallkasten

Plugin [Obsidian](https://obsidian.md) de gestion de dossiers pour un cabinet d'avocat (pratique française : JAF,
conclusions, pièces et bordereaux, numéros RG, délais de procédure art. 641 / 642 CPC, agenda et rappels,
correspondance via Outlook).

Nécessite le plugin **Claudian**.

## Installation (développement)

```bash
cd <coffre>/.obsidian/plugins
git clone git@github.com:eflorent2020/fallkasten.git
cd fallkasten
npm install
npm run build        # vérification TypeScript + tests + main.js
```

Puis activer « Fallkasten » dans Obsidian (Paramètres → Plugins communautaires). Au premier lancement, le plugin
crée les dossiers système du coffre (`00 A classer` … `70 Archives`).

## Commandes

| Commande | Rôle |
|---|---|
| `npm run build` | vérification TypeScript, tests, puis `main.js` |
| `npm test` | tests des fonctions pures (`test/`) |
| `npm run check-obsidian` | vérifie qu'Obsidian contient encore les éléments internes utilisés (après une mise à jour) |

## Documentation

- `GUIDE_UTILISATEUR.md` : utilisation au quotidien
- `DESIGN.md` : flux de données et organisation du code
- `DICTIONNAIRE.md` : schéma des propriétés des notes

## Confidentialité

Ce dépôt ne contient **que le code**. Les données du coffre (dossiers clients) et les fichiers que le plugin écrit
dans son dossier (`data.json`, `journal.log`) sont exclus par `.gitignore` et ne doivent jamais être versionnés.

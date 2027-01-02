# Relais BODACC du bac à sable

Réglage **« Recherches BODACC depuis le bac à sable »** (`relaisBodacc`, actif par défaut depuis 0.18.1 ; effectif avec la
restriction au bac à sable et les outils juridiques).

L'assistant, restreint aux copies anonymisées, appelle les outils `bodacc_*` du serveur MCP « Alex » avec les jetons
de sa copie (`EFL_7`). Juste avant l'appel, le relais remplace les jetons par les vrais noms et ajoute
`masquer_personnes` (le serveur marque alors les personnes physiques `⟦P:…⟧`, les annonces `⟦ID:…⟧`, et masque
adresses, SIREN et n° RG). Juste après, il remplace les marques et les noms connus de la copie par des jetons
(`EFL_7`, nouveaux noms `TEO_B1`, annonces `BODACC-3`). **Le vrai nom ne passe jamais par le modèle.** La
dé-anonymisation restitue aussi les jetons et références du relais.

| | Claude Code (Copilot) | OpenCode (Copilot) |
|---|---|---|
| Mécanisme | hooks PreToolUse / PostToolUse de `.claude/settings.json` (`^mcp__alex__bodacc_.*$`), script `<plugin>/relais-bodacc.cjs` exécuté par le programme OpenCode en mode Bun (`BUN_BE_BUN=1` : Obsidian 1.16 n'exécute pas de script, fusible RunAsNode désactivé ; Claude Code non plus ; Node n'est pas forcément installé). Sans OpenCode : hooks non posés | plugin v2 `.opencode/plugins/alex-bodacc.js` : `ctx.tool.transform` remplace l'`execute` des outils `bodacc_*` du serveur `alex`, Code Mode coupé |
| Ce que voit le modèle (vérifié) | ses arguments d'origine (jetons) et la réponse ré-anonymisée | idem |
| Vrai nom stocké localement | la trace du hook « avant » dans le transcript `~/.claude/projects/…` (hors coffre) | aucun (`opencode.db`) |
| Si le script ne démarre pas | appel bloqué (`onFailure: "block"` sur le hook « avant ») ; le script ne lève jamais | plugin non chargé : appel avec les jetons, réponse non filtrée |

Vérifications faites (janvier 2027, Claude Code 2.1.319, OpenCode 2.7.0 et 2.2.7 — celui de Copilot) avec un outil MCP factice : l'entrée
réécrite par un hook n'entre ni dans l'historique du modèle ni dans son transcript ; un hook « après » qui échoue
laisse passer la réponse d'origine, d'où un script qui ne lève jamais (réponse retenue) ; OpenCode 2.x n'exécute plus
les hooks `tool.execute.before/after` et n'enveloppe pas les appels faits en Code Mode.

Le relais ne charge pas stella : le plugin (mot de passe des copies dans le trousseau d'Obsidian, moteur) écrit dans la
carte chiffrée de chaque copie le dictionnaire du relais (jeton affiché → texte d'origine), et les clés de carte des
copies dans `<plugin>/relais-bodacc.json`. **Limite** : un assistant qui utilise Bash pourrait lire ce fichier ; d'où
un réglage désactivable (actif par défaut, choix du cabinet).

Code : `src/anonymisation/relais-bodacc.ts` (logique pure), `src/relais/` (hook, plugin OpenCode, fichiers),
`src/vault-init/relais-bodacc.ts` (installation), `anonymisation/index.ts` (`syncRelais`, restitution) ; serveur :
`masquer_personnes` (mcp.alex-app.fr ≥ 0.16, `fr.alex_app.mcp.bodacc.Masquage`).

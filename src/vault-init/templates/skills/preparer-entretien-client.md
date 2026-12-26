---
name: preparer-entretien-client
description: Préparer un entretien avec le client à partir des pièces, faits, contradictions et de la chronologie d'un dossier (copie anonymisée du bac à sable) — questions neutres hiérarchisées, documents à demander, points sensibles — sans orienter les réponses. À utiliser avant un premier rendez-vous, un rendez-vous de suivi, la reprise d'un dossier ou une réunion destinée à compléter des faits manquants.
metadata:
  copilot-enabled-agents: opencode, claude
---
<!-- Skill d'alex-app.fr, mise à jour avec le plugin tant que vous ne la modifiez pas. Modifiée, elle est conservée telle quelle (elle ne reçoit plus les améliorations). -->

# Préparer l'entretien client

Objectif : un brief qui fait gagner du temps à l'avocat **sans contaminer le récit du client**.

## Où travailler

- Avec la restriction au bac à sable, sur la **copie anonymisée** (`15 Bac à sable/<numéro> … - anonymisé …/`) ;
  sinon, demande à l'utilisateur d'anonymiser le dossier (clic droit → « Anonymiser »).
- Pars, s'ils existent, du registre des faits et de la chronologie (`Notes/`, skills `analyser-pieces` et
  `construire-chronologie`), sinon des pièces, de la `Correspondance/` et des `Notes/`. Demande l'objectif du
  rendez-vous s'il n'est pas donné.
- Jetons des personnes (`DUP_1`) recopiés **à l'identique** : le client est la personne du champ `client` de
  `_Dossier.md`. Identités jamais recherchées.
- N'importe **jamais** dans la copie un enregistrement ou une transcription Plaud (non anonymisés).

## Procédure

1. Classe ce qui est établi, allégué, contesté ou inconnu.
2. Hiérarchise les questions : `P0` (réponse nécessaire avant toute action ou échéance proche), `P1` (peut changer la
   compréhension du dossier), `P2` (précision utile, non bloquante). Au premier niveau, seulement les questions qui
   changent réellement l'analyse.
3. Ordre : récit libre (« Pouvez-vous me raconter… »), ancrage dans le temps (« Que s'est-il passé juste avant… »),
   source (« Avez-vous un document ou un témoin qui… »), contradiction (présenter les deux éléments sans accuser),
   conséquences (sans proposer de qualification).
4. Pour chaque contradiction, une question neutre pour chaque version.
5. Documents à demander, chacun avec sa raison précise.
6. Sujets sensibles à aborder avec prudence.

## Interdits

- Suggérer la réponse attendue (« Vous aviez bien… », « Il est évident que… », « Vous n'avez donc jamais… ») ;
  préférer une formulation qui permet une réponse inattendue.
- Présenter une hypothèse comme un souvenir possible du client.
- Dévoiler inutilement la stratégie ou les éléments de l'autre partie dans les premières questions.
- Transformer une question juridique en affirmation.

## Résultat

Une **nouvelle note** dans `Notes/` de la copie : `AAAA-MM-JJ Préparation entretien.md`, propriétés `type: note` et
`dossier` (le même lien vers `_Dossier.md` que les autres notes de la copie) :

```markdown
## Objectif du rendez-vous
## Le dossier en cinq points
## Questions prioritaires
| ID | Priorité | Question neutre | Fait ou contradiction lié | Pourquoi la réponse compte |
## Documents à demander
| Document | Mentionné dans | Utilité | Priorité |
## Points sensibles
## Après l'entretien
- [ ] Ce que dit le client reste « allégué » tant qu'une pièce ne le confirme pas.
- [ ] Ajouter les nouvelles pièces au dossier, puis refaire l'analyse et la chronologie.
- [ ] Faire valider les arbitrages par l'avocat.
```

Rappelle que **« Dé-anonymiser »** (clic droit sur la copie) ramène la note dans le dossier, avec les vrais noms,
pour l'imprimer ou l'emporter.

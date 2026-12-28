---
name: preparer-audience
description: Préparer une audience (plaidoirie, mise en état, référé, médiation…) à partir de la copie anonymisée du dossier dans le bac à sable — fiche d'audience avec l'essentiel des faits, nos prétentions, nos moyens forts et les points faibles, les moyens adverses et nos réponses, les pièces clés avec leur numéro de bordereau, les questions probables du juge, ce qu'il faut emporter. À utiliser quand l'utilisateur demande de préparer une audience, une plaidoirie, un dossier de plaidoirie ou une fiche d'audience, ou de faire le point avant de passer devant le juge.
metadata:
  copilot-enabled-agents: opencode, claude
---
<!-- Skill d'alex-app.fr, mise à jour avec le plugin tant que vous ne la modifiez pas. Modifiée, elle est conservée telle quelle (elle ne reçoit plus les améliorations). -->

# Préparer une audience

Objectif : une **fiche d'audience** que l'avocat lit en dix minutes avant de se lever — courte, hiérarchisée, chaque
affirmation reliée à une pièce ou à une écriture. Pas un nouveau jeu de conclusions.

## Où travailler

- **Jamais dans le vrai dossier** : sur la **copie anonymisée** (`15 Bac à sable/<numéro> … - anonymisé …/`) ; si elle
  n'existe pas ou date d'avant les dernières écritures, demande à l'utilisateur d'anonymiser le dossier (clic droit →
  « Anonymiser »), puis attends.
- Jetons des personnes (`DUP_1`) recopiés **à l'identique** ; identités jamais recherchées.

## 1. Situer l'audience

- La note d'audience : `Procédures/<procédure>/Agenda/AAAA-MM-JJ Audience - <objet>.md` de la copie
  (`type: audience` : date, heure, juridiction, salle, `objet`, `statut`, renvoi). S'il y en a plusieurs à venir, demande
  laquelle. `_Procédure.md` : juridiction, nature, RG, rôle du client.
- L'objet commande la fiche : **plaidoirie** (fond) → fiche complète ; **mise en état** / **AOMP** → état des
  échanges, calendrier, incidents, demandes à formuler ; **référé** → urgence, trouble ou contestation sérieuse,
  mesures demandées ; **délibéré**, **médiation** → l'essentiel seulement.

## 2. Rassembler — sans refaire

Reprends ce qui existe dans `Notes/` de la copie : registre des faits, chronologie, raisonnement, critique des
conclusions (skills `analyser-pieces`, `construire-chronologie`, `raisonnement-juridique`, `critique-conclusions`).
Lis les **dernières écritures** de chaque partie (`Actes/` de la procédure : conclusions, `partie` = `nous` /
`adverse`) et leurs bordereaux (`Bordereau des pièces.md`). Ce qui manque n'est pas refait ici : signale-le et
propose la skill qui le produit. Les sources juridiques ne sont citées que si elles ont été ouvertes (méthode :
`raisonnement-juridique` § 5) ; sinon `À VÉRIFIER`.

## 3. Construire la fiche

1. **L'affaire en trois phrases** : qui demande quoi, à qui, pourquoi.
2. **Nos prétentions** (dispositif de nos dernières conclusions) et celles de l'adversaire.
3. **Nos 3 à 5 moyens forts**, du plus décisif au moins décisif : la règle (texte, décision de référence), les faits
   et **les pièces qui les prouvent** (numéro du bordereau et intitulé : jamais renumérotées, règle 3).
4. **Nos points faibles** et la réponse prévue.
5. **Moyens adverses** et nos réponses, avec les pièces à opposer.
6. **Questions probables du juge** (5 au plus) et réponse courte à chacune ; moyens qu'il pourrait relever d'office
   (art. 12 et 16 CPC).
7. **Chiffres** : montants demandés, calcul, pièces justificatives ; dates clés (de la chronologie).
8. **À emporter / à faire avant** : pièces à apporter, à communiquer encore, conclusions de dernière heure, sans
   rien modifier dans l'agenda (règle 9).

## Résultat

Une **nouvelle note** dans `Notes/` de la copie : `AAAA-MM-JJ Fiche d'audience - <objet>.md` (date de l'audience),
propriétés `type: note`, `dossier` (le même lien vers `_Dossier.md` que les autres notes de la copie), `date`,
`participants: []`, `tags: [audience]`, avec en tête un lien vers la note d'audience. Ne modifie pas la note
d'audience elle-même, sauf si l'utilisateur demande d'en compléter la section `## Préparation`.

Termine par les points `À VÉRIFIER` et rappelle que **« Dé-anonymiser »** (clic droit sur la copie) ramène la fiche
dans le dossier, avec les vrais noms, pour l'imprimer.

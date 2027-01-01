---
name: controler-projet
description: Contrôler, avant validation par l'avocat, un projet de courrier, de courriel, de note ou de consultation rédigé avec l'assistant, dans une copie anonymisée du bac à sable — faits, pièces, dates, montants, citations, sources juridiques, demandes et engagements, omissions, faits contraires, lecture adverse — avec un verdict qui n'est jamais « prêt à envoyer ». À utiliser quand l'utilisateur demande de contrôler, vérifier ou relire un tel projet avant de le remettre ou de l'envoyer. Pour des conclusions ou un autre acte de procédure, voir la skill critique-conclusions.
metadata:
  copilot-enabled-agents: opencode, claude
---
<!-- Skill d'alex-app.fr, mise à jour avec le plugin tant que vous ne la modifiez pas. Modifiée, elle est conservée telle quelle (elle ne reçoit plus les améliorations). -->

# Contrôler un projet

Cherche activement ce qui peut rendre le projet **faux, trompeur, incomplet, incohérent ou dangereux**. Ce n'est pas
une relecture de style. La décision finale appartient à l'avocat.

## Où travailler

- Avec la restriction au bac à sable, sur la **copie anonymisée** (`15 Bac à sable/<numéro> … - anonymisé …/`) ; le
  projet est une note de la copie (`Notes/`, ou une correspondance sortante de `Correspondance/`). Sinon, demande à
  l'utilisateur d'anonymiser le dossier (clic droit → « Anonymiser »). Un acte de procédure (conclusions, assignation,
  requête) relève de la skill `critique-conclusions`.
- Contrôle contre les pièces (`Pièces/<pièce>/_Piece.md`), le registre des faits et la chronologie s'ils existent
  (`Notes/`), `_Dossier.md` et les fiches de `_Personnes liées/`.
- Jetons des personnes (`DUP_1`) recopiés **à l'identique** ; identités jamais recherchées.
- Ne modifie pas le projet : le rapport propose des corrections, l'avocat décide.

## Procédure

1. Identifie la note contrôlée et sa date de modification.
2. Contrôle chaque nom (jeton) et qualité, date, montant, pièce, citation et source juridique.
3. Cherche les affirmations sans référence, et les références qui ne soutiennent pas l'affirmation.
4. Confronte le projet aux faits contraires et aux contradictions du dossier ; vérifie que les réserves utiles n'ont
   pas disparu à la rédaction.
5. Vérifie demandes, délais (calcul refait, règle du catalogue `60 Documentation/Délais/`), concessions, engagements,
   destinataires, pièces jointes réellement disponibles.
6. Sources juridiques : rouvre chaque texte et chaque décision selon la méthode de la skill `raisonnement-juridique`
   (§ 5 : texte en version applicable, décision pesée selon sa formation et sa publication ; références et notions
   seulement vers les outils `Alex`, règle 6 ; outils `bodacc_*` exceptés, d'interrogation libre). Une source qui ne s'ouvre pas est une anomalie, jamais confirmée
   d'après le texte du projet. Signale une source défavorable pertinente passée sous silence.
7. Lecture adverse : ambiguïtés et points faciles à contester.

## Gravité et verdict

- `bloquante` : source inventée ou introuvable, fait déterminant sans pièce, identité ou montant incertain,
  contradiction masquée, demande non validée, divulgation sensible, conclusion incompatible avec les sources ;
- `majeure` : formulation trop affirmative, portée juridique exagérée, pièce importante manquante, ambiguïté qui peut
  changer le sens ;
- `mineure` : forme, cohérence, précision sans effet probable sur le fond.

Un seul verdict : `refusé` (au moins une anomalie bloquante), `à corriger` (au moins une majeure), `prêt pour
validation par l'avocat` (aucune bloquante ni majeure connue). Jamais « validé », « conforme », « prêt à envoyer ».
N'évalue pas les chances de succès ; ne minimise pas une anomalie parce que le projet paraît convaincant.

## Résultat

Une **nouvelle note** dans `Notes/` de la copie : `AAAA-MM-JJ Contrôle - <projet>.md`, propriétés `type: note` et
`dossier` (le même lien vers `_Dossier.md` que les autres notes de la copie) :

```markdown
## Projet contrôlé
## Verdict
## Anomalies
| ID | Gravité | Passage | Constat | Source de contrôle | Correction proposée | À valider |
## Contrôles faits
- [ ] Identités et qualités  - [ ] Dates et chronologie  - [ ] Montants et calculs  - [ ] Faits et pièces
- [ ] Citations  - [ ] Sources juridiques  - [ ] Faits contraires  - [ ] Demandes et engagements  - [ ] Confidentialité
## Points non contrôlables
## À faire par l'avocat
- [ ] Arbitrages de fond.  - [ ] Sources décisives relues.  - [ ] Version finale relue.
```

Rappelle que **« Dé-anonymiser »** (clic droit sur la copie) ramène le rapport (et le projet corrigé) dans le
dossier, avec les vrais noms.

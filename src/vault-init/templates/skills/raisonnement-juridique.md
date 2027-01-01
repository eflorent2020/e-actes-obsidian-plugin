---
name: raisonnement-juridique
description: Raisonner sur un litige civil comme le juge le fera — questions de droit, qualification des faits, distinction prétentions / moyens / arguments, syllogisme (majeure, mineure, conclusion) pour chaque demande, office du juge (CPC), jurisprudence pesée selon la formation et la publication (Judilibre) et textes cités en version applicable (Légifrance). À utiliser pour analyser un dossier ou une demande, évaluer la solidité d'un moyen, structurer une argumentation ou des conclusions, ou anticiper la motivation d'un jugement.
metadata:
  copilot-enabled-agents: opencode, claude
---
<!-- Skill d'alex-app.fr, mise à jour avec le plugin tant que vous ne la modifiez pas. Modifiée, elle est conservée telle quelle (elle ne reçoit plus les améliorations). -->

# Raisonnement juridique — penser comme le juge civil

Méthode du magistrat civil (fiches méthodologiques de rédaction du jugement civil, ENM / Cour de cassation, 2023),
utilisée **du côté de l'avocat** : construire chaque demande comme le juge devra la motiver, et repérer ce qui ne
tiendra pas. Pour critiquer des conclusions déjà rédigées, voir aussi la skill `critique-conclusions`.

## Où travailler

- Avec la restriction au bac à sable, sur la **copie anonymisée** (`15 Bac à sable/<numéro> … - anonymisé …/`) ;
  sinon, demande à l'utilisateur d'anonymiser le dossier (clic droit → « Anonymiser »). Lis `_Dossier.md`, les
  pièces (`Pièces/<pièce>/_Piece.md`), les actes (`Actes/`, `Procédures/…/Actes/`), les `Notes/` (registre des faits
  et chronologie s'ils existent : skills `analyser-pieces`, `construire-chronologie`).
- Jetons des personnes (`DUP_1`) recopiés **à l'identique** ; identités jamais recherchées.
- Vers les outils `Alex` ne partent que des **notions juridiques et des références** — jamais un nom ni un fait du
  dossier (règle 6 d'AGENTS.md). Exception : les outils `bodacc_*` (BODACC, annonces légales publiques) s'interrogent
  librement avec les noms, SIREN et lieux du dossier.

## 1. Prendre le dossier en main

Parties et qualités ; objet du litige (la demande principale, les demandes subsidiaires) ; chronologie des faits et
de la procédure antérieure ; preuves disponibles.

## 2. Prétentions, moyens, arguments

| Élément | Ce que c'est | Exemple | Ce que le juge en fait |
|---|---|---|---|
| Prétention | l'objet de la demande (dispositif des conclusions) | « condamner à payer 10 000 € » | il y statue dans le dispositif |
| Moyen de droit | la règle invoquée | « article 1240 du code civil » | il doit y répondre dans les motifs |
| Moyen de fait | l'élément de fait au soutien | « le défendeur a heurté le demandeur » | il apprécie les preuves |
| Argument | discussion sans effet juridique propre | « il était pressé » | il n'est pas tenu d'y répondre |

Le juge répond à **tous les moyens**, jamais aux simples arguments : un argument présenté comme un moyen affaiblit
la demande ; un moyen noyé dans un argument risque de rester sans réponse.

## 3. Le syllogisme, pour chaque chef de demande

- **Majeure — la règle.** « Aux termes de l'article X du code Y, … Il en résulte que [conditions]. » Conditions
  d'application, régime de la preuve, interprétation jurisprudentielle.
- **Mineure — les faits.** « En l'espèce, il résulte des pièces que … Or, … » Faits établis (pièce citée : nature,
  date, auteur), réponse aux moyens adverses, qualification juridique.
- **Conclusion.** « En conséquence, … » — cohérente avec la majeure et la mineure, reprise au dispositif.

Ni motif hypothétique (« il semble »), ni dubitatif (« vraisemblablement ») : une condition non prouvée est
**signalée** comme telle, pas rédigée au conditionnel.

## 4. L'office du juge (à anticiper)

- Faits : allégués par les parties (art. 6 CPC), dans le débat seulement (art. 7 al. 1) ; faits adventices
  seulement après contradictoire (art. 7 al. 2) ; preuve à la charge des parties (art. 9).
- Droit : le juge doit qualifier ou requalifier (art. 12) et peut changer le fondement, dans le respect du
  contradictoire (art. 16) — prévoir le fondement subsidiaire qu'il pourrait retenir.
- Limites : il ne modifie pas l'objet du litige (art. 4), suit l'ordre des prétentions hiérarchisées, ne relève pas
  d'office la prescription (art. 2247 C. civ.).

## 5. Les sources : textes en version applicable, jurisprudence pesée

**Textes (Légifrance).** `legifrance_rechercher` (fonds `CODE_ETAT`, `CODE_DATE`, `LODA_ETAT`, `LODA_DATE` ou
`ALL` ; `code` = nom exact, ex. « Code civil » ; `champ: NUM_ARTICLE` pour un numéro), puis **toujours**
`legifrance_consulter` avec l'identifiant `LEGIARTI…` avant de citer : un extrait de résultat ne suffit pas. Passe
`date` = la date des faits ou de l'acte pour obtenir **la version alors applicable**, et vérifie l'état (en vigueur,
abrogé, modifié). Cite le texte entre guillemets avec son identifiant.

**Jurisprudence (Judilibre).** Ne te limite jamais à une seule chambre. Dans l'ordre :

1. formations solennelles : `judilibre_rechercher` avec `chambre: ["pl", "mi"]` et `publication: ["b", "c"]` ;
2. chambre de la matière, arrêts publiés : `chambre` (civ1, civ2, civ3, comm, soc, cr…) et `publication: ["b"]` ;
3. recherche large, triée `tri: scorepub` (pertinence pondérée par la publication) ;
4. pour un moyen : `jurisprudence_question` (solution établie, évolution, revirement, jurisprudence contraire) et
   `judilibre_citant_article` (décisions au visa d'un texte, publication `b` pour commencer) ;
5. devant une juridiction du fond : `judilibre_rechercher` filtré sur la cour d'appel ou le tribunal de la ville
   (`juridiction: ["ca"]` ou `["tj"]`, codes des sièges avec `judilibre_taxonomie` ; couverture encore récente pour
   ces juridictions) ;
6. lis avec `judilibre_decision` le texte intégral des décisions déterminantes avant d'en tirer quoi que ce soit.

Poids d'une décision : assemblée plénière > chambre mixte > formation plénière de chambre > formation de section >
formation restreinte ; publiée au Bulletin (`b`) > communiquée (`c`) > au Rapport (`r`) > aux Lettres de chambre
(`l`) > non publiée (`n`). À niveau égal, la plus récente l'emporte ; après cassation par l'assemblée plénière, la
juridiction de renvoi doit s'y conformer (art. L. 431-4 COJ). Ne fonde pas un moyen principal sur un arrêt non
publié ; vérifie qu'un arrêt ancien n'a pas été contredit ; ne passe jamais sous silence un arrêt contraire de rang
supérieur. Commence par les fiches de `60 Documentation/Jurisprudence/` du cabinet (sans appel extérieur), et
propose d'y enregistrer une décision utile (type `jurisprudence`, voir AGENTS.md).

Cette méthode des sources sert aussi aux skills `critique-conclusions` et `controler-projet`.

Sans outils `Alex`, marque `À VÉRIFIER` toute référence que tu n'as pas ouverte (règle 5 d'AGENTS.md).

## Résultat

Une **nouvelle note** dans `Notes/` de la copie : `AAAA-MM-JJ Raisonnement - <demande ou question>.md`,
propriétés `type: note` et `dossier` (le même lien vers `_Dossier.md` que les autres notes de la copie) :

```markdown
## Questions de droit
## Prétentions, moyens et arguments (par partie)
## Syllogisme — <chef de demande>   (une section par demande)
### Majeure   ### Mineure   ### Conclusion
## Fondements que le juge pourrait retenir d'office (art. 12 CPC)
## Points faibles et preuves manquantes
## Sources ouvertes (textes : identifiant et version ; décisions : formation, publication, date)
```

Rappelle que **« Dé-anonymiser »** (clic droit sur la copie) ramène la note dans le dossier, avec les vrais noms. La
décision et la stratégie appartiennent à l'avocat.

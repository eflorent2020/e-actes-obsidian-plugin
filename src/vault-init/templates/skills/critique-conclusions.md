---
name: critique-conclusions
description: Critiquer des conclusions ou un autre acte de procédure (assignation, requête, déclaration d'appel…) — les nôtres avant dépôt, ou ceux de l'adversaire pour préparer la réponse — dans une copie anonymisée du bac à sable, avec structure, références vérifiées, jurisprudence contraire ou plus récente moyen par moyen, cohérence avec les pièces et la procédure, note de critique avec anomalies classées. À utiliser quand l'utilisateur demande de relire, critiquer, auditer, « challenger » des conclusions ou un acte de procédure, ou de préparer une réponse aux conclusions adverses (pour un courrier, une note ou une consultation, voir la skill controler-projet).
metadata:
  copilot-enabled-agents: opencode, claude
---
<!-- Skill d'alex-app.fr, mise à jour avec le plugin tant que vous ne la modifiez pas. Modifiée, elle est conservée telle quelle (elle ne reçoit plus les améliorations). -->

# Critiquer des conclusions ou un acte de procédure

Règles d'AGENTS.md à garder en tête : **règle 1** (ne modifie JAMAIS l'acte critiqué : les corrections sont
proposées dans la note), **règle 3** (ne renumérote aucune pièce), **règle 5** (rien d'inventé ; ce qui n'est pas
vérifié est `À VÉRIFIER`), **règle 6** (vers les outils `Alex` : notions et références seulement ; outils `bodacc_*` exceptés, d'interrogation
libre).

La **méthode de fond** — prétentions / moyens / arguments, syllogisme, recherche et poids des sources — est celle de
la skill `raisonnement-juridique` : applique-la, ne la réinvente pas.

## Où travailler

- **Jamais dans le vrai dossier** (`10 Dossiers/`, refusé à l'assistant) : sur la **copie anonymisée**
  (`15 Bac à sable/<numéro> … - anonymisé …/`). Si elle n'existe pas, demande à l'utilisateur d'anonymiser le
  dossier (clic droit → « Anonymiser »), puis attends.
- L'acte est un dossier `Actes/<acte>/` de la copie (du dossier ou de `Procédures/<procédure>/`) : son texte est dans
  `_Acte.md`. La copie ne contient que des notes : s'il n'y a pas de texte (seulement un PDF), dis-le et arrête-toi.
- Jetons des personnes (`DUP_1`) recopiés **à l'identique** ; identités jamais recherchées.

## 1. Situer l'acte

- Propriété `partie` de `_Acte.md` : `nous` → **relecture avant dépôt** ; `adverse` → **préparation de la réponse**.
  En cas de doute, demande.
- Contexte : `_Procédure.md` (juridiction, nature, RG, rôle du client) et `_Dossier.md` (matière) de la copie.
- Assignation ou autre acte introductif d'instance : ne propose pas de répondre par avance aux moyens de défense de
  l'adversaire (voir aussi la skill `redaction-actes-introductifs` si elle est disponible).

## 2. Structure

Prétentions, moyens (fait et droit), pièces invoquées, dispositif — distingués selon `raisonnement-juridique` (§ 2).
Chaque prétention fondée sur un moyen et des pièces ; un dispositif qui récapitule sans ajouter. Exigences de forme
de la procédure (ex. art. 768 CPC devant le tribunal judiciaire, art. 954 en appel) : texte vérifié dans sa version
à la date de l'acte avant d'être cité.

## 3. Références citées

Une à une, selon `raisonnement-juridique` (§ 5) : `legifrance_consulter` pour un texte, `judilibre_rechercher` avec
le numéro de pourvoi puis `judilibre_decision` pour une décision. N'envoie que la référence, jamais le passage de
l'acte qui la cite. Chaque référence introuvable (❌) ou douteuse (⚠️ chambre, date, version) est reprise avec la
correction proposée.
Chaque référence vérifiée est citée **en lien markdown** vers sa source, avec l'`url` que donne l'outil :
`[Cass. 2e civ., 23 janv. 2020, n° 18-19.080](https://www.courdecassation.fr/decision/…)`,
`[C. civ., art. 1240](https://www.legifrance.gouv.fr/codes/article_lc/…)`. Sans `url` fournie, pas de lien inventé.

## 4. Moyens décisifs

Pour les moyens qui comptent (pas tous) : jurisprudence établie, **plus récente ou contraire**, et décisions au visa
des textes invoqués, cherchées et pesées selon `raisonnement-juridique` (§ 5). Pour chaque décision retenue :
référence et identifiant, solution, formation, publication, date, apport au moyen. Propose d'enregistrer une décision
utile comme fiche de `60 Documentation/Jurisprudence/` (type `jurisprudence`, voir AGENTS.md).

## 5. Cohérence avec le dossier (copie)

- Pièces citées ↔ `Bordereau des pièces.md` du dossier d'acte : numéros, intitulés, pièces citées mais absentes.
- Dates et délais ↔ notes d'agenda de la copie (échéances, audiences) : délai qui semble dépassé, date incohérente,
  sans rien modifier (règle 9).
- Parties, juridiction, n° RG ↔ `_Procédure.md` et `_Dossier.md`.

## 6. Anomalies et verdict

Classe chaque problème : `bloquante` (référence inventée ou introuvable, prétention sans moyen, pièce déterminante
absente du bordereau, délai dépassé, contradiction masquée), `majeure` (portée exagérée, moyen fragile face à une
jurisprudence contraire, ambiguïté qui change le sens), `mineure` (forme). Pour nos actes, un verdict : `refusé`,
`à corriger` ou `prêt pour validation par l'avocat` — jamais « prêt à déposer ».

## 7. Note de critique

Une **nouvelle note** dans `Notes/` de la copie : `AAAA-MM-JJ Critique - <nom du dossier d'acte>.md`, propriétés
`type: note`, `dossier` (le même lien vers `_Dossier.md` que les autres notes de la copie), `date`, `participants: []`,
`tags: [critique]`. Plan : `## Synthèse` (3 à 5 lignes, les 3 points majeurs, le verdict pour nos actes) ;
`## Structure` ; `## Références` ; `## Moyens` (un `###` par moyen : analyse, jurisprudence, force ou risque —
adverses : faiblesses et réponses possibles, pièces à opposer ; nôtres : failles, points à renforcer) ;
`## Cohérence avec le dossier` ; `## Anomalies` (tableau : gravité, passage, constat, correction proposée) ;
`## Actions proposées` (cases à cocher).

Termine par le lien vers la note, les points `À VÉRIFIER`, et rappelle que **« Dé-anonymiser »** (clic droit sur la
copie) ramène la note dans le dossier, avec les vrais noms.

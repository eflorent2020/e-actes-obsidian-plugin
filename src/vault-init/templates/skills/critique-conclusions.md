---
name: critique-conclusions
description: Critiquer des conclusions ou un autre acte de procédure du coffre — les nôtres avant dépôt, ou celles de l'adversaire pour préparer la réponse. Contrôle la structure, vérifie les références, cherche la jurisprudence contraire ou plus récente, vérifie la cohérence avec le dossier (pièces, délais) et rédige une note de critique dans Notes/ du dossier. À utiliser quand l'utilisateur demande de relire, critiquer, auditer, « challenger » des conclusions, une assignation ou une requête, ou de préparer une réponse aux conclusions adverses.
---
<!-- e-actes.app : skill fournie par le plugin, réécrite à chaque mise à jour. Pour l'adapter, copiez ce dossier sous un autre nom (ex. critique-conclusions-cabinet) : votre copie ne sera jamais modifiée. -->

# Critiquer des conclusions

Les règles du coffre (AGENTS.md) s'appliquent, en particulier :
- **règle 1** : ne modifie JAMAIS l'acte critiqué ; toute correction est proposée dans la note de critique ;
- **règle 5** : aucune décision, aucun article ni aucune citation inventés ; ce qui n'est pas vérifié est marqué `À VÉRIFIER` ;
- **règle 6** : vers les outils PISTE (Légifrance, Judilibre), n'envoie que des questions de droit et des références, jamais un nom, un fait ou un extrait du dossier.

## 1. Situer l'acte

- L'acte est le dossier `Actes/<acte>/` : son texte est dans `_Acte.md` ; s'il n'y a qu'un PDF (fichier propre du dossier d'acte), lis-le. Si aucun texte n'est disponible, dis-le et arrête-toi.
- Propriété `partie` de `_Acte.md` : `nous` → **relecture avant dépôt** ; `adverse` → **préparation de la réponse**. En cas de doute, demande.
- Lis `_Procédure.md` (juridiction, nature, RG, rôle du client) et `_Dossier.md` (matière) pour le contexte.
- Pour une **assignation ou un autre acte introductif d'instance** : ne propose pas de répondre par avance aux moyens de défense de l'adversaire (voir aussi la skill `redaction-actes-introductifs` si elle est disponible).

## 2. Structure

Repère les prétentions, les moyens (en fait et en droit), les pièces invoquées et le dispositif. Contrôle que chaque prétention est fondée sur un moyen et des pièces identifiées, et que le dispositif récapitule les prétentions sans en ajouter.
Les exigences de forme dépendent de la procédure (par ex. art. 768 du code de procédure civile devant le tribunal judiciaire, art. 954 en appel) : **vérifie le texte avec `legifrance_rechercher` / `legifrance_consulter` dans sa version à la date de l'acte avant de le citer.**

## 3. Références citées

- Acte d'une **copie anonymisée** (`15 Bac à sable/…`) : appelle `verifier_references` avec le chemin de `_Acte.md` (`creer_note` : false). L'outil est refusé ailleurs.
- Acte d'un dossier de `10 Dossiers/` : vérifie les références principales une à une (`legifrance_rechercher`, `judilibre_rechercher` avec le numéro de pourvoi) et indique à l'utilisateur qu'une vérification complète se fait sur une copie anonymisée (clic droit sur le dossier → « Anonymiser »).

Reprends dans la critique chaque référence ❌ (introuvable) ou ⚠️ (chambre, date, version à vérifier) avec la correction proposée.

## 4. Jurisprudence, moyen par moyen

Pour chaque moyen important (pas tous : les plus décisifs) :
1. cherche d'abord dans les fiches du cabinet, `60 Documentation/Jurisprudence/` (sans appel à PISTE) ;
2. `jurisprudence_question` : la question de droit en mots-clés (notions, jamais de noms), avec la chambre si elle est évidente ;
3. `judilibre_citant_article` pour le texte qui fonde le moyen (publication `b` pour commencer) : interprétation actuelle du texte ;
4. devant une juridiction du fond, `jurisprudence_locale` avec le chemin de la procédure : pratique de la cour d'appel et du tribunal de la ville (couverture de Judilibre encore récente pour ces juridictions) ;
5. lis avec `judilibre_decision` les décisions déterminantes avant d'en tirer quoi que ce soit.

Pour chaque décision retenue, indique : la référence et l'identifiant (n° de pourvoi), la solution (cassation / rejet), la publication (Bulletin ou inédit), sa date, et ce qu'elle apporte au moyen. Signale une décision plus récente qui contredit une décision citée.
Budget : une dizaine d'appels PISTE au plus pour une critique ; après une erreur 429 (quota), n'insiste pas et signale ce qui n'a pas pu être vérifié. Propose `creer_fiche_jurisprudence` pour une décision utile au cabinet.

## 5. Cohérence avec le dossier

- Pièces citées dans l'acte ↔ `Bordereau des pièces.md` du dossier d'acte : numéros, intitulés, pièces citées mais absentes du bordereau (ne renumérote rien : règle 3).
- Dates et délais ↔ notes de `Agenda/` (échéances, audiences) : signale un délai qui semble dépassé ou une date incohérente, sans rien modifier (règle 9).
- Parties, juridiction, n° RG ↔ `_Procédure.md` et `_Dossier.md`.

## 6. Note de critique

Crée la note `Notes/AAAA-MM-JJ Critique - <nom du dossier d'acte>.md` du dossier (date du jour), avec les propriétés d'une note :

```yaml
---
type: note
dossier: "[[<dossier>/_Dossier|<numéro>]]"
date: AAAA-MM-JJ
participants: []
tags: [critique]
---
```

Plan :
- `# Critique - <acte>` puis un lien vers `_Acte.md` ;
- `## Synthèse` : 3 à 5 lignes ; appréciation d'ensemble et les 3 points les plus importants ;
- `## Structure` ;
- `## Références` : problèmes relevés (renvoi au rapport de vérification si besoin) ;
- `## Moyens` : un `###` par moyen — analyse, jurisprudence (référence, solution, publication, lien), force ou risque ;
  - conclusions **adverses** : faiblesses, réponses possibles, jurisprudence et pièces à opposer ;
  - **nos** conclusions : failles, points à renforcer, citations à corriger ;
- `## Cohérence avec le dossier` ;
- `## Actions proposées` : cases à cocher (`- [ ] …`).

Termine ta réponse par le lien vers la note créée et les points `À VÉRIFIER`.

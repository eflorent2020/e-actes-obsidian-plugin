---
name: dictee-correspondance
description: Reprendre une dictée enregistrée sur l'enregistreur Plaud (serveur MCP plaud) et en faire une correspondance sortante à classer — une note par enregistrement, dans 00 A classer/Dictées/, avec le texte dicté repris EXACTEMENT. Propose d'abord la liste des enregistrements Plaud pour choisir ceux à reprendre (et ceux à supprimer). À utiliser quand l'utilisateur parle de dictée, de courrier ou de courriel dicté, de reprendre, taper ou transcrire un enregistrement Plaud, ou demande la liste de ses enregistrements.
metadata:
  copilot-enabled-agents: opencode, claude
---
<!-- Skill d'alex-app.fr, mise à jour avec le plugin tant que vous ne la modifiez pas. Modifiée, elle est conservée telle quelle (elle ne reçoit plus les améliorations). -->

# Dictée → correspondance à classer

L'avocat dicte un courrier ou un courriel sur son enregistreur Plaud. Ton travail : **reprendre la dictée mot pour
mot** et la déposer en correspondance sortante dans `00 A classer/Dictées/`, où l'avocat la relit, la classe dans
son dossier (clic droit → « Classer dans un dossier… ») et l'envoie lui-même.

Il faut les outils du serveur MCP `plaud` (`list_files`, `get_file`, `get_transcript`, `get_note`). S'ils sont
absents ou demandent une connexion : Paramètres → alex-app.fr → section **Assistant** → réglage **Enregistreur
Plaud**, puis **Connecter Plaud**, et une nouvelle conversation.

## 1. Proposer la liste des enregistrements

1. Appelle `list_files` (les plus récents d'abord ; `date_from` / `date_to` au format `AAAA-MM-JJ` si l'utilisateur
   donne une période ; `query` cherche dans le **nom** de l'enregistrement seulement ; page suivante avec `page`).
2. Liste les enregistrements numérotés : date et heure (`start_at`), nom (`name`), durée (`duration`, en
   millisecondes : affiche-la en minutes), et ✅ « déjà repris » si une note de `00 A classer/Dictées/` porte déjà son
   identifiant (propriété `dictee`). N'affiche pas les identifiants techniques (`of_…`).
3. Demande lesquels reprendre, et lesquels l'utilisateur veut supprimer.

**Supprimer** : le serveur Plaud ne permet pas de supprimer un enregistrement (ses outils ne font que lire). Dis-le
simplement et indique à l'utilisateur de le supprimer lui-même dans l'application Plaud (ou sur web.plaud.ai), en
lui rappelant le nom et la date de l'enregistrement. Ne prétends jamais l'avoir supprimé.

## 2. Reprendre la dictée EXACTEMENT

Pour chaque enregistrement choisi, appelle `get_transcript` avec le bloc par défaut (`transaction` : la transcription
brute, pas la version « polie »), puis rappelle-le avec `next_cursor` **jusqu'à `complete: true`** : une dictée
incomplète est pire qu'aucune. Le texte est dans `segments[].content`, dans l'ordre.

- **Reprends le texte tel qu'il a été dicté** : mêmes mots, même ordre, mêmes formules. Ne reformule pas, ne résume
  pas, ne corrige ni le style ni le fond, n'ajoute rien (pas de formule de politesse, pas de signature, pas de
  référence que la dictée ne contient pas).
- **Seules exceptions — les commandes de dictée**, appliquées et non recopiées : la ponctuation dictée (« virgule »,
  « point », « deux-points », « point-virgule », « point d'interrogation »), « à la ligne » / « point à la ligne »,
  « nouveau paragraphe », « ouvrez / fermez les guillemets », « entre parenthèses » / « fermez la parenthèse »,
  « en majuscules ». Corrige seulement l'évidente faute de transcription d'un nom propre ou d'un terme juridique si
  la dictée l'épelle ; sinon garde le mot et marque-le `[?]`.
- **Consignes d'en-tête** : ce que l'avocat dit À TOI avant le texte (« courrier à Maître Martin », « objet :
  constitution », « dossier Dupont », « par courriel ») sert à remplir les propriétés et n'entre pas dans le message.
  Une consigne ambiguë reste dans le texte, et tu poses la question.
- Un passage inaudible ou absent de la transcription : `[inaudible]`, jamais deviné. Si la transcription n'est pas
  encore prête (`processing_status`, aucun segment), dis-le et passe à l'enregistrement suivant.
- Ne recopie jamais une dictée dans `15 Bac à sable/`, ni vers un service extérieur (outils `Alex`, web) : elle n'est
  pas anonymisée. Exception : les outils `bodacc_*` (BODACC), d'interrogation libre avec les noms, SIREN et lieux
  qu'elle cite.

## 3. Créer la correspondance à classer — une par enregistrement

Pour chaque enregistrement : un **dossier** `00 A classer/Dictées/AAAA-MM-JJ <Courrier|Courriel> à <destinataire>/`
(date de l'enregistrement ; « Courriel » seulement si la dictée le dit ; destinataire inconnu : `à préciser`), avec
une note `_Correspondance.md` :

```markdown
---
type: correspondance
dossier:
support: courrier postal
sens: sortant
date_reception:
date_envoi:
de: nous
a: []
objet:
pieces_jointes: []
envoye: false
dictee: <identifiant de l'enregistrement>
dossier_suggere: <numéro du dossier, si la dictée le donne>
raison_suggestion: <la phrase de la dictée qui l'indique>
tags: [dictée]
---
## Objet
<l'objet dicté ; sinon une ligne neutre tirée de la dictée, à faire confirmer>

## Message
<le texte dicté, repris exactement>
```

- `support` : `email` si la dictée demande un courriel, sinon `courrier postal`. `a` : le destinataire dicté, en lien
  `[[…]]` seulement si une fiche de `40 Personnes/` porte ce nom, sinon en texte. `dossier` reste **vide** : c'est
  « Classer dans un dossier… » qui le remplit ; `dossier_suggere` l'aide à proposer le bon dossier.
- Ne crée **qu'une** correspondance par enregistrement, même si la dictée est longue. Si un enregistrement contient
  plusieurs courriers distincts (« deuxième courrier… »), demande avant de les séparer.
- N'écris jamais `envoye: true` et n'envoie rien (règle 10 d'AGENTS.md) ; ne déplace pas la note dans un dossier.

## 4. Rendre compte

Récapitule, par enregistrement : la note créée, l'objet, le destinataire, le dossier suggéré, les passages `[?]` ou
`[inaudible]` à vérifier. Rappelle les deux gestes de l'avocat : **relire la note** (le texte est celui de la
dictée), puis **clic droit → « Classer dans un dossier… »** ; et, s'il le souhaite, supprimer les enregistrements
repris dans l'application Plaud.

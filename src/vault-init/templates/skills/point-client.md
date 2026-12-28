---
name: point-client
description: Rédiger, à partir de la copie anonymisée du dossier dans le bac à sable, un courrier ou un courriel au client qui fait le point sur son dossier — ce qui s'est passé depuis le dernier échange, la prochaine étape et sa date, ce qu'on attend de lui, en termes simples — déposé en correspondance sortante à relire, jamais envoyé. À utiliser quand l'utilisateur demande d'écrire au client, de lui faire un point, de l'informer de l'avancement ou de lui transmettre une décision ou des conclusions adverses. Pour reprendre un courrier dicté, voir la skill dictee-correspondance.
metadata:
  copilot-enabled-agents: opencode, claude
---
<!-- Skill d'alex-app.fr, mise à jour avec le plugin tant que vous ne la modifiez pas. Modifiée, elle est conservée telle quelle (elle ne reçoit plus les améliorations). -->

# Faire le point avec le client

Objectif : un courrier que le client **comprend sans l'avocat** à côté de lui, qui le rassure par la précision et ne
promet rien. Tu rédiges ; l'avocat relit, corrige et envoie lui-même.

## Où travailler

- **Jamais dans le vrai dossier** : sur la **copie anonymisée** (`15 Bac à sable/<numéro> … - anonymisé …/`) ; si elle
  n'existe pas ou n'est pas à jour, demande à l'utilisateur d'anonymiser le dossier (clic droit → « Anonymiser »).
- Le client est la personne du champ `client` de `_Dossier.md` (un jeton, ex. `DUP_1`) : écris le jeton **à
  l'identique** partout où le nom doit figurer (« Madame DUP_1 ») ; « Dé-anonymiser » remettra le vrai nom. Sa fiche
  de `_Personnes liées/Clients/` donne civilité, adresse et courriel.

## 1. Ce que le client doit savoir

- **Depuis le dernier échange** : la dernière correspondance avec le client (`Correspondance/`, `de` ou `a` = le
  client) donne le point de départ ; reprends ce qui s'est passé depuis — actes reçus ou déposés, audiences tenues,
  décision rendue (`Procédures/…/Actes/`, notes d'audience de `Agenda/` avec leur `## Compte rendu`, `Notes/`).
- **La suite** : la prochaine audience (date, heure, juridiction, s'il doit venir) et les échéances qui le concernent
  (notes d'échéance de `Agenda/`). Une date marquée `date_a_verifier` est dite « prévue le … (à confirmer) ».
- **Ce qu'on attend de lui** : documents à fournir, décision à prendre, avec une date.
- Demande à l'utilisateur ce qu'il veut mettre en avant s'il ne l'a pas dit (transmettre une décision, des
  conclusions adverses, une demande de provision…).

## 2. Écrire

- Vouvoiement, phrases courtes, **pas de jargon** : « le juge de la mise en état » → « le juge chargé de préparer
  l'affaire » ; un sigle (RG, JAF, CPC) expliqué ou évité. Un terme juridique indispensable est expliqué en une ligne.
- Faits exacts, tirés des notes de la copie ; rien d'inventé, aucune date supposée. Aucune appréciation des chances
  de succès, aucune promesse de résultat ou de délai, aucun montant d'honoraires sans instruction.
- Ne dévoile rien de la stratégie qui n'ait sa place dans un courrier qu'un tiers pourrait lire ; rien sur les
  autres dossiers.
- Pièce à joindre (décision, conclusions adverses) : cite-la par son nom ; ne joins rien toi-même.
- Pas de signature : le plugin ajoute celle du cabinet aux courriels (IMAP / SMTP) ; pour un courrier, l'avocat signe.

## Résultat

Une correspondance sortante **dans la copie** : dossier `Correspondance/AAAA-MM-JJ <Courriel|Courrier> à <client>/`
(date du jour ; « Courriel » si le client a une adresse et sauf autre instruction) avec une note
`_Correspondance.md` :

```markdown
---
type: correspondance
dossier: <le même lien vers _Dossier.md que les autres notes de la copie>
support: email
sens: sortant
date_reception:
date_envoi:
de: nous
a: ["[[<fiche du client dans _Personnes liées>]]"]
objet:
pieces_jointes: []
envoye: false
tags: [point-client]
---
## Objet
Votre dossier <numéro> — point d'étape

## Message
Madame DUP_1, …
```

N'écris jamais `envoye: true` et n'envoie rien (règle 10 d'AGENTS.md). Termine par les points à vérifier (dates à
confirmer, pièces à joindre) et rappelle que **« Dé-anonymiser »** (clic droit sur la copie) crée la correspondance
dans le dossier avec les vrais noms : l'avocat la relit, puis l'envoie depuis Obsidian.

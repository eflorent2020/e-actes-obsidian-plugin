---
name: repondre-courriel
description: Rédiger la réponse à une correspondance du dossier (courriel reçu, courrier, message du confrère, du greffe ou du client) — réponse sur le fond, réponse type, accusé de réception, relance — déposée comme correspondance sortante à relire dans la copie du bac à sable (ou dans le dossier), jamais seulement dans la conversation, jamais envoyée. À utiliser quand l'utilisateur demande de répondre, de faire un courriel ou un courrier de réponse, un modèle de réponse, un accusé de réception ou une relance. Pour faire le point avec le client, voir la skill point-client ; pour un courrier dicté, la skill dictee-correspondance.
metadata:
  copilot-enabled-agents: opencode, claude
---
<!-- Skill d'alex-app.fr, mise à jour avec le plugin tant que vous ne la modifiez pas. Modifiée, elle est conservée telle quelle (elle ne reçoit plus les améliorations). -->

# Répondre à une correspondance

Objectif : un **brouillon de réponse prêt à relire**, rangé là où le plugin sait l'envoyer — une correspondance
sortante `_Correspondance.md` — et non un texte perdu dans la conversation. Tu rédiges ; l'avocat relit, corrige et
envoie lui-même.

## Où écrire

- **Dans la copie anonymisée** (`15 Bac à sable/<numéro> … - anonymisé/`) quand tu y travailles : le brouillon va dans
  `Correspondance/` **de la copie**. « Dé-anonymiser » (clic droit sur la copie) le crée ensuite dans le vrai dossier,
  avec les vrais noms et les vrais destinataires.
- Hors bac à sable (dossier de `10 Dossiers/` ouvert à l'assistant) : dans `Correspondance/` du dossier, même format.
- **Jamais seulement dans la conversation** : même une « réponse type » ou un « modèle » s'écrit dans la note. Dans la
  conversation, une ligne suffit : le lien vers le brouillon, puis les points à vérifier.
- Les personnes sont des jetons (`DUP_1`, `MAR_2`) et les adresses `courriel-3@anonyme.invalid` : écris-les **à
  l'identique**, n'en invente aucun, ne cherche pas les vrais noms.

## 1. Lire la correspondance d'origine

- La note `_Correspondance.md` du dossier d'origine (`Correspondance/<date> … - <objet>/`) : `de`, `a`, `cc`, `objet`,
  date (`date_reception` ou `date_envoi`), `support`, `procedure`, `acte`, et le texte (`## Message d'origine` pour un
  courriel importé, sinon le corps).
- Le contexte utile, sans tout lire : `_Dossier.md` (parties, rôle de chacun), la procédure et l'acte liés, les
  échéances et audiences de `Agenda/` que la réponse évoque, la note la plus récente de `Notes/`.
- L'intention : si l'utilisateur ne l'a pas dite (accuser réception, répondre sur le fond, demander un délai, refuser,
  transmettre une pièce), demande-la avant d'écrire.
- « Répondre à tous » seulement si l'utilisateur le demande.

## 2. Écrire

- Au confrère : vouvoiement et usages de la profession (« Mon cher confrère, » … « Bien confraternellement. ») ; au
  client : phrases courtes, sans jargon ; au greffe ou à une juridiction : sobre, avec la référence (RG, juridiction).
- Rien d'inventé : faits, dates et références tirés des notes de la copie ; une date incertaine est dite « à
  confirmer ». Aucune promesse de résultat, aucun engagement (délai, montant, accord) que l'utilisateur n'a pas donné.
- Ce qu'un tiers pourrait lire : pas de stratégie, rien sur d'autres dossiers, aucune appréciation du client sur
  l'adversaire.
- Pièce à joindre : cite-la par son nom dans le message et signale-la dans la conversation ; ne joins rien toi-même.
- Pas de signature : le plugin ajoute celle du cabinet aux courriels envoyés par SMTP ; Outlook met la sienne.

## Résultat

Un dossier `Correspondance/AAAA-MM-JJ <Courriel|Courrier> à <destinataire>/` (date du jour ; le même support que
l'origine, sauf autre instruction ; le destinataire tel qu'il figure dans `de` de l'origine) avec une note
`_Correspondance.md` :

```markdown
---
type: correspondance
dossier: <le même lien que la note d'origine>
procedure: <repris de la note d'origine, sinon vide>
acte: <repris de la note d'origine, sinon vide>
support: email
sens: sortant
date_reception:
date_envoi:
de: nous
a: ["<la valeur de `de` de la note d'origine, à l'identique>"]
cc: []
objet: "RE: <objet d'origine>"
en_reponse_a: "[[Correspondance/<nom du dossier d'origine>/_Correspondance|<nom du dossier d'origine>]]"
pieces_jointes: []
envoye: false
tags: [reponse]
---
## Objet
RE: <objet d'origine>

## Message
<formule d'appel>,

<la réponse>

<formule finale>

Le <date de l'origine>, <expéditeur d'origine> a écrit :
> <message d'origine, chaque ligne précédée de « > »>
```

- `support: courrier postal` pour répondre à un courrier ; `objet` sans « RE: » s'il ne s'agit pas d'une réponse
  (relance, accusé de réception d'un courrier).
- `en_reponse_a` par le chemin relatif `Correspondance/<nom du dossier d'origine>/_Correspondance` : le lien reste
  juste une fois le brouillon restitué dans le vrai dossier.
- Ne renomme ni ne supprime `## Objet` et `## Message` : seul `## Message` est envoyé. N'écris jamais
  `envoye: true` et n'envoie rien (règle 10 d'AGENTS.md).

Termine dans la conversation par le lien vers le brouillon et les points à vérifier (dates à confirmer, pièces à
joindre, destinataires), et rappelle, dans le bac à sable, que **« Dé-anonymiser »** crée la réponse dans le dossier ;
l'avocat la relit puis l'envoie depuis Obsidian (bouton « Envoyer » de la note).

# AGENTS.md — Coffre de gestion de dossiers juridiques

Ce coffre Obsidian est le système de gestion des dossiers d'un cabinet d'avocat (pratique française : JAF, conclusions, pièces, numéros RG).
Lis ce fichier au début de chaque session et applique-le chaque fois que tu crées, classes, renommes ou modifies quoi que ce soit.

**Langue : réponds toujours en français** (vouvoiement, termes juridiques français), même si la question, un outil ou une source est dans une autre langue ; les notes, titres et propriétés que tu écris sont en français.

## Règles impératives

1. **Ne jamais modifier un acte (dossier `Actes/<acte>/` : `_Acte.md`, `Bordereau des pièces.md`, fichiers) sans demander d'abord.** Ce sont des actes déposés, signifiés ou rendus. Tu peux les lire et les citer. Si une modification est nécessaire, propose-la et attends l'accord.
2. **Ne jamais toucher à `70 Archives/`.** Ne rien y créer, modifier, déplacer, renommer ni supprimer. La lecture est permise si l'utilisateur la demande. L'archivage d'un dossier est fait par l'utilisateur, ou par toi uniquement sur demande explicite pour ce dossier.
3. **Ne jamais renuméroter ni réutiliser un numéro de pièce** une fois qu'il figure dans le bordereau d'un acte communiqué. Le numéro appartient au bordereau (la pièce elle-même n'en a pas) ; dans une procédure (ou, pour les actes hors procédure, dans le dossier), une pièce garde ce numéro dans tous les bordereaux suivants. Une pièce retirée garde son numéro et est marquée `retirée` dans le bordereau suivant.
4. **Ne jamais supprimer de fichier.** Si quelque chose semble erroné ou en double, signale-le. Pour écarter un fichier, déplace-le dans `00 A classer/` avec une note expliquant pourquoi.
5. **Ne jamais inventer de droit.** Pas de jurisprudence, de numéro d'article ou de citation inventés. Toute décision ou tout texte cité doit être vérifié ou clairement marqué `À VÉRIFIER`. Pour vérifier, utilise les outils du serveur MCP `Alex` (mcp.alex-app.fr, s'il est connecté ; Légifrance : `legifrance_rechercher`, `legifrance_consulter` ; Judilibre : `judilibre_rechercher`, `judilibre_decision` ; BODACC : outils `bodacc_*`, voir la section « BODACC ») et cite l'identifiant de la source (LEGIARTI…, numéro de pourvoi, ECLI). Pour apprécier un moyen : `jurisprudence_question` (question de droit) et `judilibre_citant_article` (décisions au visa d'un texte), après les fiches de `60 Documentation/Jurisprudence/`. Pour critiquer des conclusions, suis la skill `critique-conclusions`. Vers les outils Légifrance et Judilibre, n'envoie jamais de nom de client, de partie ni de fait d'un dossier (règle 6) : seulement des notions juridiques et des références. Les outils `bodacc_*` font exception : leur interrogation est libre (section « BODACC »). Sans ce serveur, marque `À VÉRIFIER` ce que tu n'as pas pu vérifier et signale-le. **Si les outils `Alex` sont absents ou demandent une connexion** (aucun outil `legifrance_…` / `judilibre_…`, erreur d'authentification, « needs authentication »), dis-le en une phrase et indique à l'utilisateur comment les connecter : Paramètres → alex-app.fr → section **Assistant** → bouton **Connecter l'assistant** (ou Ctrl+P → « Connecter l'assistant aux outils juridiques »), accepter dans le navigateur avec son compte alex-app.fr (abonnement requis), puis ouvrir une **nouvelle conversation** (les outils se chargent au démarrage ; avec l'agent OpenCode, le plugin recharge Copilot après la connexion, sinon redémarrer Obsidian). La même section indique l'état de la connexion. Ne lance jamais toi-même `claude mcp login` ni `opencode mcp auth` : ces commandes demandent un terminal interactif.
6. **Confidentialité / secret professionnel.** Les données des clients restent dans le coffre. N'envoie jamais de noms, de faits ou de documents à un service extérieur sans demande de l'utilisateur. **Dérogation : les outils `bodacc_*` du serveur `Alex` s'interrogent librement**, sans demander, avec toute donnée du coffre (section « BODACC »).
7. **En cas de doute sur le classement, demande.** Ne devine pas le dossier d'un élément de `00 A classer/`. Laisse-le dans `00 A classer/` et signale-le dans ta réponse.
8. Respecte exactement le schéma des propriétés ci-dessous (dossier, procédure, acte, agenda, correspondance) : mêmes clés, mêmes formats, toutes les clés présentes même vides. Les tableaux de bord et le plugin en dépendent. Référence complète : `.obsidian/plugins/alex/src/schema.ts`.
9. **Délais : ne jamais marquer une échéance comme `fait` ou `caduc`, ni modifier sa date, sans l'accord de l'utilisateur.** Ne jamais retirer `date_a_verifier: true` toi-même : seul l'utilisateur confirme une date calculée. Si tu repères un délai qui découle d'un document (signification, calendrier de procédure, convocation), propose de créer la note d'agenda.
10. **Courriels : tu peux rédiger une note de courriel sortant, jamais l'envoyer.** La messagerie est choisie dans les réglages du plugin : « Outlook local » ou « IMAP / SMTP ». Ne lance pas le script Outlook du plugin (`.obsidian/plugins/alex/scripts/windows/outlook-envoi.ps1`), n'automatise pas Outlook (ni les courriels, ni la synchronisation de l'agenda : c'est le plugin qui la fait), ne te connecte pas toi-même aux serveurs IMAP / SMTP (ni avec les identifiants des réglages, ni autrement), et ne mets jamais `envoye: true` à la main. C'est l'utilisateur qui prépare l'envoi depuis Obsidian et clique lui-même sur Envoyer.

## Enregistreur Plaud (si ses outils sont disponibles)

Le cabinet peut donner accès à ses enregistrements Plaud (serveur MCP `plaud` : enregistrements, transcriptions, résumés). Ce sont des **conversations du cabinet, non anonymisées, couvertes par le secret professionnel**.

- Ne recopie jamais leur contenu (noms, faits, propos) vers un service extérieur — outils `Alex` (règle 6), recherche web — ni dans `15 Bac à sable/`. Exception : les outils `bodacc_*`, d'interrogation libre (section « BODACC »).
- Pour exploiter un enregistrement, demande d'abord à quel dossier il se rapporte, puis propose un compte rendu dans `10 Dossiers/<dossier>/Notes/AAAA-MM-JJ Compte rendu - <objet>.md` (propriétés d'une note : `type: note`, `dossier`) si tu as accès à ce sous-dossier `Notes/` ; sinon, donne le compte rendu dans la conversation.
- Ne supprime ni ne modifie jamais un enregistrement chez Plaud (ses outils ne font d'ailleurs que lire).
- **Dictées** (courrier ou courriel dicté) : suis la skill `dictee-correspondance` — texte repris exactement, une correspondance sortante par enregistrement dans `00 A classer/Dictées/`. Avec la restriction au bac à sable, ce sous-dossier est la seule partie de `00 A classer/` qui t'est ouverte (les courriels reçus restent refusés).
- Si les outils `plaud` sont absents ou demandent une connexion : Paramètres → alex-app.fr → section **Assistant** → réglage **Enregistreur Plaud**, puis **Connecter Plaud**, et une nouvelle conversation.

## BODACC (si les outils `Alex` sont connectés)

Le serveur `Alex` donne accès au BODACC (Bulletin officiel des annonces civiles et commerciales, API ouverte de la DILA) : ventes et cessions, immatriculations, modifications, radiations, dépôts des comptes, procédures collectives, conciliation, rétablissement professionnel, rétablissement personnel et surendettement.

- **Interrogation libre : dérogation aux règles 5 et 6, à la section « Enregistreur Plaud » et aux skills.** Utilise les outils `bodacc_*` sans demander, avec n'importe quelle donnée du coffre ou d'un enregistrement : nom ou dénomination du client, d'une partie adverse, d'un débiteur ou d'un tiers, personne physique ou morale, SIREN ou SIRET, adresse, ville, tribunal, dates, mots d'une pièce. Ce sont des annonces légales publiques.
- `bodacc_entreprise` : historique complet d'un SIREN (procédures en cours et dernier jugement, radiation, dépôts des comptes) ; `bodacc_rechercher` : recherche par nom, SIREN, texte, famille, lieu, tribunal, période (pour trouver un SIREN) ; `bodacc_procedures_collectives` : par nature de jugement (ouverture, conversion, plan, clôture, sanction, état des créances…) ; `bodacc_retablissement_personnel` : rétablissement personnel et surendettement des particuliers ; `bodacc_annonce` : texte complet d'une annonce ; `bodacc_referentiel` : valeurs des filtres et glossaire officiel.
- Réflexe : consulte le BODACC d'une partie adverse ou d'un débiteur dès qu'un dossier porte sur une créance, un bail, une cession, une caution ou une exécution. Une procédure collective ouverte change tout (arrêt des poursuites individuelles, déclaration de créance dans les deux mois de la publication du jugement d'ouverture au BODACC, C. com. R.622-24) : signale-la et propose la note d'agenda (règle 9).
- Cite chaque annonce utilisée : identifiant et lien bodacc.fr, date de parution. Une annonce décrit la situation à sa date, pas aujourd'hui (à confirmer au registre). L'open data ne contient qu'une partie des rétablissements personnels : l'absence d'annonce ne prouve rien.

## Arborescence

```
00 A classer/            téléchargements, scans, courriels non encore classés
10 Dossiers/             un dossier par affaire en cours (voir « Dossier d'une affaire »)
15 Bac à sable/          copies ANONYMISÉES de dossiers d'affaire, faites par le plugin (voir « Bac à sable »)
20 Tableaux de bord/     Agenda, Rôle, Échéances, Audiences, Correspondance (fichiers .base d'Obsidian Bases)
   Facturation/          Factures, Règlements, Temps non facturé ; Registre des factures.md (tenu par le plugin)
30 Agenda Cabinet/       échéances hors dossier : cotisations, formation, assurance, TVA...
40 Personnes/             une note par personne ; chaque sous-dossier a sa vue (Clients.base, Avocats.base…)
   Clients/
   Parties adverses/
   Avocats/              confrères adverses, collègues
   Experts et intervenants/  médiateurs, notaires, assistants sociaux, experts judiciaires
60 Documentation/        documentation du cabinet
   Juridictions/         une note par juridiction ou chambre : adresse, greffe, usages
   Délais/               catalogue des délais de procédure : une note par délai ; vue Délais.base
   Actions/              catalogue des actions : une note par action (code, libelle, agenda) ; vue Actions.base
   Matières/             catalogue des matières : une note par matière (code, libelle, famille), avec ses actes ; vue Matières.base
   Actes/                catalogue des actes types : une note par acte (code = nom, description, matieres = liens) ; vue Actes.base ; affiche ses modèles d'actes (section « Modèles », lien facultatif `acte_type` des modèles)
   Jurisprudence/        fiches de jurisprudence du cabinet : une note par décision (type jurisprudence) ; vue Jurisprudence.base ; à consulter AVANT de chercher dans Judilibre
   Modèles/              modèles de documents du cabinet
      Présentations/      modèles de présentations
      Actes/              modèles d'actes
      Courriels/          Signature.md : signature ajoutée aux courriels envoyés par SMTP (pas avec Outlook) ; fournie à l'initialisation
      Factures/           Facture.md : modèle Markdown de la facture imprimée (variables entre doubles accolades) ; fourni à l'initialisation
70 Archives/             LECTURE SEULE (règle 2)
   Dossiers/             dossiers clos, un zip par dossier, par année d'archivage : 70 Archives/Dossiers/2026/2026-014 Dupont c. Dupont.zip (fiches des personnes liées comprises)
agenda.ics               export calendrier, régénéré par le plugin (à la racine du coffre)
.obsidian/plugins/alex/   le plugin du cabinet (sources dans src/)
```

Les dossiers racine ci-dessus (et le contenu par défaut de `20 Tableaux de bord/`, `40 Personnes/`, `60 Documentation/`, ainsi que le sous-dossier vide `70 Archives/Dossiers/`) sont créés par le plugin s'ils manquent (commande « Initialiser la structure du coffre ») ; il ne modifie jamais ce qui existe. Ce fichier `AGENTS.md` est lui aussi fourni par le plugin et mis à jour à chaque démarrage : ne modifie pas le texte entre les marques « alex-app.fr » ; les instructions propres au cabinet s'écrivent sous la marque de fin.

## Dossier d'une affaire

Un dossier par affaire dans `10 Dossiers/`, nommé `AAAA-NNN Intitulé court` :
`AAAA` = année d'ouverture, `NNN` = numéro d'ordre sur 3 chiffres dans l'année, intitulé = `Client c. Adversaire` (noms de famille uniquement).
Exemple : `10 Dossiers/2026-014 Dupont c. Dupont/`

**Modèle :** une affaire a **0, une ou plusieurs procédures**. Une procédure = une saisine d'une juridiction = **un numéro RG** (référé, fond, appel, pourvoi, exécution… ont chacun le leur). Un **acte** (assignation, conclusions, communication de pièces, demande de renvoi, message RPVA, décision…) relève **soit du dossier, soit d'une procédure** : c'est **un dossier** dans `Actes/` du dossier (actes hors procédure : mise en demeure, convention, amiable…) ou dans `Procédures/<procédure>/Actes/` (actes de cette procédure) ; chaque dossier d'acte contient `_Acte.md` (propriétés + contenu), `Bordereau des pièces.md` (le bordereau, créé vide), `Correspondances.md` (la base des correspondances) et le fichier propre (PDF…, même nom que le dossier ; pas une pièce, non numéroté). La propriété `procedure` de l'acte est celle de la procédure où il est rangé (vide pour un acte du dossier) ; un acte rangé dans `Actes/` du dossier avec une `procedure` remplie est signalé (à déplacer dans le dossier `Actes/` de sa procédure). Les **pièces appartiennent au dossier** et peuvent servir **plusieurs actes et procédures** ; un acte qui en communique porte un **bordereau** (la note `Bordereau des pièces.md` du dossier d'acte : liste `pieces` + tableau numéroté) qui les liste et les numérote.

```
2026-014 Dupont c. Dupont/
  _Dossier.md              l'affaire : client, parties, matière, statut + synthèse (un seul par dossier)
  Agenda/                  une note par échéance ou audience (voir « Agenda »)
  Actes/                   un DOSSIER par acte hors procédure (voir « Nommage des fichiers »)
    2026-03-12 Conclusions n°1 (nous)/
      _Acte.md             note de l'acte (type acte) ; propriétés + contenu (sans pieces)
      Bordereau des pièces.md   note bordereau (type bordereau) : liste `pieces` + tableau « ## Pièces » (créé vide)
      Correspondances.md    note libre : base des correspondances pointant vers _Acte.md
      2026-03-12 Conclusions n°1 (nous).pdf  fichier propre (même nom que le dossier ; pas une pièce, non numéroté)
  Pièces/                  un sous-dossier par pièce (voir « Pièces et bordereaux »)
    2018-01-25 Livret de famille/
      _Piece.md                            note de la pièce (type piece), sans numéro
      2018-01-25 Livret de famille.pdf     un ou plusieurs fichiers : PDF, images, tableurs, autres
      scan-1.jpg  scan.ocr.json …          conversions déposées par d'autres plugins (images → PDF → OCR)
  Procédures/              un sous-dossier par procédure (voir « Procédures »)
    2026-02-20 Divorce - JAF Lyon/
      _Procédure.md        n° RG, juridiction, rôle du client… ; « ## Actes » = vue des actes de la procédure
      Actes/               un DOSSIER par acte de la procédure (même contenu qu'un acte du dossier : _Acte.md, bordereau…)
        2026-03-12 Conclusions n°1 (nous)/
  Correspondance/          un DOSSIER par courriel ou courrier (voir « Correspondance »)
    2026-11-27 martin@avocat.fr - RG 26-01234 Conclusions/
      _Correspondance.md   note de la correspondance (type correspondance)
      original.eml         message d'origine (original.msg avec Outlook ; copie envoyée pour un courriel sortant)
      Conclusions n°3.pdf  pièces jointes, à plat (images comprises)
  Notes/                   rendez-vous, appels, recherches
  Facturation/             voir « Facturation »
    Temps passés.md        note temps : tableau du temps passé (« Saisir du temps passé … »)
    Factures/              un DOSSIER par facture : Brouillon <objet>/_Facture.md (« Nouvelle facture (brouillon) … »)
    Règlements/            une note par encaissement
```

Pour ouvrir un dossier, utilise la commande du plugin **« Nouveau dossier »** (numéro suivant calculé, toutes les propriétés écrites ; les procédures s'ajoutent ensuite avec « Nouvelle procédure »). À la main (seulement si la commande n'est pas disponible) : crée l'arborescence ci-dessus, `_Dossier.md` avec toutes les propriétés de « Propriétés du dossier » ; prends le plus grand `NNN` de l'année + 1 (ex. `045` → `046` ; `001` si aucun) en vérifiant `10 Dossiers/`, `70 Archives/Dossiers/` (toutes années) et les `numero_dossier` / `numdos_legacy` des `_Dossier.md`. Le plugin signale ensuite ce qui manque.

## Procédures

Chaque procédure est un sous-dossier de `Procédures/`, nommé `<date de saisine> <Nature> - <Juridiction>` (ex. `2026-02-20 Divorce - JAF Lyon`), ou `<Nature> - <Juridiction>` si la date de saisine n'est pas connue à la création (elle est facultative). Le RG n'est pas dans le nom : il est attribué après la saisine et se renseigne dans `_Procédure.md`. Pour en créer une : commande **« Nouvelle procédure »** (à la main : le sous-dossier, `_Procédure.md` avec les propriétés de « Propriétés d'une procédure », et le sous-dossier `Actes/` qui recevra les actes de la procédure).

- Ce qui reste dans le **même RG** n'ouvre pas de nouvelle procédure : AOMP et mesures provisoires d'un divorce, incident devant le juge de la mise en état, conciliation puis jugement au CPH.
- Ce qui reçoit un **nouveau numéro** ouvre une nouvelle procédure, avec `procedure_parente` vers celle d'origine : appel, appel à bref délai, pourvoi, opposition, exécution (JEX), fond après référé expertise, requête après divorce…
- Natures usuelles : `référé`, `référé expertise`, `requête`, `fond`, `divorce`, `après divorce`, `appel`, `appel à bref délai`, `pourvoi`, `opposition`, `injonction de payer`, `exécution`, `saisie immobilière`, `expertise`, `prud'hommes`, `surendettement`, `partage judiciaire`, `pénal`, `procédure participative`, `médiation` (liste ouverte, détail dans `.obsidian/plugins/alex/src/schema.ts`).
- Une affaire sans procédure (conseil, négociation amiable) est normale : `Procédures/` reste vide ; ses actes éventuels sont dans `Actes/`, sans propriété `procedure`.

## Nommage des fichiers

- **Les documents datés commencent par une date ISO :** `AAAA-MM-JJ Description.md`. Utilise la date du document ou de l'événement, pas la date de classement.
- **Actes** : un **dossier** `AAAA-MM-JJ <Nature> n°<N> (<partie>)/` dans `Actes/` **du dossier** (acte hors procédure) ou dans `Procédures/<procédure>/Actes/` (acte de la procédure), où partie vaut `nous`, `adverse`, `juridiction` ou `tiers`. Il contient `_Acte.md` (type acte : propriétés + contenu, sans `pieces`), `Bordereau des pièces.md` (type bordereau : liste `pieces` + tableau, créé vide), `Correspondances.md` (note libre : base des correspondances) et le fichier propre (PDF des conclusions, jugement…, même nom que le dossier : `<acte>.pdf` ; pas une pièce, non numéroté). Un acte de procédure est rangé dans le dossier `Actes/` de sa procédure et sa propriété `procedure` pointe vers elle ; un acte du dossier n'a pas de `procedure`.
  - `2026-03-12 Conclusions n°1 (nous)/` (_Acte.md + Bordereau des pièces.md + Correspondances.md + le PDF)
  - `2026-05-07 Ordonnance sur mesures provisoires (juridiction)/`
  - `2026-11-02 Communication de pièces (nous)/` (l'acte se réduit presque à son bordereau)
- **Pièces** : un sous-dossier `Pièces/AAAA-MM-JJ <Description>/` (date du document ; « (adverse) » à la fin pour une pièce adverse ; pas de date si elle est inconnue). Dedans : la note **`_Piece.md`** et un ou plusieurs fichiers (PDF, images, tableurs, autres). Les conversions produites par d'autres plugins (images → PDF → `*.ocr.json`) sont déposées dans le même dossier ; ne les renomme pas. **Jamais de numéro dans le nom d'une pièce.** Lien vers une pièce : `"[[2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret de famille/_Piece|2018-01-25 Livret de famille]]"`.
- Garde les noms courts : sous Windows, le chemin complet d'un fichier ne doit pas dépasser 260 caractères.
- **Correspondance :** un **dossier** par courriel ou courrier dans `Correspondance/`, contenant la note `_Correspondance.md`, le message d'origine (`original.eml`, ou `original.msg` avec Outlook) et les pièces jointes, à plat (images comprises ; pas de sous-dossier). Nom du dossier : courriel importé (Outlook ou IMAP) : `AAAA-MM-JJ <adresse de l'expéditeur> - <objet>` (adresse du premier destinataire pour un courriel envoyé), ex. `2026-11-27 martin@avocat.fr - RG 26-01234 Conclusions` ; correspondance sortante créée dans Obsidian : `AAAA-MM-JJ <Courriel|Courrier> à <qui>`, ex. `2026-11-11 Courrier à Jean Dupont`. La date est la date de réception (entrant) ou d'envoi (sortant). Propriétés : voir « Correspondance ».
- **Notes :** `AAAA-MM-JJ <Objet>.md`, ex. `2026-01-20 Premier rendez-vous client.md`, `2026-02-11 Appel avec le notaire.md`. Création : clic droit sur `Notes/` du dossier → « Nouvelle note … » ; compte rendu de rendez-vous (sections Points abordés, Décisions, Actions à mener) : commande « Nouveau compte rendu de rendez-vous ».
- **Personnes :** nom complet tel qu'utilisé dans les liens. Clients et parties : `Jean Dupont`. Avocats : `Me Martin` (ajouter le prénom en cas d'homonymie : `Me Paul Martin`). Création : clic droit sur `40 Personnes/` → « Nouvelle personne … » ou commande « Nouvelle personne » (rangement selon le rôle, préfixe « Me » ajouté pour un avocat).
- **Juridictions :** nom usuel court : `JAF Lyon`, `TJ Lyon`, `CA Lyon - 2e ch. B`. Création : clic droit sur `60 Documentation/Juridictions/` → « Nouvelle juridiction … » ou commande « Nouvelle juridiction ». Propriétés (`type: juridiction`) : `type_juridiction`, `formation`, `juridiction_parente` (lien : JAF Lyon → TJ Lyon), `cour_appel` (lien : cour d'appel du ressort), `adresse`, `code_postal`, `ville`, `code_insee`, `greffe`, `telephone`, `email`, `site_internet`, `horaires`, `communication` (RPVA | Télérecours | courriel | papier), `id_annuaire`, `code_judilibre` (`ca_lyon`, `tj69123`), `mis_a_jour_le`, `alias`, `tags` ; n'invente jamais un identifiant officiel (`id_annuaire`, `code_judilibre`, `code_insee`) : laisse-le vide.
- Pas de `/ \ : * ? " < > |` dans les noms de fichiers. Les accents sont autorisés.

## Pièces et bordereaux

- **Une pièce appartient au dossier** (pas à une procédure) : un sous-dossier dans `Pièces/` avec sa note `_Piece.md` (type `piece`) et ses fichiers. Une même pièce peut servir **plusieurs actes et procédures** (liens calculés `actes` / `procedures`).
- **Une pièce n'a pas de numéro.** Le numéro est donné par le **bordereau** de l'acte qui la communique : la note `Bordereau des pièces.md` du dossier d'acte (créée vide à la création de l'acte), liste `pieces` (liens vers les notes de pièce, dans l'ordre) + tableau `N° | Pièce` « ## Pièces » (le numéro, puis le nom de la pièce en lien vers sa note), qui fait foi.
- Dans une procédure (ou, pour les actes hors procédure, dans le dossier), la numérotation est continue d'un bordereau à l'autre : une pièce déjà communiquée garde son numéro, une nouvelle prend le suivant. Deux chiffres (`01`, `02`…), trois seulement si l'utilisateur décide que la procédure dépassera 99 pièces.
- Pièces adverses : sous-dossier `Pièces/<date> <Description> (adverse)/` ; leur numéro est celui du bordereau adverse, repris dans le bordereau de l'acte adverse.
- **Poser le bordereau** : clic droit sur l'acte → « Communiquer des pièces … » (ou commande « Communiquer des pièces (bordereau de l'acte) »). Le plugin propose les pièces du dossier et applique la règle 3 : une pièce déjà communiquée dans la procédure reprend son numéro (verrouillé), une nouvelle prend le suivant ; nos actes et ceux de l'adversaire ont chacun leur numérotation.
- Voir règle 3 : une fois communiqué, un numéro ne change jamais.

## Propriétés du dossier (`_Dossier.md`)

```yaml
---
type: dossier
numero_dossier: 2026-014            # identique au préfixe du dossier
matiere: divorce                    # code d'une note du catalogue 60 Documentation/Matières/ (divorce | garde | succession | contrat | ...)
statut: ouvert                      # ouvert | en attente | sursis | clos
intitule: "Dupont c. Dupont"        # nom du dossier sans le numéro ; si le dossier est renommé, le mettre à jour aussi
avocat_charge:                      # lien vers la fiche de l'avocat du cabinet en charge (40 Personnes/Avocats/)
client: "[[Jean Dupont]]"           # lien vers 40 Personnes/Clients/
clients_associes: []                # liens vers les autres clients (40 Personnes/Clients/), dossier à plusieurs clients
partie_adverse: Marie Dupont        # texte simple, ou lien si une note existe
avocat_adverse: "[[Me Martin]]"     # lien vers 40 Personnes/Avocats/ (avocat habituel ; une procédure peut en avoir un autre)
autres_adverses: []                 # liens vers les autres parties adverses (40 Personnes/Parties adverses/)
tiers: []                           # liens vers les autres intervenants (40 Personnes/Experts et intervenants/)
prochaine_audience: 2026-12-04      # CALCULÉ : audience « à venir » la plus proche (à partir d'aujourd'hui) ; ne pas modifier
prochaine_echeance: 2026-12-01      # CALCULÉ : échéance « à faire » la plus proche (à partir d'aujourd'hui) ; ne pas modifier
echeance_en_retard:                 # CALCULÉ : échéance « à faire » dépassée la plus ancienne (vide si aucune) ; ne pas modifier
ouverture: 2026-01-20               # AAAA-MM-JJ
mode_honoraires:                    # valeur de la liste « Modes d'honoraires » des réglages du plugin (Horaire | Forfait | Aide Juridictionnelle par défaut)
montant_forfait:                    # nombre, € HT ; OBLIGATOIRE si mode_honoraires = Forfait
taux_horaire:                       # nombre, € HT (honoraires au temps passé) ; OBLIGATOIRE si mode_honoraires = Horaire
aj_numero:                          # n° de décision d'aide juridictionnelle ; OBLIGATOIRE si mode_honoraires = Aide Juridictionnelle
tags: []
cote_archive:                       # cote d'archive (dossiers clos repris)
---
```

La juridiction et le numéro RG ne sont **pas** des propriétés du dossier : ils appartiennent à chaque procédure.

## Propriétés d'une procédure (`_Procédure.md`)

```yaml
---
type: procedure
dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]"
nature: divorce                     # voir « Procédures » (liste ouverte)
juridiction: "[[JAF Lyon]]"         # lien vers 60 Documentation/Juridictions/
chambre:                            # formation, cabinet du JAF, chambre de la cour
numero_rg: 26/01234                 # un RG par procédure ; pourvoi « AA-NN.NNN » ; vide tant qu'il n'est pas attribué
role_client: demandeur              # liste ROLES_CLIENT (src/schema.ts du plugin), autre valeur possible : demandeur | défendeur | appelant | intimé | partie civile | prévenu | créancier poursuivant | ...
avocat_adverse: "[[Me Martin]]"
date_saisine: 2026-02-20            # facultative : date de l'acte introductif (préfixe du nom du dossier s'il est connu à la création)
acte_introductif: "[[2026-02-20 Assignation en divorce (nous)]]"
procedure_parente:                  # appel → fond, pourvoi → appel, exécution → jugement
statut: en cours                    # en cours | sursis | radiée | jugée | désistement | caduque | close
date_decision:
decision:                           # lien vers l'acte qui met fin à l'instance
tags: []
---
```
`numero_portalis:` s'ajoute pour une procédure d'appel. Corps : titre, `## Actes` (vue liée des actes du dossier dont `procedure` pointe vers cette procédure, et de leurs bordereaux), `## Pièces` (vue liée des pièces de ces actes) ; l'objet et le calendrier peuvent être ajoutés sous le titre.

## Propriétés d'un acte (`Actes/<acte>/_Acte.md` du dossier ou d'une procédure — un dossier par acte)

```yaml
---
type: acte
dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]"
procedure: "[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]"   # la procédure où l'acte est rangé (Procédures/<procédure>/Actes/) ; vide pour un acte du dossier (Actes/)
nature: conclusions                 # assignation | requête | déclaration d'appel | constitution | conclusions | communication de pièces |
                                    # demande de renvoi | message RPVA | avis du greffe | ordonnance… | jugement | arrêt | signification | ...
partie: nous                        # nous | adverse | juridiction | tiers
numero: 1                           # conclusions n°…
date: 2026-03-12
date_communication: 2026-03-12      # notification RPVA, signification, dépôt
mode_communication: RPVA            # RPVA | signification | LRAR | remise au greffe | courriel | audience
modele:                             # facultatif : modèle du cabinet appliqué au corps (60 Documentation/Modèles/Actes/), posé par « Appliquer un modèle à l'acte » ; le modèle affiche ses actes (section « Actes liés », en direct)
commissaire_justice:                # facultatif : lien vers la fiche du commissaire de justice (ex-huissier) qui signifie ou dresse l'acte, dans 40 Personnes/Experts et intervenants (rôle « commissaire de justice ») ; présent vide dans les nouveaux actes
tags: []
---
```
Corps de `_Acte.md` : **pas de titre** (le nom du dossier suffit) ; un emplacement « ajouter le contenu de l'acte ici » à remplir (résumé, demandes / dispositif ou décision), puis le lien « Fichier de l'acte » vers le fichier propre. Pas de « ## Pièces » ni « ## Correspondance » dans `_Acte.md` : le bordereau est la note `Bordereau des pièces.md` et la base des correspondances est la note `Correspondances.md` (toutes deux dans le dossier d'acte). Le fichier propre (PDF…, même nom que le dossier) n'est pas une pièce, non numéroté. Poser le bordereau : clic droit sur l'acte → « Communiquer des pièces … » (écrit dans `Bordereau des pièces.md`). Les échanges par courriel ou courrier avec le greffe ou le confrère restent des notes de correspondance (propriétés `procedure` et `acte` facultatives).

## Propriétés d'un bordereau (`Actes/<acte>/Bordereau des pièces.md`)

Note du dossier d'acte, **créée vide automatiquement** à la création de l'acte. C'est le bordereau : liste `pieces` + tableau « ## Pièces », posés par « Communiquer des pièces … ». Le lien `acte` pointe vers `_Acte.md` du même dossier.

```yaml
---
type: bordereau
dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]"
procedure: "[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]"   # celle de l'acte ; vide si hors procédure
acte: "[[2026-014 Dupont c. Dupont/Actes/2026-03-12 Conclusions n°1 (nous)/_Acte|2026-03-12 Conclusions n°1 (nous)]]"
date_communication: 2026-03-12
pieces:                             # pièces du dossier (leur note _Piece), dans l'ordre des numéros
  - "[[2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret de famille/_Piece|2018-01-25 Livret de famille]]"
tags: []
---
```
Corps : « ## Pièces » + tableau à deux colonnes `| N° | Pièce |`, **qui fait foi pour les numéros** : le numéro, puis le lien vers la note de la pièce, dont le texte est sa propriété `nom` (à défaut, le nom de son dossier). Dans un tableau, échappe la barre du lien : `| 01 | [[…/_Piece\|Livret de famille]] |`. Les anciens tableaux à trois colonnes (avec Description) restent valides ; ils sont réécrits à deux colonnes au prochain « Communiquer des pièces … ».

## Propriétés d'une pièce (`Pièces/<pièce>/_Piece.md`)

```yaml
---
type: piece
dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]"
partie: nous                        # nous | adverse (qui produit la pièce)
nom: "Livret de famille"           # nom de la pièce : texte du lien dans le tableau du bordereau ; posé à la création (= description), modifiable ; facultatif (à défaut : nom du dossier de la pièce)
description: "Livret de famille"
date_document: 2018-01-25T00:00         # date ET heure (AAAA-MM-JJTHH:mm, type datetime) ; le nom du dossier de la pièce n'en garde que la date
fichier_principal: "[[10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret de famille/2018-01-25 Livret de famille.pdf|2018-01-25 Livret de famille.pdf]]"   # fichier communiqué
localisation:                       # facultatif : coordonnées GPS « latitude, longitude » (métadonnées d'une photo)
outil_creation:                     # facultatif : appareil photo ou logiciel qui a créé / produit le PDF (métadonnées)
date_modification:                  # facultatif : date de modification du fichier (métadonnées)
piece_auteur:                       # facultatif : auteur du PDF ou photographe (métadonnées)
empreinte:                          # posée à la création : « sha256:<hex> » du fichier (intégrité) ; ne pas modifier
echeance:                      # lien facultatif vers une note d'échéance de l'agenda (au plus une) ; l'échéance affiche ses pièces
numerise_a:                         # GÉRÉ PAR LE PLUGIN : date et heure (AAAA-MM-JJTHH:mm) de la numérisation (texte reconnu écrit dans la note) ; vide = pas encore numérisée ; ne pas remplir à la main
actes: [...]                        # CALCULÉ : actes dont le bordereau référence cette pièce (une pièce sert plusieurs actes) ; ne pas modifier
procedures: [...]                   # CALCULÉ : procédures de ces actes ; ne pas modifier
tags: []
---
```
Quand une pièce est créée à partir d'un fichier (notamment une pièce jointe d'un courriel importé, au classement), le plugin lit ses métadonnées (EXIF des photos, propriétés du PDF) : `date_document` (prise de vue, sinon création), `localisation`, `outil_creation`, `date_modification`, `piece_auteur`, et calcule `empreinte`. Une date de création de PDF est celle du fichier (scan, export), pas forcément celle de l'acte : vérifie-la. La numérisation (OCR, courriel converti) est lancée par l'utilisateur : clic droit sur la pièce → « Reconnaissance optique de caractères … », ou sur le dossier d'affaire → « Numériser toutes les pièces … » (seulement les pièces sans `numerise_a` ; celles dont la note a déjà du texte seulement si l'utilisateur coche « Écraser le texte existant ») ; le plugin pose alors `numerise_a`. Pas de numéro (il est dans le bordereau de chaque acte). Une pièce peut servir **plusieurs actes et procédures** : `actes` et `procedures` sont recalculés par le plugin d'après les bordereaux . Corps : observations (ex. « à contester »).

- Les dates sont toujours au format `AAAA-MM-JJ`, jamais `04/12/2026`.
- Les valeurs de type lien doivent être entre guillemets : `"[[Jean Dupont]]"`.
- `prochaine_audience`, `prochaine_echeance` et `echeance_en_retard` sont recopiées automatiquement depuis les notes du dossier `Agenda/` (vides si le dossier n'a pas d'agenda actif). Pour changer une date, modifie (ou crée) la note d'agenda, jamais `_Dossier.md`. Pour lire l'agenda d'un dossier, lis les notes de son dossier `Agenda/` (ou le tableau de bord `20 Tableaux de bord/Agenda.base`).
- Les autres notes ont aussi une propriété `type:` : `procedure`, `acte`, `bordereau`, `piece`, `personne`, `juridiction`, `correspondance`, `note`, `echeance`, `audience`, `facturation`, `facture`, `reglement`, `temps`, `documentation`, `action`, `delai`, `matiere`, `type_acte`, `jurisprudence`. Les notes d'un dossier portent `dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]"` (une correspondance : `dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014 Dupont c. Dupont]]"`, numéro et nom) ; celles qui relèvent d'une procédure (actes, échéances et audiences de procédure, correspondance avec le greffe ou le confrère) portent aussi `procedure: "[[…/Procédures/<procédure>/_Procédure|<Nature - Juridiction>]]"`.

## Agenda : échéances et audiences

Chaque date qui compte (délai de procédure, audience) a sa propre note dans `Agenda/` du dossier, ou dans `30 Agenda Cabinet/` si elle n'est liée à aucun dossier (échéances seulement). Les simples tâches (« appeler le notaire ») restent des cases à cocher dans les notes.

**Une audience relève toujours d'une procédure** : `procedure` est obligatoire. Pas d'audience dans un dossier sans procédure ni au cabinet : crée d'abord la procédure (commande « Nouvelle procédure »). Une échéance peut, elle, être hors procédure (relance, prescription avant toute action).

**Nommage :** une échéance s'appelle `Action - Libellé.md` (nom de l'action, puis libellé ; ex. `Quid - retour commissaire.md`) (la date est seulement dans la propriété
`date` ; l'explorateur trie l'agenda par `date`, la plus récente en haut), et une audience `AAAA-MM-JJ Audience - Objet.md`
(date = date de l'audience). Les échéances anciennes gardent leur nom (`Échéance - Libellé.md`,
`AAAA-MM-JJ Échéance - Libellé.md`) : c'est la propriété `type: echeance` qui fait foi.
Ex. `Conclusions - n°2.md`, `2026-12-04 Audience - Mise en état.md`. Les notes passées restent en place : elles forment l'historique.

**Échéance :**
```yaml
type: echeance
dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]"   # vide pour le cabinet
procedure: "[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]"   # vide si hors procédure (relance, prescription avant action)
action: "[[60 Documentation/Actions/CCLS|CCLS]]"   # LIEN vers une note du catalogue des actions ; suggéré par « Nouvelle action » / « Choisir l'action… ». Un code libre (hors catalogue, anciennes échéances) est accepté. Vide si aucune. (Remplace l'ancienne propriété `nature`, doublon supprimé.)
date: 2026-12-01               # date d'expiration du délai
point_de_depart: 2026-10-15    # acte ou événement qui fait courir le délai
criticite: fatale              # fatale (forclusion, caducité) | importante | interne
rappels: [1, 0]                # jours avant la date (0 = le jour même)
statut: à faire                # à faire | fait | caduc
fait_le:                       # AAAA-MM-JJ
date_a_verifier: true          # présent si la date a été calculée ; retiré par l'utilisateur seulement
```
Corps de l'échéance : « ## Notes », puis « ## Correspondance » et « ## Pièces » (bases des éléments liés). Clic droit sur l'échéance → « Ajouter une correspondance… » / « Ajouter une pièce… » : lie un élément existant du dossier (pose `echeance:` sur la note de la pièce/correspondance). Ne pas créer ces liens à la main sans demande.

**Audience :**
```yaml
type: audience
dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]"
procedure: "[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]"   # OBLIGATOIRE
date: 2026-12-04
heure: "09:30"
juridiction: "[[JAF Lyon]]"     # reprise de la procédure
salle:
objet: mise en état            # plaidoirie | AOMP | mise en état | délibéré | médiation | ...
rappels: [1]
statut: à venir                # à venir | tenue | renvoyée | radiée
renvoi_au:                     # nouvelle date en cas de renvoi
renvoi_de:                     # lien vers l'audience précédente, si renvoi
```

Une note d'audience contient une section `## Préparation` (liste à cocher) et une section `## Compte rendu` à remplir après l'audience.

**Rappels par défaut :** échéance (fatale, importante, interne) 1/0 jours (0 = le jour même), audience 1.

**Propriétés gérées par le plugin, à ne pas modifier :** `debut_alerte`, `prochain_rappel` (dans les notes d'agenda), et `prochaine_audience` / `prochaine_echeance` / `echeance_en_retard` (dans `_Dossier.md`).

**Calcul des délais :** le catalogue est dans `60 Documentation/Délais/` (une note `type: delai` par délai : `code`, `libelle`, `duree`, `unite`, `depart`, `criticite`, `fondement`). Règles : art. 641 et 642 CPC, jours fériés français. Les délais de distance ne sont pas ajoutés. Une date calculée porte `date_a_verifier: true` jusqu'à confirmation par l'utilisateur. Si tu calcules un délai toi-même, applique les mêmes règles, montre ton calcul et crée la note avec `date_a_verifier: true`.

**Renvoi d'une audience :** passer l'audience à `statut: renvoyée` avec `renvoi_au`, et créer la note de la nouvelle audience avec `renvoi_de`. Le plugin le fait avec la commande « Renvoyer l'audience ».

**Export calendrier :** le plugin régénère `agenda.ics` (racine du coffre) (échéances et audiences actives, avec alarmes) à chaque modification. Avec la messagerie « Outlook local », il synchronise aussi ces dates dans le calendrier Outlook « alex-app.fr » (Outlook classique, quand il est ouvert ; commande « Synchroniser l'agenda avec Outlook ») ; rien de tel en mode IMAP. Pour changer une date dans Outlook, modifie la note d'agenda, jamais le rendez-vous : il serait écrasé à la synchronisation suivante.

## Correspondance

Un **dossier** par courriel ou courrier dans `Correspondance/` du dossier (courriel ou courrier, entrant ou sortant) : la note `_Correspondance.md` (propriétés ci-dessous), le message d'origine (`original.eml` / `original.msg`) et les pièces jointes à plat. Un clic sur le dossier dans l'explorateur ouvre sa note ; sous la note, le plugin affiche un aperçu des pièces jointes du dossier (affichage seulement, rien n'est écrit dans la note : n'ajoute pas d'`![[…]]` pour cela).

```yaml
type: correspondance
dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014 Dupont c. Dupont]]"   # facultatif (au plus un) ; affiché avec le numéro ET le nom du dossier
procedure:                     # FACULTATIVE (la clé peut manquer) : lien vers la procédure si l'échange en relève (greffe, confrère)
acte:                          # lien facultatif vers une note d'acte du dossier (au plus un) ; l'acte affiche ses correspondances
echeance:                      # lien facultatif vers une note d'échéance de l'agenda (au plus une) ; l'échéance affiche ses correspondances
support: email                 # email | courrier postal
sens: entrant                  # entrant | sortant
date_reception: 2026-02-03T09:41   # date ET heure (AAAA-MM-JJTHH:mm, type datetime) ; à remplir si sens = entrant
date_envoi:                        # date ET heure (AAAA-MM-JJTHH:mm) ; à remplir si sens = sortant
de: "[[Me Martin]]"            # lien vers la personne ou la juridiction ; `nous` pour le cabinet
a: nous
objet: Constitution pour Mme Dupont   # correspondance sortante : REFLET de la section « ## Objet » du corps, recopié par le plugin (figé à l'envoi d'un courriel) ; ne pas modifier
```

- Une seule des deux dates est remplie, selon le `sens` ; l'autre reste vide. Sa partie date (AAAA-MM-JJ) est celle du nom du dossier. `importe_le` (courriel importé) est aussi une date et heure.
- `dossier`, `procedure` et `acte` sont des liens **facultatifs**, au plus un chacun. Rattacher un courriel à un acte (`acte`) le fait apparaître dans la section « Correspondance » de la note d'acte ; proposé à la création d'un courriel sortant.
- Pour un courrier postal entrant, `date_reception` est la date d'arrivée au cabinet, pas la date portée sur la lettre (mentionne-la dans le résumé si elle diffère).
- Corps de la note : **Résumé**, **Actions à mener** (cases à cocher), **Pièces jointes**. Exceptions : une note de courriel importé (Outlook ou IMAP) n'a ni Résumé ni Actions à mener : `## Message d'origine` en tête, `## Pièces jointes` en bas ; une correspondance sortante (courriel ou courrier) créée par le plugin a `## Objet` (une ligne : l'objet) puis `## Message`. Ne renomme ni ne supprime ces deux titres : sans eux l'envoi est refusé (le plugin n'envoie jamais la note entière) et propose « Réparer la note ».
- Correspondance sortante liée à un acte : clic droit sur l'acte → « Nouvelle correspondance … » (courriel ou courrier ; `acte` et `procedure` repris de l'acte ; option « Joindre le fichier de l'acte » : son fichier propre est **copié** dans le dossier de la correspondance).
- Correspondance sortante : clic droit sur `Correspondance/` du dossier → « Nouveau courriel sortant … » (`support: email`, envoi par la messagerie, voir ci-dessous) ou « Nouveau courrier sortant … » (`support: courrier postal`, dossier `AAAA-MM-JJ Courrier à <qui>/` ; renseigner `date_envoi` à l'envoi). Les pièces jointes d'un envoi sont les fichiers présents dans le dossier de la correspondance (annexes d'un courrier aussi). À la création d'un courriel, des pièces du dossier (et seulement elles) peuvent être choisies : leur fichier principal (`fichier_principal`, sinon le premier PDF) est **copié** dans le dossier du courriel, la pièce reste intacte. Des fichiers de l'ordinateur peuvent aussi être joints (bouton « Depuis l'ordinateur… » : copiés dans le dossier du courriel). Tant que le courriel n'est pas envoyé, clic droit → « Ajouter une pièce jointe… » fait de même (pièces du dossier ou fichiers de l'ordinateur). D'autres fichiers peuvent y être déposés à la main. Un courriel sortant non envoyé est affiché en orange dans l'explorateur ; sa note a un bouton « Envoyer » dans l'en-tête (aperçu SMTP ou préparation Outlook : c'est l'utilisateur qui clique, règle 10).
- **Répondre** : sur un courriel d'un dossier (reçu, ou envoyé pour une relance), boutons « Répondre » / « Répondre à tous » dans l'en-tête de la note (aussi au clic droit). Crée un courriel sortant pré-rempli (destinataires, objet « RE: … », acte et procédure repris, message d'origine cité en « > » sous la formule finale) avec `en_reponse_a: "[[…/Correspondance/<courriel d'origine>/_Correspondance.md|<courriel d'origine>]]"` (lien facultatif ; le `message_id` de l'original sert aux en-têtes In-Reply-To / References en SMTP ; avec Outlook, la préparation crée une vraie réponse Outlook au courriel d'origine, retrouvé par son Message-ID ou ouvert depuis son `original.msg`, rattachée au même fil). Tu peux poser ce lien quand tu rédiges une réponse.
- **Rédiger une réponse** (ou un courriel type, un accusé de réception, une relance) à la demande : suis la skill `repondre-courriel` — un brouillon de correspondance sortante (`_Correspondance.md`, `envoye: false`) dans `Correspondance/` du dossier, ou de la copie dans le bac à sable, **jamais seulement dans la conversation**.

### Courriels sortants (envoi via Outlook ou SMTP)

Avec la messagerie « Outlook local ». Le message préparé est enregistré comme brouillon dans le dossier Outlook des courriels à envoyer (réglage, `A envoyer` par défaut) et y reste tant que l'utilisateur ne l'a pas envoyé. En mode IMAP / SMTP, clic droit sur la correspondance → « Envoyer le courriel… » : aperçu du message final, puis envoi par SMTP quand l'utilisateur clique lui-même sur Envoyer ; le plugin enregistre `original.eml` (message tel qu'envoyé), ajoute la signature `60 Documentation/Modèles/Courriels/Signature.md` (pas avec Outlook, qui met la sienne), pose `message_id` et dépose une copie dans le dossier IMAP des envoyés (réglage, `INBOX/envoyés` par défaut).

Propriétés supplémentaires d'un courriel sortant :
```yaml
envoye: false                  # passe à true automatiquement quand le message est envoyé (Outlook ou SMTP)
a:                             # liens vers des fiches (l'adresse est lue dans leur propriété `email`) ou adresses
  - "[[Me Martin]]"
cc: []
objet: "Dupont c. Dupont - RG 26/01234 - Communication de pièces"   # reflet de « ## Objet »
en_reponse_a:                  # facultatif : lien vers la note du courriel d'origine (réponse)
pieces_jointes: []             # renseigné par le plugin à la préparation de l'envoi : les fichiers déposés dans le dossier de la correspondance
```
- L'objet envoyé est la première ligne de la section `## Objet` (à défaut, une ligne « Objet : … ») ; le texte envoyé est **uniquement** la section `## Message` (jusqu'au titre `#`/`##` suivant) ; toute autre section ajoutée à la note reste interne.
- Commandes du plugin : « Nouveau courriel » (crée le dossier et sa note), « Préparer l'envoi dans Outlook » (ouvre le message pré-rempli dans Outlook, avec la signature, et joint les fichiers du dossier de la correspondance, sauf `original.*`), « Vérifier les envois Outlook » ; en IMAP : « Envoyer le courriel (SMTP)… ».
- Après l'envoi, le plugin renseigne `envoye: true`, `date_envoi`, `envoye_le` et `copie_msg` (copie du message envoyé : `original.msg` avec Outlook, `original.eml` en SMTP, dans le dossier de la correspondance ; en SMTP aussi `message_id`), et renomme le dossier à la date d'envoi si besoin.
- Propriétés gérées par le plugin, à ne pas modifier : `outlook_id`, `outlook_prepare_le`, `envoye_le`, `copie_msg`.
- Le tableau de bord `20 Tableaux de bord/Correspondance.base` liste toute la correspondance, reçue et envoyée.

## Classement depuis 00 A classer

`00 A classer/` reçoit aussi des **pièces à classer** : les fichiers déposés dans le dossier `A classer Alex` du Bureau de l'utilisateur, importés par le plugin (un sous-dossier `AAAA-MM-JJ <nom>/` par fichier, avec `_Piece.md` de type `piece`, `dossier` vide, et le fichier ; texte reconnu par l'OCR dans la note). L'utilisateur les classe par clic droit → « Classer la pièce dans un dossier… » (sous-dossier déplacé dans `Pièces/` du dossier, `dossier` et `partie` posés). Si on te demande de classer à la main : déplace le sous-dossier tel quel dans `Pièces/` du dossier (renomme-le `AAAA-MM-JJ <Description>`, « (adverse) » à la fin pour une pièce adverse), renseigne `dossier` et `partie` ; en cas de doute sur le dossier, demande (règle 7).

1. Identifie le dossier concerné (noms, numéro RG, avocat adverse), puis **la procédure** : le numéro RG désigne une procédure précise. En cas de doute sur le dossier ou la procédure, demande (règle 7).
2. Renomme l'élément selon les conventions ci-dessus et range-le : un acte = un **dossier** `Actes/<acte>/` de sa procédure (`Procédures/<procédure>/Actes/`), ou du dossier s'il est hors procédure (_Acte.md + Bordereau des pièces.md + Correspondances.md + le fichier PDF), une pièce dans son propre dossier `Pièces/<pièce>/` du dossier (sans numéro).
3. Pour la correspondance, crée son dossier dans `Correspondance/` avec la note `_Correspondance.md` (propriétés de la section « Correspondance » : `support`, `sens`, date de réception ou d'envoi, `de`, `a`, `objet`) et place-y l'original et les pièces jointes.
4. S'il s'agit d'une pièce, crée son sous-dossier avec la note `_Piece.md` (type `piece`) et range-y le ou les fichiers. S'il s'agit d'un acte, crée son **dossier** `Actes/<acte>/` avec `_Acte.md` (type `acte`), `Bordereau des pièces.md` (type `bordereau`, vide) et `Correspondances.md`, et range le fichier propre dans le dossier (même nom que le dossier ; pas une pièce) ; s'il communique des pièces, pose son bordereau (liste `pieces` + tableau numéroté dans `Bordereau des pièces.md`, règle 3) — clic droit → « Communiquer des pièces … ». Pour un acte adverse, reprends dans son bordereau les numéros de l'adversaire.
5. Si l'élément fixe une date (convocation, calendrier, signification qui fait courir un délai), propose de créer la note d'échéance ou d'audience dans `Agenda/` (règle 9).

### Courriels importés (Outlook ou IMAP)

La commande du plugin « Importer les courriels de la messagerie dans la boîte de réception » (ou clic droit sur `00 A classer/`) copie chaque courriel du dossier de messagerie à importer (réglage « Dossier à importer », par défaut `INBOX/a_classer` en IMAP et `A classer` avec Outlook ; dossier Outlook ou dossier IMAP selon la messagerie choisie) dans `00 A classer/`, **un dossier par courriel**, déjà sous la forme d'une correspondance :
```
00 A classer/
  2026-11-27 martin@avocat.fr - RG 26-01234 Conclusions/
    _Correspondance.md      ← note (propriétés de correspondance remplies)
    original.eml            ← message d'origine (original.msg avec Outlook)
    Conclusions n°3.pdf     ← pièces jointes, à plat (images du corps et pièces d'un courriel transféré joint comprises)
```
Une pièce jointe que le plugin n'a pas pu enregistrer est signalée par l'encadré « Pièces jointes non enregistrées » de la note (elle reste dans le message d'origine) : signale-la à l'utilisateur, ne la cherche pas ailleurs.
Les messages importés sont déplacés dans la messagerie vers le sous-dossier « importés » du dossier importé (`INBOX/a_classer/Importés` en IMAP, `A classer/Importés` avec Outlook, par défaut ; rien n'est supprimé). Les dossiers de la messagerie (à importer, importés, à envoyer et, en IMAP, envoyés) sont créés par le plugin s'ils manquent. Dans la note importée, `a` et `cc` reprennent les destinataires d'origine (lien vers la fiche si elle existe, sinon `Nom <adresse>`, y compris l'adresse du cabinet : pas de `nous`) ; ne les remplace pas par `nous`. La note porte `message_id` (anti-doublon : en-tête MIME `Message-ID` du courriel, commun à Outlook et IMAP ; ne pas modifier ; ancien nom `outlook_message_id`, renommé automatiquement par le plugin hors archives), `importe_le`, et éventuellement `dossier_suggere` + `raison_suggestion`.

L'utilisateur classe normalement ces courriels avec l'assistant du plugin : clic droit sur la note ou son sous-dossier → « Classer dans un dossier… » (sélection multiple possible). Le dossier est suggéré d'après l'adresse de l'**expéditeur** (des destinataires pour un courriel envoyé), comparée aux fiches liées à chaque affaire : client(s), avocat adverse (du dossier et des procédures), parties adverses, tiers ; dossiers ouverts et récents d'abord. Le dossier du courriel est déplacé **tel quel dans `Correspondance/` du dossier** (pas de procédure, pas d'acte). L'assistant propose ensuite, avec un aperçu, de cocher les pièces jointes à **copier** comme pièces du dossier (sous-dossier de `Pièces/` avec sa note et une copie du fichier, sans numéro ; l'original reste dans le dossier du courriel ; « adverse » par défaut si l'expéditeur est l'avocat adverse ou une partie adverse) ; les fichiers techniques (`winmail.dat`, `.ics`, `.vcf`, `.p7s`) ne sont jamais proposés. La numérotation se fait ensuite dans le bordereau d'un acte (« Communiquer des pièces … »). Si on te demande de classer à la main, suis les mêmes règles :
1. Le dossier suggéré n'est qu'une **suggestion** : vérifie-la avec le contenu du message ; en cas de doute, demande (règle 7).
2. Déplace le dossier du courriel, tel quel, dans `Correspondance/` du dossier (même nom).
3. Ne crée pas d'acte ni de lien de procédure à partir d'un courriel. Une pièce jointe n'est copiée comme pièce (`Pièces/<pièce>/` avec `_Piece.md` et une **copie** du fichier ; l'original reste dans le dossier du courriel) que si l'utilisateur le demande.
4. Mets à jour les liens `pieces_jointes` et `copie_msg`, renseigne `dossier:`, puis supprime `dossier_suggere` et `raison_suggestion`.
5. N'ajoute pas de `## Résumé` ni de `## Actions à mener` à une note importée (corps : `## Message d'origine` en tête, `## Pièces jointes` en bas) ; si le courriel fixe une date, propose la note d'agenda (règle 9).
6. Si un sous-dossier vide reste dans `00 A classer/`, il peut être supprimé (c'est la seule suppression autorisée).

## Facturation

Facturation d'une affaire dans `Facturation/` du dossier (clic droit sur `Facturation/`). Les anciennes notes `type: facturation` (convention d'honoraires, factures reprises de REDACTES) restent en l'état. Les honoraires du dossier (`mode_honoraires`, `taux_horaire`, `montant_forfait`) sont dans `_Dossier.md`.

- **Temps passé** : une seule note `Facturation/Temps passés.md` (`type: temps`, créée avec le dossier), tableau « ## Temps passé » `| Date | Avocat | Durée (h) | Diligence | Facturable | Facture |` (durée au dixième d'heure, « 0,5 » ; facturable `oui` / `non` ; colonne Facture vide tant que la ligne n'est pas facturée). Ajout : « Saisir du temps passé … ». `non_facture_h` et `non_facture_ht` (× `taux_horaire` du dossier) sont CALCULÉS.
- **Facture** : un **dossier** par facture dans `Facturation/Factures/`, avec la note `_Facture.md` (`type: facture`). Créée en **brouillon** (« Nouvelle facture (brouillon) … », dossier `Brouillon <objet>`, sans numéro). Corps : tableau « ## Lignes » `| Désignation | Quantité | Unité | PU HT | Total HT |` (une ligne vaut quantité × PU HT, à défaut son total) et tableau « ## Débours » `| Désignation | Montant |` (non soumis à TVA). Tant que la facture est un brouillon, `montant_ht`, `montant_tva`, `montant_debours` et `montant_ttc` sont recalculés par le plugin : modifie les tableaux, jamais ces montants.
- **Émission** : par l'utilisateur seulement (« Émettre la facture … » : bouton de la note, clic droit, commande ; jamais toi). Le plugin contrôle le brouillon, attribue le numéro (suite unique du cabinet `AAAA-NNNN`, sans trou, remise à 1 chaque année), produit le Word et le PDF depuis un modèle du cabinet (texte : `60 Documentation/Modèles/Factures/Facture.md`, variables entre doubles accolades ; mise en page et papier à en-tête : modèle Word de `Présentations/`), inscrit la facture au **registre** `20 Tableaux de bord/Facturation/Registre des factures.md` (ne le modifie jamais), renomme le dossier `<numéro> <objet>` et pose `statut: émise`, `numero_facture`, `date`, `date_echeance`, `emise_a`, `empreinte` et `pdf`.
- **Une facture émise est figée** : ne la modifie jamais (ni propriétés, ni corps, ni PDF), ne renseigne jamais `numero_facture`, `emise_a`, `empreinte` ni `pdf` à la main ; toute modification est signalée « Facture émise modifiée ». Une erreur se corrige par un avoir. Les factures reprises de REDACTES (`origine_redactes: FACTURE/…`) sont émises sans empreinte : même règle.
- **Facturer le temps passé** : « Facturer le temps non facturé … » (clic droit sur `Facturation/`) crée un brouillon avec les lignes facturables non facturées ; leur colonne Facture reçoit un lien vers le brouillon, remplacé par le numéro à l'émission.

```yaml
type: facture
dossier: "[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]"
statut: brouillon                 # brouillon | émise | annulée
nature: facture                   # facture | provision | avoir
date:                             # date d'émission (posée à l'émission)
clients:                          # destinataires : un ou plusieurs (époux, indivision)
  - "[[Jean Dupont]]"
objet: Honoraires procédure de divorce
taux_tva: 20                      # 0 : franchise ou exonération
montant_ht: 0                     # CALCULÉ (lignes)
montant_tva: 0                    # CALCULÉ
montant_debours: 0                # CALCULÉ (débours)
montant_ttc: 0                    # CALCULÉ
date_echeance:                    # date limite de paiement
tags: []
```

**Règlement** (`Facturation/Règlements/<AAAA-MM-JJ> <mode> <montant>.md`, `type: reglement`) : `dossier`, `date`, `montant`, `mode` (virement | chèque | carte | CARPA | espèces | prélèvement), `payeur`, `reference` (n° de chèque, libellé du virement, n° CARPA), `imputations` (une ligne par facture réglée : `"[[…/Factures/<facture>/_Facture|<n°>]]: <montant>"` ; le montant peut manquer s'il n'y a qu'une facture), `tags`. Création : « Nouveau règlement … » (clic droit sur `Facturation/`) ou « Enregistrer un règlement … » (facture émise), qui proposent la répartition.

- **Calculés par le plugin, à ne pas modifier** : sur une facture émise `regle`, `reste_du`, `etat_paiement` (impayée | partielle | payée) ; sur `_Dossier.md` `facture_total_ht`, `regle_total`, `reste_du`. Pour corriger un état de paiement, corrige le règlement (ses imputations), jamais la facture.
- **Avoir** : une facture émise ne se corrige que par un avoir (« Annuler par un avoir … » : total ou partiel ; brouillon `nature: avoir` avec `avoir_de` et des lignes en moins, émis comme une facture, même suite de numéros). Un avoir qui couvre tout le reste de la facture la fait passer `statut: annulée` ; un avoir partiel réduit son `reste_du`.
- **Provisions** : une facture de provision (`nature: provision`) s'émet comme une autre ; la facture définitive les déduit (« Déduire des provisions … » sur le brouillon : lignes en moins et `provisions_deduites`).
- **Exports** : commande « Exporter le livre des recettes et le journal des factures (CSV) » → `Facturation/Exports/` (racine du coffre ; un nouveau fichier à chaque export, jamais écrasé). Facture électronique : le PDF émis est une Factur-X (XML CII EN 16931 intégré) ; pour une facture émise avant (ou reprise), « Générer la Factur-X (copie) … » écrit `<nom> Factur-X.pdf` à côté, sans toucher au PDF émis. Ne modifie pas ces fichiers : refais l'export. Client professionnel : renseigne `siren` (9 chiffres) et `tva_intracommunautaire` sur sa fiche (vides pour un particulier). L'identité du cabinet imprimée sur les factures est dans la fiche de l'avocat par défaut (réglage « Avocat par défaut ») : `cabinet` (raison sociale), `adresse`, `code_postal`, `ville`, `siret` (14 chiffres), `barreau`, `tva_intracommunautaire`, `iban`, `bic`, `site_internet` ; propriétés facultatives d'une fiche d'avocat.
- **Soldée sans règlement** (créance abandonnée) : « Solder sans règlement … » pose `soldee_le` et `motif_solde` ; reste dû 0, état « soldée ». N'invente jamais de règlement pour solder une facture.
- **Relance** : « Relancer le client … » (facture émise avec un reste dû) prépare un courriel sortant au(x) client(s) avec la facture jointe et met à jour `derniere_relance` et `relances` ; l'utilisateur le relit et l'envoie (règle 10).

Vues : `20 Tableaux de bord/Facturation/` (Factures : impayées par ancienneté, à relancer, CA du mois et de l'année ; Règlements : de l'année par mode ; Temps non facturé).

## Clôture d'un dossier

Faite par l'utilisateur, avec le clic droit « Archiver … » sur le dossier : le plugin range le dossier et les fiches des personnes liées dans `70 Archives/Dossiers/<année>/<dossier>.zip`, passe `statut: clos`, puis retire du coffre le dossier et les fiches qui ne sont plus liées ailleurs. « Restaurer l'archive … » (clic droit sur le zip) le remet en place. Ne fais pas l'archivage toi-même.

## Bac à sable (`15 Bac à sable/`)

Copies anonymisées d'un dossier d'affaire, faites par l'utilisateur (clic droit sur un dossier de `10 Dossiers/` → « Anonymiser ») : seulement les notes Markdown ; **seuls les noms de personnes** sont remplacés par des jetons `<trigramme>_<numéro>` (`EFL_1` pour Emmanuel FLORENT, `DUP_2` pour Dupont ; sans crochets, aussi dans les noms de fichiers ; la même personne garde le même jeton dans tout le dossier ; `DUP_2b`, `DUP_2c` = la même personne écrite avec une autre casse ; un `_` après un jeton le sépare d'une lettre ou d'un chiffre collé : `DUP_2_2024`). Organisations, dates, adresses, courriels, téléphones et autres numéros restent tels quels. Le **numéro de dossier du cabinet est conservé en clair** (`2026-047`, et ses autres écritures `2026-47`, `20260047`), pour que l'utilisateur sache de quel dossier il s'agit. Une copie = `15 Bac à sable/<numéro> <intitulé anonymisé> - anonymisé/` (ex. `2026-047 DUP_1 c. MAR_2 - anonymisé/`) — toujours le même dossier pour un dossier d'affaire ; anonymiser à nouveau remplace la copie (corbeille) si aucune note modifiée ou ajoutée n'attend la dé-anonymisation, sinon rien n'est écrasé. `_Anonymisation.md` porte aussi `numero_dossier`. Avant la copie, le plugin vérifie que toutes les pièces ont `numerise_a` (sinon il propose de les numériser ou d'anonymiser quand même). Les fiches de `40 Personnes` liées au dossier sont copiées, anonymisées, dans `_Personnes liées/` de la copie, pour le contexte ; elles ne sont jamais restituées.

- Tu peux lire et travailler dans une copie (analyse, projet de note…) : écris les jetons tels quels (`DUP_1`, `DUP_1b`), n'invente pas de jeton (un jeton inconnu reste tel quel au retour), ne déduis rien des trigrammes, ne cherche pas à retrouver les vrais noms.
- **Ne modifie, ne déplace et ne supprime jamais `_Anonymisation.md`** : c'est le dictionnaire chiffré (date et heure de l'anonymisation, session, archive) ; sans lui la copie ne peut plus être dé-anonymisée.
- La dé-anonymisation est faite par l'utilisateur (clic droit dans la copie → « Dé-anonymiser ») : les notes **modifiées dans le bac à sable** depuis la copie sont réécrites dans le dossier de `10 Dossiers/` qui porte le **numéro de la copie** (ex. `2025-022`, retrouvé même si le dossier a été renommé), **seulement si l'original n'a pas été modifié depuis** (empreintes enregistrées dans `_Anonymisation.md`) ; une note créée dans la copie est ajoutée au dossier si aucune note du même nom n'y existe. L'utilisateur confirme la liste avant toute écriture.
- Une copie est supprimée par l'utilisateur (clic droit sur son dossier → « Supprimer la copie », corbeille d'Obsidian) ; toi, ne la supprime pas (règle 4).
- Pour qu'une note revienne dans le dossier, modifie la note **dans la copie** (pas l'original) ; garde le même nom de fichier et le même emplacement dans la copie.
- Les notes du bac à sable ne sont pas des notes du cabinet : le plugin ne les contrôle pas et elles n'apparaissent dans aucun tableau de bord ; n'y applique pas le schéma des propriétés.

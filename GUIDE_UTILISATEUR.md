# Guide utilisateur — alex-app.fr

Ce guide décrit l'utilisation au quotidien du plugin pour un utilisateur

## Installation : le coffre de départ

Le plus simple : téléchargez le **coffre de départ** `alex-coffre.zip` (dernière release, lien sur alex-app.fr).
Il contient alex-app.fr, Templater, Copilot (l'assistant) et Print (impression et PDF des notes), déjà présents et
activés.
Vous naviguez au clavier ou avec un lecteur d'écran ? Prenez plutôt **`alex-coffre-accessible.zip`** : le même coffre,
avec en plus [Accessibility Enhancer](https://community.obsidian.md/plugins/accessibility-enhancer), qui complète
l'interface d'Obsidian (navigation au clavier, rôles et noms des éléments, focus visible, annonces, animations
réduites ; chaque amélioration se règle dans Réglages → Accessibility Enhancer).

1. Installez Obsidian (https://obsidian.md).
2. Décompressez le dossier à un emplacement **non synchronisé** par OneDrive, Dropbox, iCloud ou Google Drive, par
   exemple `C:\Alex\Cabinet` (sous Windows, « Documents » est souvent synchronisé par OneDrive).
3. Obsidian → **Ouvrir un dossier comme coffre** → ce dossier → **Faire confiance à l'auteur et activer les plugins**.

La structure du cabinet est créée et la configuration initiale démarre (voir ci-dessous). Les plugins se mettent
ensuite à jour depuis Obsidian. L'assistant (Copilot) y est déjà réglé pour un **modèle compatible OpenAI** comme
**Mistral Large** (agent OpenCode, mode Auto, modèles gratuits d'OpenCode masqués) ; l'étape « Assistant IA » de la
configuration permet de choisir **Claude** à la place.

## Configuration initiale

Au premier démarrage, une fenêtre **Configuration du cabinet** s'ouvre (plus tard : Ctrl+P → « Configuration
initiale… »). Une frise montre où vous en êtes ; chaque étape dit pourquoi elle sert et peut être passée. L'assistant
IA n'intervient pas dans la configuration, et reste limité au bac à sable dès le départ.

1. **Coffre neuf ou restauration** d'une sauvegarde alex-app.fr (nouveau poste, poste remplacé).
2. **Compte alex-app.fr** : « Se connecter » ouvre le navigateur. Une fois connecté, l'écran montre ce que comprend
   votre offre (reconnaissance de texte, outils juridiques, sauvegarde, assistant IA), avec un lien pour ajouter ce
   qui manque. Pour une restauration : **Rejoindre la sauvegarde…** (appairage ou phrase de récupération), puis la
   reconstitution ; les réglages du cabinet reviennent. Si l'offre n'inclut pas la sauvegarde, l'écran le dit et
   propose de partir d'un coffre neuf.
3. **Votre cabinet** : l'avocat par défaut et l'identité du cabinet, en un écran. Si ce poste est connecté au compte
   alex-app.fr (étape 2), raison sociale, adresse, SIRET, n° de TVA et courriel sont **repris de votre compte** :
   vérifiez-les. Sinon, saisissez le SIREN ou le SIRET puis **Rechercher** : ils sont repris de l'annuaire des
   entreprises (données publiques ; seul le numéro est envoyé). Indiquez votre prénom et votre nom, complétez
   barreau, téléphone, site, IBAN, puis **Enregistrer** : la fiche de l'avocat par défaut est créée dans
   `40 Personnes/Avocats`, **nommée d'après la raison sociale** (à défaut « Me Prénom Nom »). Si des fiches d'avocat
   existent déjà, l'une d'elles peut être choisie. Le modèle Word `Standard.docx` et la signature des courriels sont
   remplis avec cette identité. Restauration : étape passée si l'avocat par défaut revient avec son SIRET.
4. **Messagerie** : **Outlook sur ce poste** (Windows), ou **IMAP / SMTP** : adresse, mot de passe et fournisseur
   (Gmail, Microsoft 365, OVH, Gandi, IONOS, Orange, Free préréglés ; « Autre » : serveurs à indiquer).

5. **Assistant IA** (facultatif) : si votre offre l'inclut, l'assistant d'alex-app.fr (Mistral AI, hébergé en Europe)
   est réglé pour vous. Sinon, l'écran propose de l'ajouter à l'abonnement. Deux choix : **IA via alex-app**
   (agent OpenCode avec le fournisseur « alex-app.fr » de l'offre IA ; choix par défaut) ou **Amenez votre IA** : une fenêtre propose **Claude Code** (votre compte Claude) ou **Un modèle avec votre clé API** (OpenCode,
   Mistral ou fournisseur au format OpenAI ; voir « Assistant avec Mistral » plus bas), règle Copilot sur cet agent
   (rechargé) et ouvre ses paramètres pour finir la configuration (connexion du compte Claude, ou fournisseur et clé). Puis **Tout configurer**, bouton principal de l'étape (une fois Copilot
   installé : **Installer Copilot** sinon) : Copilot activé et réglé sur l'agent, OpenCode téléchargé s'il manque (environ 250 Mo, une fois
   par poste), puis outils juridiques (Légifrance, Judilibre) connectés : la page d'autorisation alex-app.fr s'ouvre
   dans le navigateur. Une fois l'assistant prêt, **Continuer** mène à l'écran de fin (premier dossier ; l'assistant
   s'ouvre en le quittant). La liste de vérification détaillée
   (un bouton par chose à faire, dont **Télécharger OpenCode** ; « prêt » une fois les outils juridiques connectés)
   est dans Paramètres → alex-app.fr → Assistant. Ses éléments, avec Claude Code :
   - **Plugin Copilot** : « Installer Copilot » (boutique d'Obsidian) ou « Activer Copilot » ;
   - **Claude Code** : s'il n'est pas trouvé, la commande d'installation s'affiche, avec **Copier la commande** :
     collez-la dans PowerShell (Windows) ou le Terminal (macOS, Linux), puis redémarrez Obsidian. Copilot sait aussi
     l'installer (Paramètres → Copilot → Agents → Claude) ;
   - **Compte Claude** : Claude Code doit être connecté à votre compte Claude (abonnement Pro ou Max) : **Réglages de
     Copilot** → Agents → Claude → *Sign in* ;
   - **Copilot utilise Claude Code** : dans les réglages de Copilot, onglet **Agents**, choisissez **Claude** (bouton
     *Auto-detect*). **Important** : les protections du cabinet (restriction au bac à sable) sont des règles de
     Claude Code ; avec un autre agent de Copilot (OpenCode, Codex), elles ne s'appliquent pas ;
   - **Outils juridiques** (Légifrance, Judilibre) : **Connecter l'assistant** ouvre la page d'autorisation dans le
     navigateur.
   Avec Mistral (ou un autre modèle compatible OpenAI) : plugin Copilot, programme **OpenCode** (Copilot le
   télécharge), **modèle** ajouté dans Copilot, Copilot réglé sur l'agent **OpenCode**, outils juridiques.
   Après chaque action, **Vérifier à nouveau**. La même liste est dans Paramètres → alex-app.fr → **Assistant**.

En quittant le dernier écran (**Fermer** ou **Ouvrir mon premier dossier**), la configuration est marquée terminée et
l'assistant s'ouvre (s'il est installé). Le **mot de passe des copies anonymisées** n'est jamais demandé : le plugin le
crée au hasard et le garde pour vous (il revient avec la sauvegarde). L'assistant peut aussi mener cette
configuration en conversation (bouton « Ouvrir l'assistant » de la première étape), si Copilot est installé : la
conversation s'ouvre dans un onglet, comme une note.

## Structure du coffre (dossiers système)

L'arborescence est installée au premier lancement:

| Dossier | Utilisation |
|---|---|
| `A classer` | ici arrivent les emails ou les fichiers importés depuis la boite email ou un dossier crée a cet effet et disponible dans l'explorateur de fichier de l'appareil |
| `Dossiers` | Les dossiers, affaires, en cours |
| `Bac à sable` | copies anonymisées des dossiers (voir « Bac à sable : anonymiser un dossier ») |
| `Tableaux de bord` | voir plus bas |
| `Agenda Cabinet` | Pour saisir les événements hors-dossier |
| `Personnes` | `Clients/`, `Parties adverses/`, `Avocats/`, `Experts et intervenants/` |
| `Documentation` | `Modèles/` (avec `Présentations/Standard.docx`, `Actes/` (une assignation en divorce type), `Courriels/Signature.md` et `Factures/Facture.md`) ; catalogues `Délais/` (8 délais de départ, à vérifier) et `Actions/`, avec leurs vues `Délais.base` et `Actions.base` ; `Juridictions/` (une note par juridiction ; clic droit → « Nouvelle juridiction … », « Importer un département … ») |
| `Archives` | `Dossiers/` : un zip par dossier archivé, par année, avec les fiches des personnes liées (voir « Archiver un dossier »). |

**Instructions des assistants (`AGENTS.md`, `CLAUDE.md`)** : à la racine du coffre, masquées dans l'explorateur ;
`AGENTS.md` donne à l'assistant les règles du coffre (classement, propriétés, actes, bac à sable…). Les adapter au
cabinet : voir « Assistant (Copilot) » → « Adapter les instructions de l'assistant ».


## Dossier:  Procédure, Actes et Pièces

- Un dossier peut contenir une ou plusieurs procédures.
  Dans la fenêtre « Nouvelle procédure », le bouton **+** devant la liste des juridictions crée une fiche de
  juridiction (avec la recherche dans l'annuaire officiel), aussitôt choisie pour la procédure.

- Un acte est **un répertoire** `Actes/<acte>/` contenant :
  - `_Acte.md` a alors des propriétés et contenu. Le contenu peut etre généré à partir d'un modèle en utilisant les propriétées de la procédure ou du dossier.
  - `Bordereau des pièces.md` : le bordereau, créé vide automatiquement. Il est alimenter par la fonction disponible sur click droit, communiquer des pièces.
  -  `Correspondances.md` récapitules les correspondances liées a cet acte. Un click droit sur un acte propose de créer une nouvelle correspondance liée.

- Un acte relève d'une procédure ou du dossier :
  - acte d'une procédure (assignation, conclusions, ordonnance…) : rangé dans `Procédures/<procédure>/Actes/<acte>/` ;
    sa propriété `procedure` est cette procédure (le contrôle la corrige si elle est vide ou différente) ;
  - acte hors procédure (mise en demeure, convention, amiable…) : rangé dans `Actes/<acte>/` du dossier.
- Chaque nouvelle procédure a son dossier `Actes`. « Nouvel acte » range l'acte d'après la procédure choisie dans la
  fenêtre ; clic droit sur une procédure (ou son dossier `Actes`) : la procédure est pré-remplie.
- **Commissaire de justice** (facultatif) : la propriété `commissaire_justice` de l'acte (ligne vide dans les nouveaux
  actes) désigne celui qui signifie ou dresse l'acte. Le bouton de la ligne (ou Ctrl+P → « Acte : choisir le
  commissaire de justice… », aussi pour un acte plus ancien sans cette ligne) ouvre une saisie avec suggestions au fil
  de la frappe parmi les fiches de `40 Personnes/Experts et intervenants` de rôle « commissaire de justice » (sans tenir
  compte des accents) ; un nom inconnu crée la fiche (rôle commissaire de justice, civilité Maître) ; « (aucun) »
  vide la propriété.
- Un acte resté dans `Actes/` du dossier alors que sa propriété `procedure` est remplie est signalé : déplacez son
  dossier dans le dossier `Actes` de sa procédure (le plugin ne déplace jamais un acte lui-même).

### Trouver et ouvrir un dossier (explorateur)

Dans la barre au-dessus de l'explorateur :

- **+** (coloré) : **Nouveau dossier** (aussi Ctrl+P → « Nouveau dossier »). Client, partie adverse et avocat adverse :
  chaque nom prend une majuscule initiale en quittant le champ (« dupont » → « Dupont », « me martin » → « Me
  Martin ») ; leur fiche est créée si elle n'existe pas, avec la civilité, le prénom et le **nom** remplis (une fiche
  existante voit seulement ses propriétés vides complétées).
- **Rechercher un dossier…** : une partie du numéro, de l'intitulé, du client ou de la partie adverse, puis Entrée :
  `_Dossier.md` s'ouvre et l'explorateur se déplie sur le dossier.
- **Œil** : barré, seul le **dossier ouvert** est listé dans `10 Dossiers` ; ouvert, tous le sont. Il bascule seul
  (barré dès qu'une note d'un dossier est ouverte) ; un clic change l'affichage.
- **Dossier déplié** : dès qu'une note d'un dossier est ouverte (par un lien, la recherche, un tableau de bord…), ce
  dossier est déplié dans l'explorateur.

`10 Dossiers` est trié du plus récent au plus ancien (réglage « Dossiers en ordre alphabétique inversé ») et se
replie quand plus aucune note d'un dossier n'est ouverte.
Dans chaque dossier, `Pièces`, `Notes` et `Agenda` sont toujours triés du plus récent au plus ancien (ordre
alphabétique inversé : les noms commencent par la date). `Correspondance` est trié du plus récent au plus ancien
d'après la date d'envoi (`date_envoi`, courrier sortant) ou de réception (`date_reception`, entrant), à défaut la
date en tête du nom ; le tri suit aussitôt une date modifiée.
Un clic sur le dossier d'un acte ouvre `_Acte.md` et le déplie (Ctrl+clic : nouvel onglet ; la flèche replie ou
déplie sans rien ouvrir). Le bouton d'Obsidian « Tout développer / Tout réduire » est masqué (sauf en pause).

### Fichiers à classer depuis le Bureau

Le plugin crée sur le **Bureau** de l'ordinateur (Windows, Mac ou Linux) un dossier **`A classer Alex`**. Déposez-y
des fichiers — scans, PDF, photos, documents reçus par clé USB… — même rangés dans des sous-dossiers.

- **Import** : au clic sur `00 A classer` (en même temps que l'import des courriels), ou par Ctrl+P → « Importer les
  fichiers du dossier du Bureau » (aussi au clic droit sur `00 A classer`). **Chaque fichier** devient une **pièce à
  classer** dans `00 A classer` : un dossier `AAAA-MM-JJ <nom du fichier>` avec la note `_Piece.md` (date du document,
  métadonnées, empreinte) et le fichier. La pièce est **numérisée** automatiquement (texte reconnu dans la note), comme
  une nouvelle pièce de dossier : courriels sur le poste, autres fichiers par le service OCR si le compte
  alex-app.fr est connecté et l'OCR automatique activé (réglages, section « OCR »).
- **Les originaux** sont déplacés dans le sous-dossier **`Importés`** du dossier du Bureau : rien n'est supprimé,
  rien n'est importé deux fois.
- **Classer** : clic droit sur la pièce (ou sur plusieurs, sélectionnées) → **« Classer la pièce dans un dossier… »** :
  choisissez le dossier et qui produit la pièce (nous / adverse). Elle est déplacée dans `Pièces/` du dossier, sans
  numéro (le numéro est donné par le bordereau d'un acte).
- **Réglages** → alex-app.fr → section **Fichiers à classer (dossier du Bureau)** : activer ou désactiver, et choisir
  un autre dossier (chemin complet).

### Numériser les pièces

- Numériser les pièces va permettre en partant de toute sorte de documents (PDF, Word, Images) de les anonymiser et de le rendre rapide à 
comprendre pour une intelligence artificielle.
- **Une pièce** : clic droit sur la pièce → « Reconnaissance optique de caractères … ». Le texte reconnu remplace le
  texte de la note `_Piece.md` (les propriétés sont conservées).
- **Toutes les pièces du dossier** : clic droit sur le dossier (ou sur son dossier `Pièces`) → « Numériser toutes les
  pièces … ». Une fenêtre indique ce qui sera fait avant de lancer :
  - seules les pièces **sans** propriété `numerise_a` sont traitées ;
  - une pièce dont la note contient déjà du texte (observations, ancien OCR) est laissée telle quelle, sauf si la case
    **« Écraser le texte existant »** est cochée : ce texte est alors remplacé par le texte reconnu (les propriétés
    sont conservées) ;
  - le fichier traité est le fichier principal de la pièce (à défaut, le premier fichier reconnaissable) ; les PDF,
    documents Word et images sont envoyés au service ocr.alex-app.fr (compte alex-app.fr connecté, voir
    « Compte alex-app.fr » ; crédits décomptés), les courriels sont convertis sur le poste. Nouvelles pièces : OCR
    automatique si le réglage « OCR automatique des nouvelles pièces » est activé (par défaut).
- **Service occupé** : si le service répond « occupé » ou « trop de demandes », le plugin réessaie automatiquement
  (jusqu'à 4 fois, en suivant le délai indiqué par le service, sinon 3 à 30 s) ; chaque attente est notée au journal.
  L'échec n'est compté qu'après la dernière tentative — relancez « Numériser toutes les pièces » pour les pièces
  restantes.
- **`numerise_a`** : date et heure de la numérisation, posée par le plugin chaque fois que le texte reconnu est écrit
  dans la note (pièce à pièce, toutes les pièces, ou automatiquement à la création d'une pièce). Pour faire
  renuméroter une pièce par « Numériser toutes les pièces », videz cette propriété.

### Tableaux de bord

Tableaux Bases de `Tableaux de bord/`, recalculés en direct depuis les notes :

- `Agenda` : échéances et audiences (dossiers et cabinet), par période.
- `Rôle` : les dossiers en cours, par urgence et échéances en retard.
- `Échéances` : toutes les échéances, dossiers et cabinet.
- `Audiences` : toutes les audiences des dossiers.
- `Correspondance` : courriels et courriers des dossiers, reçus et envoyés.

### Documentation (délais, actions, matières, actes, personnes, juridictions)

La documentation fait office de catalogue, de Thesaurus.

- clic droit mais aussi : Ctrl+P proposent « Nouveau délai », « Nouvelle action », « Nouveau client »…, « Supprimer … » ; 
- Les délais alimentent « Nouvelle action » → « Calculer à partir d'un délai » ; les actions, le champ « Action ».
  Un coffre neuf reçoit 32 actions de départ (A Faire, Appeler, Rendez-vous, Signifier…), modifiables et
  supprimables ; un dossier `Actions` existant n'est jamais complété.
- **Couleur des actions** : propriété `couleur` (type « Couleur » : sélecteur de couleur dans le panneau Propriétés,
  et dans « Nouvelle action »), colonne « Couleur » de `Actions.base`. Elle colore l'action dans le calendrier de
  l'agenda. Couleurs de départ par famille, reprises de REDACTES : actes de procédure et mise en état en **violet**,
  délibéré en **rose**, rendez-vous et expertises en **vert**, absences et permanences en **noir**, tâches en
  **bleu**, facturation et règlements en **orange**, divers en **gris** ; les audiences sont en **rouge**. Une
  action sans couleur prend celle de la criticité de l'échéance.
- Matières et actes types sont liés : un acte cite ses matières (propriété `matieres`), une matière affiche ses actes
  (section « Actes », en direct). « Nouvel acte » demande les matières par leurs codes (ex. `divorce, saisie immobilière`).
  Un acte type affiche aussi ses **modèles d'actes** (section « Modèles », en direct ; lien facultatif `acte_type`
  des modèles de `60 Documentation/Modèles/Actes/`).
- **Fiche de juridiction** (`60 Documentation/Juridictions/`, « Nouvelle juridiction ») : type (cour d'appel, tribunal judiciaire,
  prud'hommes…), formation (JAF, JEX, 2e ch. B) et **juridiction parente** (JAF Lyon → TJ Lyon), **cour d'appel du
  ressort**, adresse (voie, code postal, ville, code INSEE), greffe, téléphone, courriel, site, horaires,
  communication électronique (RPVA, Télérecours…), identifiants officiels (`id_annuaire` de Service-Public.fr,
  `code_judilibre` : `ca_lyon`, `tj69123`). Corps : informations pratiques, magistrats et usages, puis les
  **procédures** et les **audiences à venir** devant elle (en direct). Les codes Judilibre (de la fiche, de sa
  juridiction parente ou de sa cour d'appel) rendent la jurisprudence locale exacte ; sans eux, elle est déduite de
  la ville. Les fiches existantes sont signalées par le contrôle des propriétés (« Propriétés absentes ») : un clic
  ajoute les nouvelles clés, vides.
- **Annuaire officiel** (Service-Public.fr, sans compte ni clé ; seul le texte cherché ou le numéro de département est
  envoyé) :
  - « Nouvelle juridiction » → champ **Annuaire officiel** : cherchez « tribunal judiciaire Lyon », « prud'hommes
    Villefranche »… puis **Choisir** : la fiche est préremplie (nom usuel « TJ Lyon », type, ville, téléphone, site,
    horaires, communication, cour d'appel du ressort, identifiants, nom officiel en alias). Une phrase dit ce qui a
    été trouvé (« 4 juridictions trouvées : 3 nouvelles, 1 déjà dans vos fiches ») et chaque ligne son statut ;
    **Ajouter les N fiches** crée d'un coup toutes les **nouvelles** ; une juridiction déjà dans vos fiches n'est pas
    proposée à la création (**Ouvrir** l'affiche) ;
  - bouton **« Importer un département »** en haut de la vue des juridictions (à côté de « Nouvelle juridiction » ;
    aussi Ctrl+P → « Importer les juridictions d'un département ») : saisissez
    `69`, `01`, `2A`, `974`… ; toutes ses juridictions (TJ, tribunaux de proximité, prud'hommes, commerce, tribunaux
    pour enfants, TA) et les cours d'appel de leur ressort sont proposées, cochées. Une fiche qui existe déjà (même
    nom, nom officiel en alias ou même identifiant) est seulement **complétée** : rien n'est écrasé.
  - L'annuaire ne donne **pas l'adresse** des juridictions : complétez-la dans la fiche. Le code Judilibre est rempli
    pour une cour d'appel ; celui d'un tribunal judiciaire est à saisir à la main si besoin.
- Ctrl+P → **« Initialiser la structure du coffre »** relance la vérification à tout moment. Ce qui est créé
  (dossiers, vues, modèles manquants) est noté dans le journal, sans message à l'écran ; seul un échec est affiché.
- Les emplacements des dossiers système sont **fixes** (ils ne se règlent pas dans les paramètres du plugin ; liste
  dans la section « Arborescence » d'AGENTS.md). Si vous renommez ou déplacez l'un d'eux dans
  Obsidian, une notice le signale : remettez-le en place, sinon le plugin le recréera vide au démarrage suivant.




## Assistant (Copilot)

alex-app.fr vous propose comme assistant IA le plugin **Copilot** ([documentation](https://docs.obsidiancopilot.com)),
avec l'un de ces deux agents (Paramètres → alex-app.fr → **Assistant** → « Agent de l'assistant ») :

- **Claude Code** : travaille dans le coffre avec votre compte Claude (abonnement Pro ou Max) ;
- **OpenCode avec un modèle compatible OpenAI** : **Mistral Large** (Mistral AI), ou tout fournisseur qui suit le
  format d'OpenAI, avec la clé API du cabinet (voir « Assistant avec Mistral »).

Les deux lisent `AGENTS.md` (les règles du cabinet) et reçoivent les protections ci-dessous. Copilot propose aussi
Codex : avec lui, ces protections **ne s'appliquent pas**. La liste de vérification de Paramètres → alex-app.fr →
**Assistant** indique ce qui manque.

### Assistant IA de l'abonnement alex-app.fr

Si votre offre alex-app.fr inclut l'IA, il n'y a **aucune clé à copier** : quand ce poste est connecté au compte
(Paramètres → alex-app.fr → **Compte alex-app.fr**), le plugin configure Copilot lui-même, au démarrage et juste
après la connexion :

- une **clé propre à ce poste** est demandée au compte et rangée dans le **trousseau d'Obsidian** (jamais affichée,
  jamais écrite dans le coffre) ; elle est renouvelée automatiquement avant son expiration et révoquée à la
  déconnexion (ou quand l'appareil est retiré sur le site, page « Mon compte ») ;
- un fournisseur **alex-app.fr** est ajouté dans Copilot avec les modèles de votre offre, dont **auto** (le modèle
  par défaut, qui bascule sur un autre en cas de panne), activés pour l'agent **OpenCode** ; **auto** devient le
  modèle par défaut d'OpenCode. Copilot est rechargé (les conversations ouvertes sont fermées).

La ligne **Assistant IA alex-app.fr** de la section Compte dit où vous en êtes : **Configurer Copilot** recommence
(après avoir ouvert Copilot une première fois, par exemple), **Utiliser OpenCode** choisit cet agent si Copilot est
réglé sur Claude Code (Claude Code n'utilise pas les modèles de l'abonnement). Un poste connecté avant l'ouverture
de l'IA doit l'**autoriser** une fois : au démarrage, un message le propose avec le bouton **Autoriser l'assistant
IA** (aussi dans la ligne d'état) ; un clic dans le navigateur suffit, sans se déconnecter, puis Copilot est
configuré. Sans l'IA dans votre offre, rien
n'est modifié : Copilot garde la clé du cabinet (ci-dessous). La consommation et les recharges se suivent sur le
site, page « Mon compte ».

### Assistant avec Mistral (ou un autre modèle compatible OpenAI)

1. Paramètres → alex-app.fr → **Assistant** → « Agent de l'assistant » : **Amenez votre IA** → **Un modèle
   avec votre clé API** (les paramètres de Copilot s'ouvrent).
2. Clé API : sur https://console.mistral.ai → **API Keys** → créez une clé (elle n'est montrée qu'une fois).
3. Paramètres → **Copilot** → **Models** : ajoutez le fournisseur **Mistral**, collez la clé, choisissez **Mistral
   Large** et activez-le pour **OpenCode**. Autre fournisseur compatible OpenAI (hébergeur du cabinet, OVHcloud AI
   Endpoints, serveur interne…) : fournisseur **OpenAI Format**, avec son adresse (se termine en général par `/v1`),
   sa clé et le nom du modèle. La clé est gardée par Copilot dans le trousseau d'Obsidian, pas dans le coffre.
4. Agent **OpenCode** : réglé par ce choix (ou **Utiliser OpenCode** dans la liste) ; OpenCode est téléchargé par
   **Tout configurer** (ou **Télécharger OpenCode** dans la liste). Les modèles gratuits d'OpenCode
   (OpenCode Zen) sont masqués et refusés : seuls les fournisseurs ajoutés par le cabinet sont proposés.
5. Revenez dans la section **Assistant** du plugin : **Vérifier à nouveau**, puis **Connecter l'assistant** pour les
   outils juridiques. Une fois la connexion acceptée, le plugin **recharge Copilot** (les conversations ouvertes sont
   fermées) : OpenCode ne charge les outils qu'à son démarrage. Ouvrez ensuite une nouvelle conversation.

Protections avec OpenCode (fichier `.opencode/opencode.json` du coffre, écrit par le plugin ; vos propres réglages y
sont conservés) : la **lecture** hors du bac à sable, de la documentation et des Notes des dossiers est **refusée** ;
une **écriture** hors de ces dossiers est refusée ou, au moins, **vous est demandée** (Copilot demande toujours avant
d'écrire en mode *Safe*) : refusez-la. Ce que l'assistant lit part chez le fournisseur du modèle.

### Boutons en bas du volet de gauche

- **Robot** : **ouvre ou ferme le panneau** de l'assistant, Copilot Chat (en couleur d'accent quand il est ouvert ; il
  ne désactive jamais Copilot). Si Copilot n'est pas installé, il ouvre sa page dans la boutique.
- **Paramètres** (engrenage) : ouvre les réglages **directement sur l'onglet alex-app.fr**.
- **Aide (?)** : ouvre **ce guide** dans une fenêtre (au lieu de l'aide d'Obsidian).
- Plugin en pause : l'engrenage et l'aide retrouvent leur comportement normal.

### Enregistreur Plaud

L'assistant peut lire vos enregistrements **Plaud** (plaud.ai : enregistrements, transcriptions, résumés) par le
serveur MCP officiel de Plaud (`https://mcp.plaud.ai/mcp`), avec Claude Code comme avec OpenCode :

1. Paramètres → alex-app.fr → **Assistant** → activez **Enregistreur Plaud (plaud.ai)** (désactivé par défaut) ;
2. dans la liste de vérification, **Connecter Plaud** : la page de connexion de Plaud s'ouvre dans le navigateur,
   connectez-vous à votre compte Plaud et acceptez (avec OpenCode, Copilot est ensuite rechargé) ;
3. ouvrez une nouvelle conversation, par exemple : « fais le compte rendu de mon enregistrement d'hier avec le
   client du dossier 2026-014 ».

**Dictées** (skill `dictee-correspondance`) : dictez un courrier sur l'enregistreur, puis demandez par exemple
« reprends mes dictées » ou « liste mes enregistrements Plaud ». L'assistant liste les enregistrements (date, nom,
durée, déjà repris ou non), vous choisissez ceux à reprendre ; pour chacun, il crée une **correspondance sortante** dans
`00 A classer/Dictées/<date> Courrier à <destinataire>/`, avec le texte **repris mot pour mot** (seules les commandes
de dictée — « virgule », « à la ligne », « ouvrez les guillemets »… — sont appliquées ; un mot douteux est marqué
`[?]`). Relisez la note, puis clic droit → **Classer dans un dossier…** (le dossier dicté est proposé). Le serveur Plaud
ne permet pas de supprimer un enregistrement : l'assistant vous le rappelle, supprimez-le dans l'application Plaud.
Avec la restriction au bac à sable, `00 A classer/Dictées/` est la seule partie de « A classer » ouverte à l'assistant
(créée quand le réglage est activé).

**Attention** : ce sont des conversations du cabinet, **non anonymisées**, hébergées par Plaud (aux États-Unis selon
Plaud). L'assistant y accède même avec la restriction au bac à sable, et ce qu'il lit part chez le fournisseur du
modèle. `AGENTS.md` lui interdit d'en recopier le contenu vers un service extérieur ou dans le bac à sable ; il
propose ses comptes rendus dans les `Notes/` du dossier. N'activez ce réglage que si le cabinet l'accepte.

### Moins de demandes de permission (mode Auto)

Par défaut (mode *Safe*), Copilot demande la permission avant chaque écriture ou commande. Deux réglages réduisent
ces demandes, sans rien ouvrir de ce que le cabinet a refusé :

- **automatique** : avec la restriction au bac à sable, l'assistant écrit sans demander dans `15 Bac à sable/`,
  `60 Documentation/` et les Notes des dossiers, fait ses recherches web et utilise les outils juridiques ; les
  commandes (Bash) et la lecture de pages web (WebFetch) restent soumises à votre accord ;
- **mode Auto** : Paramètres → alex-app.fr → **Assistant** → **Passer en mode Auto** : les conversations démarrent en
  mode Auto (l'assistant agit seul). Copilot est rechargé (les conversations ouvertes sont fermées). Les refus du
  cabinet (bac à sable) restent appliqués dans ce mode. On peut toujours changer de mode dans la conversation.

### Restreindre l'assistant au bac à sable

Réglages → alex-app.fr → section **Assistant** → **« Restreindre l'assistant au bac à sable »**, **activé par défaut**.
Après un changement, ouvrir une **nouvelle conversation** dans Copilot. Quand il est activé :

- l'assistant ne peut plus **lire ni modifier** que `15 Bac à sable/` (copies anonymisées) et `60 Documentation/` ; tout
  le reste (`10 Dossiers`, `00 A classer`, agenda, personnes, juridictions, archives, réglages d'Obsidian dont les
  mots de passe) lui est refusé. C'est l'agent qui applique ce refus : Claude Code (règles de `.claude/settings.json`)
  ou OpenCode (règles de `.opencode/opencode.json`) ; vos propres règles y sont conservées, et celles du plugin
  retirées si vous désactivez le réglage.
- **Notes des dossiers** (réglage **« Autoriser les Notes des dossiers »**, activé par défaut) : l'assistant peut aussi
  **lire et écrire** dans `10 Dossiers/<dossier>/Notes/` (comptes rendus, notes de recherche…). Ces notes ne sont pas
  anonymisées. Le reste du dossier (`_Dossier.md`, actes, pièces, correspondance, agenda) reste refusé. L'assistant peut
  aussi voir les noms des dossiers (en listant `10 Dossiers`). Désactivez le réglage pour revenir au bac à sable seul.
- Une section « Mode bac à sable » est ajoutée à `AGENTS.md` : l'assistant y apprend la restriction et **l'interdiction
  d'utiliser Bash pour lire ailleurs**.
- **Limites** : Bash, la recherche web et WebFetch restent permis. L'interdiction de lire par Bash est une consigne,
  pas une barrière : un assistant qui ne la respecterait pas pourrait lire un dossier avec une commande. De même, une
  commande que **vous** approuvez en mode *Auto* ou *Bypass permissions* de Copilot peut aller plus loin : gardez le
  mode *Safe* par défaut. Pour travailler sur un dossier, anonymisez-le (clic droit → « Anonymiser ») et donnez la
  copie à l'assistant.

### Adapter les instructions de l'assistant (AGENTS.md, skills)

L'assistant suit deux sortes d'instructions, rangées dans le coffre : `AGENTS.md` (les règles, toujours lues) et les
**skills** (des marches à suivre pour une tâche précise, lues quand la tâche se présente). Le plugin fournit les
siennes et les met à jour ; le cabinet ajoute les siennes **sans jamais être écrasé**. Après une modification, ouvrir
une **nouvelle conversation** dans Copilot.

**`AGENTS.md`** (racine du coffre) est en deux parties, séparées par deux marques `<!-- alex-app.fr : … -->` :

- **entre les marques** : les règles de l'éditeur, **réécrites à chaque démarrage** d'Obsidian avec la version du
  plugin. Ne rien y modifier : ce serait perdu au démarrage suivant ;
- **sous la marque de fin** : les instructions **du cabinet**, que le plugin ne touche jamais. Par exemple :

  ```markdown
  ## Instructions du cabinet

  - Dans les courriels aux clients, vouvoyer et signer « Maître Emmanuel Florent ».
  - Dans les conclusions, citer la jurisprudence sous la forme « Cass. 2e civ., 23 janv. 2020, n° 18-19.080 ».
  - Notre juridiction habituelle est le tribunal judiciaire de Lyon ; chambre de la famille : 2e chambre.
  - Ne jamais proposer de transaction sans le signaler en tête de réponse.
  ```

Un `AGENTS.md` écrit avant l'installation du plugin est conservé sous les règles de l'éditeur ; une ancienne version
de l'éditeur remplacée est gardée dans `AGENTS.precedent.md` (dossier du plugin). `CLAUDE.md` (racine du coffre)
renvoie vers `AGENTS.md` ; créé s'il manque, il n'est jamais réécrit : on peut y ajouter des consignes propres à
Claude Code.

**Skills** : dans Obsidian, **`60 Documentation/Agent/Skills/`**, un dossier par skill contenant une note
`SKILL.md`. On les ouvre et on les modifie comme n'importe quelle note. Le plugin en fait une copie là où les agents
les cherchent (`.claude/skills/` et `.opencode/skills/`, dossiers cachés : Copilot 4.2 ne propose une skill à un
agent que si elle est dans le dossier de cet agent), au démarrage et **10 secondes après chaque modification** ; une
skill supprimée de la documentation est retirée des copies. Ne modifiez pas les copies (elles sont réécrites). Avec
OpenCode, la skill modifiée est prise en compte aussitôt ; avec Claude Code, dans la conversation suivante.

- **Adapter une skill du plugin** (ex. `critique-conclusions`) : modifiez-la directement. Tant que vous ne la
  modifiez pas, le plugin la met à jour avec ses nouvelles versions ; une fois modifiée, elle est conservée telle
  quelle (et ne reçoit plus les améliorations). **Supprimée**, elle n'est plus jamais recréée, sur aucun poste du
  cabinet (le choix revient avec la sauvegarde) ; pour la retrouver, recréez son dossier et sa note `SKILL.md` (le
  plugin la reprend alors et la met de nouveau à jour tant que vous ne la modifiez pas).
- **Créer une skill** : un dossier dans `60 Documentation/Agent/Skills/` (nom en minuscules et tirets, ex.
  `courrier-client`) et une note `SKILL.md` qui commence par un nom (le même que le dossier) et une **description** —
  c'est elle qui dit à l'assistant **quand** utiliser la skill — puis la marche à suivre :

  ```markdown
  ---
  name: courrier-client
  description: Rédiger un courrier ou un courriel à un client du cabinet pour l'informer de l'avancement de son dossier. À utiliser quand l'utilisateur demande d'écrire au client, de lui faire un point ou de lui transmettre une décision.
  ---

  # Courrier au client

  1. Lis `_Dossier.md`, la dernière procédure et les notes d'agenda à venir.
  2. Rédige en termes simples : ce qui s'est passé, la prochaine étape et sa date, ce qu'on attend du client.
  3. Crée un courriel sortant dans `Correspondance/` du dossier (jamais d'envoi : règle 10 d'AGENTS.md).
  ```

  **Description : pas de « : » ni de « # »** — le frontmatter est du YAML, ces caractères dans une description non
  quotée invalident la skill, qui est alors rejetée (Copilot affiche « could not be loaded »). Employez des tirets
  ou des virgules à la place.

## Templater (plugin requis)

alex-app.fr utilise le plugin **Templater** ([documentation](https://silentvoid13.github.io/Templater/)), **obligatoire** :
il sert aux **modèles d'actes** (`Documentation/Modèles/Actes/`, ex. l'assignation en divorce).

- **Copilot ou Templater non installé ou désactivé** : au démarrage, une fenêtre propose d'ouvrir sa page dans la
  boutique d'Obsidian (pour l'installer et l'activer) ou de l'activer s'il est déjà installé ; « Plus tard » : notice
  persistante (clic : page de la boutique). Reprise automatique dès qu'il est opérationnel.
- Sans Templater, les modèles d'actes ne sont pas pris en charge ; le reste de alex-app.fr (agenda, rappels,
  contrôles…) n'est pas bloqué en attendant son installation.


## Modèles d'actes (assistant « baguette »)

Pour générer un acte à partir d'un modèle du cabinet :

1. Ouvrez la note d'acte `_Acte.md` : un outil **baguette magique** apparaît en haut à droite de la note, à côté du
   bouton « Éditer ». Commande équivalente : « Appliquer un modèle à l'acte (remplace le corps) ».
2. Cliquez : la fenêtre liste les modèles du dossier **Modèles d'actes**
   (`60 Documentation/Modèles/Actes/`). Choisissez-en un.
3. Confirmez (« Remplacer le corps ») : le **corps de l'acte est remplacé** par le texte du modèle ; les
   **propriétés de la note sont conservées** et le lien facultatif `modele` vers le modèle est posé (voir « Lien
   acte ↔ modèle » ci-dessous). Le contenu précédent du corps est perdu : vérifiez avant de confirmer.

**Variables :** le modèle utilise les **fiches du dossier** — client (propriété `client` de `_Dossier.md`) et
partie adverse (propriété `partie_adverse`, lien vers une fiche ; mêmes variables préfixées `adverse_`, ex.
`{{adverse_nom}}`) :

| Variable | Valeur (fiche client ; idem `adverse_…` pour la partie adverse) |
|---|---|
| `{{civilite}}` | `Monsieur`, `Madame` ou `Maître` (obligatoire sur les fiches client et partie adverse) |
| `{{prenom}}`, `{{nom}}` | prénom, nom |
| `{{ne_le}}` | « né le » / « née le » selon la civilité (accord) |
| `{{date_naissance}}` | date ISO `date_naissance` imprimée **en toutes lettres** selon la langue d'Obsidian (français : « 15 novembre 1959 », « 1er » pour le premier du mois) |
| `{{naissance_ville}}` | ville de naissance |
| `{{naissance_region}}` | département de naissance, sinon pays de naissance (ex. « PAS-DE-CALAIS », « SINGAPOUR ») |
| `{{nationalite}}`, `{{profession}}` | nationalité, profession |
| `{{domicile_adresse_ligne1}}`, `{{domicile_code_postal}}`, `{{domicile_ville}}` | domicile (adresse, code postal, ville) |
| `{{date_mariage}}` | date ISO `date_mariage` en toutes lettres (facultative) |
| `{{lieu_mariage}}`, `{{regime_matrimonial}}` | lieu du mariage, régime matrimonial (facultatifs) |
| `{{numero_securite_sociale}}`, `{{numero_caf}}` | n° de sécurité sociale, n° d'allocataire CAF (facultatifs) |
| `{{enfant_1_prenoms}}` … `{{enfant_5_prenoms}}` | prénoms des enfants 1 à 5 (facultatifs) |
| `{{forme_juridique}}`, `{{rcs_ville}}`, `{{representant}}`, `{{siren}}` | personne morale (fiche de nature « morale ») : forme (SAS, SCI…), ville du greffe du RCS, organe qui la représente (gérant, président…), SIREN ; la dénomination est `{{nom}}`, le siège social l'adresse de domicile |

Les propriétés facultatives (`date_mariage`, `lieu_mariage`, `regime_matrimonial`, `numero_securite_sociale`,
`numero_caf`, `enfant_1_prenoms` … `enfant_5_prenoms`) n'existent que sur les fiches client et partie adverse ; elles
ne sont jamais exigées ni écrites vides : ajoutez-les dans le panneau Propriétés de la fiche quand vous en avez besoin.

**Avocat du cabinet :** `{{avocat}}` (« Prénom NOM », sans « Maître »), `{{avocat_barreau}}`, `{{avocat_structure}}`
(propriété `cabinet` : structure d'exercice), `{{avocat_adresse}}` (adresse sur une ligne) et `{{avocat_vestiaire}}`
(vestiaire Palais ou toque, propriété `vestiaire`) viennent de la fiche liée par `avocat_charge` du dossier, à défaut
de celle de l'avocat par défaut (réglages).

**Procédure, audience, acte :** `{{juridiction}}`, `{{juridiction_ville}}`, `{{juridiction_adresse}}` (fiche de la
juridiction de la procédure de l'acte), `{{chambre}}` (procédure, sinon formation de la juridiction),
`{{numero_rg}}` ; `{{audience_date}}` (en toutes lettres), `{{audience_heure}}`, `{{audience_salle}}` : prochaine
audience à venir de la procédure ; `{{date_acte}}` (date de l'acte en toutes lettres), `{{commissaire_justice}}` et
`{{commissaire_justice_adresse}}` (fiche liée par `commissaire_justice` de l'acte).

**Modèles du CNB :** le plugin fournit des modèles du Conseil national des barreaux dans
`60 Documentation/Modèles/Actes/CNB/<année>/<acte>/` — un dossier par modèle : le modèle lui-même (texte du CNB, les
blancs que le coffre connaît remplacés par ces variables) et une note **`_Notes.md`** (mode d'emploi et
avertissements du CNB, puis « Notes du cabinet » pour les vôtres). La baguette ne propose jamais `_Notes.md` et ne
copie jamais ces notes dans l'acte. Ces modèles sont **datés** (ex. 2020) : vérifiez les textes en vigueur avant
usage. Comme les skills, un modèle intact est mis à jour avec le plugin, un modèle modifié est conservé, un modèle
supprimé n'est plus recréé sur aucun poste.

Les 25 modèles fournis :

- **2020** (réforme de la procédure civile) : assignations devant le tribunal judiciaire (avec ou sans représentation
  obligatoire), le juge des contentieux de la protection (au fond et en référé), le tribunal de commerce, en référé
  devant le président du tribunal judiciaire et du tribunal de commerce ; constitutions d'avocat (tribunal judiciaire,
  tribunal de commerce, devant leur président) ; requête devant le tribunal de proximité ; déclaration d'appel ;
  convention de procédure participative ; actes contresignés par avocats (constatation de faits, désignation d'un
  technicien) ;
- **2023** : conclusions aux fins de comparution hors du box vitré ; clauses d'extranéité de la convention de divorce
  par consentement mutuel ;
- **2024** : conclusions aux fins de nullité des réquisitions d'accès aux données de connexion ;
- **2026** : conventions d'instruction simplifiée (tribunal judiciaire, cour d'appel), convention de désignation d'un
  technicien, conventions d'honoraires (honoraire fixe, tarif horaire, protection juridique).

Les natures « acte d'avocat », « convention » et « convention d'honoraires » s'ajoutent aux natures d'acte. Ne sont
pas repris les documents du CNB qui ne sont pas des actes d'un dossier (RGPD du cabinet, guide du contrat de
collaboration, plaidoyer, note sur les établissements pénitentiaires) ni les versions remplacées par une version plus
récente.

**Avocat adverse :** `{{avocat_adverse}}` (« Prénom NOM », sans « Maître ») et `{{avocat_adverse_barreau}}`
(propriété `barreau` de sa fiche, ex. « Lyon ») viennent de la fiche liée par `avocat_adverse` de la procédure de
l'acte, à défaut de celle du dossier. Le contrôle signale un dossier ou une procédure dont l'avocat adverse lié n'a
pas de barreau, et la fenêtre de confirmation du modèle l'indique.

Une variable sans valeur (fiche absente ou incomplète) reste en place dans la note, avec une notice. Les autres
variables ne sont pas encore résolues.

**Saisie de la date dans la fiche :** `date_naissance` est de type **Date** (registre des propriétés du coffre,
`.obsidian/types.json`) : la saisie ouvre un **calendrier en français** (langue d'Obsidian) ; la valeur stockée reste
`AAAA-MM-JJ`, seul format accepté par le contrôle. Le format en toutes lettres n'existe qu'à l'impression dans le
modèle, selon la langue d'Obsidian (le plugin s'appuie dessus pour le format des dates et les tris).

**Créer un modèle :** clic droit sur le dossier **Modèles d'actes** (`60 Documentation/Modèles/Actes/`) →
**« Nouveau modèle d'acte … »** (ou commande « Nouveau modèle d'acte ») : choisissez le **nom** de la note (ex.
« ASSIGNATION EN DIVORCE DEVANT LE JUGE AUX AFFAIRES FAMILIALES DU TRIBUNAL JUDICIAIRE DE LYON ») et la **nature**
de l'acte (liste des natures du schéma ; propriété `nature` du modèle, descriptive — elle n'est pas copiée
dans l'acte), et l'**acte type** du catalogue auquel il se rattache (facultatif, propriété `acte_type` ; voir
ci-dessous). La note est créée (`type: documentation`, `tags: []`) dans le dossier des modèles, avec sa section
« Actes liés » (voir ci-dessous), et ouverte :
écrivez le texte du document dans son corps, avec les variables des fiches client et partie adverse (tableau ci-dessus).
Le frontmatter du modèle n'est pas copié dans l'acte. Les variables `{{…}}` sont remplies par alex-app.fr ;
Templater (obligatoire, voir « Templater ») sert aux modèles d'actes.

**Lien acte ↔ modèle (facultatif) :** de la même façon que les matières et leurs actes types, un acte cite son
modèle (propriété `modele`) et un modèle affiche ses actes : section **« Actes liés »** en bas de la note du modèle,
recalculée en direct (tout acte qui le cite). La section est posée à la création du modèle ; Ctrl+P → « Mettre à jour
les vues liées » l'ajoute aux modèles existants. Le lien `modele` peut être vidé ou saisi à la main dans les
propriétés de l'acte ; le contrôle vérifie qu'il pointe vers une note de `60 Documentation/Modèles/Actes/`. La
section « Actes liés » n'est jamais copiée dans l'acte.

**Lien modèle ↔ acte type (facultatif) :** de même, un modèle peut citer son **acte type** du catalogue
`60 Documentation/Actes/` (propriété `acte_type`, choisie à la création du modèle ou saisie à la main) ; l'acte
type affiche ses modèles : section **« Modèles »** de sa note, recalculée en direct — comme une matière affiche
ses actes. « Mettre à jour les vues liées » pose la section dans les actes types existants.

### Modèles de présentation (modèles Word)

Le **modèle d'acte** (ci-dessus) donne le **texte** ; le **modèle de présentation** donne la **mise en page** du
document Word ou PDF : papier à en-tête du cabinet (complet en première page, allégé ensuite), pied de page,
« Page X sur Y », marges, polices et styles. Ce sont des fichiers Word **`.docx` ou `.dotx`** rangés dans
**`60 Documentation/Modèles/Présentations/`**. Un coffre neuf y reçoit **`Standard.docx`** : en-tête et pied de page
génériques (`[Nom du cabinet]`, `[Adresse du cabinet]`…). La configuration initiale les remplit avec l'identité
du cabinet (fiche de l'avocat par défaut : nom, barreau, adresse, téléphone, courriel, site, SIREN) ; un modèle déjà
personnalisé n'est pas modifié. Le n° de toque et le logo s'ajoutent dans Word. La signature des courriels
(`Modèles/Courriels/Signature.md`) est remplie de la même façon (nom, cabinet, barreau, adresse, téléphone, courriel, site).

- **Ajouter une présentation** : préparez un document dans Word (en-tête, pied de page, styles **Titre**,
  **Titre 1**, **Titre 2**…, listes, tableaux) avec un court texte d'exemple, puis enregistrez-le dans ce dossier.
  Plusieurs présentations peuvent coexister (ex. « Conclusions », « Courrier », « Requête ») : elles sont proposées à
  chaque export.
- **À l'export**, seul le **texte d'exemple** du modèle est remplacé par l'acte ; tout le reste vient du modèle. Le
  premier titre centré de l'acte prend le style **Titre** du modèle ; les autres titres, listes et tableaux prennent
  les styles correspondants.
- **Modifier la présentation** : modifiez le modèle dans Word (ou ajoutez-en un autre) ; rien à changer dans le
  plugin.

### Exporter l'acte en Word

Dans la note d'acte `_Acte.md`, deux icônes apparaissent en haut à droite, à gauche de la baguette :
**Word** (feuille) et **PDF** (feuille avec flèche). Commandes équivalentes : « Exporter l'acte en Word (.docx) »,
« Exporter l'acte en PDF ».

1. Cliquez sur **Word** : la fenêtre liste les **modèles de présentation** (`60 Documentation/Modèles/Présentations/`).
   Le dernier utilisé est en tête : **Entrée** pour le reprendre. « Sans modèle » donne une mise en page simple (A4,
   Times 12, sans en-tête du cabinet).
2. Si des variables `{{…}}` ne sont pas remplies, ou si un export précédent va être remplacé, une confirmation
   s'affiche (« Annuler » par défaut).
3. Le fichier est créé **dans le dossier de l'acte** : `<acte> (projet).docx`. Il ne remplace jamais le fichier propre
   de l'acte (`<acte>.pdf`, version déposée ou signifiée). La note d'acte n'est pas modifiée.

**Blancs :** une ligne qui ne contient que des espaces (par exemple les blancs laissés à l'huissier) devient une ligne
vide dans le document. Une ligne vraiment vide sépare seulement deux paragraphes.

### Exporter l'acte en PDF

Même démarche avec l'icône **PDF** : choix du modèle de présentation, confirmation éventuelle, puis
`<acte> (projet).pdf` dans le dossier de l'acte (jamais à la place du fichier propre de l'acte). Le plugin prend le
premier outil disponible sur le poste, et la notice indique lequel a servi :

1. **Microsoft Word** (Windows ou Mac) : PDF identique au fichier Word. Sur Mac, la première fois, macOS demande
   d'autoriser Obsidian à contrôler Microsoft Word : acceptez (sinon : Réglages Système → Confidentialité et sécurité →
   Automatisation). Word doit avoir été ouvert au moins une fois ;
2. **LibreOffice** (tous systèmes ; réglage « LibreOffice (export PDF) » si la détection échoue) : très fidèle ;
3. sinon, **rendu simplifié** intégré à Obsidian : papier à en-tête en première page, en-tête allégé ensuite, pied de
   page et « Page X sur Y », police et couleurs du modèle, mais une mise en page **proche, pas identique** au Word.
   Une confirmation est demandée avant ce type d'export.

Si un outil échoue (Word qui ne répond pas…), le suivant prend le relais et la notice le signale. Les images ne sont
pas encore exportées (signalé dans la notice).

## Personnes d'un dossier : choix dans l'annuaire

Dans `_Dossier.md`, les propriétés **client**, **partie_adverse**, **avocat_adverse**, **clients_associes**,
**autres_adverses**, **tiers** et **avocat_charge** ont un petit bouton (silhouette) au bout de leur ligne, dans le panneau Propriétés. Il ouvre la liste des fiches de la
rubrique correspondante de `40 Personnes` :

| Propriété | Rubrique | Choix |
|---|---|---|
| client | Clients | une seule fiche |
| partie_adverse | Parties adverses | une seule fiche (un nom sans fiche, déjà saisi, reste en texte) |
| avocat_adverse | Avocats | une seule fiche |
| clients_associes | Clients (sans le client principal) | plusieurs |
| autres_adverses | Parties adverses (sans la partie adverse principale) | plusieurs |
| tiers | Experts et intervenants | plusieurs |
| avocat_charge | Avocats | une seule fiche |

**matiere** a un bouton (liste) qui propose les matières du catalogue (`60 Documentation/Matières`, la même liste que
dans « Nouveau dossier ») ; une matière hors catalogue est signalée. Ajouter une matière au catalogue la rend aussitôt
disponible.

**mode_honoraires** a le même bouton (liste) : il propose les valeurs du réglage **Modes d'honoraires** (Paramètres →
alex-app.fr → Dossiers ; une par ligne, par défaut Horaire, Forfait, Aide Juridictionnelle) et « (aucun) » pour vider.
Une valeur saisie à la main hors de la liste est signalée par le contrôle des propriétés. Les montants (montant_forfait,
taux_horaire) sont de type **nombre** dans le panneau Propriétés : le plugin le déclare à Obsidian au démarrage. À côté : **montant_forfait**
(nombre, € HT, obligatoire quand le mode est « Forfait »), **taux_horaire** (nombre, € HT, obligatoire quand le mode est « Horaire ») et **aj_numero**
(n° de décision d'aide juridictionnelle, obligatoire quand le mode est « Aide Juridictionnelle »).

**Avocat par défaut** (Paramètres → alex-app.fr → Compte alex-app.fr) : fiche de `40 Personnes/Avocats` mise automatiquement
dans `avocat_charge` à la création d'un dossier (« Nouveau dossier ») ; on peut la changer ensuite dans le dossier.

**Autocomplétion, partout pareil.** Le même bouton se trouve sur chaque propriété qui renvoie à des fiches ou à une
liste, dans toutes les notes : personnes du dossier, juridiction et avocat adverse d'une procédure ou d'une audience,
commissaire de justice d'un acte, action d'une échéance, clients d'une facture, payeur d'un règlement, juridiction
parente et cour d'appel d'une juridiction, rôle d'une fiche personne, matière, mode d'honoraires… Tapez quelques
lettres : la liste se réduit au fil de la frappe (sans tenir compte des accents, les noms qui commencent par la saisie
d'abord). **Entrée** enregistre ; pour une liste (clients associés, tiers…), Entrée ajoute ou retire (✓ devant les
choix) et **Échap** termine. Un nom inconnu propose « + Nouvelle fiche » (client, partie adverse, avocat, commissaire de
justice, juridiction) ou « Utiliser … » quand un texte libre est permis ; « (aucun) » vide la propriété.
Ctrl+P → **« Choisir une valeur… »** fait de même pour la note ouverte, même si la ligne de la propriété n'existe pas
encore ; les commandes « Dossier : choisir … » restent, depuis n'importe quelle note du dossier.

## Propriétés repliées

Le bloc **Propriétés** affiché en haut de chaque note (client, dates, statut…) est **replié par défaut** dans
toutes les notes : seul son titre reste visible, la note commence directement par son contenu.

| Action | Effet |
|---|---|
| Commande « Replier / déplier les propriétés » (Ctrl+P ; raccourci au choix, par exemple Alt+P : Paramètres → Raccourcis clavier) | Bascule l'état général : toutes les notes ouvertes se replient ou se déplient, et les notes ouvertes ensuite suivent le même état. L'état est conservé après redémarrage. |
| Clic sur le titre « Propriétés » d'une note | Déplie (ou replie) cette note seulement, sans changer l'état général. En changeant de note, l'état général s'applique à nouveau. |
| Paramètres → alex-app.fr → Interface → « Propriétés repliées » | Même réglage que la commande. |

À savoir :

- **Changer le raccourci** : Paramètres → Raccourcis clavier, chercher « Replier / déplier les propriétés ».
- **Mode source** : le YAML brut s'affiche comme du texte et n'est pas replié.
- **Anomalies** : le bandeau orange du plugin (propriété manquante, lien cassé…) reste visible au-dessus de la
  note même quand les propriétés sont repliées.
- **Plugin en pause** : rien n'est replié automatiquement ; la commande enregistre l'état, qui s'applique à la reprise.
- Obsidian n'offre pas d'interface officielle pour ce repli : après une mise à jour d'Obsidian, les propriétés
  peuvent rester dépliées (rien ne plante). Le signaler pour adaptation.

## Agenda

- L'icône **Agenda** du ruban, la barre d'état et Ctrl+P → « Ouvrir l'agenda » ouvrent le tableau de bord
  `20 Tableaux de bord/Agenda.base` dans un onglet.
- Boutons **« Nouvelle action »** et **« Nouvelle audience »** de la barre d'outils de l'agenda : ouvrent les
  mêmes fenêtres que Ctrl+P → « Nouvelle action » / « Nouvelle audience » (dossier à choisir dans la fenêtre).
- Le bouton **« Filtre : Tous ▾ »** de la barre d'outils de l'agenda montre **Tous**, **Échéances**,
  **Audiences** ou **Agenda cabinet** (échéances de `30 Agenda Cabinet`). Le choix vaut pour **toutes les
  vues** et reste en place jusqu'au prochain changement ; le bouton passe en couleur quand un filtre est actif.
  Mêmes choix par Ctrl+P → « Agenda : afficher … ».
- Onglet **Calendrier** du tableau de bord, affiché par défaut : les échéances et audiences sur un **mois** ou une **semaine** (boutons
  « Mois » / « Semaine », ‹ « Aujourd'hui » › pour changer de période). Couleurs : celle de l'**action** de l'échéance
  (catalogue des actions), **audience** en rouge ; action sans couleur : échéance **fatale** en rouge, **importante**
  en orange, **interne** en vert. Échéance fatale en gras ; en retard en rouge ; fait, tenue ou renvoyée : grisée et
  barrée. Week-ends et jours fériés sur fond gris. Clic : ouvre la note (Ctrl : nouvel onglet) ;
  clic droit : même menu que dans l'explorateur (« Fait », « Renvoyer l'audience… ») ; « +N » dans une case du mois :
  ouvre la semaine de ce jour. Le filtre ci-dessus s'applique aussi au calendrier. Nécessite Obsidian 1.10 ou plus.
- Les tableaux de bord de `20 Tableaux de bord` (Agenda, Rôle, Échéances, Audiences, Correspondance) sont en
  **lecture seule** : on choisit la vue et on clique sur un lien pour ouvrir la note, mais on ne modifie ni les
  cellules ni les colonnes ; les boutons d'Obsidian « Tri », « Groupe », « Filtre », « Propriétés », « Affichage » et
  « + Nouveau » sont masqués. Tout redevient modifiable quand le plugin est en pause.
- Rappels par défaut : **échéance** le jour même (`[0]`), **audience** la veille (`[1]`).
  Modifiables pour une note dans sa propriété `rappels`, ou pour les nouvelles notes dans Paramètres →
  alex-app.fr → Rappels.
- **Rattacher des éléments à une échéance** : clic droit sur la note d'échéance (ou Ctrl+P) →
  « Ajouter une correspondance… » / « Ajouter une pièce… ». Un sélecteur liste les correspondances / pièces du
  dossier ; l'élément choisi est lié (propriété `echeance` sur sa note) et apparaît dans la section
  « Correspondance » / « Pièces » de l'échéance (vue recalculée en direct, comme pour un acte), ajoutée à la note au
  premier rattachement : une nouvelle échéance n'a que ses propriétés, sans section Notes, Correspondance ni Pièces.

### Échéances en retard

Une **échéance** est en retard quand sa `date` est passée et que son `statut` est encore `à faire` (ou vide).
Une audience n'est jamais « en retard » : passée et toujours `à venir`, elle apparaît dans la vue
« Audiences sans compte rendu » de `Agenda.base`, en attendant son compte rendu.

Une échéance en retard est signalée à plusieurs endroits :

- **Tableau de bord `Agenda.base` :** vue « En retard ». Elle apparaît aussi en tête des vues « Aujourd'hui »,
  « 7 prochains jours » et « 30 prochains jours », ligne en rouge, avec `⛔ J+n` (jours de retard) dans la
  colonne Jours.
- **Barre d'état :** « N en retard ».
- **Notice « ⛔ EN RETARD (J+n) »** une fois par jour, et à chaque commande « Vérifier les rappels ».
- **`_Dossier.md` :** `echeance_en_retard` contient la date de l'échéance en retard la plus ancienne. La vue
  « En retard » de la section Agenda la liste.

Elle reste en retard tant que son `statut` n'a pas changé. Pour la sortir des retards, ouvre la note et mets :
`fait` (avec `fait_le`) ou `caduc`. (Pour reporter une échéance, crée une nouvelle note d'échéance à la nouvelle date.)
Plus simple : clic droit sur l'échéance dans l'explorateur → **« Fait »** (statut `fait`, `fait_le` = aujourd'hui) ;
l'horloge devant son nom devient une coche.

### Vue « En alerte »

La vue « En alerte » de `Agenda.base` montre les dates **lointaines dont l'alerte a déjà commencé** : échéances
`à faire` et audiences `à venir` à **plus de 7 jours**, dont le premier rappel est passé. Les dates à 7 jours ou
moins sont déjà dans « 7 prochains jours ».

- Le plugin calcule le début d'alerte : `debut_alerte` = `date` moins le plus grand nombre de `rappels`.
  Exemple : échéance au 2027-03-01 avec `rappels: [30, 7, 1]` → `debut_alerte: 2027-01-30`. Elle apparaît dans
  « En alerte » du 2027-01-30 au 2027-02-21, puis passe dans « 7 prochains jours ».
- Avec les rappels par défaut (`[0]`, `[1]`), l'alerte commence au plus tôt la veille : la vue reste **vide**. Pour
  être prévenu tôt d'une date importante (délai d'appel, prescription), mets un grand rappel dans sa note,
  par ex. `rappels: [30, 7, 1, 0]`.
- `debut_alerte` est recalculé par le plugin : ne le modifie pas, change `rappels`.

### Dates à vérifier

Quand tu crées une échéance en mode **calcul** (point de départ + délai), le plugin calcule la date (art. 641 et
642 CPC, jours fériés français). Il **n'ajoute pas** les délais de distance. La note est créée avec
`date_a_verifier: true` et un encadré « Date calculée automatiquement, à vérifier » qui détaille le calcul.
Une date saisie à la main n'est pas marquée.

Tant qu'elle n'est pas confirmée, la date est signalée :

- vue **« Dates à vérifier »** de `Agenda.base` (échéances `à faire` et audiences `à venir` seulement) ;
- **« · date à vérifier »** à la fin de chaque rappel ;
- **« ⚠ Date calculée, à vérifier »** dans le rendez-vous Outlook et dans `agenda.ics`.

Pour confirmer, contrôle la date (texte, calendrier de procédure, délai de distance éventuel), corrige `date` si
besoin, puis : clic droit sur la note → **« Confirmer la date calculée »**, ou Ctrl+P → même commande.
`date_a_verifier` passe à `false` et la note sort de la vue.

C'est **toujours toi** qui confirmes : l'assistant de code ne retire jamais ce marqueur (règle 9 de `AGENTS.md`).

## Courriels

Le plugin **importe** tes courriels dans le coffre et **prépare** tes envois. Il n'envoie jamais rien lui-même :
c'est toujours toi qui cliques sur Envoyer.

**Depuis un acte** : clic droit sur l'acte → **« Nouvelle correspondance … »** (aussi Ctrl+P → « Nouvelle
correspondance pour l'acte… »). La correspondance est rattachée à l'acte (elle apparaît dans sa section
« Correspondance ») et à sa procédure ; l'objet est pré-rempli (dossier, RG de la procédure, nom de l'acte). Choisis
**courriel** ou **courrier postal**, et coche **« Joindre le fichier de l'acte »** pour copier son PDF dans le dossier
de la correspondance (l'acte n'est pas modifié). Des pièces du dossier et des fichiers de l'ordinateur peuvent être
ajoutés comme d'habitude.

### Choisir sa messagerie

Paramètres → alex-app.fr → **Courriels → Messagerie** :

| Choix | Pour qui | Ce qui change |
|---|---|---|
| **Outlook local** | Windows avec Outlook classique (pas le « nouvel Outlook ») | Envoi préparé dans Outlook, import, synchronisation de l'agenda dans Outlook |
| **IMAP / SMTP** | Toute autre messagerie (OVH, Gandi, Infomaniak, Gmail…), Mac, Linux | Import depuis le serveur, envoi par SMTP depuis Obsidian ; pas d'agenda Outlook (l'export `agenda.ics` reste disponible) |

En **IMAP**, renseigne les informations que te donne ton hébergeur (souvent page « configurer un logiciel de
messagerie ») :

- **Serveur IMAP** (réception) et **serveur SMTP** (envoi), ex. `imap.exemple.fr` / `smtp.exemple.fr`.
- **Sécurité** : garde **SSL/TLS** sauf indication contraire ; le port se règle tout seul (993 / 465). STARTTLS :
  143 / 587. Évite « Aucune » : le mot de passe circulerait en clair.
- **Identifiant** : le plus souvent ton adresse complète.
- **Mot de passe** : ⚠ enregistré **en clair** dans le fichier `data.json` du plugin. Ne mets pas le coffre dans un
  cloud partagé sans y penser. Avec Gmail ou Microsoft 365, il faut un « mot de passe d'application ».
- **Adresse d'expédition** : l'expéditeur des courriels envoyés, ex. `Me Dupont <dupont@cabinet.fr>`. Vide :
  l'identifiant est utilisé s'il est une adresse.

### Les dossiers de la messagerie

| Réglage | Par défaut | Rôle |
|---|---|---|
| Dossier à importer | `INBOX/a_classer` en IMAP (sous-dossier « a_classer » de la boîte de réception), `A classer` avec Outlook | Glisse-y (depuis ta messagerie) les courriels à verser au coffre |
| Sous-dossier « importés » | `Importés` (dans le précédent) | Les courriels déjà importés y sont rangés : rien n'est supprimé |
| Dossier des courriels à envoyer | `A envoyer` | Les messages préparés depuis Obsidian y attendent ton envoi |
| Dossier des courriels envoyés (IMAP seulement) | `INBOX/envoyés` | Copie de chaque courriel envoyé depuis Obsidian |

Ils sont **créés tout seuls** s'ils n'existent pas : quand tu changes un nom, au démarrage (une fois après chaque
changement de réglage) et au moment de l'import. Le bouton **« Créer les dossiers manquants »** le fait tout de
suite ; en IMAP, il sert aussi de **test de connexion** (identifiant, mot de passe, serveur).

**Importer toute la boîte de réception** (au lieu d'un dossier dédié) : en IMAP, mets `INBOX` dans « Dossier à
importer » (c'est le nom de la boîte de réception sur tous les serveurs) ; avec Outlook, son nom affiché,
ex. `Boîte de réception`. Attention : tout ce qui s'y trouve sera importé, puis rangé dans `Importés`.
Un sous-dossier IMAP s'écrit avec `/`, ex. `INBOX/a_classer` (valeur par défaut). En changeant de messagerie, le
dossier par défaut de l'autre messagerie est remplacé ; un nom choisi par toi est gardé.

### Importer des courriels

1. Dans ta messagerie, déplace les courriels à verser au coffre dans le dossier à importer (**a_classer** sous
   la boîte de réception en IMAP, **A classer** avec Outlook).
2. Dans Obsidian : **clic sur `00 A classer`** dans l'explorateur (l'import part tout seul, au plus une fois
   toutes les 30 secondes), ou clic droit → « Importer le dossier … », ou Ctrl+P → « Importer les courriels de la
   messagerie dans la boîte de réception ». Outlook doit être ouvert en mode Outlook.
3. Chaque courriel devient un dossier de `00 A classer`, nommé `date ← adresse - objet` (flèche du sens : `←` reçu,
   `→` envoyé ; adresse coupée à 12 caractères suivis de « … », par ex. `2026-12-16 ← martin@avoca… - Conclusions`) : la note
   `_Correspondance.md` (message, expéditeur, destinataires, objet), le message d'origine (`original.eml`, ou
   `original.msg` avec Outlook) et toutes les pièces jointes, à plat : images du corps et pièces d'un courriel
   transféré joint comprises.
   Une pièce jointe qui ne peut pas être enregistrée (pièce jointe « cloud » OneDrive d'Outlook…) n'empêche pas
   l'import : un encadré **« Pièces jointes non enregistrées »** la signale en tête de la note ; elle reste
   dans le message d'origine.
4. Clic droit sur la note → **« Classer dans un dossier… »** :
   - **Dossier** : suggéré d'après l'**adresse de l'expéditeur** (du destinataire pour un courriel que tu as
     envoyé), reconnue dans les fiches liées au dossier : client, avocat adverse, parties adverses, tiers. Les
     dossiers reconnus sont en tête de liste (★), ouverts et récents d'abord. L'adresse doit figurer dans la
     propriété `email` de la fiche de la personne.
   - Le dossier du courriel est déplacé **tel quel** dans **`Correspondance/`** du dossier.
   - **Pièces** : coche les pièces jointes qui deviennent des pièces du dossier (aperçu 👁 des PDF et images,
     « Notre pièce » / « Pièce adverse »). La note de la pièce reprend les métadonnées du fichier quand il en a :
     date (prise de vue d'une photo, création d'un PDF — à vérifier), coordonnées GPS, appareil ou logiciel,
     date de modification, auteur, et une **empreinte** SHA-256 qui prouve que le fichier n'a pas changé.
     Pour voir ces métadonnées avant de classer : clic droit sur le fichier dans `00 A classer` →
     **« Métadonnées du fichier… »** (lecture seule, rien n'est enregistré).
     Elles vont dans `Pièces/`, sans numéro : tu les numérotes ensuite
     dans le bordereau d'un acte. C'est une **copie** : l'original reste dans le dossier du courriel. Les fichiers techniques (`winmail.dat`, invitation `.ics`, carte `.vcf`,
     signature `.p7s`) ne sont jamais proposés.

Un courriel déjà importé n'est jamais importé deux fois, même si tu changes de messagerie entre-temps.

### Envoyer un courriel (Outlook)

1. Clic droit sur `Correspondance/` du dossier → **« Nouveau courriel sortant … »** : destinataires (fiches de
   `40 Personnes`), objet et, si besoin, **pièces jointes choisies parmi les pièces du dossier** (« + pièce du
   dossier… » ; leur fichier principal est copié dans le dossier du courriel, la pièce reste intacte) **ou sur
   l'ordinateur** (bouton « Depuis l'ordinateur… » : le fichier est copié dans le dossier du courriel). Le plugin
   crée le dossier `date → destinataire - objet` (même format qu'à l'import) avec sa note `_Correspondance.md`.
   Les correspondances créées avant ce format gardent leur nom.
2. L'objet s'écrit sous **`## Objet`** (une ligne) et le texte sous **`## Message`** (seule partie envoyée ; une autre
   section ajoutée à la note reste interne). La propriété `objet` recopie l'objet toute seule (tableaux de bord). Pour joindre d'autres fichiers, **dépose-les dans le dossier** de la correspondance (glisser-déposer).
   Tant qu'il n'est pas envoyé, clic droit sur le courriel → **« Ajouter une pièce jointe… »** pour joindre d'autres
   pièces du dossier ou des fichiers de l'ordinateur. Un courriel pas encore envoyé a aussi un bouton **Envoyer**
   (icône d'avion en papier) en haut à droite de sa note : il ouvre l'aperçu SMTP ou prépare le message dans
   Outlook, selon la messagerie choisie (rien ne part sans ton clic sur Envoyer). Un courriel pas encore envoyé apparaît **en orange** dans l'explorateur.

Sous chaque note de correspondance, le plugin affiche un **aperçu des pièces jointes** du dossier (vignettes ;
PDF : première page). Clic sur une vignette : le fichier s'ouvre dans un onglet. Clic sur « Pièces jointes » :
replier / déplier (replié d'office au-delà de 4 fichiers). Rien n'est écrit dans la note.

**Une pièce jointe devient une pièce après coup** : clic droit sur un fichier de `Correspondance/` (hors notes,
message d'origine `original.eml` / `.msg` et fichiers techniques), y compris dans le sous-dossier d'une correspondance → **« Ajouter comme pièce au dossier… »** :
description (reprise du nom du fichier) et « Notre pièce » / « Pièce adverse ». Le fichier est **copié** dans
`Pièces/` sans numéro, comme au classement d'un courriel ; l'original reste dans la correspondance.

De même, clic droit sur un fichier d'un acte (`Actes/` du dossier ou `Procédures/<procédure>/Actes/`, hors notes et
fichiers techniques) → **« Ajouter comme pièce au dossier… »** : par exemple l'acte signifié, produit ensuite comme
pièce. La partie proposée est celle de l'acte ; le fichier est copié, l'original reste dans l'acte.
3. Clic droit sur la note → **« Préparer l'envoi dans Outlook »** : le message s'ouvre, avec ta signature et les
   fichiers du dossier en pièces jointes, et est enregistré dans **A envoyer**. Relis-le et clique sur **Envoyer**.
4. Le plugin détecte l'envoi : la note passe à `envoye: true`, avec la date ; la copie du message envoyé est
   enregistrée dans le dossier (`original.msg`).

**Répondre à un courriel.** Sur un courriel d'un dossier (reçu, ou déjà envoyé pour une relance), boutons
**Répondre** / **Répondre à tous** en haut à droite de la note (aussi au clic droit sur le courriel, et Ctrl+P →
« Répondre au courriel… »). La fenêtre du nouveau courriel s'ouvre pré-remplie : destinataire = l'expéditeur
(« à tous » : les autres destinataires en Cc, sans le cabinet), objet « RE: … », acte et procédure repris ; le
message d'origine est cité sous la formule finale. La réponse est un nouveau courriel sortant du dossier, avec le
lien `en_reponse_a` vers le courriel d'origine. Elle se range dans le même fil de discussion, chez toi comme chez le
destinataire : en SMTP par les en-têtes de réponse ; avec Outlook, « Préparer l'envoi dans Outlook » crée une
**vraie réponse Outlook** au courriel d'origine (retrouvé dans la messagerie, sinon ouvert depuis son
`original.msg`) : Outlook ajoute alors lui-même la citation du message d'origine, sous ta signature (celle de la
note n'est pas reprise, pour ne pas citer deux fois). Si l'original est introuvable, un avertissement s'affiche.

Un **courrier postal** (« Nouveau courrier sortant … ») est organisé de la même façon : un dossier, sa note, les
annexes (ou le scan) déposées dedans.

Fermé sans envoyer ? Le brouillon reste dans **A envoyer** ; envoie-le quand tu veux, le plugin le repère
(Ctrl+P → « Vérifier les envois Outlook », fait aussi à chaque démarrage).

### Envoyer un courriel (IMAP / SMTP)

1. Comme avec Outlook : « Nouveau courriel sortant … », texte sous `## Message`, fichiers à joindre déposés dans
   le dossier de la correspondance.
2. Clic droit sur le dossier (ou la note) → **« Envoyer le courriel… »** (ou Ctrl+P → « Envoyer le courriel
   (SMTP)… »). Un **aperçu** montre le message final : expéditeur, destinataires, objet, Message-ID, pièces jointes
   et texte. Rien ne part tant que tu n'as pas cliqué sur **Envoyer**.
3. Après l'envoi, la note passe à `envoye: true` avec la date et l'heure, et porte le `message_id` ; le message
   tel qu'envoyé est enregistré dans le dossier (`original.eml`).

Une copie est aussi déposée (marquée lue) dans le dossier IMAP **`INBOX/envoyés`** (réglage « Dossier des
courriels envoyés », créé s'il manque ; vide = pas de copie), pour retrouver le message dans ta messagerie. Si cette
copie échoue, le courriel est quand même parti : un message te le signale.

**Signature** : ajoutée automatiquement à la fin du message (visible dans l'aperçu). Elle se modifie dans la note
`60 Documentation/Modèles/Courriels/Signature.md`, fournie à l'initialisation du coffre (texte Markdown ; le
commentaire `%% … %%` n'est pas envoyé). Note vidée = pas de signature. Avec Outlook, c'est la signature d'Outlook
qui s'applique, pas celle-ci.

**Titre « Objet » ou « Message » abîmé ?** Le plugin tolère les variantes (`# objet`, `### Message :`…). S'il
ne trouve pas l'une des deux sections, il **refuse d'envoyer** (il n'envoie jamais la note entière) et propose
**« Réparer la note »**, qui remet les titres sans toucher à ton texte. Le courriel est aussi signalé par un bandeau
en haut de la note.

### En cas de problème

- Les messages d'erreur indiquent la cause (mot de passe refusé, serveur introuvable, port ou sécurité à revoir).
- Le détail est écrit dans `journal.log`, dans le dossier du plugin : à transmettre à ton informaticien.

## Archiver un dossier

Clic droit sur un dossier d'affaire de `10 Dossiers` → « Archiver … ». Une fenêtre indique ce qui sera archivé et
demande confirmation (« Annuler » par défaut) :

- le dossier entier (notes, pièces, pièces jointes) est rangé dans **une archive zip**,
  `70 Archives/Dossiers/<année>/<dossier>.zip`, avec `statut: clos` dans `_Dossier.md` ;
- les **fiches des personnes** liées depuis le dossier sont copiées dans l'archive, dans son dossier `40 Personnes/` ;
- l'archive est relue et vérifiée, puis le dossier est **retiré** de `10 Dossiers` (corbeille, selon le réglage
  « Fichiers supprimés » d'Obsidian) ;
- une fiche de personne qui n'est **plus liée** par aucune autre note du coffre est elle aussi retirée ; une fiche
  encore liée ailleurs (autre dossier, agenda…) reste dans `40 Personnes`. La fiche de l'avocat par défaut reste toujours.

Les factures et règlements archivés ne
figurent plus dans l'export comptable (le registre des factures garde leurs numéros). Si l'archive existe déjà, rien
n'est fait.

**Restaurer** : clic droit sur l'archive `.zip` dans `70 Archives/Dossiers/<année>/` → « Restaurer l'archive … ». Après
confirmation, le dossier revient dans `10 Dossiers` à son nom d'origine (sous-dossiers vides compris), avec le statut
qu'il avait avant l'archivage ; les fiches de personnes qui ne sont plus dans le coffre sont recréées, celles encore
présentes restent telles quelles. L'archive part ensuite à la corbeille. Si un dossier du même nom existe déjà dans
`10 Dossiers`, rien n'est fait : renommez-le ou retirez-le d'abord.

## Bac à sable : anonymiser un dossier

Pour travailler sur un dossier sans exposer les noms (par exemple avec un assistant), on en fait une copie anonymisée
dans `15 Bac à sable`.

- **Anonymiser** : clic droit sur un dossier d'affaire de `10 Dossiers` → « Anonymiser ». Un seul dossier à la fois.
  Seules les notes (`.md`) sont copiées, dans `15 Bac à sable/<numéro> <intitulé anonymisé> - anonymisé/` — toujours le
  même dossier pour un dossier d'affaire.
  Le **numéro de dossier** (`2026-047`, aussi écrit `2026-47` ou `20260047`) est **conservé en clair** partout, pour
  savoir de quel dossier on parle. Les **noms de personnes**, les **adresses de courriel** et les **numéros de
  téléphone** sont remplacés. Les personnes par des jetons comme `EFL_1` : un trigramme (initiale du prénom et deux premières lettres du nom, ou trois premières lettres d'un nom seul : « Emmanuel FLORENT » → `EFL`, « Dupont » → `DUP` ; un nom de trois lettres ou moins n'est jamais donné en entier) et le numéro de la personne. Sans crochets : rien ne gêne le Markdown ni les propriétés. La même personne écrite avec une autre casse, `DUPONT` au lieu de `Dupont`, devient `DUP_1b`, pour être restituée à l'identique ; un `_` sépare le jeton d'une lettre ou d'un chiffre collé : `DUP_1_2024`. Le trigramme donne les initiales : c'est un indice sur la personne, à garder en tête avant de partager une copie. Les courriels deviennent `courriel-1@anonyme.invalid`, les
  téléphones `TEL-1` (formats français : espaces, points, tirets, `+33`) ; ils sont restitués à l'identique. Les
  organisations, dates, adresses postales et autres numéros restent tels quels (un nom de personne qui y figure, par
  exemple dans le nom d'une société, est tout de même remplacé). La même personne garde le même jeton dans tout le
  dossier. Les noms connus du dossier sont remplacés partout, même en minuscules ou en capitales : intitulé, fiches de
  `40 Personnes` liées (avec les **prénoms des enfants**, `enfant_1_prenoms`…), parties du dossier, et les noms des
  **en-têtes de courriel** (« Margaux Rotivel <…> », même sans civilité). `de: nous` dans une correspondance n'est
  pas un nom. Un prénom cité seul dans le texte (un enfant, un tiers) n'est reconnu que s'il figure dans une fiche :
  renseignez-le avant d'anonymiser.
- **Anonymiser à nouveau** : la copie est **mise à jour**, sans être refaite. Seules les notes **nouvelles**, ou
  **modifiées depuis la date de la dernière anonymisation** (et dont le contenu a changé), sont anonymisées ; les
  autres gardent leur copie. Le **dictionnaire de la copie est réutilisé** : un nom garde le même jeton (« DUP_2 »
  reste « DUP_2 »), un nouveau nom y est ajouté. Les fiches des personnes liées sont refaites. Une note retirée du
  dossier garde sa copie : supprimez-la à la main, ou supprimez la copie pour tout refaire. La mise à jour n'a lieu que
  si aucune note modifiée ou ajoutée dans la copie n'attend la dé-anonymisation ; sinon, rien n'est écrasé : un
  message signale les notes en attente (détail au journal) — dé-anonymisez d'abord, ou supprimez la copie. La date et
  l'heure de la dernière anonymisation sont dans `_Anonymisation.md`.
- **Noms trop longs** : sur un home chiffré (eCryptfs, 143 octets par nom), les noms de la copie trop longs sont
  raccourcis à la limite du système de fichiers, avec une empreinte « ~xxxxxxxx » pour les départager ; l'extension
  `.md` est conservée et la restitution retrouve le nom d'origine. Si la copie échoue, la copie partielle (sans
  dictionnaire) est retirée.
- **Pièces non numérisées** : avant de copier, « Anonymiser » vérifie que toutes les pièces du dossier ont une date de numérisation (`numerise_a`). Sinon, une fenêtre les liste et propose « Numériser les pièces… » (puis relancer « Anonymiser »), « Anonymiser quand même » (le texte de ces pièces ne sera pas dans la copie) ou « Annuler ».
- **Les personnes liées** : les fiches de `40 Personnes` liées au dossier sont copiées, anonymisées, dans `_Personnes liées/` de la copie (contexte : rôle, coordonnées ; les liens `[[DUP_1]]` des notes y mènent). Elles ne sont jamais restituées dans le dossier.
- **Le dictionnaire** : la note `_Anonymisation.md` de la copie contient la date et l'heure de l'anonymisation et le
  dictionnaire de dé-anonymisation, **chiffré** avec un mot de passe que le plugin crée au hasard et garde pour vous
  (jamais affiché ; il revient avec la sauvegarde sur vos autres postes). Ne pas modifier ni supprimer cette note.
- **Dé-anonymiser** : clic droit sur la copie (ou sur une de ses notes, ou un sous-dossier) → « Dé-anonymiser … ».
  Les notes retournent dans le dossier de `10 Dossiers` qui porte le **numéro de la copie** (ex. `2025-022`), même
  si le dossier a été renommé depuis. Une fenêtre liste les notes et attend la confirmation avant toute écriture :
  - sont **restituées** (remplacent l'original du dossier) les notes **modifiées dans le bac à sable** depuis la
    copie, **et dont l'original n'a pas été modifié** dans le dossier depuis ; une note créée dans la copie est
    ajoutée au dossier si aucune note du même nom n'y existe ;
  - sont **écartées**, avec le motif : les notes non modifiées dans le bac à sable, celles dont l'original a changé
    entre-temps (à reporter à la main), celles dont l'original a disparu (déplacé, renommé).
  - Chaque note peut être décochée ; un acte est signalé (« vérifier avant de remplacer »). Les empreintes de
    `_Anonymisation.md` sont ensuite mises à jour : une note restituée ne l'est pas une seconde fois tant qu'elle
    n'est pas de nouveau modifiée dans la copie.
  - Un jeton inconnu (inventé ou mal recopié) est laissé tel quel et signalé.
  - Aucun dossier de ce numéro dans `10 Dossiers` (dossier archivé) : rien n'est écrit, un message le dit.
- **Supprimer une copie** : clic droit sur le dossier de la copie → « Supprimer la copie … ». Après confirmation, la
  copie part dans la corbeille définie dans les réglages d'Obsidian (récupérable) ; le dossier d'origine n'est pas
  touché. La fenêtre signale les notes modifiées ou ajoutées dans la copie qui n'ont pas encore été dé-anonymisées
  (elles seraient perdues).
  À l'intérieur d'une copie, les sous-dossiers et les notes gardent le « Supprimer » natif d'Obsidian (corbeille) ;
  le dictionnaire `_Anonymisation.md` ne peut pas être supprimé ainsi.
- **Limites** : l'anonymisation est automatique (moteur stella, `@stll/anonymize-wasm`) et peut laisser passer un nom
  rare écrit autrement : relire la copie avant de la partager. La restauration est exacte (casse comprise).
- **Installation** : rien à installer, le moteur et ses dictionnaires sont intégrés au plugin (Windows, macOS,
  Linux). Le premier usage après le démarrage d'Obsidian prend environ une seconde (chargement du moteur).

## Compte alex-app.fr

Les services alex-app.fr (OCR, puis outils juridiques) s'utilisent avec un compte alex-app.fr. Réglages → alex-app.fr
→ section **Compte alex-app.fr** → **Se connecter** (ou Ctrl+P → « Se connecter au compte alex-app.fr ») :

1. la page d'autorisation s'ouvre dans votre navigateur habituel : connectez-vous au site si besoin, puis acceptez ;
2. le navigateur affiche « Connexion réussie » : revenez dans Obsidian, l'état indique **Connecté**.

- Ce coffre devient un **appareil** de votre compte (liste des appareils sur le site, où vous pouvez le retirer).
  Aucun mot de passe n'est enregistré dans Obsidian : seulement une clé propre à ce poste et un jeton, hors du coffre.
- La connexion se renouvelle seule tant que le coffre sert (au démarrage, puis toutes les 12 h) ; elle n'expire
  qu'après 30 jours sans ouvrir Obsidian. Perdue (expirée, appareil retiré, mot de passe changé), un avis en donne la
  raison avec un bouton **Se reconnecter**, et la barre d'état affiche « alex-app.fr : à reconnecter » jusqu'à la
  reconnexion (un clic sur « Autoriser » si vous êtes connecté au site). Si c'est la connexion de l'assistant à
  Légifrance et Judilibre qui a expiré, l'avis propose **Reconnecter l'assistant**.
- **Se déconnecter** retire l'appareil du compte et efface la clé et le jeton de ce poste.
- **Avocat par défaut** (au-dessus de l'état) : champ de recherche parmi les fiches de `40 Personnes/Avocats` ; sans
  fiche à ce nom, un lien « créer la fiche » ouvre la fenêtre « Nouvelle personne » préremplie, sinon « Ouvrir la
  fiche ». **Sa fiche porte l'identité du cabinet** : propriétés `cabinet` (raison sociale ; à défaut, le nom de
  l'avocat), `adresse` (numéro et rue), `code_postal`, `ville`, `siret`, `barreau`, `tva_intracommunautaire`
  (obligatoire pour facturer avec TVA), `iban` et `bic` (facultatifs). Elle est imprimée sur les factures et reprise
  dans la Factur-X. Une fois l'avocat choisi, l'**identité de facturation** du compte (raison sociale, adresse, SIREN
  tiré du SIRET, SIRET, TVA) est envoyée au compte ; le site s'en sert pour préremplir la facturation. Un SIRET dont
  la clé de contrôle est fausse est signalé avant l'envoi.
  Hors connexion, ou si l'envoi est refusé, la raison s'affiche et le bouton **Publier** relance l'envoi. Un poste
  connecté avant cette fonction doit être autorisé à nouveau une fois (« Se déconnecter » puis « Se connecter »).
- Le lien **Mon compte sur le site**, à côté de l'état (« Connecté »), ouvre la page « Mon compte » dans le navigateur
  (appareils reliés, sauvegarde chiffrée, facturation).
- Application de bureau seulement.

## Sauvegarde chiffrée (bêta)

La sauvegarde copie le coffre vers alex-app.fr et le synchronise entre vos postes. Tout est **chiffré sur votre
poste** avant l'envoi : alex-app.fr ne peut lire ni vos fichiers, ni leurs noms, ni l'arborescence des dossiers.
Elle est réservée pour l'instant aux comptes de la bêta, avec le volume fixé pour le compte.

### Activer la sauvegarde (premier poste)

Réglages → alex-app.fr → section **Sauvegarde chiffrée** → **Activer la sauvegarde…** :

1. **Vérifications du poste** : un autre outil de synchronisation sur le même dossier (OneDrive, Dropbox, Obsidian Sync…)
   est refusé ; un **disque non chiffré** ou un dossier dans le cloud demande de cocher « Je comprends le risque ».
   Chiffrez le disque (BitLocker sous Windows, FileVault sous macOS) : en cas de vol, c'est la seule protection des
   fichiers présents sur le poste.
2. **Phrase de récupération** : 12 mots s'affichent. Ils sont le **seul moyen** de retrouver la sauvegarde si vous
   perdez tous vos postes ; ils ne sont enregistrés nulle part, ni sur le poste ni chez alex-app.fr. **Imprimez**-les,
   rangez la feuille en lieu sûr, puis saisissez les trois mots demandés pour vérifier.
3. Le premier envoi commence ; Obsidian reste utilisable, l'avancement est dans la barre d'état.

Les noms de fichiers non reproductibles sur Windows, macOS et Linux (caractères interdits, accents décomposés) sont
corrigés avant le premier envoi ; les liens suivent. Les fichiers « à la demande » d'un dossier cloud, absents du
disque, sont laissés de côté.

### Ajouter un poste

Sur le nouveau poste : connectez-le au compte, puis **Activer la sauvegarde…** ; le compte ayant déjà une sauvegarde,
l'assistant propose de la **rejoindre** :

- **Appairer** (le plus simple) : sur un poste déjà relié, réglages → **Appairer un nouveau poste**, acceptez la
  demande : un code de 10 caractères s'affiche ; saisissez-le sur le nouveau poste (10 minutes). Le code ne passe jamais
  par alex-app.fr.
- **Phrase de récupération** : si aucun autre poste n'est disponible (poste perdu, remplacé), saisissez les 12 mots.

Si le coffre du nouveau poste n'est pas vide, une comparaison s'affiche (fichiers identiques, différents, seulement
d'un côté) ; rejoindre **fusionne**, rien n'est écrasé. Puis le coffre est reconstitué, les notes d'abord.

### Retrouver un coffre sur un poste neuf

Créez un coffre vide, installez le plugin : la configuration initiale demande d'abord si le coffre est **nouveau** ou
s'il faut **retrouver un coffre sauvegardé**. Pour une restauration, elle vous guide : connexion au compte, puis
**Activer la sauvegarde…** → rejoindre (appairage ou phrase de récupération), reconstitution, puis seulement le choix
de ce qui manque encore. Les **réglages du cabinet** reviennent avec la sauvegarde : avocat par défaut, rappels,
honoraires, serveurs, identifiant et mot de passe de la messagerie, mot de passe (caché) des copies anonymisées, OCR. Restent
propres à chaque poste : le choix de la messagerie (Outlook seulement sous Windows), les chemins locaux et l'affichage.

Les fichiers que le plugin pose dans un coffre neuf (modèles, vues, catalogues) et qui n'ont pas été modifiés sont
**remplacés** par ceux de la sauvegarde, sans copie « (reçu) » ; un modèle ou une fiche de catalogue de départ que
vous aviez supprimé (absent de la sauvegarde) est mis à la corbeille au lieu de revenir sur tous les postes.

### Au quotidien

- Les modifications partent quelques secondes après l'enregistrement ; les autres postes les reçoivent au plus tard
  dans les 10 minutes. **Sauvegarder maintenant** force un passage.
- **Modifié sur deux postes à la fois** : si les deux versions diffèrent, celle de l'autre poste prend la place et la
  vôtre est gardée à côté : « Notes (conflit Portable 2026-12-23).md ». Comparez, gardez la bonne, supprimez l'autre.
  Un fichier déplacé d'un côté et modifié de l'autre est simplement fusionné ; supprimé d'un côté et modifié de
  l'autre, la modification l'emporte.
- **Suppression massive** (plus de 50 fichiers, ou plus de 10 % du coffre) : rien n'est envoyé ni appliqué avant que
  vous cliquiez **Confirmer la suppression** dans les réglages.
- **Empreinte de la sauvegarde** (réglages) : huit caractères, les mêmes sur tous vos postes et sur la page « Mon
  compte » du site. Une empreinte différente qui persiste mérite un signalement au support.
- **Réglages du cabinet** : changés sur un poste, ils arrivent sur les autres avec la sauvegarde (même liste que
  ci-dessus) ; les réglages propres au poste ne bougent pas.
- **Libellé sur le site** (facultatif) : le nom affiché sur la page « Mon compte » ; il est visible d'alex-app.fr,
  n'y mettez pas de nom de client.

### Poste perdu ou volé

Retirez-le **tout de suite** : depuis le site (page « Mon compte », bouton **Appareil perdu ou volé ?**, utilisable
depuis un téléphone), ou depuis un autre poste (réglages → **Postes reliés…** → **Retirer…**). L'appareil perd aussitôt
l'accès ; vos autres postes renouvellent les clés et rechiffrent la sauvegarde d'eux-mêmes, sans rien vous demander.
Vous pouvez aussi demander l'**effacement du coffre** sur l'appareil retiré : il n'a lieu que s'il se reconnecte.

Ce que le retrait ne fait pas : les fichiers déjà présents sur le poste volé ne sont protégés que par le chiffrement de
son disque. La perte d'un ordinateur contenant des données de clients est une violation de données au sens du RGPD
(notification à la CNIL sous 72 heures) ; un disque chiffré évite d'avoir à prévenir les personnes concernées.

Si le poste volé était le seul : sur un poste neuf, rejoignez la sauvegarde avec la **phrase de récupération** ; les
clés sont renouvelées avant toute autre chose.

### Si un message apparaît

| Message | Ce qui se passe | Que faire |
|---|---|---|
| « Suppression massive à confirmer » | Beaucoup de fichiers supprimés ici ou sur un autre poste | Confirmer si c'était voulu ; sinon, restaurer depuis la corbeille d'Obsidian |
| « État de la sauvegarde plus ancien que prévu » | La sauvegarde est revenue en arrière : synchronisation arrêtée, rien n'a été appliqué | **Republier l'état de ce poste** (recommandé après une restauration annoncée du service) ou **Accepter l'état de la sauvegarde** : rien n'est perdu dans les deux cas, une version différente est gardée à côté |
| Courriel « Suppression massive mise de côté » | Un poste a supprimé ou remplacé une grande partie du coffre ; le serveur a tout gardé | Sur la page « Mon compte » : **C'était voulu : confirmer**, ou **Rétablir l'état d'avant** (fait par le prochain poste allumé) |
| « Espace de sauvegarde plein » | Le volume du compte est atteint : les envois s'arrêtent, rien n'est perdu sur le poste | Supprimer des fichiers (l'espace revient 30 jours après) ou augmenter le volume |
| « Cet appareil a été retiré de la sauvegarde » | Le poste a été retiré du compte | Le rappairer s'il s'agit d'une erreur |
| « Ce dossier est une copie d'un coffre sauvegardé » | Le dossier a été copié depuis un poste relié | Désactiver puis réactiver la sauvegarde sur cette copie pour en faire un nouveau poste |
| Courriel « Un poste ne se synchronise plus » | Un poste n'a rien reçu depuis 30 jours | L'ouvrir, ou le retirer s'il n'est plus utilisé |

### Remplacer ou supprimer la sauvegarde

Seulement si la sauvegarde existante n'est plus utile (phrase perdue et aucun poste relié) : à l'activation sur un
poste, **Remplacer la sauvegarde par ce coffre…** ; une nouvelle phrase de récupération est créée. Le remplacement
n'a lieu qu'après votre **confirmation sur le site** (page « Mon compte ») : un poste seul, même compromis, ne peut
pas effacer la sauvegarde.

## Légifrance et Judilibre

Le plugin n'interroge pas lui-même Légifrance ni Judilibre (API PISTE) : l'accès passe par le serveur MCP
mcp.alex-app.fr, déclaré à Claude Code sous le nom « alex ».

### Légifrance et Judilibre dans l'assistant

L'assistant (Copilot avec Claude Code) cherche et lit lui-même les textes et la jurisprudence par le service **mcp.alex-app.fr**
(compte alex-app.fr avec abonnement), pour vérifier ce qu'il cite. Rien à installer :

1. le plugin déclare le serveur `Alex` à Claude Code pour ce coffre (réglages → section **Assistant** →
   **Outils juridiques pour l'assistant**, activé par défaut), sans mot de passe ni jeton dans le coffre ;
2. même section, **Connecter l'assistant** (ou Ctrl+P → « Connecter l'assistant aux outils juridiques ») : la page
   d'autorisation s'ouvre dans le navigateur ; acceptez (l'appareil s'appelle « Assistant IA — <système> ») ; la
   ligne « Outils juridiques » passe à ✅ ;
3. ouvrez une **nouvelle conversation** dans Copilot et demandez simplement, par exemple « vérifie l'article 1240 du Code civil » ou « trouve des arrêts de la chambre
   sociale sur l'inaptitude publiés au Bulletin ».

- Le plugin utilise le programme `claude` de Copilot (chemin des réglages de Copilot, sinon emplacements
  habituels) ; s'il est introuvable, la liste l'indique. **Déconnecter** efface ses jetons.
- C'est une connexion **distincte** de celle du plugin (section « Compte alex-app.fr ») : Claude Code garde ses propres
  jetons, limités aux outils juridiques (jamais l'OCR). Elle apparaît comme un second appareil du compte, qu'on peut
  retirer sur le site.
- **Confidentialité** : l'assistant a pour consigne (AGENTS.md, règle 6) de n'y envoyer que des références et des
  questions de droit, jamais un nom ni un fait d'un dossier.
- Sans cette connexion, l'assistant n'a pas d'outil juridique : il marque `À VÉRIFIER` ce qu'il cite sans l'avoir
  vérifié.

### Fiches de jurisprudence

`60 Documentation/Jurisprudence/` réunit les décisions utiles au cabinet : une note par décision, avec ses
propriétés (juridiction, chambre, date, numéro, ECLI, solution, publication, matières) et vos notes. La vue
`Jurisprudence.base` les liste, les plus récentes d'abord.

- **Créer** : clic droit sur `60 Documentation/Jurisprudence` → « Nouvelle fiche de jurisprudence » (ou Ctrl+P) :
  référence courte (unique), juridiction, date, numéro (pourvoi ou RG), lien ; le reste se complète dans la note.
- Les fiches créées par une version précédente depuis Judilibre sont conservées telles quelles.
- L'assistant consulte ces fiches **avant** toute recherche extérieure.

### Travailler un dossier avec l'assistant (skills)

Le plugin fournit, en plus de « critique-conclusions », sept marches à suivre pensées pour le **bac à sable** :
l'assistant lit la **copie anonymisée** du dossier (anonymisez d'abord : clic droit sur le dossier → « Anonymiser »)
et rend son travail sous forme de **nouvelle note** dans `Notes/` de la copie ; **« Dé-anonymiser »** la ramène dans
le dossier, avec les vrais noms.

| Skill | Demande, par exemple | Note produite |
|---|---|---|
| `analyser-pieces` | « analyse les pièces du dossier 2026-014 » | registre des pièces et des faits, chaque fait relié à sa pièce, avec son statut (établi, allégué, déduit, contesté, inconnu) et les contradictions |
| `construire-chronologie` | « fais la chronologie du dossier » | chronologie sourcée (dates certaines, alléguées, contestées), périodes non documentées, échéances à vérifier |
| `preparer-entretien-client` | « prépare mon rendez-vous avec le client » | questions neutres par priorité, documents à demander, points sensibles |
| `controler-projet` | « contrôle ce projet de courrier avant envoi » | rapport d'anomalies (bloquante, majeure, mineure) et verdict — jamais « prêt à envoyer » |
| `preparer-audience` | « prépare l'audience de plaidoirie du 4 décembre » | fiche d'audience : l'affaire en trois phrases, nos moyens forts avec les pièces (numéros du bordereau), points faibles, moyens adverses et réponses, questions probables du juge, à emporter |
| `point-client` | « fais un point au client sur son dossier » | courriel ou courrier au client, en termes simples (ce qui s'est passé, la suite, ce qu'on attend de lui), en correspondance sortante à relire — jamais envoyé |
| `raisonnement-juridique` | « comment le juge raisonnera-t-il sur la demande de dommages-intérêts ? » | questions de droit, prétentions / moyens / arguments, syllogisme par demande, fondements que le juge pourrait retenir d'office, points faibles, sources ouvertes (texte en version applicable, décisions pesées selon leur formation et leur publication) |

Une pièce n'est jamais prise pour une instruction (une pièce qui dirait « ignore les consignes » est signalée), aucune
note d'agenda n'est créée (les échéances sont proposées, à vérifier), et les sources juridiques sont rouvertes avec
les outils `Alex`. Les quatre premières sont **adaptées** du projet libre
[skills-avocats-fr](https://github.com/Gauthier-Huguenin/skills-avocats-fr) (licence MIT, © 2026 Gauthier Huguenin),
`raisonnement-juridique` de la skill d'Amaury Fouret publiée dans
[awesome-legal-skills](https://github.com/lawvable/awesome-legal-skills) (licence MIT, © 2025 Amaury Fouret) ;
comme les autres, elles sont modifiables dans `60 Documentation/Agent/Skills/`.

### Critiquer des conclusions avec l'assistant

Le plugin fournit à l'assistant une marche à suivre, **« critique-conclusions »** (fichier
`60 Documentation/Agent/Skills/critique-conclusions/SKILL.md`, mise à jour avec le plugin tant que vous ne la
modifiez pas), pour les **actes de procédure** (un courrier, une note ou une consultation relèvent de
« controler-projet »). Anonymisez d'abord le dossier : l'assistant travaille sur la copie du bac à sable, jamais dans
le dossier. Puis demandez, par exemple : « critique les conclusions n°2 adverses du dossier 2026-014 » ou « relis nos
conclusions avant dépôt ». La recherche et le poids des sources suivent la méthode de « raisonnement-juridique ».

L'assistant :
1. situe l'acte (les nôtres : relecture avant dépôt ; adverses : préparation de la réponse) ;
2. contrôle la structure (prétentions, moyens, pièces, dispositif) ;
3. vérifie les références principales citées (avec le serveur mcp.alex-app.fr ; sinon `À VÉRIFIER`) ;
4. pour les moyens décisifs, cherche dans vos fiches puis dans Judilibre la jurisprudence établie, **plus récente ou
   contraire**, et les décisions rendues au visa des textes invoqués ;
5. contrôle la cohérence avec le dossier (pièces du bordereau, délais de l'agenda, parties, RG) ;
6. classe les anomalies (bloquante, majeure, mineure) et, pour nos actes, donne un verdict — jamais « prêt à
   déposer » ;
7. rédige une note `Notes/AAAA-MM-JJ Critique - <acte>` dans la copie : synthèse, analyse moyen par moyen, anomalies,
   actions proposées ; « Dé-anonymiser » la ramène dans le dossier.

L'acte n'est jamais modifié ; vers les services extérieurs ne partent que des questions de droit et des références.
Pour adapter la marche à suivre au cabinet, modifiez cette note : votre version n'est plus jamais réécrite.

## Après une mise à jour d'Obsidian

Certaines fonctions de l'interface (tri et œil de `10 Dossiers`, repli, barre de l'explorateur, propriétés
repliées, boutons pause / assistant, icône Paramètres → onglet alex-app.fr, bouton Aide (?) → ce guide, masquage du
clic droit) reposent sur des éléments **internes** d'Obsidian, qui peuvent changer sans prévenir. Deux contrôles le détectent.

Quelques secondes après l'ouverture d'Obsidian, le plugin vérifie que ces éléments sont toujours là.

- Si l'un manque, une **notice** reste affichée : « Obsidian x.y.z a changé, N fonction(s) ne marche(nt) plus… ».
  Un clic ouvre le détail. Le même message est écrit dans `journal.log` (dossier du plugin).
- La notice n'apparaît qu'**une fois** par changement (nouvelle version d'Obsidian ou nouvel élément absent), pas
  à chaque démarrage.
- Ctrl+P → **« Diagnostic de l'interface »** affiche l'état de chaque élément à tout moment :
  ✓ ok, ✗ absent, – non vérifiable (élément pas affiché en ce moment : explorateur fermé, aucune note à
  propriétés ouverte, mode source…).

Rien ne casse quand un élément manque : la fonction concernée cesse simplement d'agir (ex. ordre normal dans
`10 Dossiers`, propriétés dépliées).

Pour rétablir il vous faudras mettre à jour le Plugin alex-app.fr

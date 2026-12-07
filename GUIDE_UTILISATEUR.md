# Guide utilisateur — Fallkasten

Ce guide décrit l'utilisation au quotidien du plugin. Les conventions du coffre (nommage, propriétés) sont dans
`AGENTS.md` (racine du coffre) et `DICTIONNAIRE.md` ; le fonctionnement interne dans `DESIGN.md`.

## Structure du coffre (dossiers système)

Au démarrage, le plugin vérifie que les dossiers système existent et **crée ceux qui manquent**, avec leur
contenu par défaut. Sur un coffre vide, toute l'arborescence est donc installée au premier lancement.

| Dossier | Contenu créé s'il manque |
|---|---|
| `00 A classer` | — |
| `10 Dossiers` | — |
| `20 Tableaux de bord` | `Agenda.base`, `Rôle.base`, `Procédures.base`, `Échéances.base`, `Audiences.base`, `Correspondance.base` |
| `30 Agenda Cabinet` | — |
| `40 Personnes` | `Clients/`, `Parties adverses/`, `Avocats/`, `Experts et intervenants/` |
| `50 Juridictions` | — |
| `60 Documentation` | `Modèles/` (avec `Présentations/` et `Actes/`) ; catalogues `Délais/` (8 délais de départ, à vérifier) et `Actions/`, avec leurs vues `Délais.base` et `Actions.base` |
| `70 Archives` | `Agenda Cabinet/`, `Dossiers/`, `Personnes/` (avec `Clients/`, `Parties adverses/`, `Avocats/`, `Experts et intervenants/`) ; dossiers vides, aucun fichier n'est jamais créé dedans |

- **Rien d'existant n'est modifié** : un tableau de bord ou une vue de catalogue personnalisé est conservé tel quel. Pour
  revenir au modèle d'origine, déplacer le fichier dans `00 A classer/` puis relancer la commande ci-dessous. Les délais
  de départ ne sont créés que si le dossier `Délais/` n'existe pas : un délai supprimé n'est jamais recréé.

### Catalogues (délais, actions, matières, actes, personnes, juridictions)

Une note par élément dans `60 Documentation/Délais/`, `Actions/`, `Matières/`, `Actes/` et les sous-dossiers de
`40 Personnes/` (Clients, Parties adverses, Avocats, Experts et intervenants) et dans `50 Juridictions/`. Dans l'explorateur, ces dossiers ne
listent pas leurs notes : **un clic sur le dossier ouvre sa vue** (tableau ; Ctrl+clic = nouvel onglet). Une fiche se
retrouve aussi par la recherche (Ctrl+O) ou par les liens des dossiers.
- Dans la vue : le **code** (le **nom** pour une personne) est un lien vers la note ; bouton **« Nouveau délai »,
  « Nouvelle action », « Nouveau client »…** (les boutons Groupe, Filtre, Propriétés et « + Nouveau » d'Obsidian sont
  masqués). Personnes : colonnes email, téléphone, cabinet, adresse et nombre de notes liées ; juridictions : ville, greffe,
  adresse, téléphone, email, alias REDACTES et nombre de notes liées.
- Dans une note : barre en haut avec **retour à la liste** et **« Supprimer … »** (confirmation avec les notes
  concernées : échéances pour un délai ou une action, notes qui citent la fiche pour une personne ou une juridiction ; corbeille d'Obsidian).
- Aussi : Ctrl+P → « Nouveau délai », « Nouvelle action », « Nouveau client »…, « Supprimer … » ; clic droit.
- Les délais alimentent « Nouvelle échéance » → « Calculer à partir d'un délai » ; les actions, le champ « Action ».
- Matières et actes types sont liés : un acte cite ses matières (propriété `matieres`), une matière affiche ses actes
  (section « Actes », en direct). « Nouvel acte » demande les matières par leurs codes (ex. `divorce, saisie immobilière`).
- Une fiche de personne affiche ses **dossiers liés** (section « Dossiers »), une fiche de juridiction ses **procédures**
  (section « Procédures ») : tableaux recalculés en direct (tout dossier qui cite la fiche, archives comprises). Ctrl+P →
  « Mettre à jour les vues liées » les remet dans les fiches qui n'en ont pas.
- Une notice liste ce qui a été créé (aussi écrit dans `journal.log`). Rien ne s'affiche si tout est déjà là.
- Ctrl+P → **« Initialiser la structure du coffre »** relance la vérification à tout moment.
- L'initialisation active aussi le réglage d'Obsidian **« Détecter tous les types de fichiers »** (Paramètres → Fichiers et
  liens) : les fichiers Word (`.docx`, modèles et exports), Outlook (`.msg`) et autres sont visibles dans l'explorateur.
  Au démarrage, c'est fait une seule fois par coffre : si vous le désactivez ensuite, il n'est réactivé que par la commande.
- Les emplacements des dossiers système sont **fixes** (ils ne se règlent pas dans les paramètres du plugin ; liste
  dans la section « Arborescence » d'AGENTS.md). Si vous renommez ou déplacez l'un d'eux dans
  Obsidian, une notice le signale : remettez-le en place, sinon le plugin le recréera vide au démarrage suivant.
- Plugin en pause : pas de création au démarrage (la commande reste disponible).

## Clic droit dans un dossier

Le menu « Fallkasten » dépend de l'endroit cliqué dans `10 Dossiers/<dossier>/` :

| Où | Entrées |
|---|---|
| Le dossier lui-même, `_Dossier.md` | Nouvelle procédure, Nouvel acte, Nouvelle action, Nouvelle audience (si le dossier a une procédure), Nouveau courriel sortant |
| `Agenda/` et son contenu | Nouvelle audience (si le dossier a une procédure), Nouvelle action |
| `Actes/` et son contenu | Nouvel acte (procédure facultative) ; « Communiquer des pièces » sur un acte |
| `Correspondance/` et son contenu | Nouveau courriel sortant, Nouveau courrier sortant |
| `Facturation/` et son contenu | Nouvelle facture |
| `Notes/` et son contenu | Nouvelle note |
| `Pièces/` et son contenu | — |
| `Procédures/` et son contenu | Nouvelle procédure, Nouvel acte (rattaché à la procédure cliquée) |

S'y ajoutent les entrées propres à l'élément cliqué (marquer une échéance faite, préparer l'envoi d'un courriel…).
« Nouvelle action » crée une échéance (avec sa propriété « action ») ; le compte rendu de rendez-vous reste
disponible par Ctrl+P → « Nouveau compte rendu de rendez-vous ».

**Actes, pièces et procédures.** Un acte est **un dossier** `Actes/<acte>/` contenant `_Acte.md` (propriétés + contenu),
`Bordereau des pièces.md` (le bordereau, créé vide automatiquement), `Correspondances.md` (la base des courriers/courriels
rattachés) et le fichier propre (PDF des conclusions, jugement…, même nom que le dossier ; pas une pièce, non numéroté).
Le **bordereau** est la note `Bordereau des pièces.md` : liste `pieces` + tableau numéroté « ## Pièces », posés par
« Communiquer des pièces … » (clic droit sur l'acte, son dossier ou son fichier, ou Ctrl+P). Règle 3 inchangée : dans une
procédure (ou, hors procédure, dans le dossier), une pièce garde son numéro, une nouvelle prend le suivant.
Une **pièce** peut servir plusieurs actes et procédures (ses liens `actes` / `procedures` sont calculés automatiquement).
La propriété `procedure` d'un acte est **facultative** (mise en demeure, convention, amiable…). `_Procédure.md` affiche
ses actes (« Actes ») et ses pièces (« Pièces »), recalculés en direct. Une **correspondance** peut être rattachée à un
acte (lien `acte` facultatif, proposé à la création d'un courriel sortant), à un dossier et à une procédure (au plus un
chacun). Ctrl+P → « Mettre à jour les vues liées » rafraîchit les sections des anciennes procédures.

## Claudian (plugin requis)

Fallkasten utilise le plugin **Claudian** (assistant). Obsidian ne gère pas les dépendances entre
plugins : la vérification est faite au démarrage, avec Templater (voir ci-dessous).

- **Claudian non installé ou désactivé** : une fenêtre propose de **l'installer et de l'activer**
  (téléchargement de la dernière version publiée sur GitHub, puis activation). « Plus tard » : une notice reste
  affichée ; un clic ouvre sa page dans la boutique d'Obsidian pour l'installer à la main.
- **Reprise automatique** : dès que Claudian et Templater sont opérationnels — même installés ou activés à la main
  dans Paramètres → Plugins communautaires — Fallkasten le constate (quelques secondes), retire l'avertissement et
  le note dans son journal.
- **Rien n'est bloqué** : le reste de Fallkasten fonctionne quand même (agenda, rappels, contrôles…).
- **Bouton robot** (en bas du volet de gauche, à côté du bouton pause) : **ouvre ou ferme le panneau** de Claudian,
  en couleur d'accent quand il est ouvert. Il ne désactive jamais Claudian. Si Claudian n'est pas installé, le
  bouton ouvre sa page dans la boutique.
- **Ouvrir Claudian comme une note** (onglet principal plutôt que volet de droite) : Paramètres → Claudian →
  emplacement du panneau de discussion → onglet principal. Le bouton robot suit ce réglage (il ferme alors l'onglet).
- Plugin en pause : pas de vérification ni d'installation au démarrage (le bouton robot reste utilisable).

## Templater (plugin requis)

Fallkasten utilise le plugin **Templater** ([documentation](https://silentvoid13.github.io/Templater/)), destiné à la
**génération automatique d'actes à partir de modèles** (`60 Documentation/Modèles/Actes/`). Même vérification au
démarrage que Claudian, dans la même fenêtre :

- **Templater non installé ou désactivé** : la fenêtre propose de l'installer et de l'activer ; « Plus tard » :
  notice persistante (clic : page de la boutique). Reprise automatique dès qu'il est opérationnel.
- **Rien n'est bloqué** : le reste de Fallkasten fonctionne quand même (agenda, rappels, contrôles…).
- Plugin en pause : pas de vérification ni d'installation au démarrage.

## Modèles d'actes (assistant « baguette »)

Pour générer un acte à partir d'un modèle du cabinet :

1. Ouvrez la note d'acte `_Acte.md` : un outil **baguette magique** apparaît en haut à droite de la note, à côté du
   bouton « Éditer ». Commande équivalente : « Appliquer un modèle à l'acte (remplace le corps) ».
2. Cliquez : la fenêtre liste les modèles du dossier **Modèles d'actes**
   (`60 Documentation/Modèles/Actes/`). Choisissez-en un.
3. Confirmez (« Remplacer le corps ») : le **corps de l'acte est remplacé** par le texte du modèle ; les
   **propriétés de la note sont conservées**. Le contenu précédent du corps est perdu : vérifiez avant de confirmer.

**Variables :** le modèle utilise les **fiches du dossier** — client (propriété `client` de `_Dossier.md`) et
partie adverse (propriété `partie_adverse`, lien vers une fiche ; mêmes variables préfixées `adverse_`, ex.
`{{adverse_nom}}`) :

| Variable | Valeur (fiche client ; idem `adverse_…` pour la partie adverse) |
|---|---|
| `{{civilite}}` | `Monsieur` ou `Madame` (obligatoire sur les fiches client et partie adverse) |
| `{{prenom}}`, `{{nom}}` | prénom, nom |
| `{{ne_le}}` | « né le » / « née le » selon la civilité (accord) |
| `{{date_naissance}}` | date ISO `date_naissance` imprimée **en toutes lettres** selon la langue d'Obsidian (français : « 15 novembre 1959 », « 1er » pour le premier du mois) |
| `{{naissance_ville}}` | ville de naissance |
| `{{naissance_region}}` | département de naissance, sinon pays de naissance (ex. « PAS-DE-CALAIS », « SINGAPOUR ») |
| `{{nationalite}}`, `{{profession}}` | nationalité, profession |
| `{{domicile_adresse_ligne1}}`, `{{domicile_code_postal}}`, `{{domicile_ville}}` | domicile (adresse, code postal, ville) |

Une variable sans valeur (fiche absente ou incomplète) reste en place dans la note, avec une notice. Les autres
variables ne sont pas encore résolues.

**Saisie de la date dans la fiche :** `date_naissance` est de type **Date** (registre des propriétés du coffre,
`.obsidian/types.json`) : la saisie ouvre un **calendrier en français** (langue d'Obsidian) ; la valeur stockée reste
`AAAA-MM-JJ`, seul format accepté par le contrôle. Le format en toutes lettres n'existe qu'à l'impression dans le
modèle, selon la langue d'Obsidian (le plugin s'appuie dessus pour le format des dates et les tris).

**Créer un modèle :** clic droit sur le dossier **Modèles d'actes** (`60 Documentation/Modèles/Actes/`) →
**« Nouveau modèle d'acte … »** (ou commande « Nouveau modèle d'acte ») : choisissez le **nom** de la note (ex.
« ASSIGNATION EN DIVORCE DEVANT LE JUGE AUX AFFAIRES FAMILIALES DU TRIBUNAL JUDICIAIRE DE LYON ») et la **nature**
de l'acte (liste des natures du dictionnaire ; propriété `nature` du modèle, descriptive — elle n'est pas copiée
dans l'acte). La note est créée vide (`type: documentation`, `tags: []`) dans le dossier des modèles et ouverte :
écrivez le texte du document dans son corps, avec les variables des fiches client et partie adverse (tableau ci-dessus).
Le frontmatter du modèle n'est pas copié dans l'acte. Le rendu est fait directement par le plugin ; Templater
servira aux modèles avancés (prévu).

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
Fallkasten → Dossiers ; une par ligne, par défaut Horaire, Forfait, Aide Juridictionnelle) et « (aucun) » pour vider.
Une valeur saisie à la main hors de la liste est signalée par le contrôle des propriétés. Les montants (montant_forfait,
taux_horaire) sont de type **nombre** dans le panneau Propriétés : le plugin le déclare à Obsidian au démarrage. À côté : **montant_forfait**
(nombre, € HT, obligatoire quand le mode est « Forfait »), **taux_horaire** (nombre, € HT, obligatoire quand le mode est « Horaire ») et **aj_numero**
(n° de décision d'aide juridictionnelle, obligatoire quand le mode est « Aide Juridictionnelle »).

**Avocat par défaut** (Paramètres → Fallkasten → Dossiers) : fiche de `40 Personnes/Avocats` mise automatiquement
dans `avocat_charge` à la création d'un dossier (« Nouveau dossier ») ; on peut la changer ensuite dans le dossier.

Recherche en haut, cases à cocher, puis **Enregistrer**. « Nouvelle personne … » crée une fiche dans la rubrique
(rouvrez ensuite la liste pour la choisir). Mêmes choix par les commandes « Dossier : choisir … » (Ctrl+P), depuis
n'importe quelle note du dossier — utile si la ligne de la propriété n'existe pas encore dans la note.

## Ouvrir un acte depuis l'explorateur

Un clic sur le dossier d'un acte (`Actes/<acte>/`) ouvre sa note `_Acte.md` et déplie le dossier (bordereau,
correspondances, fichier de l'acte). Ctrl+clic : la note s'ouvre dans un nouvel onglet. La petite flèche à gauche du
dossier garde son rôle habituel : replier ou déplier sans rien ouvrir.

## Exporter un acte en Word ou en PDF

Dans la note d'acte `_Acte.md`, deux icônes apparaissent en haut à droite, à gauche de la baguette :
**Word** (feuille) et **PDF** (feuille avec flèche). Commandes équivalentes : « Exporter l'acte en Word (.docx) »,
« Exporter l'acte en PDF ».

1. Cliquez : la fenêtre liste les **modèles Word du cabinet** (`60 Documentation/Modèles/Présentations/`). Le dernier utilisé est en tête : **Entrée** pour le reprendre. « Sans modèle » donne une
   mise en page simple (A4, Times 12, sans en-tête du cabinet).
2. Si des variables `{{…}}` ne sont pas remplies, ou si un export précédent va être remplacé, une confirmation
   s'affiche (« Annuler » par défaut).
3. Le fichier est créé **dans le dossier de l'acte** : `<acte> (projet).docx` ou `.pdf`. Il ne remplace jamais le
   fichier propre de l'acte (`<acte>.pdf`, version déposée ou signifiée). La note d'acte n'est pas modifiée.

**Le modèle Word fait la mise en page** : papier à en-tête (complet en première page, allégé ensuite), pied de page,
« Page X sur Y », marges et styles viennent du modèle ; seul son texte d'exemple est remplacé par l'acte. Pour changer
la présentation, modifiez le modèle dans Word (ou ajoutez-en un autre dans le dossier) : rien à changer dans le plugin.
Le premier titre centré de l'acte prend le style **Titre** du modèle ; les autres titres, listes et tableaux prennent
les styles correspondants du modèle.

**Blancs :** une ligne qui ne contient que des espaces (par exemple les blancs laissés à l'huissier) devient une ligne
vide dans le document. Une ligne vraiment vide sépare seulement deux paragraphes.

**PDF :** le plugin prend le premier outil disponible sur le poste, et la notice indique lequel a servi :
1. **Microsoft Word** (Windows ou Mac) : PDF identique au fichier Word. Sur Mac, la première fois, macOS demande
   d'autoriser Obsidian à contrôler Microsoft Word : acceptez (sinon : Réglages Système → Confidentialité et sécurité →
   Automatisation). Word doit avoir été ouvert au moins une fois ;
2. **LibreOffice** (tous systèmes ; réglage « LibreOffice (export PDF) » si la détection échoue) : très fidèle ;
3. sinon, **rendu simplifié** intégré à Obsidian : papier à en-tête en première page, en-tête allégé ensuite, pied de
   page et « Page X sur Y », police et couleurs du modèle, mais une mise en page **proche, pas identique** au Word.
   Une confirmation est demandée avant ce type d'export.
Si un outil échoue (Word qui ne répond pas…), le suivant prend le relais et la notice le signale. Les images ne sont
pas encore exportées (signalé dans la notice).

## Propriétés repliées

Le bloc **Propriétés** affiché en haut de chaque note (client, dates, statut…) est **replié par défaut** dans
toutes les notes : seul son titre reste visible, la note commence directement par son contenu.

| Action | Effet |
|---|---|
| **Alt+P** (commande « Replier / déplier les propriétés ») | Bascule l'état général : toutes les notes ouvertes se replient ou se déplient, et les notes ouvertes ensuite suivent le même état. L'état est conservé après redémarrage. |
| Clic sur le titre « Propriétés » d'une note | Déplie (ou replie) cette note seulement, sans changer l'état général. En changeant de note, l'état général s'applique à nouveau. |
| Paramètres → Fallkasten → Interface → « Propriétés repliées » | Même réglage que Alt+P. |

À savoir :

- **Changer le raccourci** : Paramètres → Raccourcis clavier, chercher « Replier / déplier les propriétés ».
- **Mode source** : le YAML brut s'affiche comme du texte et n'est pas replié.
- **Anomalies** : le bandeau orange du plugin (propriété manquante, lien cassé…) reste visible au-dessus de la
  note même quand les propriétés sont repliées.
- **Plugin en pause** : rien n'est replié automatiquement ; Alt+P enregistre l'état, qui s'applique à la reprise.
- Obsidian n'offre pas d'interface officielle pour ce repli : après une mise à jour d'Obsidian, les propriétés
  peuvent rester dépliées (rien ne plante). Le signaler pour adaptation.

## Volet de gauche (explorateur)

La barre au-dessus de l'explorateur contient, avant « Révéler automatiquement le fichier actuel » :

- **+** (coloré) : **Nouveau dossier** (ouvre le formulaire de création ; aussi par Ctrl+P → « Nouveau dossier »).
- **Rechercher un dossier…** : taper une partie du numéro, de l'intitulé, du client ou de la partie adverse,
  puis choisir (ou Entrée) : la fiche `_Dossier.md` du dossier s'ouvre, et l'explorateur de gauche s'ouvre sur le
  dossier, déplié.
- **Œil** : affichage de `10 Dossiers`.
  - œil ouvert : tous les dossiers sont listés ;
  - œil barré : seul le **dossier ouvert** est listé (celui de la note affichée ; un seul à la fois).
  - L'œil bascule seul : barré dès qu'une note d'un dossier est ouverte, ouvert quand plus aucune ne l'est.
    Un clic permet de changer d'affichage entre-temps.
  - Quand plus aucune note d'un dossier n'est ouverte, `10 Dossiers` et ses sous-dossiers se replient.

Le bouton d'Obsidian « Tout développer / Tout réduire » est masqué (il réapparaît quand le plugin est en pause).

Le contenu de `10 Dossiers` est trié de **Z à A** (dossier le plus récent en haut) ; le reste de l'explorateur
garde l'ordre choisi dans Obsidian (réglage « Dossiers en ordre alphabétique inversé »).

## Agenda

- L'icône **Agenda** du ruban, la barre d'état et Ctrl+P → « Ouvrir l'agenda » ouvrent le tableau de bord
  `20 Tableaux de bord/Agenda.base` dans un onglet.
- Le bouton **« Filtre : Tous ▾ »** de la barre d'outils de l'agenda montre **Tous**, **Échéances**,
  **Audiences** ou **Agenda cabinet** (échéances de `30 Agenda Cabinet`). Le choix vaut pour **toutes les
  vues** et reste en place jusqu'au prochain changement ; le bouton passe en couleur quand un filtre est actif.
  Mêmes choix par Ctrl+P → « Agenda : afficher … ».
- Dans ce tableau de bord, les boutons d'Obsidian « Groupe », « Filtre », « Propriétés » et « + Nouveau » sont masqués
  (ils réapparaissent quand le plugin est en pause).
- Rappels par défaut : **échéance** la veille et le jour même (`[1, 0]`), **audience** la veille (`[1]`).
  Modifiables pour une note dans sa propriété `rappels`, ou pour les nouvelles notes dans Paramètres →
  Fallkasten → Rappels.
- **Rattacher des éléments à une échéance** : clic droit sur la note d'échéance (ou Ctrl+P) →
  « Ajouter une correspondance… » / « Ajouter une pièce… ». Un sélecteur liste les correspondances / pièces du
  dossier ; l'élément choisi est lié (propriété `echeance` sur sa note) et apparaît dans la section
  « Correspondance » / « Pièces » de l'échéance (vue recalculée en direct, comme pour un acte).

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

### Vue « En alerte »

La vue « En alerte » de `Agenda.base` montre les dates **lointaines dont l'alerte a déjà commencé** : échéances
`à faire` et audiences `à venir` à **plus de 7 jours**, dont le premier rappel est passé. Les dates à 7 jours ou
moins sont déjà dans « 7 prochains jours ».

- Le plugin calcule le début d'alerte : `debut_alerte` = `date` moins le plus grand nombre de `rappels`.
  Exemple : échéance au 2027-03-01 avec `rappels: [30, 7, 1]` → `debut_alerte: 2027-01-30`. Elle apparaît dans
  « En alerte » du 2027-01-30 au 2027-02-21, puis passe dans « 7 prochains jours ».
- Avec les rappels par défaut (`[1, 0]`, `[1]`), l'alerte commence la veille : la vue reste **vide**. Pour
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

## Après une mise à jour d'Obsidian

Certaines fonctions de l'interface (tri et œil de `10 Dossiers`, repli, barre de l'explorateur, propriétés
repliées, boutons pause / Claudian, masquage du clic droit) reposent sur des éléments **internes** d'Obsidian, qui
peuvent changer sans prévenir. Deux contrôles le détectent.

### Au démarrage (automatique)

Quelques secondes après l'ouverture d'Obsidian, le plugin vérifie que ces éléments sont toujours là.

- Si l'un manque, une **notice** reste affichée : « Obsidian x.y.z a changé, N fonction(s) ne marche(nt) plus… ».
  Un clic ouvre le détail. Le même message est écrit dans `journal.log` (dossier du plugin).
- La notice n'apparaît qu'**une fois** par changement (nouvelle version d'Obsidian ou nouvel élément absent), pas
  à chaque démarrage.
- Ctrl+P → **« Diagnostic de l'interface »** affiche l'état de chaque élément à tout moment :
  ✓ ok, ✗ absent, – non vérifiable (élément pas affiché en ce moment : explorateur fermé, aucune note à
  propriétés ouverte, mode source…).

Rien ne plante quand un élément manque : la fonction concernée cesse simplement d'agir (ex. ordre normal dans
`10 Dossiers`, propriétés dépliées).

### Hors Obsidian (`npm run check-obsidian`)

Dans un terminal, depuis le dossier du plugin (`.obsidian/plugins/fallkasten`) :

| Commande | Ce qui est vérifié |
|---|---|
| `npm run check-obsidian` | la version d'Obsidian installée sur ce poste (la plus récente trouvée) |
| `npm run check-obsidian -- --all` | toutes les versions trouvées sur ce poste |
| `npm run check-obsidian -- --latest` | la dernière version publiée, **avant** de mettre à jour (téléchargée depuis GitHub) |
| `npm run check-obsidian -- --version 1.15.1` | une version publiée précise (téléchargée) |
| `npm run check-obsidian -- <chemin>\obsidian-x.y.z.asar` | une archive précise |

Le script cherche dans le code d'Obsidian les noms dont dépend le plugin (liste :
`scripts/obsidian-internals.json`) et affiche `OK` ou `ABSENT` avec la fonction touchée et le fichier source à
adapter. Code de sortie : 0 = tout est présent, 1 = au moins un élément absent, 2 = Obsidian introuvable.

Limite : il détecte qu'un nom a **disparu**, pas qu'il a changé de comportement ; le diagnostic au démarrage teste,
lui, la version réellement lancée. Aucune donnée du coffre n'est envoyée (`--latest` et `--version` ne font que
télécharger l'archive publique d'Obsidian).

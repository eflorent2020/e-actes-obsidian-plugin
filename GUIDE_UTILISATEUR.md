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
| `60 Documentation` | `Modèles/` (avec `Présentations/` et `Documents/`) ; catalogues `Délais/` (8 délais de départ, à vérifier) et `Actions/`, avec leurs vues `Délais.base` et `Actions.base` |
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
- Les noms suivent les réglages (Paramètres → Fallkasten) : un dossier renommé n'est pas recréé
  sous l'ancien nom.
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

**Actes, pièces et procédures.** Un acte est **une note** `Actes/<acte>.md` (plus de sous-dossier). Son fichier propre
(PDF des conclusions…) est classé comme **pièce** du dossier et lié dans son bordereau. La note d'acte affiche
« Pièces » (le tableau numéroté du bordereau, sans base) et une base « Correspondance » (les courriers/courriels
qui lui sont rattachés). Le **bordereau** n'est plus une note séparée : c'est la liste `pieces` + le tableau numéroté du
corps de l'acte, posés par « Communiquer des pièces … » (clic droit sur l'acte, ou Ctrl+P). Règle 3 inchangée : dans une
procédure (ou, hors procédure, dans le dossier), une pièce garde son numéro, une nouvelle prend le suivant.
Une **pièce** peut servir plusieurs actes et procédures (ses liens `actes` / `procedures` sont calculés automatiquement).
La propriété `procedure` d'un acte est **facultative** (mise en demeure, convention, amiable…). `_Procédure.md` affiche
ses actes (« Actes ») et ses pièces (« Pièces »), recalculés en direct. Une **correspondance** peut être rattachée à un
acte (lien `acte` facultatif, proposé à la création d'un courriel sortant), à un dossier et à une procédure (au plus un
chacun). L'ancien format (sous-dossier `Actes/<acte>/` + note bordereau, ou `Procédures/<procédure>/Actes/`) reste
**lu** (pas de migration) ; Ctrl+P → « Mettre à jour les vues liées » rafraîchit les sections des anciennes procédures.

## Claudian (plugin requis)

Fallkasten nécessite le plugin **Claudian** (assistant). Obsidian ne gère pas les dépendances entre
plugins : la vérification est faite au démarrage.

- **Claudian non installé** : une notice reste affichée ; un clic ouvre sa page dans la boutique d'Obsidian pour
  l'installer. Le reste de Fallkasten fonctionne quand même (agenda, rappels, contrôles…).
- **Claudian installé mais désactivé** : il est **activé automatiquement**, avec une courte notice.
- **Bouton robot** (en bas du volet de gauche, à côté du bouton pause) : **ouvre ou ferme le panneau** de Claudian,
  en couleur d'accent quand il est ouvert. Il ne désactive jamais Claudian. Si Claudian n'est pas installé, le
  bouton ouvre sa page dans la boutique.
- **Ouvrir Claudian comme une note** (onglet principal plutôt que volet de droite) : Paramètres → Claudian →
  emplacement du panneau de discussion → onglet principal. Le bouton robot suit ce réglage (il ferme alors l'onglet).
- Plugin en pause : pas de vérification ni d'activation au démarrage (le bouton robot reste utilisable).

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
  puis choisir : la fiche `_Dossier.md` du dossier s'ouvre.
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

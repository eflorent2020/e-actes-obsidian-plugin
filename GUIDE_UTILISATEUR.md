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
| `60 Documentation` | `Modèles/`, `Délais.md` (catalogue des délais, à vérifier) |
| `70 Archives` | `Agenda Cabinet/`, `Dossiers/`, `Personnes/` (avec `Clients/`, `Parties adverses/`, `Avocats/`, `Experts et intervenants/`) ; dossiers vides, aucun fichier n'est jamais créé dedans |

- **Rien d'existant n'est modifié** : un tableau de bord ou `Délais.md` personnalisé est conservé tel quel. Pour
  revenir au modèle d'origine, déplacer le fichier dans `00 A classer/` puis relancer la commande ci-dessous.
- Une notice liste ce qui a été créé (aussi écrit dans `journal.log`). Rien ne s'affiche si tout est déjà là.
- Ctrl+P → **« Initialiser la structure du coffre »** relance la vérification à tout moment.
- Les noms suivent les réglages (Paramètres → Fallkasten) : un dossier renommé n'est pas recréé
  sous l'ancien nom.
- Plugin en pause : pas de création au démarrage (la commande reste disponible).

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
- Rappels par défaut : **échéance** la veille et le jour même (`[1, 0]`), **audience** la veille (`[1]`).
  Modifiables pour une note dans sa propriété `rappels`, ou pour les nouvelles notes dans Paramètres →
  Fallkasten → Rappels.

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

# Design — flux de données

Principe : **le coffre (Markdown + frontmatter) est la source de vérité.** Chaque propriété a un seul
propriétaire (humain ou plugin, voir `DICTIONNAIRE.md`) ; il n'y a jamais de synchronisation bidirectionnelle.

```
Entrées                         Coffre (vérité)                    Sorties
───────                         ───────────────                    ───────
Outlook EXPORT ──import──▶ 00 A classer ──classer──▶ 10 Dossiers/<dossier>/…
Saisie (notes, commandes) ─────────────────────────────────▶ Agenda/, Correspondance/, …
REDACTES (XML) ──import──▶ dossiers ouverts + Personnes        [prévu]
                                     │
                     metadataCache / vault events (debounce)
                                     ▼
                              plugin : sync()  ──▶ propriétés P (prochaine_audience, prochain_rappel…)
                                     │          ──▶ agenda.ics (racine), calendrier Outlook « Fallkasten », rappels ; tableau de bord Agenda.base (onglet)
                                     │          ──▶ Outlook : brouillon pré-rempli ; envoi constaté → envoye: true
                                     ▼
                         index SQLite (sql.js) [prévu]  ──▶ requêtes/agrégats (soldes, relances)
                         + archive REDACTES lecture seule    ──▶ propriétés P de facturation
```

- **Schéma** : `src/schema.ts` décrit chaque type de note (clés, ordre, origine, valeurs `type.propriété`).
  Les créations (« Nouveau dossier », « Nouvelle procédure », fiches personnes) écrivent toutes les clés, vides si besoin.
- **Modèle** : affaire → 0..n procédures (n° RG, juridiction) ; affaire → 0..n actes (**une note** `Actes/<acte>.md`,
  plus de sous-dossier), chaque acte lié **facultativement** à une procédure (sa propriété `procedure`) ; le fichier
  propre de l'acte (PDF…) est une **pièce** du dossier, liée dans son bordereau. Les pièces appartiennent au dossier
  (un sous-dossier chacune, sans numéro) et peuvent servir **plusieurs actes / procédures** (liens calculés `actes` /
  `procedures`). Le **bordereau** est porté par la note d'acte : liste `pieces` + tableau numéroté du corps.
  Ancien format (sous-dossier `Actes/<acte>/` + note `bordereau`, ou `Procédures/<proc>/Actes/`) : encore lu, pas de
  migration. Détail : `DICTIONNAIRE.md` ; création : `src/pieces.ts` ; bordereau / liens : `src/bordereau.ts`.
- **Fichiers de pièce** : `Pièces/<pièce>/` = `_Piece.md` + fichiers (PDF, images, tableurs…) + conversions déposées par
  d'autres plugins (images → PDF → `*.ocr.json`). Un fichier créé déclenche la synchronisation, qui recalcule
  `fichiers` (`syncPieceFiles`) puis `actes` / `procedures` (`syncPieceActes`, d'après les bordereaux
  des actes) — propriétés P ; `fichier_principal` (H) est proposé par le contrôle.
  Images des dossiers et de « 00 A classer » (PNG, JPEG, WebP) : clic droit ou commande « Pivoter de 90° » (horaire / antihoraire), enregistrée
  à la place de l'original (`src/image-rotate.ts`).
- **Contrôle des propriétés** (`src/checks.ts`, à chaque synchronisation, piloté par `schema.ts` ; hors archives et
  « 00 A classer ») : (1) emplacement : `dossier` / `procedure` = dossier et procédure où se trouve la note,
  `numero_dossier` = préfixe ; (2) générique, tous types : clés absentes, valeurs (`fieldIssues` : obligatoire, liste
  fermée, date, nombre, format), liens (cassé, mauvais dossier source `from`, texte au lieu d'un lien).
  Chaque anomalie porte une correction sûre (`fix`) ou des choix (`choices`) ; elle s'affiche dans un **bandeau en haut
  de la note** (Corriger / liste + Appliquer). Commande « Corriger les propriétés des notes » pour le coffre entier.
- **Interface** (`src/ui/`, un fichier par fonction, interrupteur `UI_CONTROL_ENABLED` dans `ui/index.ts`) :
  pause / reprise (commande + réglage ; en pause : ni section du clic droit, ni bandeaux, ni synchronisation, rappels,
  export, ni retouche de l'interface) et retouches de l'interface d'Obsidian :
  - `menu-hiding.ts` : entrées du clic droit masquées (libellé ou `section:nom`, API interne de Menu) ; exception :
    « Supprimer » natif toujours gardé dans « 10 Dossiers » et son contenu (`inCase`, même avec « * ») ;
  - `explorer-css.ts` : boutons natifs masqués (réglage), « Tout développer / Tout réduire » toujours masqué, fichiers
    masqués (CLAUDE.md, AGENTS.md + réglage) ;
  - `folder-icons.ts` : icônes à la place des numéros des dossiers racine ;
  - `folder-views.ts` + `catalogue-note-bar.ts` : **catalogues** (`src/catalogues.ts`, générique : délais et actions dans
    `60 Documentation/`, matières et actes types (liés : `linkFields`), fiches des 4 sous-dossiers de `40 Personnes/` et de `50 Juridictions/` ;
    contenu de départ par catalogue (`seeds`, créé seulement dans un dossier neuf) ; une note par élément, vue `<dossier>.base` à
    côté du dossier ; création / suppression par les fenêtres génériques ou celles du catalogue, ex. annuaire). Explorateur : notes et
    `.base` masqués (CSS sur `data-path`), clic sur le dossier = vue (Ctrl+clic : nouvel onglet ; sans `.base`, dossier
    ordinaire). Vue : Groupe / Filtre / Propriétés / « + Nouveau » masqués, bouton « Nouveau … » (fenêtre construite
    d'après le schéma). Note : barre retour à la liste / « Supprimer … ». Ajouter un catalogue : voir l'en-tête de
    `src/catalogues.ts` ;
  - `case-view.ts` : « 10 Dossiers » trié de Z à A (`casesReverseSort`) ; dossier ouvert (celui du fichier actif, ou
    du dernier tant qu'un onglet en montre un fichier, un seul à la fois) ; œil (`showAllCases`) qui bascule seul
    (fermé dès qu'un dossier est ouvert, ouvert sinon) ; aucun dossier ouvert → « 10 Dossiers » replié ;
  - `explorer-toolbar.ts` : barre de l'explorateur avant « Révéler automatiquement » : + Nouveau dossier (aussi
    « Créer un nouveau dossier » au clic droit sur « 10 Dossiers », file-menu.ts), recherche approchée (nom, client,
    partie adverse → `_Dossier.md`), œil ;
  - `sidebar-buttons.ts` : boutons pause et Claudian en bas du volet de gauche (ruban à défaut) ;
  - `properties-fold.ts` : propriétés repliées (`propertiesCollapsed`, Alt+P) ; état appliqué au bloc Propriétés de
    chaque note affichée (DOM `.metadata-container`, clic sur son titre) ; un clic manuel tient tant que la même note
    reste affichée ;
  - `main-file-suggest.ts` : suggestion du `fichier_principal` dans les propriétés d'une pièce (`EditorSuggest`,
    fichiers du dossier hors `_Piece.md`) ; propriété détectée par le préfixe `fichier_principal:` (mode source) ou
    l'attribut interne `data-property-key` de `.metadata-property` (panneau) — vérifié par diagnostic.ts / check-obsidian ;
  - `diagnostic.ts` : vérification des éléments internes au démarrage (voir ci-dessous) ;
  - `settings-section.ts` : section « Interface » des réglages.
- **Corps des notes** : minimal, sans tableau de bord, gabarit vide ni phrase d'aide (2026-12-05) — `_Dossier.md` = synthèse
  (`DOSSIER_BODY`), `_Procédure.md` = objet, calendrier, bases Actes et Pièces, note `acte` = contenu (sans titre),
  « ## Pièces » (tableau du bordereau, sans base) et base Correspondance (`ACTE_BODY`). Plugin et import REDACTES écrivent la même
  chose. Anciennes notes : `src/gabarits.ts` (`stripDossierTemplate`) ne retire que ce qui est exactement du gabarit.
- **Vues liées** (`src/vues-liees.ts`, réutilisable) : section `## …` + base intégrée filtrée par
  `file.hasLink(this.file)` (les notes d'un type qui pointent vers la note affichée), recalculée en direct ; rien n'est
  recopié. Fiches de personnes → « Dossiers » (dossiers liés), fiches de juridictions → « Procédures », matières →
  « Actes » (actes types liés), `_Procédure.md` → « Actes » + « Pièces », note `acte` → « Correspondance »
  (`CORRESPONDANCE_DE_L_ACTE`) ; « Pièces » de l'acte = tableau du bordereau, **pas de base** (`withActePieces`),
  note `echeance` → « Correspondance » + « Pièces » (`CORRESPONDANCE_DE_L_ECHEANCE` / `PIECES_DE_L_ECHEANCE`, lien retour
  `echeance` posé sur la pièce/correspondance par « Ajouter une … »). Posées par le corps des fiches créées, par l'import REDACTES (même
  texte) et, sur les notes existantes, par la commande « Mettre à jour les vues liées » (`linkedViews` des catalogues +
  `updateProcedureViews`, `withLinkedView` : remplace la section, garde les annotations ; archives non touchées). Le
  tableau numéroté du bordereau est posé dans « ## Pièces » de l'acte par `withActePieces` (« Communiquer des pièces »).
- **Structure du coffre** (`src/vault-init/`, isolé) : au démarrage (après `healSettings`) et par la commande
  « Initialiser la structure du coffre », crée les dossiers système et leur contenu par défaut s'ils manquent, sans
  jamais rien modifier. `vaultSpec(settings)` (fonction pure) liste les éléments attendus ; les modèles sont de vrais
  fichiers dans `src/vault-init/templates/` (loader esbuild « text »), avec `{{casesFolder}}` / `{{officeFolder}}`.
- **Dépendance Claudian** (`src/claudian.ts`, isolé) : au démarrage, notice si Claudian n'est pas installé, activation
  automatique s'il est désactivé (API interne `enablePluginAndSave`) ; bouton robot = ouverture / fermeture du
  panneau, jamais de désactivation. Le reste du plugin ne dépend pas de Claudian pour fonctionner.
- **Éléments internes d'Obsidian** (tri / repli de l'explorateur, barre de l'explorateur, propriétés, menus, gestion
  des plugins) : vérifiés au démarrage par `src/ui/diagnostic.ts` (notice une fois par changement, `journal.log`,
  commande « Diagnostic de l'interface ») et hors Obsidian par `npm run check-obsidian` (`scripts/check-obsidian.mjs`,
  liste `scripts/obsidian-internals.json`). Toute nouvelle dépendance interne doit être ajoutée aux deux.
- **Coffre → plugin** : lecture seule du frontmatter via `metadataCache`, déclenchée par les événements du coffre
  (`changed`, `delete`, `rename`) et un intervalle ; idempotent.
- **Plugin → coffre** : uniquement les propriétés `P` (via `processFrontMatter`), réécrites seulement si la valeur change.
- **Index SQLite (prévu)** : dérivé, jetable, reconstruit depuis le coffre ; hors synchronisation de fichiers.
  L'archive REDACTES (historique, documents, journaux) y est importée en lecture seule, pas en notes.
- **Jointures** : `numero_dossier`, `numdos_legacy`, `id_redactes` — jamais un chemin de fichier.
- Tableaux de bord : `20 Tableaux de bord/*.base` filtrent sur `type` et les propriétés du dictionnaire.

## Organisation du code et maintenance

```
src/
  main.ts              point d'entrée : assemble les modules, petite interface stable pour les autres
                       (settings, items, anomalies, log, scheduleSync, saveSettings, loadDelais, activateView)
  core/                journal.ts (journal.log), store.ts (data.json : réglages + rappels affichés, réparation
                       et suivi des chemins)
  sync/                index.ts = SyncEngine (événements du coffre, intervalle, propriétés calculées) ;
                       reminders.ts (rappels dus + notices), status-bar.ts, ics-export.ts
  actions/             commands.ts (palette Ctrl+P), file-menu.ts (clic droit « Fallkasten »), case-menu.ts (clic droit
                       dans un dossier : un menu par zone — racine, Actes, Agenda, Correspondance, Facturation, Notes,
                       Pièces, Procédures ; caseZoneOf + ZONE_MENUS),
                       agenda-actions.ts (fait, confirmer, renvoi…), dashboard.ts (tableau de bord d'agenda)
  settings.ts          réglages (valeurs par défaut, réparation des chemins, onglet des réglages)
  schema.ts            schéma des propriétés (voir DICTIONNAIRE.md) ; checks.ts : contrôle et bandeaux
  agenda.ts, dates.ts  agenda, calcul des délais (art. 641 / 642 CPC) ; ics.ts, outlook-calendar.ts : exports
  dossier.ts, procedure.ts, pieces.ts, bordereau.ts, annuaire.ts, notes.ts, classer.ts, import.ts, mail.ts …
  claudian.ts          dépendance au plugin Claudian (isolée)
  vault-init/          structure du coffre (isolée) : index.ts + templates/ (modèles embarqués dans main.js)
  ui/                  interface (voir ci-dessus) ; index.ts = UiControl, feature.ts = contrat UiFeature
test/                  tests des fonctions pures (`npm test`) ; obsidian-stub.ts remplace le module « obsidian »
scripts/               check-obsidian.mjs (+ obsidian-internals.json), run-tests.mjs, windows/ (Outlook)
```

Règles :

- **Une fonction d'interface = un fichier dans `src/ui/`** qui implémente `UiFeature` (`register` / `apply` /
  `dispose`) et lit `ctx.active` (pause). L'ajouter à la liste `features` de `ui/index.ts`.
- **API interne de l'explorateur : uniquement via `src/ui/explorer-api.ts`.** Toute autre dépendance interne
  d'Obsidian (classe CSS, méthode non documentée) s'ajoute à `ui/diagnostic.ts` **et** à
  `scripts/obsidian-internals.json`.
- **Logique pure séparée de l'accès à Obsidian** (ex. `casesFolderItems`, `vaultSpec`, `computeDeadline`,
  `proposeNumbers`) et testée dans `test/`. Un commentaire « (fonction pure, testée) » doit correspondre à un test.
- **`main.ts` reste un assembleur** : une nouvelle fonction va dans le module de son thème (`actions/`, `sync/`,
  `ui/`…) ; une commande s'ajoute dans `actions/commands.ts` (ne jamais changer l'`id` d'une commande existante :
  les raccourcis clavier y sont attachés).
- `npm run build` = vérification TypeScript (src et tests) + tests + empaquetage : un test qui échoue bloque le build.
- Après une mise à jour d'Obsidian : `npm run check-obsidian` (voir `GUIDE_UTILISATEUR.md`).

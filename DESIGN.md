# Design — flux de données

Principe : **le coffre (Markdown + frontmatter) est la source de vérité.** Chaque propriété a un seul
propriétaire (humain ou plugin, voir `src/schema.ts`) ; il n'y a jamais de synchronisation bidirectionnelle.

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
                                     │          ──▶ agenda.ics (racine), calendrier Outlook « alex-app.fr », rappels ; tableau de bord Agenda.base (onglet)
                                     │          ──▶ Outlook : brouillon pré-rempli ; envoi constaté → envoye: true
                                     ▼
                         index SQLite (sql.js) [prévu]  ──▶ requêtes/agrégats (soldes, relances)
                         + archive REDACTES lecture seule    ──▶ propriétés P de facturation
```

- **Schéma** : `src/schema.ts` décrit chaque type de note (clés, ordre, origine, valeurs `type.propriété`).
  Les créations (« Nouveau dossier », « Nouvelle procédure », fiches personnes) écrivent toutes les clés, vides si besoin.
- **Modèle** : affaire → 0..n procédures (n° RG, juridiction) ; affaire → 0..n actes (**un dossier** `Actes/<acte>/` :
  `_Acte.md` propriétés + contenu, `Bordereau des pièces.md`, `Correspondances.md`, fichier propre), chaque acte lié
  **facultativement** à une procédure (sa propriété `procedure`) ; le fichier propre (PDF…, même nom que le dossier ;
  pas une pièce, non numéroté). Les pièces appartiennent au dossier
  (un sous-dossier chacune, sans numéro) et peuvent servir **plusieurs actes / procédures** (liens calculés `actes` /
  `procedures`). Le **bordereau** est la note `Bordereau des pièces.md` du dossier d'acte (liste `pieces` + tableau
  numéroté « ## Pièces »), créée vide à la création de l'acte.
  Détail : `src/schema.ts` ; création : `src/pieces.ts` ; bordereau / liens : `src/bordereau.ts`.
- **Fichiers de pièce** : `Pièces/<pièce>/` = `_Piece.md` + fichiers (PDF, images, tableurs…) + conversions déposées par
  d'autres plugins (images → PDF → `*.ocr.json`). Un fichier créé déclenche la synchronisation, qui retire les
  anciennes propriétés `fichiers` / `formats` / `ocr` (`syncPieceFiles`) puis recalcule `actes` / `procedures`
  (`syncPieceActes`, d'après les bordereaux des actes) — propriétés P ; `fichier_principal` (H), seul lien vers le
  fichier de la pièce, est proposé par le contrôle.
  Images des dossiers et de « 00 A classer » (PNG, JPEG, WebP) : clic droit ou commande « Pivoter de 90° » (horaire / antihoraire), enregistrée
  à la place de l'original (`src/image-rotate.ts`).
- **Contrôle des propriétés** (`src/checks.ts`, à chaque synchronisation, piloté par `schema.ts` ; hors archives et
  « 00 A classer ») : (1) emplacement : `dossier` / `procedure` = dossier et procédure où se trouve la note,
  `numero_dossier` = préfixe ; (2) générique, tous types : clés absentes, valeurs (`fieldIssues` : obligatoire, liste
  fermée, date, nombre, format), liens (cassé, mauvais dossier source `from`, texte au lieu d'un lien).
  Les résultats sont gardés en mémoire par affaire (`CheckCache`) : une note modifiée dans une affaire ne fait
  recontrôler que cette affaire ; tout le coffre est recontrôlé au démarrage, à l'intervalle, en manuel, après une
  pause ou quand une note hors affaire change (personnes, juridictions, agenda du cabinet).
  Chaque anomalie porte une correction sûre (`fix`) ou des choix (`choices`) ; elle s'affiche dans un **bandeau en haut
  de la note** (Corriger / liste + Appliquer). Commande « Corriger les propriétés des notes » pour le coffre entier.
- **Interface** (`src/ui/`, un fichier par fonction, interrupteur `UI_CONTROL_ENABLED` dans `ui/index.ts`) :
  pause / reprise (commande + réglage ; en pause : ni section du clic droit, ni bandeaux, ni synchronisation, rappels,
  export, ni retouche de l'interface) et retouches de l'interface d'Obsidian :
  - `context-menu.ts` : présentation du clic droit des fichiers et dossiers, en un seul module — section « alex-app.fr »
    (titre, placement en haut ; ses entrées viennent de `actions/file-menu.ts`), masquage par règle fixe des entrées
    d'Obsidian (restent `KEPT_NATIVE` FR / EN et « Supprimer » dans « 10 Dossiers » et « 00 A classer », pas sur ces dossiers eux-mêmes (`keepsNativeDelete`) ; séparateurs jamais retirés), puis,
    menu dessiné, un séparateur `.menu-separator` de chaque côté de la section (`separatorFix`) ; menu de l'éditeur
    intact ; Alt + clic droit : menu complet ; API interne de Menu ;
  - `explorer-css.ts` : boutons natifs masqués (réglage), « Tout développer / Tout réduire » toujours masqué, fichiers
    masqués (CLAUDE.md, AGENTS.md + réglage) ;
  - `folder-icons.ts` : icônes à la place des numéros des dossiers racine ;
  - `folder-views.ts` + `catalogue-note-bar.ts` : **catalogues** (`src/catalogues.ts`, générique : délais et actions dans
    `60 Documentation/`, matières et actes types (liés : `linkFields`), fiches des 4 sous-dossiers de `40 Personnes/` et de `60 Documentation/Juridictions/` ;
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
    partie adverse → `_Dossier.md`, puis volet de gauche ouvert et affaire dépliée : `expandFolder`), œil ;
  - `sidebar-buttons.ts` : boutons pause et assistant (Copilot) en bas du volet de gauche (ruban à défaut) ; deux boutons natifs
    de cette zone détournés (capture du clic ; en pause ou API absente : comportement natif) : Paramètres (engrenage,
    icône `lucide-settings`) → réglages sur l'onglet alex-app.fr (API interne `app.setting`) ; Aide (?, icône `help`) →
    guide utilisateur du plugin dans une fenêtre (`guide-modal.ts`, GUIDE_UTILISATEUR.md lu par l'adaptateur du coffre,
    rendu par MarkdownRenderer) ;
  - `properties-fold.ts` : propriétés repliées (`propertiesCollapsed`, Alt+P) ; état appliqué au bloc Propriétés de
    chaque note affichée (DOM `.metadata-container`, clic sur son titre) ; un clic manuel tient tant que la même note
    reste affichée ;
  - `main-file-suggest.ts` : suggestion du `fichier_principal` dans les propriétés d'une pièce (`EditorSuggest`,
    fichiers du dossier hors `_Piece.md`) ; propriété détectée par le préfixe `fichier_principal:` (mode source) ou
    l'attribut interne `data-property-key` de `.metadata-property` (panneau) — vérifié par diagnostic.ts / check-obsidian ;
  - `acte-header.ts` : outils de l'en-tête des notes d'acte, dans l'ordre [Word] [PDF] [baguette] (export, `src/export/` ;
    modèles d'actes, `src/modeles.ts`) — une seule fonction car `addAction` ajoute à gauche : ordre stable ;
  - `person-picker-buttons.ts` : bouton d'autocomplétion sur chaque ligne du panneau Propriétés dont la propriété
    renvoie à des fiches (`from`), à un catalogue (`valuesCatalogue`), à un réglage (`valuesSetting`) ou à une liste
    d'au moins 5 valeurs — liste DÉDUITE DU SCHÉMA (`suggestFields`, `src/person-picker.ts` : une seule fenêtre de
    suggestions, exceptions dans `OPTIONS` : rôle filtré, exclusion, création de fiche) ; toute note de type connu ;
    commandes « Choisir une valeur… » et « Dossier : choisir … » ; observateur limité au bloc Propriétés ;
  - `acte-folder-click.ts` : clic sur un dossier d'acte de l'explorateur → `_Acte.md` ouvert et dossier déplié
    (Ctrl+clic : nouvel onglet ; la flèche replie / déplie comme d'habitude) ;
  - `diagnostic.ts` : vérification des éléments internes au démarrage (voir ci-dessous) ;
  - `settings-section.ts` : section « Interface » des réglages.
- **Corps des notes** : minimal, sans tableau de bord, gabarit vide ni phrase d'aide (2026-12-05) — `_Dossier.md` = synthèse
  (`DOSSIER_BODY`), `_Procédure.md` = objet, calendrier, bases Actes et Pièces, `_Acte.md` = contenu (sans titre) + lien
  fichier propre (`ACTE_BODY`), `Bordereau des pièces.md` = « ## Pièces » (tableau), `Correspondances.md` = base. Plugin et
  import REDACTES écrivent la même chose. Anciennes notes : `src/gabarits.ts` (`stripDossierTemplate`) ne retire que ce qui est exactement du gabarit.
- **Vues liées** (`src/vues-liees.ts`, réutilisable) : section `## …` + base intégrée filtrée par
  `file.hasLink(this.file)` (les notes d'un type qui pointent vers la note affichée), recalculée en direct ; rien n'est
  recopié. Fiches de personnes → « Dossiers » (dossiers liés), fiches de juridictions → « Procédures », matières →
  « Actes » (actes types liés), modèles d'actes → « Actes liés » (actes citant le modèle, propriété facultative
  `modele`), actes types → « Modèles » (modèles citant l'acte type, propriété facultative `acte_type` des notes
  `documentation` de `modelesFolder`), `_Procédure.md` → « Actes » + « Pièces », `Correspondances.md` (dossier d'acte) → base
  correspondance ciblant `_Acte.md` (`correspondanceDeLActe`, `file.hasLink("[[…/_Acte]]")`) ; « Pièces » du bordereau = tableau, **pas de base** (`withActePieces`),
  note `echeance` → « Correspondance » + « Pièces » (`CORRESPONDANCE_DE_L_ECHEANCE` / `PIECES_DE_L_ECHEANCE`, lien retour
  `echeance` posé sur la pièce/correspondance par « Ajouter une … »). Posées par le corps des fiches créées, par l'import REDACTES (même
  texte) et, sur les notes existantes, par la commande « Mettre à jour les vues liées » (`linkedViews` des catalogues +
  `updateProcedureViews` + `updateModeleViews`, `withLinkedView` : remplace la section, garde les annotations ; archives non touchées). Le
  tableau numéroté du bordereau est posé dans « ## Pièces » de la note `Bordereau des pièces.md` par `withActePieces`
  (« Communiquer des pièces »). `existingNumbers` et `syncPieceActes` lisent la note bordereau du dossier d'acte
  (`bordereauTarget` = `Bordereau des pièces.md`).
- **Structure du coffre** (`src/vault-init/`, isolé ; emplacements fixes : `src/arborescence.ts`) : au démarrage et par la commande
  « Initialiser la structure du coffre », crée les dossiers système et leur contenu par défaut s'ils manquent, sans
  jamais rien modifier ; ce qui est créé n'est que journalisé (pas de notice ; notice seulement en cas d'échec, ou un
  résumé d'une ligne pour la commande). `vaultSpec(settings)` (fonction pure) liste les éléments attendus ; les modèles sont de vrais
  fichiers dans `src/vault-init/templates/` (loader esbuild « text »), avec `{{casesFolder}}` / `{{officeFolder}}`.
  Type « nombre » des propriétés numériques du schéma dans le panneau Propriétés (`ensurePropertyTypes`, à chaque
  démarrage, API interne `metadataTypeManager`).
  Réglages d'Obsidian dont le plugin dépend (`VAULT_CONFIG` : « Détecter tous les types de fichiers », pour voir les
  `.docx` exportés et les `.msg`) : appliqués **une fois par coffre** au démarrage (`vaultConfigApplied` dans data.json :
  désactivé ensuite par l'utilisateur, il n'est pas réimposé) et **à chaque** commande ; API interne
  `vault.getConfig` / `setConfig` via `core/obsidian-internals.ts` (diagnostic `vault.config`, check-obsidian `setConfig`).
- **Dépendances Copilot et Templater** (`src/dependencies.ts`, isolé, générique : liste `DEPENDENCIES`, une ligne par
  dépendance) : au démarrage, si l'une manque ou est désactivée, **fenêtre de confirmation** : dépendance absente →
  sa page dans la boutique s'ouvre (`obsidian://show-plugin`), l'utilisateur l'installe lui-même (un plugin de la
  boutique ne doit pas installer ses dépendances : Developer policies d'Obsidian) ; dépendance désactivée →
  activation (`enablePluginAndSave`, état revérifié après l'appel). Refus ou échec : notice
  persistante par dépendance (clic : page de la boutique `obsidian://show-plugin`). **Surveillance** (intervalle
  enregistré, 3 s) : dès que les deux sont opérationnelles, y compris après installation / activation manuelle, les
  avertissements sont retirés, la fenêtre fermée et la reprise journalisée. **Le plugin n'est jamais bloqué** : agenda,
  rappels, synchronisation et contrôles fonctionnent sans les dépendances ; en pause, aucune vérification au démarrage.
  `src/copilot.ts` : bouton robot = ouverture / fermeture du panneau « Copilot Chat » (`copilot-agent-chat-view`),
  jamais de désactivation (réactivation via le gestionnaire si besoin) ; réglages de Copilot lus seulement (agent
  choisi, chemin de Claude Code : Copilot ne relit pas son data.json et l'écraserait). `src/templater.ts` : identifiant et vérifications. **Templater est obligatoire** : il sert
  aux modèles d'actes (ex. l'assignation, voir « Modèles d'actes ») ; les variables `{{…}}` des fiches y sont
  résolues par le plugin (assistant « baguette »).
- **Modèles d'actes** (`src/modeles.ts` ; outil `ui/acte-header.ts`) : outil « baguette » (wand-2) dans l'en-tête
  de `_Acte.md`, à côté d'« Éditer » (commande « Appliquer un modèle à l'acte ») : choix d'une note du dossier du
  dossier `modelesFolder` (`60 Documentation/Modèles/Actes/`), confirmation, puis **remplacement du corps** de
  l'acte (frontmatter conservé verbatim) + **lien facultatif `modele`** posé sur l'acte (`from: "modeles"` :
  contrôlé vers `modelesFolder`, comme les matières et leurs actes types). Le modèle affiche ses actes : section
  « Actes liés » (`ACTES_DU_MODELE`, vue liée), posée à la création du modèle et par `updateModeleViews`
  (« Mettre à jour les vues liées ») ; `templateBody` la retire du corps appliqué (jamais copiée dans l'acte). Le
  modèle peut citer son acte type : `acte_type` facultatif (schéma `documentation`, `from: "actes"` → `actesFolder`),
  choisi à la création (`NewModeleModal`, liste des codes du catalogue) ; l'acte type affiche ses modèles
  (`MODELES_LIES`, `linkedViews` du catalogue des actes types). Le corps du modèle = sa note sans frontmatter ; variables d'identité
  (`identityValues` : civilité, prénom, nom, `ne_le` accord né/née, date de naissance en toutes lettres selon la
  langue (`formatDateLong`), ville et région de naissance — département sinon pays, nationalité, profession,
  domicile) résolues depuis les fiches client (`client`) et partie adverse (`partie_adverse`, préfixe `adverse_`)
  liées par `_Dossier.md` ; une variable sans valeur reste en place (notice). Variables résolues par le plugin
  (fonctions pures testées) ; Templater, obligatoire, sert aux modèles. Création : clic droit sur le dossier des
  modèles → « Nouveau modèle d'acte … » ou commande « Nouveau modèle d'acte » (`NewModeleModal` : nom + nature,
  note `type: documentation` ouverte, avec sa section « Actes liés »).
- **Export des actes en Word / PDF** (`src/export/`) : icônes Word et PDF de
  l'en-tête de `_Acte.md` (commandes « Exporter l'acte en Word / en PDF »). Choix du **modèle Word du cabinet** à chaque
  export (`.docx` / `.dotx` du dossier `presentationsFolder` = `60 Documentation/Modèles/Présentations/`, dernier
  utilisé en tête, « Sans modèle » = modèle intégré `default-template.ts`). Chaîne : `prepare.ts` (frontmatter, lien
  « Fichier de l'acte », `%%…%%` retirés ; ligne de seuls espaces → paragraphe vide ; variables `{{…}}` restantes →
  confirmation) → `MarkdownRenderer.render` → `walk.ts` (DOM → représentation intermédiaire `model.ts` ; premier titre
  centré → style « Title ») → `docx-fill.ts` (JSZip : **corps du modèle remplacé**, dernière `sectPr` conservée, donc
  en-têtes / pieds / « Page X sur Y » / marges du modèle intacts ; styles retrouvés par leur **nom** interne, repli
  signalé) → PDF éventuel (`pdf.ts`, premier disponible, le suivant si échec) : **Word** (Windows : présence lue dans le
  registre, `scripts/windows/word-pdf.ps1` ; macOS : `scripts/macos/word-pdf.applescript` par `osascript`, fichiers
  temporaires dans le conteneur de Word), **LibreOffice** (profil isolé ; dossier temporaire supprimé), sinon **rendu
  simplifié** confirmé par l'utilisateur (`pdf-html.ts` : HTML d'après le modèle — `@page`, boîtes de marge pour
  en-tête / pied et « Page X sur Y », papier à en-tête en page 1 — imprimé par `pdf-electron.ts`, API interne
  `window.electron.remote`, diagnostic `electron.remote`). Sortie dans le dossier de l'acte :
  `<acte> (projet).docx|.pdf` (`naming.ts`, jamais le fichier propre de l'acte ; remplacement après confirmation ;
  limite Windows de 260 caractères). L'acte n'est jamais modifié. Fonctions pures testées : `test/export.test.ts`.
- **Langue** (`src/locale.ts`, isolé) : locale d'Obsidian (Paramètres → À propos → Langue ; clé interne `language` du
  localStorage, à défaut `navigator.language`, à défaut « fr »), détectée au démarrage (`setAppLocale` dans `main.ts`).
  Le format des dates (`formatDate`, `formatDateLong`, `weekdayName` — `Intl`, « 1er » du mois en français) et les
  tris (`localeCompare(…, appLocale())`) l'utilisent : le code est localisable. Textes de l'interface : français pour
  l'instant (localisation ultérieure) ; jours fériés et règles de délai : droit français, indépendants de la langue.
- **Éléments internes d'Obsidian** (tri / repli de l'explorateur, barre de l'explorateur, propriétés, menus, gestion
  des plugins) : vérifiés au démarrage par `src/ui/diagnostic.ts` (notice une fois par changement, `journal.log`,
  commande « Diagnostic de l'interface ») et hors Obsidian par `npm run check-obsidian` (`scripts/check-obsidian.mjs`,
  liste `scripts/obsidian-internals.json`). Toute nouvelle dépendance interne doit être ajoutée aux deux.
- **Coffre → plugin** : lecture seule du frontmatter via `metadataCache`, déclenchée par les événements du coffre
  (`changed`, `delete`, `rename`) et un intervalle ; idempotent.
- **Plugin → coffre** : uniquement les propriétés `P` (via `processFrontMatter`), réécrites seulement si la valeur change.
- **Index SQLite (prévu)** : dérivé, jetable, reconstruit depuis le coffre ; hors synchronisation de fichiers.
  L'archive REDACTES (historique, documents, journaux) y est importée en lecture seule, pas en notes.
- **Jointures** : `numero_dossier` — jamais un chemin de fichier.
- Tableaux de bord : `20 Tableaux de bord/*.base` filtrent sur `type` et les propriétés du schéma.

## Glossaire : les quatre sortes de « modèles »

| Terme | Ce que c'est | Où | Code |
|---|---|---|---|
| **Modèle d'acte** | Note Markdown dont le corps remplace celui d'un `_Acte.md` (baguette), variables `{{prenom}}`… | `60 Documentation/Modèles/Actes/` (`modelesFolder`, src/arborescence.ts) | `src/modeles.ts`, `ui/acte-header.ts` |
| **Modèle Word** (présentation) | Fichier `.docx` / `.dotx` du cabinet : papier à en-tête, pied de page, styles ; son corps est remplacé à l'export | `60 Documentation/Modèles/Présentations/` (`presentationsFolder`, src/arborescence.ts) ; `Standard.docx` anonyme livré avec un dossier neuf (src/vault-init/templates/) | `src/export/` (`docx-fill.ts`, `template-reader.ts`) |
| **Gabarit** (corps de note) | Texte de départ des notes créées par le plugin (`DOSSIER_BODY`, `ACTE_BODY`…) ; anciens gabarits retirés des vieilles notes | dans le code | `src/gabarits.ts`, `src/pieces.ts`, `src/dossier.ts`… |
| **Templater** | Plugin tiers, **obligatoire** : modèles d'actes (ex. assignation) | plugin Obsidian | `src/templater.ts`, `src/dependencies.ts` |

Les **modèles du coffre** (`src/vault-init/templates/*.base`, `*.md`) sont encore autre chose : le contenu par défaut
des dossiers système, créé par « Initialiser la structure du coffre ».

## Organisation du code et maintenance

```
src/
  main.ts              point d'entrée : assemble les modules, petite interface stable pour les autres
                       (settings, items, anomalies, log, scheduleSync, saveSettings, loadDelais, activateView)
  core/                journal.ts (journal.log), store.ts (data.json : réglages + rappels affichés + état mémorisé —
                       `state` : dernier modèle Word, réglages d'Obsidian appliqués, signature du diagnostic —,
                       sans les emplacements du coffre), obsidian-internals.ts (API interne d'Obsidian), process.ts
                       (programmes externes), paths.ts (chemins sur le disque)
  sync/                index.ts = SyncEngine (événements du coffre, intervalle, propriétés calculées) ;
                       reminders.ts (rappels dus + notices), status-bar.ts, ics-export.ts
  actions/             commands.ts (palette Ctrl+P), file-menu.ts (clic droit « alex-app.fr »), case-menu.ts (clic droit
                       dans un dossier : un menu par zone — racine, Actes, Agenda, Correspondance, Facturation, Notes,
                       Pièces, Procédures ; caseZoneOf + ZONE_MENUS),
                       agenda-actions.ts (fait, confirmer, renvoi…), dashboard.ts (tableau de bord d'agenda)
  settings.ts          réglages (valeurs par défaut, onglet des réglages)
  arborescence.ts      emplacements fixes des dossiers système du coffre (dictionnaire isolé, comme AGENTS.md)
  schema.ts            schéma des propriétés (référence) ; checks.ts : contrôle et bandeaux
  agenda.ts, dates.ts  agenda, calcul des délais (art. 641 / 642 CPC) ; calendar-events.ts : événements communs,
                       mis en forme par ics.ts (agenda.ics) et outlook-calendar.ts (calendrier Outlook)
  locale.ts            langue d'Obsidian (détection au démarrage ; format des dates, tris)
  export/              export des actes en Word / PDF (modèle Word du cabinet)
  dossier.ts, procedure.ts, pieces.ts, bordereau.ts, modeles.ts, annuaire.ts, notes.ts, classer.ts, import.ts, mail.ts …
  anonymisation/       bac à sable : index.ts (clic droit Anonymiser / Dé-anonymiser), redactor.ts (session stella,
                       noms ajoutés, variantes de casse), core.ts (logique pure, testée), stella.ts (moteur
                       @stll/anonymize-wasm INTÉGRÉ à main.js avec ses dictionnaires, chargé au premier usage :
                       scripts/esbuild-stella-wasm.mjs ; .wasm et dictionnaires compressés (brotli) dans main.js,
                       décompressés au premier usage : main.js lu et compilé à chaque lancement, 28 → 12 Mo ;
                       mêmes archives chiffrées que l'ancien moteur natif)
  juridictions/        annuaire officiel des juridictions (Service-Public.fr) : annuaire-officiel.ts (requêtes, correspondance
                       des champs, ville, horaires, ressort des cours ; fonctions pures) ; import.ts (recherche, import
                       d'un département, fiches complétées sans rien écraser) ; judilibre-codes.ts (code Judilibre d'une
                       cour d'appel d'après sa ville ; celui d'un tribunal judiciaire venait de PISTE, laissé vide ;
                       testé : test/judilibre-codes.test.ts)
  desktop-inbox.ts     dossier « A classer Alex » du Bureau : import de chaque fichier en pièce à classer dans
                       « 00 A classer » (numérisée), originaux déplacés dans « Importés », classement vers Pièces/ ;
                       desktop-inbox-path.ts (emplacement, sans dépendance : importé par les réglages)
  dependencies.ts      dépendances Copilot / Templater (détection, installation, activation, surveillance ; isolé)
  copilot.ts           panneau de l'assistant (Copilot, agent Claude Code) : bouton robot, ouverture dans un
                       onglet pour la configuration initiale, lecture de l'agent choisi ; copilotConfig testée
  assistant-check.ts   liste de vérification de l'assistant (Copilot, Claude Code, compte Claude, agent Claude,
                       outils juridiques ; fonction pure testée) ; affichée par ui/assistant-panel.ts dans
                       l'assistant de configuration (étape 6) et les réglages
  auth/                compte alex-app.fr (PLAN-auth.md) : config.ts (adresses production / locale, ressources ocr et
                       mcp, client alex-desktop), jose.ts (base64url, empreinte RFC 7638, ath, preuve DPoP ES256 par
                       WebCrypto), pkce.ts (PKCE S256, state, page de consentement, contrôle du retour),
                       credentials.ts (clé DPoP + jeton de rafraîchissement, stockages injectés) ; sans « obsidian »,
                       testé (test/auth.test.ts). storage.ts : clé non exportable dans IndexedDB, jeton dans les
                       secrets d'Obsidian (app.secretStorage, 1.11.4+ ; avant : IndexedDB, repris ensuite), nommés par state.authDeviceId (un appareil
                       par coffre) ; jetons d'accès en mémoire seulement. token-client.ts (point de jeton : échange,
                       rafraîchissement, révocation, nonce DPoP ; transport injecté, testé), loopback.ts (retour sur
                       127.0.0.1:<port libre>/callback, module http de Node, testé), session.ts (ServiceTokens : un
                       jeton d'accès par service, renouvelé 30 s avant l'expiration ou sur 401, une seule file de
                       rafraîchissement (rotation : jamais deux en parallèle), invalid_grant → identifiants effacés ;
                       ServiceClient : Authorization DPoP + preuve avec ath, nonce par service, 401 → un nouvel essai,
                       403 insufficient_scope → AuthError ; testés), index.ts = Account (connexion par le navigateur
                       du système, état, déconnexion, fetch(service, chemin) pour les services, rafraîchissement au
                       démarrage ; réglages et commandes)
  backup/              sauvegarde chiffrée et synchronisation (BACKUP-SPEC.md, BACKUP-CRYPTO.md, BACKUP-PLAN.md) ;
                       chiffrement de bout en bout, le serveur ne voit ni noms, ni chemins, ni contenus.
                       crypto/ (primitives, enc(), CBOR strict, HKDF par époque, ECIES, trousseau, objets, métadonnées,
                       chaîne des commits, phrase BIP-39 française, appairage ; vecteurs partagés avec l'API) ;
                       api.ts (client /backup/v1, transport injecté) ; mirror.ts (création, ouverture, trousseau
                       vérifié avant usage) ; join.ts (phrase de récupération, appairage) ; rotation.ts (rotation après
                       révocation, lot de rechiffrement) ; local-index.ts (index local chiffré, relu sous les clés des
                       époques précédentes) ; push.ts (Pusher : plan, envois en parallèle, confirmation par lot,
                       commit chaîné, suppressions massives) ; pull.ts (Puller : journal vérifié — chaîne, citations,
                       recul —, application ordonnée, fusion des conflits, retour en arrière, quarantaine) ;
                       merge.ts (fusion champ par champ, nom des copies de conflit) ; compare.ts, decisions.ts,
                       guards.ts, exclusions.ts, names.ts, schedule.ts (fonctions pures, testées) ; controller.ts
                       (BackupController : événements du coffre, cycle d'envoi, relevé des 10 minutes, rotation,
                       rechiffrement, révocation) ; storage.ts (clé d'appareil non exportable et index dans
                       IndexedDB) ; obsidian-io.ts, system.ts, ui.ts, ui-join.ts (réglages, assistants, postes reliés).
                       Tests : test/backup-*.test.ts contre un faux serveur (test/backup-fake.ts) ; essais réels
                       contre l'API, Postgres et Garage : `npm run e2e:backup` (scénario, en CI) et
                       `E2E_ENTRY=load npm run e2e:backup` (mesure de charge)
  opencode-mcp.ts      outils juridiques pour l'agent OpenCode (modèle compatible OpenAI : Mistral…) : programme
                       opencode de Copilot, `opencode mcp auth alex` (pseudo-terminal / console), état par
                       `opencode mcp list` ; fonctions pures testées (test/opencode-config.test.ts)
  vault-init/opencode-config.ts  protections et serveur « Alex » pour OpenCode : .opencode/opencode.json (règles
                       `permissions` d'OpenCode 2 à la racine et dans les agents build / copilot-build ; règles du
                       plugin mémorisées dans state.opencodeRules ; fusion pure, testée)
  assistant-mcp.ts     outils juridiques de l'assistant sans terminal : programme claude de Copilot
                       (agentMode.claudeCli.path, sinon PATH), serveur « Alex » déclaré dans la portée
                       LOCALE de Claude Code (pas d'approbation, impossible dans Copilot), connexion par
                       `claude mcp login` (exige un terminal : pseudo-terminal `script` sur Linux / macOS, adresse
                       ouverte par le plugin ; console `start /wait` sur Windows), état par `claude mcp get` ;
                       fonctions pures testées
                       (test/assistant-mcp.test.ts) ; compte Claude par `claude auth status --json`
  vault-init/mcp-config.ts  serveurs MCP de .mcp.json (fusion pure, testée) : entrée « Alex » (mcp.alex-app.fr,
                       sans secret, client OAuth alex-assistant ; assistantMcpEntry testée)
  vault-init/claude-permissions.ts  restriction de l'assistant au bac à sable : règles deny de .claude/settings.json du
                       coffre (dossiers hors 15 Bac à sable / 60 Documentation, .obsidian) + section d'AGENTS.md
                       (templates/AGENTS-bac-a-sable.md) ; règles du plugin mémorisées (state.claudeRules)
  suggest.ts           autocomplétion commune : recherche (suggestNames, sans casse ni accents, début de mot
                       d'abord), champ texte (ListSuggest) et champ de choix à la place d'une liste déroulante longue
                       (addSuggestField) : dossier (nouvelle procédure, courriel, classement), nature d'acte, acte type,
                       matière, juridiction, rôle du client ; fonctions pures testées
  vault-init/skills.ts skills de l'assistant : source éditable 60 Documentation/Agent/Skills/<nom>/ (skills du
                       plugin, modèles vault-init/templates/skills/, mises à jour tant qu'intactes : state.skillHashes),
                       copiées dans .claude/skills/ et .opencode/skills/ (Copilot 4.2 : une skill n'est proposée à un
                       agent que si elle est dans son dossier ; OpenCode déduplique par nom ; marque .alex-app-copie,
                       copies orphelines retirées), au démarrage et 10 s après une modification ; syncPlan testée
  templater.ts         identifiant Templater + vérifications (isolé) ; modèles d'actes : modeles.ts
  vault-init/          structure du coffre (isolée) : index.ts + templates/ (modèles embarqués dans main.js)
  ui/                  interface (voir ci-dessus) ; index.ts = UiControl, feature.ts = contrat UiFeature
test/                  tests des fonctions pures (`npm test`) ; obsidian-stub.ts remplace le module « obsidian »
scripts/               check-obsidian.mjs (+ obsidian-internals.json), run-tests.mjs, windows/ (Outlook)
```

Règles :

- **Une fonction d'interface = un fichier dans `src/ui/`** qui implémente `UiFeature` (`register` / `apply` /
  `dispose`) et lit `ctx.active` (pause). L'ajouter à la liste `features` de `ui/index.ts`.
- **API interne d'Obsidian : uniquement via `src/core/obsidian-internals.ts`** (gestionnaire des plugins, commandes,
  réglages du coffre, fenêtre des réglages, Electron, menus, éditeur, `view.file`, langue), **et `src/ui/explorer-api.ts` pour l'explorateur**.
  Chaque élément a sa fonction `has…()` appelée par `ui/diagnostic.ts`, et une entrée dans
  `scripts/obsidian-internals.json`. Les classes CSS internes restent près de leur fonction, vérifiées de la même façon.
- **Programmes externes : `src/core/process.ts`** (`runProcess`, `runOrThrow` : jamais de shell, délai, sortie
  d'erreur) ; **chemins du coffre sur le disque : `src/core/paths.ts`** (`vaultBasePath`, `absPath`).
- **Logique pure séparée de l'accès à Obsidian** (ex. `casesFolderItems`, `vaultSpec`, `computeDeadline`,
  `proposeNumbers`) et testée dans `test/`. Un commentaire « (fonction pure, testée) » doit correspondre à un test.
- **`main.ts` reste un assembleur** : une nouvelle fonction va dans le module de son thème (`actions/`, `sync/`,
  `ui/`…) ; une commande s'ajoute dans `actions/commands.ts` (ne jamais changer l'`id` d'une commande existante :
  les raccourcis clavier y sont attachés).
- `npm run build` = vérification TypeScript (src et tests) + références de la documentation (`scripts/check-doc-refs.mjs` :
  un fichier cité dans un commentaire ou un .md doit exister) + tests + empaquetage : une erreur bloque le build. Même
  commande en intégration continue (GitHub Actions, `.github/workflows/build.yml`).
- `npm run smoke-export` : essai de bout en bout de l'export (acte d'exemple → modèle Word du coffre ou `--builtin` →
  XML vérifié → PDF par LibreOffice s'il est installé). À lancer après une modification de `src/export/` ou du modèle.
- Après une mise à jour d'Obsidian : `npm run check-obsidian` (voir `GUIDE_UTILISATEUR.md`).

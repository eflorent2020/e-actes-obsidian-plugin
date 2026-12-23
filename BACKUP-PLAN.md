# Plan de développement — Sauvegarde et multi-appareil e-actes.app

Réalise `BACKUP-SPEC.md` (v2.9) et `BACKUP-CRYPTO.md` (relu). Trois dépôts sont concernés : le plugin
(`e-actes-obsidian-plugin`), l'API et le site (`e-actes.app`), et l'exploitation (buckets S3, secrets, supervision).
Les décisions préalables (hébergeur compatible S3, volume par compte, pas de phrase de passe mais appairage et phrase
de récupération BIP-39, emplacement des vecteurs de test, environnements) sont consignées dans `BACKUP-SPEC.md` section 11 ; il n'y a pas de phase préparatoire.

## Principes

- **Phases livrables** : chaque phase se termine par du code fusionné dans `develop` (gitflow : une branche et une PR
  par lot, CI verte), testé, et sans effet pour les utilisateurs tant que la fonction est fermée.
- **Fonction fermée jusqu'à la bêta** : la ressource OAuth `https://api.e-actes.app/backup` n'est accordée qu'aux comptes
  d'une liste de bêta (rôle `BACKUP_BETA`) ; dans le plugin, la section « Sauvegarde » n'apparaît que si le compte y
  a droit. Une release du plugin ou de l'API peut donc partir à tout moment sans exposer une fonction inachevée.
- **Sécurité avant fonction** : l'implémentation du protocole et ses vecteurs de test croisés précèdent tout code de
  synchronisation (phase 1) ; la détection d'un retour en arrière, la quarantaine et les confirmations sur le site
  (phase 5) précèdent toute bêta avec de vrais dossiers.
- **Tests** : fonctions pures du plugin testées (règle du projet : complexité cognitive > 5, ou expression régulière) ;
  tests d'intégration de l'API sur PostgreSQL réel (Testcontainers) et sur un S3 réel (Garage) ; un essai de bout en
  bout (deux coffres, un bucket) dans l'intégration continue dès la phase 4.
- **Jamais de vrai dossier client** dans les tests, les vecteurs ou la bêta interne : coffres d'exemple fictifs.

## Vue d'ensemble

| Phase | Objet | Dépôts | Taille | Sortie |
|---|---|---|---|---|
| 1 | Protocole cryptographique et vecteurs croisés | plugin, API | L | `crypto.ts` + équivalent Java, vecteurs |
| 2 | Fondations serveur | API, exploitation | M | ressource `backup`, tables, quota du compte, S3 (Garage), miroir et trousseau |
| 3 | Envoi | plugin, API | L | un appareil sauvegarde tout son coffre |
| 4 | Réception et multi-appareil | plugin, API | L | deux appareils synchronisés ; reconstitution sur un poste neuf |
| 5 | Conflits et garde-fous | plugin, API, site | L | **bêta interne** (coffres fictifs) |
| 6 | Appareils et révocation | plugin, API | M | rotation d'époque, rechiffrement |
| 7 | Espace du compte et offre | site, API | M | page « Mon compte », alertes, quotas de l'offre |
| 8 | Durcissement et lancement | tous | M | **bêta cabinets**, puis ouverture |

Tailles indicatives : M ≈ deux à trois semaines, L ≈ trois à cinq semaines pour une personne. Les phases 1 et 2
peuvent avancer en parallèle ; ensuite, l'ordre est imposé par les dépendances.

## Phase 1 — Protocole cryptographique et vecteurs croisés

**Objectif** : une implémentation du protocole, sans réseau, identique octet à octet en TypeScript et en Java.

- **Plugin** (`src/backup/crypto/`, fonctions pures) : encodage à longueurs préfixées, encodeur et décodeur CBOR du
  profil (décodage strict par réencodage), dérivations HKDF par étiquette, phrase de récupération (encodage
  BIP-39 avec la liste française officielle, saisie par préfixes de quatre lettres sans accents, dérivation de la clé
  de secours P-256), enveloppes (secours, appareil ; ECIES P-256), appairage (`K_pair`, `tag`), trousseau (en-tête,
  tag), objet (`K_obj`, format `0x01`), métadonnées (liaison des champs visibles), maillon et vérification de chaîne,
  `contentMac`.
- **API** (`app.eactes.api.backup.crypto`, tests seulement côté API pour les parties qu'elle n'utilise pas) : encodage
  à longueurs préfixées et lecture du corps d'un commit (utilisés en production pour vérifier les commits) ; le reste
  du protocole implémenté dans les tests, pour vérifier les vecteurs dans les deux langages.
- **Vecteurs** : produits par un générateur indépendant (`scripts/backup-vectors.mjs`, `node:crypto`) dans
  `test/fixtures/backup-vectors-v1.json`, vérifié à jour par le build du plugin ; copie dans `e-actes.app`
  (`backend/src/test/resources/backup-vectors/v1.json`), contrôle d'égalité en CI ; couverture, cas limites et vecteurs
  négatifs de `BACKUP-CRYPTO.md` §11.1.
- **Avancement** : côté plugin, fait (`src/backup/crypto/`, `test/backup-vectors.test.ts`) ; côté API, fait
  (e-actes.app, PR 35).
- **Complément avant la phase 3 (fait)** : octet de codec et compression Brotli (`BACKUP-CRYPTO.md` §5.3,
  `BACKUP-SPEC.md` §8.1) dans le format 1, avec ses vecteurs (objet brut, objet compressé, codec inconnu, flux qui
  dépasse ou n'atteint pas `size`, `contentMac` différent), côté plugin et côté API (la décompression Java ne sert
  qu'aux vecteurs).

**Fin de phase** : tous les vecteurs vérifiés par les deux implémentations en CI ; vecteurs négatifs refusés des deux
côtés.

**Risques** : divergences d'encodage (mitigées par le profil restreint et les vecteurs).

## Phase 2 — Fondations serveur

**Objectif** : l'API sait créer un miroir, stocker son trousseau, isoler les comptes et parler à S3.

- **OAuth** : ressource `https://api.e-actes.app/backup` (servie par l'API elle-même, pas d'hôte à part), scope
  `backup:rw`, client `eactes-desktop` seulement (jamais `eactes-assistant`), rôles de l'offre plus `BACKUP_BETA` ;
  l'API devient serveur de ressource pour `/backup/v1` (vérification de ses propres jetons DPoP et du grant à chaque
  requête) ; dans le plugin, `RESOURCES.backup = "https://api.e-actes.app/backup"`, service appelé sous
  `https://api.e-actes.app/backup/v1`.
- **Environnement** : Garage (S3 compatible ; MinIO ne publie plus d'images) ajouté au `docker compose` de `e-actes.app` (bucket `eactes-backup-dev`) ; buckets
  `eactes-backup-staging` et `eactes-backup-prod` chez l'hébergeur compatible S3 retenu, accès public bloqué, règle de
  cycle de vie, deux jeux d'identifiants chacun.
- **Base** : migration Flyway (tables de `BACKUP-SPEC.md` §4 et §6.1, colonne `app_user.backup_quota_bytes`, réglable
  depuis l'administration), Row Level Security sur `user_id`
  (`SET LOCAL eactes.user_id` par transaction), rôle de base séparé pour les tâches.
- **Stockage** : `S3ObjectStorage` (AWS SDK pour Java v2, point de terminaison configurable), URL présignées `PUT` et
  `GET` avec somme de contrôle imposée, deux jeux d'identifiants (`EACTES_BACKUP_S3_*`, section 2.1 de la spec).
- **Routes** : `GET /head` (relevé léger de la tête, appelé toutes les 10 minutes par chaque appareil), `GET/PUT /vault`, `GET /keyring`, `PUT /keyring/{e}` (époque 0 seulement à ce stade),
  `PUT /keyring/{e}/devices/{grantId}`, `GET /usage` ; quota par compte (`backup_usage`, réservations).
- **Tests** : isolation entre comptes sur chaque route (jeton d'un autre compte), Row Level Security en direct (requête
  sans contexte = aucune ligne), Garage réel pour les URL présignées.
- **Plugin** : `ServiceId` `backup` dans `src/auth/config.ts`, appels par `Account.fetch("backup", …)`.
- **Avancement** : API faite (e-actes.app, PR 36 : ressource, vérification des jetons, tables et Row Level Security,
  routes ; PR de la 2b : stockage S3, Garage, effacement immédiat d'un compte supprimé) ; plugin : service `backup`
  (jamais demandé à la connexion, réservé aux comptes de la bêta) et en-tête `X-Eactes-Client`.

**Fin de phase** : un test d'intégration crée un miroir, dépose un trousseau, obtient une URL présignée et envoie un
objet dans Garage ; un autre compte ne voit rien de tout cela.

## Phase 3 — Envoi

**Objectif** : un appareil crée le miroir et y sauvegarde tout son coffre, puis chaque modification.

- **Plugin** :
  - réglages « Sauvegarde » (visibles pour les comptes autorisés) : création du miroir (phrase de récupération de 12
    mots affichée une fois, impression, ressaisie de trois mots tirés au hasard), état ;
  - **chiffrement du disque** (`BACKUP-SPEC.md` §7.7) : détection sur Windows (BitLocker), macOS (FileVault) et Linux
    (LUKS), étape non contournable sans réponse à la création du miroir et à chaque appairage, bandeau et rappels tant
    que le disque n'est pas chiffré, état déclaré au serveur (`PUT /devices/self/status`) ;
  - **autre service de synchronisation** (`BACKUP-SPEC.md` §7.10) : détection d'Obsidian Sync, des plugins de
    synchronisation et des dossiers OneDrive, Dropbox, iCloud, Google Drive, Nextcloud, Syncthing ; refus si une autre
    synchronisation du coffre est active, avertissement et « Je comprends le risque » pour un dossier cloud ; fichiers
    « à la demande » ni lus ni envoyés ;
  - **noms normalisés à l'enregistrement** (`BACKUP-SPEC.md` §7.5) : NFC, caractères interdits sous Windows, noms
    réservés, renommage par `fileManager.renameFile`, passe initiale à la création du miroir ;
  - clé d'appareil (P-256 non exportable, IndexedDB), enveloppe d'appareil, MK en mémoire seulement ;
  - index local chiffré (IndexedDB, nommé par `authDeviceId`) ; identité du coffre (`vaultId` dans l'état du plugin) ;
  - **déclenchement de l'envoi** (`BACKUP-SPEC.md` §7.5) : événements du coffre, délai de calme de 30 secondes par
    fichier (5 minutes au plus en saisie continue), fichiers d'autres programmes lus une fois stables, lots, file
    `dirty` persistante et reprise, comparaison au démarrage et rescan horaire, « Sauvegarder maintenant », barre
    d'état ; exclusions (`BACKUP-SPEC.md` §8) ; pas d'entrée pour les dossiers ;
  - envoi : `objects:prepare`, envoi direct vers S3, `complete`, `files:commit` chaîné ; reprise après coupure.
- **API** : `objects:prepare` / `complete` (réservation, vérification `HeadObject`, **adoption** d'un objet déjà
  dans S3 après une restauration de la base ou un plantage), `files:commit` (tête, révisions, cohérence corps ↔
  entrées, journal), `GET /changes` (lecture seule, pour la phase 4), `PUT /devices/self/status`.
- **Plugin** : à la republication, réannoncer l'`objectId` d'un contenu inchangé (index local) au lieu de le
  rechiffrer, pour qu'il soit adopté.
- **Avancement** : API faite (3a : routes, quota et réservations libérées au fil de l'eau, adoption ; envoi multipart
  reporté, un seul `PUT` jusqu'à 200 Mio en attendant) ; plugin, 3b faite (`src/backup/` : client de l'API, création
  et ouverture du miroir avec trousseau vérifié, index local chiffré dans IndexedDB, clé d'appareil non exportable,
  chaîne d'envoi avec compression et adoption, noms normalisés, exclusions, délai de calme, comparaison au démarrage
  et rescan horaire, commande « Sauvegarder maintenant » ; inactif tant que la sauvegarde n'est pas activée) ; 3c faite
  pour l'essentiel (section « Sauvegarde chiffrée » des réglages selon l'accès : non connecté, hors offre, autorisation
  à compléter, prête ; la connexion demande la sauvegarde, hors offre elle est autorisée et signalée, API PR 39 et 40 ;
  assistant d'activation : synchronisation concurrente refusée, disque non chiffré ou dossier cloud acceptés
  explicitement, noms à corriger, phrase de récupération montrée, imprimable, vérifiée sur trois mots AVANT la création
  du miroir ; état du disque déclaré ; barre d'état) ; garde-fous après l'activation faits (disque contrôlé au
  démarrage et à chaque rescan, déclaré au serveur s'il change, rappel chaque jour pendant 7 jours puis chaque semaine,
  bandeau dans les réglages ; autre synchronisation apparue ensuite → pause, « Reprendre (je comprends le risque) » pour
  un dossier cloud ; fichiers « à la demande » ni lus ni pris pour des suppressions). **Phase 3 terminée côté code** ;
  reste l'essai réel dans Obsidian sur la pile locale (API, Garage). Rejoindre une sauvegarde existante (appairage,
  phrase de récupération) vient avec la phase 4.
- **Tests** : envoi complet d'un coffre d'exemple (quelques milliers de fichiers, dont de gros PDF), reprise à chaque
  étape, quota dépassé, fichier trop grand, renommage (pas de nouvel envoi de contenu).

**Fin de phase** : un coffre d'exemple est intégralement dans le miroir ; une modification ou un renommage s'y
reflète en quelques secondes ; aucune donnée lisible dans le bucket ni dans la base.

## Phase 4 — Réception et multi-appareil

**Objectif** : un second appareil rejoint le coffre et reste synchronisé ; un poste neuf reconstitue le coffre.

- **Plugin** :
  - **appairage** d'un nouvel appareil (`BACKUP-CRYPTO.md` §8.2) : demande, acceptation et code affiché sur
    l'appareil autorisé, saisie sur le nouveau, vérification et certification ; à défaut d'appareil disponible, les 12
    mots de la phrase de récupération ;
  - décision à la connexion (`BACKUP-SPEC.md` §7.2) : créer, rejoindre, comparer (`contentMac`), remplacer, ne pas
    synchroniser ; contrôle de copie par `app.appId` (via `core/obsidian-internals.ts`) ;
  - réception : vérifications avant application (chaîne, liaisons, révisions, `sha256`), ordre d'application,
    renommages par `vault.rename`, dossiers vidés retirés, suppressions vers la corbeille ;
  - **suspension des réactions** pendant l'application : OCR automatique, synchronisation de l'agenda, classement,
    et vérification du comportement de Templater (modèles de dossier) sur un fichier reçu.
- **API** : compression gzip des réponses JSON (`server.compression` de Spring Boot, au-delà de 1 Kio ; `BACKUP-SPEC.md`
  §5) ; `GET /changes` complet (commits de la chaîne, pages qui ne coupent pas un commit), `POST
  /objects:download` par lot, routes d'appairage (`/pairing`, expiration à 10 minutes).
- **Bout en bout en CI** : deux coffres simulés sur un Garage, modifications croisées, poste neuf reconstitué à
  l'identique (comparaison des contenus).

- **Avancement** : 4a (API) faite : routes d'appairage, compression gzip des réponses (e-actes.app, PR 41) ; 4b
  (plugin) faite : réception (`src/backup/pull.ts` : chaîne vérifiée commit par commit, entrées citées par leur commit,
  métadonnées et révisions vérifiées, journal incomplet ou miroir reculé refusés sans rien appliquer ; renommages,
  contenus, suppressions vers la corbeille, dossiers vidés retirés ; modification locale non envoyée jamais écrasée ;
  fichier inconnu différent gardé, la version reçue enregistrée à côté), relevé de la tête toutes les 10 minutes,
  réception avant l'envoi et après un `HEAD_MOVED`, fichiers reçus ignorés par l'OCR automatique et l'agenda ; 4c
  faite : rejoindre (`src/backup/join.ts` : phrase de récupération, avec refus d'une phrase d'un autre coffre ;
  appairage des deux côtés, code jamais envoyé au serveur, code faux refusé ; trousseau vérifié avant d'être étendu),
  comparaison du coffre local avec le miroir (`compare.ts`) et choix « rejoindre et fusionner » ou « ne pas
  synchroniser », place disque vérifiée, reconstitution (notes d'abord, puis du plus petit au plus gros, avancement dans
  la barre d'état, reprise après coupure), « Appairer un nouveau poste » sur un poste relié, dossier de coffre copié
  détecté (`app.appId`). « Remplacer le miroir » (confirmation sur le site) vient avec la phase 5 ; 4d faite : essai de
  bout en bout dans la CI du plugin (`npm run e2e:backup` : l'API publiée de develop, Postgres et Garage dans Docker ;
  compte, connexion PKCE + DPoP, miroir créé et envoyé, second poste appairé, modifications croisées, poste neuf rejoint
  par la phrase de récupération et reconstitué à l'identique ; aucun chemin en clair dans la base). **Phase 4 terminée
  côté code** ; reste l'essai d'une semaine sur deux vrais postes.

**Fin de phase** : deux appareils de test restent identiques pendant une semaine d'usage ; un poste neuf reconstitue
le coffre d'exemple ; aucune réaction du plugin (OCR, agenda) déclenchée par un fichier reçu.

## Phase 5 — Conflits et garde-fous

**Objectif** : rien ne se perd ni ne s'écrase en cas de concurrence, d'erreur ou d'attaque du serveur. C'est le seuil
de la **bêta interne** (coffres fictifs, équipe e-actes).

- **Plugin** : fusion champ par champ (`BACKUP-SPEC.md` §7.5), copies de conflit, règles de chemin (casse, longueur,
  noms non conformes reçus d'un plugin ancien), détection d'un autre service de synchronisation **après** activation
  (pause, alerte), fichiers « à la demande » jamais traités comme supprimés, confirmation des suppressions massives, détection d'un **retour en arrière** du miroir
  (arrêt, alerte, choix explicite), empreinte de la tête affichée.
- **API** : quarantaine des destructions massives, confirmations sur le site pour remplacer ou supprimer le miroir,
  délai de grâce et **tâche d'effacement** (identifiants séparés), purge des marques et des commits de plus de
  180 jours, réconciliation quotidienne avec l'inventaire du bucket.
- **Site** : pages minimales de confirmation (remplacement, suppression, quarantaine : confirmer ou rétablir).
- **Tests** : scénarios de concurrence de la spec (§10), attaques du serveur simulées (recombinaison, rejeu,
  troncature, substitution de clé, paramètres affaiblis) toutes refusées, quarantaine et rétablissement.

- **Avancement** : phase 5 faite.
  - 5a (plugin) : fusion champ par champ (`src/backup/merge.ts`, chaque ligne du tableau de la spec) à la réception
    et après un `REVISION_CONFLICT` ; copies de conflit `<nom> (conflit <poste> <date>)` envoyées ; confirmation des
    suppressions massives à l'envoi comme à la réception ; après un retour en arrière du miroir, choix « republier
    l'état de ce poste » ou « accepter l'état de la sauvegarde », sans rien perdre ; chemins de plus de 240
    caractères refusés ; empreinte de la tête affichée.
  - 5b (API) : quarantaine des destructions massives (plus de 10 % ou plus de 200 entrées en une heure), contenus
    gardés ; remplacer et supprimer le miroir seulement après confirmation sur le site ; file d'effacement
    (`backup_gc`) et effacement après 30 jours ; tâche quotidienne de purge (marques de plus de 180 jours) et de
    réconciliation avec le bucket.
  - 5c (site et plugin) : bloc « La sauvegarde chiffrée » de la page du compte (demandes à confirmer ou refuser,
    quarantaine à confirmer ou rétablir) ; le plugin rétablit une quarantaine demandée sur le site (relevé des 10
    minutes) et propose « Remplacer la sauvegarde par ce coffre », effectif après confirmation sur le site.

**Fin de phase** : la batterie de scénarios passe en CI ; bêta interne ouverte sur des coffres fictifs.

## Phase 6 — Appareils et révocation

**Objectif** : un appareil révoqué ne lit plus rien de nouveau.

- **API** : révocation (site, plugin d'un autre appareil, support) → grant révoqué **vérifié à chaque requête**
  (effet immédiat, sans attendre l'expiration du jeton), appairages annulés, `rotation_required` avec **écritures
  refusées** jusqu'à la rotation, courriel de confirmation ; routes de rotation (`PUT /keyring/{e+1}`), vérification
  `X-Vault-Epoch` (`EPOCH_CHANGED`), suivi du rechiffrement (`reencrypt_before`) ; effacement à distance demandé
  (`wipe_requested`).
- **Plugin** : révocation d'un autre appareil depuis les réglages ; sur l'appareil révoqué, `DEVICE_REVOKED` → clé
  d'appareil, index et session effacés (et, si demandé, effacement du coffre) ; rotation automatique par un appareil
  restant, ou par le poste neuf rejoint par la phrase de récupération si l'appareil volé était le seul (enveloppes vers
  la clé de secours et vers les appareils restants, sans aucune saisie), rechiffrement progressif des objets de l'époque
  précédente, en tâche de fond limitée.
- **Tests** : appareil révoqué incapable de lire un objet écrit après la rotation ; requête refusée avant l'expiration
  de son jeton ; écritures refusées avant la rotation ; coffre à un seul appareil volé, rejoint par la phrase de
  récupération puis rotation ; rotation interrompue puis reprise ; rechiffrement complet dans le délai.

**Fin de phase** : révocation de bout en bout en CI ; temps de rechiffrement mesuré sur le coffre d'exemple.

- **Avancement** : phase 6 faite.
  - API (e-actes.app #43, #44) : effets de la révocation dans la transaction qui révoque (appairages annulés,
    rotation requise si l'appareil détenait la clé, événement et courriel ; pas de rotation pour une simple
    déconnexion) ; `PUT /keyring/{e+1}` ; `GET /devices`, `POST /devices/{id}:revoke`, `POST /devices/self:wiped` ;
    effacement signalé aussi au rafraîchissement du jeton (`eactes_wipe`) ; site : « Appareil perdu ou volé ? ».
  - Plugin : rotation automatique à l'ouverture du miroir quand elle est requise (y compris par le poste neuf rejoint
    par la phrase), miroir rouvert quand l'époque change, index local relu et réécrit sous la nouvelle clé,
    rechiffrement progressif (50 fichiers par relevé de 10 minutes, soit 7 200 par jour), « Postes reliés… » dans
    les réglages (retrait avec effacement), appareil retiré : clé et index effacés, effacement du coffre si demandé.
  - Essai de bout en bout en CI : poste retiré refusé aussitôt, écritures refusées avant la rotation, nouvel objet
    illisible avec l'ancienne clé, rechiffrement complet (coffre d'exemple : 6 fichiers en moins de 200 ms en local).
  - Trouvé par l'essai : un objet envoyé dont le commit est refusé (`HEAD_MOVED`) restait `AVAILABLE` sans fichier ;
    ramassé par la tâche quotidienne de l'API (e-actes.app, PR suivante).

## Phase 7 — Espace du compte et offre

**Objectif** : l'avocat voit et pilote sa sauvegarde depuis le site.

- **Site** : section sauvegarde de « Mon compte » (`BACKUP-SPEC.md` §6.1) : bouton **« Appareil perdu ou volé ? »** en
  tête (révocation en un clic, effacement à distance au choix), coffre (libellé, taille, quota, espace en attente de
  libération), appareils (chiffrement du disque, dernière synchronisation, retard, empreinte de la tête, rotation), courbe
  d'usage, journal des événements, actions et confirmations.
- **API** : `GET /api/account/backup` (session du site), `backup_usage_daily`, `backup_event`, alertes par courriel
  (file d'envoi existante) : quota 80 % et 100 %, appareil en retard, quarantaine, retour en arrière détecté, miroir
  remplacé.
- **Suppression du compte** avec **confirmation par courriel** (lien à usage unique, 30 minutes, rien n'est effacé
  avant le clic) puis effacement immédiat (base et préfixe S3, `backup_purge`, `BACKUP-SPEC.md` §10) ; courriel de fin
  d'effacement.
- **Offre** : quotas tirés de l'abonnement, changement d'offre.

**Fin de phase** : un compte de bêta voit sur le site l'état exact de sa sauvegarde et reçoit les alertes.

- **Avancement** : phase 7 faite, sauf l'offre.
  - API et site (e-actes.app #46) : `GET /api/account/backup` complet (coffre, espace, postes et leur état, empreintes,
    courbe sur 90 jours, journal, appairages en cours), bloc « La sauvegarde chiffrée » et lien « Appareil perdu ou
    volé ? » ; alertes par courriel (quota 80 % et 100 %, poste en retard, quarantaine, miroir remplacé, retour en
    arrière, suppression massive) ; lien de suppression du compte valable 30 minutes.
  - Plugin : retour en arrière et suppression massive confirmée signalés au compte (`POST /events`), libellé
    d'affichage du coffre dans les réglages.
  - **Reste, décision attendue** : quotas tirés de l'abonnement et changement d'offre (grille de volumes et de prix à
    fixer) ; d'ici là, le quota est réglé par l'administration (`PUT /admin/users/{id}/backup-quota`).

## Phase 8 — Durcissement et lancement

**Objectif** : ouvrir aux cabinets en confiance.

- **Charge et coûts** : coffre de 50 000 fichiers et 20 Gio (envoi initial, poste neuf, rotation), consommation S3
  réelle (stockage, requêtes, trafic sortant) mesurée chez l'hébergeur retenu.
- **Exploitation** : réplication ou sauvegarde du bucket de production, supervision (métriques de la spec §10),
  procédures écrites : restauration de la base (section « Sauvegarde de la base » ci-dessous),
  incident sur les identifiants S3, demande d'effacement d'un compte.
- **Documentation** : `GUIDE_UTILISATEUR.md` (créer, appairer, phrase de récupération, conflits, révocation, que faire si
  une alerte apparaît), `DESIGN.md` du plugin et de l'API, `openapi.yaml`.
- **Bêta cabinets** : quelques cabinets volontaires, avec de vrais coffres, accompagnés ; puis ouverture (retrait de
  `BACKUP_BETA` des conditions d'accès) dans une release coordonnée de l'API, du site et du plugin.

**Fin de phase** : bêta cabinets sans perte de données pendant un mois, procédures d'exploitation testées.

- **Avancement** :
  - Exploitation : sauvegarde quotidienne de la base et contrôle de restauration (voir plus bas), procédures écrites
    dans le guide de déploiement de l'API (dépôt e-actes.app) (restauration de la base, fuite d'identifiants S3, effacement d'un compte) ; objets
    envoyés mais jamais référencés ramassés (trouvé par l'essai de bout en bout).
  - Documentation : section « Sauvegarde chiffrée » de `GUIDE_UTILISATEUR.md` (activer, ajouter un poste, conflits,
    suppression massive, poste perdu ou volé, messages et que faire, remplacer) ; `openapi.yaml` à jour à chaque lot.
  - Plugin : restauration annoncée par le service (`restoredAt`) → « Republier l'état de ce poste (recommandé) ».
  - Charge (mesurée en local contre l'API, Postgres et Garage, `E2E_ENTRY=load npm run e2e:backup`) : coffre de
    50 040 fichiers et 1,1 Go — envoi initial 181 s (276 fichiers/s), poste neuf reconstitué 133 s (375 fichiers/s),
    rechiffrement complet 668 s (au rythme de production, 50 fichiers par relevé : 7 jours, sous l'échéance de
    30 jours), base de 84 Mo pour 202 commits. La mesure a fait passer l'envoi de 60 à 276 fichiers/s : envois en
    parallèle (4) et confirmation par lot côté API (e-actes.app #48), adoption cherchée dans S3 seulement pour un
    objet annoncé `known`. Ces chiffres mesurent le code ; le réseau, le stockage et les coûts de l'hébergeur retenu
    (coffre de 20 Gio) se mesurent chez lui.
  - **Reste, actions de production (décision de l'équipe)** : mesure de charge et de coûts chez l'hébergeur retenu
    (coffre de 50 000 fichiers et 20 Gio), réplication du bucket de production, supervision, bucket et clés de la
    sauvegarde de la base, bêta cabinets puis ouverture (retrait de `BACKUP_BETA`) en release coordonnée ; offre et
    quotas (grille à fixer).

## Suivi

| Jalon | Fin de phase | Ce qui devient possible |
|---|---|---|
| Protocole figé | 1 | écrire la synchronisation |
| Premier envoi | 3 | sauvegarde d'un appareil (interne) |
| Multi-appareil | 4 | reconstitution sur un poste neuf (interne) |
| Bêta interne | 5 | usage quotidien par l'équipe, coffres fictifs |
| Bêta cabinets | 8 | vrais coffres, cabinets volontaires |
| Ouverture | 8 | tous les comptes de l'offre |

Chaque jalon donne lieu à une mise à jour de `BACKUP-SPEC.md` si la réalisation a fait évoluer la spécification.

## Versions du plugin et du format

Mis en place dès la phase 2 (côté API) et la phase 3 (côté plugin), parce qu'il est impossible de l'ajouter après coup
à des plugins déjà installés (`BACKUP-SPEC.md` §5.1) :

- en-tête `X-Eactes-Client` à chaque requête, version minimale réglable (`EACTES_BACKUP_MIN_CLIENT_VERSION`), refus
  `426 CLIENT_TOO_OLD` sur toutes les routes, annonce d'une prochaine version minimale ;
- `backup_vault.format_version`, format autorisé, refus `FORMAT_UNSUPPORTED` ; procédure de changement de format en deux
  temps écrite avant le premier changement.

## Sauvegarde de la base PostgreSQL

La base porte le journal, les métadonnées et le trousseau de chaque miroir : la perdre, c'est perdre tous les miroirs.
Elle se sauvegarde elle-même sur S3, **chaque jour**, avec une **rotation standard** (`BACKUP-SPEC.md` §10.2). À livrer
**avant la bêta interne** (fin de phase 5), et non au lancement :

- **API** : tâche planifiée quotidienne (3 h, heure de Paris) : `pg_dump -Fc` de toute la base, chiffré (`age`, clé
  publique en configuration, clé privée hors de l'hébergement), envoyé dans un bucket dédié (`eactes-db-backup-prod`,
  `-staging`) avec ses propres identifiants (`EACTES_DB_BACKUP_S3_*`) ; vérification après envoi (taille, somme de
  contrôle).
- **Rotation** (grand-père, père, fils) : 7 quotidiennes, 4 hebdomadaires, 12 mensuelles ; effacement des plus
  anciennes après l'envoi réussi ; règle de cycle de vie de secours à 400 jours.
- **Supervision** : alerte si la sauvegarde du jour manque à 6 h ; restauration d'essai mensuelle automatique dans une
  base jetable.
- **Procédure de restauration** écrite et répétée sur l'environnement de recette : restauration, `restored_at` sur les
  miroirs, republication par les appareils (`SERVICE_RESTORED`), réconciliation des objets inconnus.
- **Tests** : restauration d'une sauvegarde de recette, deux appareils simulés qui republient leurs dernières
  modifications ; rotation simulée sur 400 jours (bons fichiers gardés).
- **Avancement** : faite (e-actes.app #47), en retard sur l'échéance prévue : tâche de l'**hôte** plutôt que de l'API
  (`deploy/db-backup.sh`, minuteur systemd ; l'image de l'API n'a pas `pg_dump`), chiffrement `age`, somme SHA-256
  vérifiée par S3, rotation 7/4/12 simulée sur 400 jours en CI, battement de cœur et alerte aux administrateurs à 6 h,
  restauration mensuelle automatique (workflow `restore-check.yaml`, inactif tant que les secrets ne sont pas posés),
  procédure de restauration dans le guide de déploiement de l'API (dépôt e-actes.app). Essayé de bout en bout en local (sauvegarde, téléchargement,
  déchiffrement, restauration, contrôle). **Reste** : créer le bucket, les clés et la paire `age` de production ;
  répéter la restauration sur la recette avec deux postes qui republient.

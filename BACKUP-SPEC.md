# Spécification technique — Sauvegarde et multi-appareil e-actes.app

Zero-knowledge · Compte e-actes.app · Un compte = un coffre miroir · Stockage objet S3 · Fichier entier · Sans
historique · Multi-appareil

Version : 2.16 — Stack : plugin Obsidian (TypeScript) · API e-actes.app (Java, Spring Boot), multi-tenant ·
PostgreSQL (schéma `eactes`) · stockage objet compatible S3.

La version 1 (snapshots immuables, chunks définis par le contenu, historique restaurable, plusieurs repositories par
compte) est abandonnée au profit de trois décisions qui simplifient le système (section 0). Le protocole
cryptographique est dans `BACKUP-CRYPTO.md`.

## Introduction

### Pourquoi

Le coffre Obsidian d'un cabinet est la source de vérité de toute son activité : dossiers, actes, pièces, courriels,
agenda, factures. Il vit aujourd'hui sur un seul ordinateur. Deux besoins en découlent :

1. **Sauvegarder** : perdre l'ordinateur ou le disque ne doit jamais faire perdre le travail du cabinet ; le coffre
   doit pouvoir être reconstitué sur un nouveau poste.
2. **Travailler sur plusieurs appareils** : le même coffre sur le poste du bureau et sur l'ordinateur portable
   (audience, domicile), sans copie à la main ni service de synchronisation tiers qui verrait les dossiers des clients.

Le plugin a eu une **sauvegarde git** (isomorphic-git, poussée vers un dépôt choisi par l'utilisateur). Elle a été
retirée : le coffre entier partait **en clair** vers un serveur tiers, le jeton du dépôt était enregistré en clair dans
`data.json`, les gros fichiers (PDF, pièces) se prêtaient mal à git, et il n'y avait pas de multi-appareil.

### Le compte e-actes.app porte le service

Chaque coffre se connecte au **compte e-actes.app** de l'avocat (connexion dans le navigateur, PKCE, clé DPoP propre à
l'appareil ; dépôt e-actes.app, `DESIGN.md` §1, et `PLAN-auth.md`). Ce compte sert déjà à l'OCR et aux outils
juridiques de l'assistant. La sauvegarde s'appuie dessus :

- **Un compte = un coffre miroir** : le compte possède au plus **un** miroir, copie chiffrée de son coffre. Tous les
  appareils du compte synchronisent ce même coffre.
- **Backend** : **l'API e-actes.app**, multi-tenant, qui porte déjà les comptes, les rôles et les appareils, porte
  aussi la sauvegarde : un module `backup` (Spring Boot, schéma `eactes`), servi sous
  `https://api.e-actes.app/backup/v1`. Pas de service séparé.
- **Tenant** : le compte (`eactes.app_user`, `user_id`). Avec un seul miroir par compte, le tenant n'est plus qu'une
  **frontière d'isolation** : plusieurs comptes partagent l'API, la base et le bucket, chacun ne voit que ses données
  (`user_id` sur chaque table, Row Level Security, préfixe S3 propre au compte, quota par compte). Pas d'organisation
  ni de membres : un cabinet de trois avocats, c'est trois comptes et trois coffres.
- **Appareil** : un appareil du compte (`eactes.oauth_grant`, `sid` des jetons), visible et révocable sur le site ; le
  révoquer coupe aussi l'accès à la sauvegarde.
- **Autorisation** : ressource OAuth `https://api.e-actes.app/backup` (identifiant d'audience des jetons, qui
  désigne aussi l'endroit où le service est servi ; pas d'hôte à part), scope `backup:rw`, accordée au client
  `eactes-desktop` (le plugin, jetons DPoP) et **jamais** au client `eactes-assistant` (Claudian) : un assistant ne
  doit pas pouvoir lire ni effacer la sauvegarde. Rôles admis : ceux de l'abonnement. Le plugin appelle le service
  avec `Account.fetch("backup", …)`, comme l'OCR.

### Principe non négociable : zero-knowledge (secret professionnel)

Les dossiers des clients sont couverts par le secret professionnel. Le service ne doit **jamais** pouvoir les lire :
chiffrement sur le poste, clé du coffre ouverte par les **clés des appareils** du cabinet (un nouvel appareil est
**appairé** depuis un appareil déjà autorisé), et **phrase de récupération** de 12 mots (BIP-39, liste française) à
noter et à ranger, pour le jour où aucun appareil n'est disponible. Pas de mot de passe à retenir ni à saisir. Ni
e-actes.app, ni l'hébergeur du stockage, ni une fuite de la base ou du bucket ne donnent accès aux noms de fichiers,
aux chemins ou aux contenus. Tous les appareils **et** la phrase de récupération perdus = sauvegarde irrécupérable ;
le plugin le dit à la création.

## 0. Décisions d'architecture

| Sujet | Décision |
|---|---|
| Périmètre | **Un compte = un coffre miroir** (au plus un miroir par compte) |
| Unité de stockage | **Le fichier entier**, chiffré d'un bloc : un fichier = un objet (pas de découpage en chunks) |
| Historique | **Aucun** : le serveur garde l'état courant du coffre ; un contenu remplacé ou supprimé est effacé |
| Tenant | Le compte e-actes.app, frontière d'isolation (`user_id`) |
| Identité du coffre | **`vaultId`** aléatoire, tiré à la création du miroir, renouvelé s'il est remplacé (section 7.1) |
| Entrées | **Fichiers seulement**, chacun avec un **`fileId`** aléatoire, stable à travers les renommages et déplacements ; le chemin n'est qu'une métadonnée chiffrée ; les dossiers n'existent qu'à travers les chemins des fichiers (un dossier vide n'est pas synchronisé) |
| Envoi | À l'enregistrement d'un fichier, après un court délai de calme par fichier, regroupé en lots (section 7.5) |
| Synchronisation | Journal de modifications du miroir (numéro de séquence), curseur par appareil ; commits chaînés et authentifiés par la clé du coffre (anti-rejeu, anti-retour en arrière) |
| Concurrence | Verrou optimiste par entrée (`revision`) ; fusion champ par champ (chemin, contenu) ; deux contenus concurrents → copie de conflit, jamais d'écrasement |
| Chiffrement | Zero-knowledge, protocole de `BACKUP-CRYPTO.md` : clé maîtresse par époque, clé propre à chaque objet et à chaque entrée, AES-256-GCM, HKDF, ECDH P-256 ; aucun secret choisi par l'humain |
| Appareils | Clé d'appareil non exportable ; clé maîtresse jamais écrite sur disque ; nouvel appareil **appairé** par un code à usage unique saisi par l'avocat, ou par la phrase de récupération ; révocation → rotation d'époque et rechiffrement progressif |
| Récupération | **Phrase de récupération** : 12 mots BIP-39 (liste française), 128 bits, dont est dérivée la clé de secours P-256 |
| Déduplication | **Aucune côté serveur** : identifiant d'objet aléatoire, l'égalité des contenus n'est pas révélée ; comparaisons sur le poste seulement |
| Stockage | S3 générique, bucket privé dans l'Union européenne, URL présignées ; un seul envoi en cours par objet |
| Base | PostgreSQL, schéma `eactes`, `user_id` sur chaque table, Row Level Security |
| Quota | Par compte : octets chiffrés des objets vivants + réservations en cours |

### Conséquence de « sans historique »

Le service est une **sauvegarde du dernier état** synchronisée entre appareils, pas un historique : une suppression,
un remplacement ou une corruption faits sur un appareil se propagent aux autres appareils et à la copie du serveur.
Garde-fous retenus malgré tout (section 7.6) : délai de grâce avant l'effacement physique d'un contenu,
quarantaine côté serveur des destructions massives, confirmation sur le site des opérations destructrices, et refus
d'appliquer un état ancien du miroir.

### Ce que le backend connaît, et ne connaît pas

| Ne connaît jamais | Connaît |
|---|---|
| Phrase de récupération, clé du coffre | Identifiants opaques : `vaultId`, `fileId`, `objectId` ; époques ; clés **publiques** (secours, appareils) |
| Noms de fichiers, chemins, noms de dossiers | Taille chiffrée de chaque fichier, nombre de fichiers |
| Contenus | Dates et auteurs (appareils) des modifications |
| Arborescence ; égalité de contenus | Un renommage (métadonnée changée sans contenu) |

La colonne de droite est une fuite de métadonnées **acceptée** : on voit l'activité fichier par fichier, mais sans nom
ni contenu.

## 1. Architecture

```
Plugin Obsidian (poste de confiance)          API e-actes.app (module backup)        Stockage S3
  scanner + index local (IndexedDB)    ──►      miroir du compte, fichiers,       ──►  objets chiffrés
  chiffrement (WebCrypto)              DPoP     journal, objets, quota                 v1/u/<prefix>/o/<id>
  push / pull / conflits               ◄──      PostgreSQL (schéma eactes)
           │                                              │
           └────────── PUT / GET par URL présignée ───────┘
```

- Le plugin lit le coffre, chiffre, déchiffre et décide ; le backend tient le registre, applique les règles
  (propriété, quota, concurrence) et signe les transferts ; S3 ne voit que des octets chiffrés.
- Le plugin ne reçoit jamais d'identifiants S3. Il transfère les objets directement vers et depuis S3 par des URL
  présignées de courte durée, émises par l'API.

Organisation côté plugin (`src/backup/`) : `crypto.ts` (protocole de `BACKUP-CRYPTO.md` : dérivations, enveloppes,
objets, métadonnées, chaîne ; pur, testé avec les vecteurs publiés), `keyring.ts` (trousseau, clés d'appareil,
rotation), `identity.ts`
(identité du coffre, décision à la connexion), `index.ts` (index local), `scanner.ts` (écarts coffre ↔ index),
`push.ts`, `pull.ts`, `conflicts.ts`, `client.ts` (API, par `Account.fetch("backup", …)`), `ui/` (réglages, état,
création, phrase de récupération, appairage, choix à la connexion). Côté API : package `app.eactes.api.backup` (`VaultController`,
`KeyringController`, `FileController`, `ObjectController`, `UsageService`, `S3ObjectStorage`, `GarbageCollector`,
`QuarantineService`). L'API vérifie les formats et les liaisons qu'elle peut voir (époque, numéro de commit, jeton
précédent), jamais le contenu chiffré.

## 2. Stockage S3

| Besoin | Mécanisme |
|---|---|
| Espace | Un bucket privé **par environnement** (section 2.1), accès public bloqué, région dans l'UE (France de préférence) |
| Clé d'objet | `v1/u/<storage_prefix>/o/<objectId hex>` (section 2.1), `storage_prefix` aléatoire propre au miroir ; calculée **par le serveur** seulement (jamais depuis une donnée du client), sans nom ni chemin |
| Envoi | URL présignée `PUT` (≤ 16 Mio) ; au-delà, upload multipart à parts présignées ; validité quelques minutes |
| Création seulement | Garantie par l'API : `objects:prepare` ne délivre une URL que pour un objet **absent**, un seul envoi en cours par objet (un objet `PENDING` pour un autre appareil n'en reçoit pas) ; en plus, `If-None-Match: *` sur `PutObject` / `CompleteMultipartUpload` si l'hébergeur le prend en charge |
| Vérification | L'URL présignée impose la somme de contrôle annoncée (`x-amz-checksum-sha256`) : le stockage refuse un contenu différent ; après l'envoi, `HeadObject` par l'API : taille (et somme de contrôle) comparées à l'annonce. Hébergeur sans sommes de contrôle : taille seulement ; un contenu altéré serait de toute façon refusé au déchiffrement (tag AES-GCM) |
| Lecture | URL présignée `GET`, de courte durée, émise pour un objet du compte de l'appelant |
| Effacement | Par la seule tâche d'effacement de l'API (identifiants séparés), après le délai de grâce (section 7.6) ; miroir supprimé ou remplacé : tout le préfixe, programmé puis effacé par cette tâche ; **compte supprimé : effacement immédiat** (section 10) |
| Hygiène | Règle de cycle de vie : abandon des uploads multipart inachevés après 1 jour |
| Accès | Identifiants S3 du seul backend, limités à ce bucket, dans les secrets de l'hébergement : ceux de l'API qui répond aux appareils **sans droit d'effacement** (lecture, écriture, signature d'URL) ; ceux de la tâche d'effacement (section 10) séparés |
| Copie de secours | Réplication ou sauvegarde du bucket chez l'hébergeur (autre région ou autre compte), décidée en exploitation : seul recours si le serveur est compromis |

### 2.1 Buckets et racine des clés

S3 n'a pas de répertoires : un bucket, puis des clés d'objet dont les `/` tiennent lieu de dossiers.

| Environnement | Bucket |
|---|---|
| Production | `eactes-backup-prod` |
| Recette | `eactes-backup-staging` |
| Local (docker compose, Garage) | `eactes-backup-dev` |

- **Un bucket par environnement**, avec ses propres identifiants : une erreur de configuration en recette ne peut pas
  toucher les données réelles ; la copie de secours ne concerne que le bucket de production. Aucun nom de client ni
  de cabinet dans les noms.
- **Disposition des clés** dans le bucket :

```
eactes-backup-prod/
  v1/                              version de la disposition des clés
    u/<storage_prefix>/            un préfixe aléatoire par miroir (32 caractères hexadécimaux)
      o/<objectId hex>             un objet chiffré (32 caractères hexadécimaux)
```

- **`v1/`** : version de la **disposition** (distincte de la version du format chiffré, dans l'en-tête de chaque
  objet). Une disposition `v2/` pourrait coexister le temps d'une migration.
- **`u/<storage_prefix>/`** : aléatoire, sans lien avec le compte ; lister le bucket ne révèle rien, la correspondance
  n'existe que dans la base (`backup_vault.storage_prefix`). Un miroir remplacé prend un **nouveau** préfixe, l'ancien
  est effacé en entier. Les règles de droits s'écrivent sur `v1/u/*`.
- **`o/`** : contenus ; laisse la place à d'autres familles d'objets sans toucher aux contenus.
- **Rien d'autre dans ce bucket** : rapports d'inventaire S3 (réconciliation, section 6) et journaux d'accès dans un
  bucket d'exploitation séparé (`eactes-backup-prod-ops`) ; les uploads multipart en cours n'ont pas de dossier (gérés
  par S3, abandonnés après un jour par la règle de cycle de vie).

Configuration de l'API (secrets de l'hébergement) : `EACTES_BACKUP_S3_ENDPOINT`, `EACTES_BACKUP_S3_REGION`,
`EACTES_BACKUP_S3_BUCKET`, `EACTES_BACKUP_S3_PREFIX` (par défaut `v1/`), et deux jeux d'identifiants :
`EACTES_BACKUP_S3_ACCESS_KEY` / `_SECRET_KEY` (API, sans droit d'effacement) et `EACTES_BACKUP_S3_GC_ACCESS_KEY` /
`_GC_SECRET_KEY` (tâche d'effacement seulement).

Pas de versioning ni d'Object Lock : sans historique, ils conserveraient des contenus que le service a décidé
d'effacer. Les écritures conditionnelles ne sont pas exigées de l'hébergeur : un écrasement d'objet ne donnerait rien
de plus à un appareil du compte, qui peut déjà remplacer n'importe quel fichier par un `commit` ; la règle d'envoi de
l'API suffit à éviter deux envois concurrents du même contenu.

## 3. Cryptographie

Le protocole complet est dans **`BACKUP-CRYPTO.md`** (clés, formats, liaisons, vérifications, réponses à la revue de
sécurité). En résumé :

- **Clés** : une clé maîtresse par **époque** (`MK_e`), d'où sont dérivées par HKDF, avec une étiquette par usage, la
  clé des contenus, celle des métadonnées, celle de la chaîne des commits, celle des certificats d'appareil, celle du
  trousseau et celle de l'index local. Chaque objet a sa propre clé (`K_obj`, un seul message), chaque entrée la sienne
  (`K_ent`) : pas de réutilisation de nonce.
- **Enveloppes de `MK_e`** (ECIES P-256, liées au coffre et à l'époque) : une vers la **clé de secours**, dérivée de
  la phrase de récupération (12 mots BIP-39, liste française ; la clé publique seule au serveur), et une par
  **appareil** (clé P-256 non exportable). Un **trousseau** à en-tête authentifié par `MK_e` liste la clé de secours et
  les clés d'appareil certifiées : le serveur ne peut en substituer aucune.
- **Appairage** : un appareil autorisé affiche un code à usage unique (10 caractères, 10 minutes), saisi sur le nouvel
  appareil ; il authentifie la clé du nouvel appareil (HMAC), que l'appareil autorisé certifie et pour laquelle il
  dépose une enveloppe. Sans appareil disponible : les 12 mots.
- **Objets** : identifiant **aléatoire** (16 octets), pas de déduplication côté serveur ; `sha256` du chiffré dans les
  métadonnées chiffrées, vérifié au téléchargement.
- **Métadonnées** : chemin (normalisé), taille, date, `contentMac`, **et une copie de tous les champs visibles du
  serveur** (type, révision, commit, objet, suppression), liés à l'AAD : le serveur ne peut ni recombiner, ni
  rejouer, ni basculer une suppression.
- **Journal chaîné** : chaque commit porte `token_n = HMAC(K_chain, commit n ‖ token_{n-1} ‖ empreintes des entrées)` ;
  chaque appareil vérifie la chaîne et mémorise la tête : un retour en arrière du miroir est détecté et refusé.
- **Révocation** : rotation d'époque automatique, faite par un appareil restant (sans saisie ni phrase de
  récupération), rechiffrement progressif des anciens objets en 30 jours.
- **Poste** : clé maîtresse jamais sur disque, index local chiffré ; la clé d'appareil étant conservée dans le profil
  d'Obsidian, la protection d'un poste éteint repose sur le **chiffrement du disque** du système, que le plugin
  rappelle (c'est déjà la condition de la confidentialité du coffre, en clair sur ce disque).

Le chemin est **normalisé avant chiffrement** : séparateur `/`, relatif à la racine du coffre, Unicode **NFC** (macOS
écrit les accents en NFD), sans `/` final. Le serveur ne lisant pas les chemins, toutes les règles de chemin
(noms normalisés, collisions, casse, longueur) sont appliquées par le plugin (section 7.5).

### 3.1 Modèle de menace

| Menace | Protection |
|---|---|
| Lecture du bucket ou de la base | Chiffrement sur le poste ; aucun nom ni contenu en clair ; pas d'égalité de contenus visible |
| Accès aux données d'un autre compte | `user_id` sur chaque table, Row Level Security, clés d'objet calculées par le serveur |
| Fuite d'une URL présignée | Durée de vie de quelques minutes ; un seul objet |
| Altération, recombinaison ou rejeu d'objets et de métadonnées | AES-GCM, champs visibles recopiés et liés dans les métadonnées, `sha256` du chiffré vérifié |
| Retour en arrière ou troncature du miroir | Chaîne des commits authentifiée ; tête mémorisée par chaque appareil, qui s'arrête au lieu d'appliquer |
| Substitution d'une clé (secours, appareil) | Trousseau authentifié par `MK_e` ; appairage authentifié par un code saisi par l'avocat |
| Fuite de la base : attaque hors ligne | Aucune enveloppe dérivée d'un secret humain : rien à deviner par essais |
| Mauvais coffre fusionné dans le miroir | Identité du coffre (`vaultId`) et choix explicite à la connexion (section 7.2) |
| Appareil perdu ou révoqué | Révocation du grant (plus d'accès) et rotation d'époque (plus rien de nouveau lisible) |
| Poste compromis | Confirmations destructrices sur le site, quarantaine des destructions massives (section 7.6) |
| Assistant (Claudian) | Ressource `backup` jamais accordée au client `eactes-assistant` |
| Envoi concurrent ou URL réutilisée | Une URL seulement pour un objet absent, un envoi en cours par objet, validité de quelques minutes, somme de contrôle imposée à l'envoi, taille vérifiée à la confirmation |
| API ou identifiants S3 compromis | Identifiants de l'API sans droit d'effacement ; effacement par une tâche aux identifiants séparés ; copie de secours du bucket |
| Serveur malveillant | Ne peut pas lire ni modifier sans être détecté ; peut cacher ou effacer (disponibilité non garantie par le chiffrement) |

## 4. Modèle de données (PostgreSQL, schéma `eactes`)

Toutes les tables sont clées par `user_id` ; Row Level Security filtre sur `current_setting('eactes.user_id')`, posé
par l'API au début de chaque transaction depuis le jeton (jamais depuis une donnée du client). Les tâches qui
traversent les comptes (effacement, réconciliation) utilisent un rôle de base séparé.

```sql
-- Le miroir du compte : au plus un par compte.
CREATE TABLE backup_vault (
    user_id         uuid        PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    vault_id        uuid        NOT NULL,                -- identité du coffre, renouvelée si le miroir est remplacé
    storage_prefix  text        NOT NULL UNIQUE,         -- aléatoire, sans lien avec le compte
    label_ciphertext bytea,                               -- nom du coffre, chiffré (affichage)
    epoch           bigint      NOT NULL DEFAULT 0,      -- époque courante des clés (BACKUP-CRYPTO.md §3)
    recovery_pub    bytea       NOT NULL,                -- clé publique de secours (P-256), liée au trousseau
    seq             bigint      NOT NULL DEFAULT 0,      -- dernier numéro du journal des entrées
    head_n          bigint      NOT NULL DEFAULT 0,      -- numéro du dernier commit
    head_token      bytea,                               -- jeton de la chaîne au dernier commit
    rotation_required boolean   NOT NULL DEFAULT false,  -- appareil révoqué : rotation d'époque à faire
    format_version  smallint    NOT NULL DEFAULT 1,      -- plus haute version de format écrite dans ce miroir (section 5.1)
    restored_at     timestamptz,                         -- restauration de la base qui a reculé ce miroir (section 10.2)
    reencrypt_before timestamptz,                         -- fin du rechiffrement progressif de l'époque précédente
    created_at      timestamptz NOT NULL DEFAULT now(),
    replaced_at     timestamptz,                         -- dernier remplacement du miroir
    display_label   text                                 -- libellé d'affichage EN CLAIR, facultatif (section 6.1)
);

-- Contenus chiffrés : un objet S3 par version de contenu envoyée (pas de partage entre fichiers).
CREATE TABLE backup_object (
    user_id         uuid        NOT NULL REFERENCES backup_vault (user_id) ON DELETE CASCADE,
    object_id       bytea       NOT NULL,                -- 16 octets aléatoires, tirés par le client
    epoch           bigint      NOT NULL,                -- époque de la clé qui l'a chiffré
    encrypted_size  bigint      NOT NULL,
    sha256          bytea       NOT NULL,                -- SHA-256 du chiffré (vérification à l'envoi)
    status          text        NOT NULL,                -- PENDING, AVAILABLE, ORPHAN, QUARANTINED, DELETED
    orphan_since    timestamptz,                          -- plus référencé : effacé après le délai de grâce
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, object_id)
);

-- État courant de chaque fichier du coffre (pas d'historique ; pas d'entrée pour les dossiers).
CREATE TABLE backup_file (
    user_id         uuid        NOT NULL REFERENCES backup_vault (user_id) ON DELETE CASCADE,
    file_id         uuid        NOT NULL,                -- tiré par le client, stable à travers les renommages
    revision        bigint      NOT NULL,                -- +1 à chaque changement
    seq             bigint      NOT NULL,                -- position dans le journal du miroir
    meta_ciphertext bytea       NOT NULL,                -- chemin, taille, date, chiffrés
    object_id       bytea,                               -- contenu ; NULL si supprimé
    deleted         boolean     NOT NULL DEFAULT false,  -- marque de suppression, gardée pour la synchronisation
    commit_n        bigint      NOT NULL,                -- commit qui a écrit cette révision (lié dans la métadonnée)
    prev_meta_ciphertext bytea,                          -- état précédent, gardé pendant le délai de grâce,
    prev_object_id  bytea,                               --   pour rétablir après une quarantaine (section 7.6)
    prev_until      timestamptz,
    updated_by      uuid        NOT NULL,                -- grant OAuth (appareil)
    updated_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, file_id),
    UNIQUE (user_id, seq),
    FOREIGN KEY (user_id, object_id) REFERENCES backup_object (user_id, object_id),
    CHECK (deleted = (object_id IS NULL))
);

-- Volume de sauvegarde accordé au compte : une colonne du compte (0 = pas de sauvegarde).
ALTER TABLE app_user ADD COLUMN backup_quota_bytes bigint NOT NULL DEFAULT 0
    CHECK (backup_quota_bytes >= 0);

-- Consommation du compte, tenue à jour dans les mêmes transactions que les objets.
CREATE TABLE backup_usage (
    user_id         uuid        PRIMARY KEY REFERENCES app_user (id) ON DELETE CASCADE,
    stored_bytes    bigint      NOT NULL DEFAULT 0,      -- objets AVAILABLE et ORPHAN (encore dans S3)
    reserved_bytes  bigint      NOT NULL DEFAULT 0,      -- envois annoncés, pas encore confirmés
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CHECK (stored_bytes >= 0 AND reserved_bytes >= 0)
);

-- Trousseau de chaque époque (BACKUP-CRYPTO.md §4).
CREATE TABLE backup_keyring (
    user_id         uuid        NOT NULL REFERENCES backup_vault (user_id) ON DELETE CASCADE,
    epoch           bigint      NOT NULL,
    header          bytea       NOT NULL,                -- en-tête canonique (secours, appareils certifiés)
    tag             bytea       NOT NULL,                -- HMAC(K_cert_e, header)
    env_rec         bytea       NOT NULL,                -- enveloppe vers la clé de secours (phrase de récupération)
    prev_key        bytea,                               -- MK_{e-1} chiffrée sous l'époque e
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, epoch)
);

-- Clé publique et enveloppe de chaque appareil, par époque.
CREATE TABLE backup_device_key (
    user_id         uuid        NOT NULL,
    epoch           bigint      NOT NULL,
    grant_id        uuid        NOT NULL,                -- eactes.oauth_grant (appareil)
    device_pub      bytea       NOT NULL,                -- clé publique P-256 (certifiée dans l'en-tête du trousseau)
    env_dev         bytea       NOT NULL,                -- MK_e chiffrée vers cette clé
    PRIMARY KEY (user_id, epoch, grant_id),
    FOREIGN KEY (user_id, epoch) REFERENCES backup_keyring (user_id, epoch) ON DELETE CASCADE
);

-- Demandes d'appairage d'un nouvel appareil (BACKUP-CRYPTO.md §8.2), 10 minutes.
CREATE TABLE backup_pairing (
    user_id         uuid        NOT NULL REFERENCES backup_vault (user_id) ON DELETE CASCADE,
    request_id      uuid        NOT NULL,                -- tiré par le nouvel appareil
    grant_id        uuid        NOT NULL,                -- nouvel appareil
    device_pub      bytea       NOT NULL,
    tag             bytea,                               -- HMAC(K_pair, …), après saisie du code
    status          text        NOT NULL,                -- PENDING, ACCEPTED, CODE_SENT, APPROVED, REFUSED, EXPIRED
    expires_at      timestamptz NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, request_id)
);

-- Chaîne des commits (empreintes seulement, aucun contenu), gardée 180 jours.
CREATE TABLE backup_commit (
    user_id         uuid        NOT NULL REFERENCES backup_vault (user_id) ON DELETE CASCADE,
    n               bigint      NOT NULL,
    epoch           bigint      NOT NULL,
    prev_token      bytea,
    token           bytea       NOT NULL,                -- HMAC(K_chain_e, corps), calculé par le client
    body            bytea       NOT NULL,                -- corps canonique : entrées et empreintes de métadonnées
    grant_id        uuid        NOT NULL,
    quarantined     boolean     NOT NULL DEFAULT false,  -- destruction massive en attente de confirmation
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, n)
);
```

- Les appareils ne sont pas une table du module : `updated_by` référence le grant OAuth du compte.
- Le journal **est** la colonne `seq` de `backup_file` : une entrée n'apparaît qu'à sa dernière modification, ce qui
  suffit à un appareil qui rattrape son retard (il veut l'état courant, pas les étapes). `backup_commit` garde en plus
  la chaîne authentifiée des commits, que chaque appareil vérifie.
- Les **dossiers** ne sont pas des entrées : ils existent à travers les chemins des fichiers. Un dossier vide n'est pas
  synchronisé ; à la réception, un dossier est créé quand un fichier y arrive, et retiré quand une synchronisation l'a
  vidé (section 7.5). Les dossiers vides utiles au plugin (structure du coffre, sous-dossiers d'une affaire) sont
  recréés par le plugin lui-même au besoin.
- Les marques de suppression (`deleted`) sont gardées 180 jours (section 7.5), puis purgées.
- Supprimer le compte efface **immédiatement** ses lignes et les objets S3 de son préfixe (section 10) ; remplacer le
  miroir efface aussi les objets S3 de l'ancien préfixe (tâche de l'API), pas seulement les lignes.

## 5. API (`https://api.e-actes.app/backup/v1`)

En-têtes : `Authorization: DPoP <jeton>` et `DPoP: <preuve>` (ressource `https://api.e-actes.app/backup`, scope
`backup:rw`), `Idempotency-Key` sur les mutations. L'API, déjà fournisseur d'identité, est ici **serveur de
ressource** : elle vérifie ses propres jetons comme le font ocr et mcp (audience, scope, `client_id` =
`eactes-desktop`, rôles, preuve DPoP avec `htu` = l'URL réellement appelée sous `/backup/v1`), avec ses propres clés
de signature, sans passer par le JWKS ; une ressource distincte de `https://api.e-actes.app` tout court, pour qu'un
jeton de sauvegarde ne vaille pour rien d'autre dans l'API, et inversement. Le compte est celui du jeton : aucun identifiant de compte ni de
miroir dans les chemins. Chaque requête porte aussi `X-Eactes-Client: obsidian-plugin/<version>; formats=<min>-<max>`
(section 5.1). Les écritures portent `X-Vault-Id` et `X-Vault-Epoch` : un `vaultId` différent de celui du
miroir est refusé (`409 VAULT_MISMATCH`), une époque dépassée aussi (`409 EPOCH_CHANGED` : l'appareil recharge le
trousseau). Chaque requête vérifie aussi que le **grant de l'appareil n'est pas révoqué** (lecture de
`oauth_grant` dans la même transaction) : la révocation prend effet à la requête suivante, sans attendre l'expiration
du jeton d'accès (5 minutes). Erreurs : problem details avec `code` stable, comme le reste de l'API (`NO_VAULT`,
`VAULT_MISMATCH`, `EPOCH_CHANGED`, `ROTATION_REQUIRED`, `DEVICE_REVOKED`, `CLIENT_TOO_OLD`, `FORMAT_UNSUPPORTED`, `HEAD_MOVED`, `QUOTA_EXCEEDED`,
`REVISION_CONFLICT`, `OBJECT_NOT_AVAILABLE`, `FILE_TOO_LARGE`, `CONFIRMATION_REQUIRED`).

| Méthode et chemin | Rôle |
|---|---|
| `GET /head` | **Relevé léger** de l'état du miroir, sans corps lourd : `headN`, `headToken`, `seq`, époque, `rotationRequired`, `formatVersion` ; une seule ligne lue. Appelé toutes les 10 minutes par chaque appareil ouvert (section 7.5) ; `404 NO_VAULT` s'il n'y a pas de miroir |
| `GET /vault` | Le miroir du compte : `vaultId`, nom chiffré, époque, tête de la chaîne (`head_n`, `head_token`), `seq` courant, rotation requise, usage, `formatVersion`, versions du plugin (`minClientVersion`, `nextMinClientVersion` et sa date, `recommendedClientVersion`), `restoredAt` ; `404 NO_VAULT` s'il n'existe pas |
| `PUT /vault` | Créer le miroir : nouveau `vaultId`, clé publique de secours, trousseau de l'époque 0 (enveloppes, en-tête, tag), nom chiffré ; refusé s'il existe déjà |
| `GET /keyring?epoch={e}` | Trousseau d'une époque, avec l'enveloppe de l'appareil appelant et les clés précédentes chaînées |
| `PUT /keyring/{e}` | Nouvelle époque (rotation) : en-tête, tag, enveloppes de secours et d'appareils, clé précédente ; seulement `e = époque courante + 1`, par un appareil qui détient la clé courante, enveloppes pour **exactement** les appareils restants (`DEVICES_MISMATCH` sinon) ; `GET /vault` donne ensuite l'avancement du rechiffrement (`reencryption` : objets encore sous une époque antérieure, échéance) |
| `PUT /keyring/{e}/devices/{grantId}` | Ajouter ou renouveler la clé d'un appareil (en-tête et tag mis à jour par un détenteur de `MK_e`, après appairage ou phrase de récupération) |
| `POST /pairing` | Nouvel appareil : demande d'appairage (`requestId`, clé publique) |
| `GET /pairing` | Appareil autorisé : demandes en attente ; `POST /pairing/{id}:accept` (il affiche alors le code), `POST /pairing/{id}:refuse` |
| `PUT /pairing/{id}/tag` | Nouvel appareil : `tag` calculé avec le code saisi |
| `POST /pairing/{id}:approve` | Appareil autorisé, après vérification du `tag` : en-tête, `tag_e` et enveloppe du nouvel appareil ; `GET /pairing/{id}` : le nouvel appareil suit l'état |
| `POST /vault:replace` | Remplacer le miroir : nouveau `vaultId`, nouveau préfixe S3, nouveau trousseau ; les fichiers et objets de l'ancien sont retirés et leur effacement est programmé. Exige une **confirmation sur le site** (`202` en attente, puis effectif après confirmation ; sinon `CONFIRMATION_REQUIRED`) |
| `DELETE /vault` | Supprimer le miroir ; même **confirmation sur le site** ; effacement du préfixe S3 programmé |
| `GET /confirmations/{id}` | Suivre un remplacement ou une suppression en attente du site : `PENDING`, `CONFIRMED`, `CANCELLED`, `EXPIRED` (7 jours) ; une nouvelle demande annule la précédente |
| `GET /quarantine` | La destruction massive en quarantaine, s'il y en a une (`204` sinon) : premier commit `n`, décision (`PENDING`, ou `RESTORE` demandé sur le site), et pour chaque entrée touchée son état précédent (métadonnées scellées avec leur révision, commit et époque d'alors, objet, supprimé) |
| `POST /quarantine:restored` | Le poste a republié l'état précédent demandé sur le site : la quarantaine est close, ce qui reste en quarantaine devient orphelin (effacé après 30 jours) ; `409 RESTORE_NOT_ASKED` sinon |
| `GET /changes?since={seq}&limit=1000` | Entrées modifiées après `seq` (`fileId`, `revision`, `commitN`, `seq`, `meta`, `objectId`, `deleted`, `encryptedSize`), les commits correspondants de la chaîne (`n`, `prevToken`, `token`, corps), le `seq` et la tête courants ; une page ne coupe jamais un commit |
| `POST /objects:prepare` | Annonce `[{objectId, encryptedSize, sha256, epoch?}]` (identifiants aléatoires neufs) ; réserve le quota (`QUOTA_EXCEEDED`) ; renvoie les URL présignées `PUT`, liées à la taille et au SHA-256 annoncés. Un objet déjà annoncé par ce même envoi (reprise) n'est pas réservé deux fois. **Adoption** : un objet que la base ne connaît pas mais que S3 contient déjà, avec exactement cette taille et ce SHA-256 (appareil qui republie après une restauration de la base, ou plantage entre l'envoi et `complete`), est repris tel quel : `AVAILABLE` aussitôt, compté une fois, réponse `alreadyUploaded` sans URL. Un identifiant réutilisé pour autre chose est refusé (`OBJECT_ID_TAKEN`), jamais écrasé |
| `POST /objects/{objectId}:complete` | L'API vérifie l'objet (`HeadObject`) ; `PENDING → AVAILABLE` ; réservation → stockage |
| `POST /objects:download` | Liste d'`objectId` → URL présignées `GET` |
| `POST /files:commit` | Lot atomique `{n, prevToken, token, body, entries: [{fileId, baseRevision, meta, objectId \| null, deleted}]}` ; `n` doit valoir `head_n + 1` et `prevToken` le jeton de tête, sinon `409 HEAD_MOVED` (l'appareil reçoit les commits manquants, les vérifie, recalcule) ; pour chaque entrée, `baseRevision` doit être la révision courante (0 pour une nouvelle), sinon `409 REVISION_CONFLICT` avec, pour chaque entrée en conflit, sa révision courante, ses métadonnées et son `objectId`, et rien n'est appliqué. L'API vérifie que le corps cite exactement les entrées envoyées (identifiants, révisions, objets, empreintes des métadonnées), pas le jeton (elle n'a pas la clé). Une destruction massive est acceptée mais mise en **quarantaine** (section 7.6). Un lot peut contenir 500 entrées avec un nouveau contenu et jusqu'à 20 000 entrées sans contenu (renommages, dossiers, suppressions) : le renommage d'un dossier et de tout son contenu tient dans **un seul** commit |
| `GET /usage` | Usage et quota du compte |
| `GET /devices` | Les appareils du compte reliés à la sauvegarde : nom, détention de la clé courante, système, chiffrement du disque, activité |
| `POST /devices/{grantId}:revoke` | Retirer un autre appareil (`{wipe}` : effacement de son coffre demandé) ; `409 SELF_REVOKE` pour l'appelant |
| `POST /devices/self:wiped` | Le seul appel permis à un appareil révoqué, tant qu'un effacement lui est demandé : il l'a fait (`WIPE_DONE`) |
| `PUT /devices/self/status` | L'appareil déclare l'état du chiffrement de son disque (`ON`, `OFF`, `UNKNOWN`) et son système (section 7.7) |
| `POST /devices/{grantId}:revoke` | Révoquer un autre appareil depuis le plugin d'un appareil autorisé (même effet que sur le site) |
| `POST /events` | Le plugin signale un événement sensible fait sur le poste (suppression massive confirmée, retour en arrière du miroir détecté) |
| `PUT /vault/label` | Libellé d'affichage en clair, facultatif (section 6.1) |

**Compression des réponses HTTP** : les réponses JSON de l'API (`GET /changes` surtout, qui porte les métadonnées
chiffrées et les corps de commits en base64) sont compressées (gzip, `Accept-Encoding` du client), au-delà de 1 Kio.
Le base64 ajoute un tiers à la taille des chiffrés ; la compression en récupère une bonne partie, utile à un poste neuf
qui relit tout le journal. Sans effet sur les objets, qui vont directement de S3 au poste, en binaire et déjà
compressés avant chiffrement (`BACKUP-CRYPTO.md` §5.3). Aucune réponse de l'API ne mêle secret et donnée choisie par un
tiers : pas de risque de type BREACH.

Un `commit` ne référence que des objets `AVAILABLE` du compte ; il est la seule écriture de l'état des fichiers. Un
objet que plus aucun fichier ne référence passe `ORPHAN` (ou `QUARANTINED` si le commit est en quarantaine). La
révocation d'un appareil met `rotation_required` : tant que la rotation n'est pas faite, les écritures
(`objects:prepare`, `files:commit`) sont refusées (`409 ROTATION_REQUIRED`) ; le premier appareil autorisé en ligne
fait la rotation (`PUT /keyring/{e+1}`), puis reprend ses envois (section 7.7).

### 5.1 Versions qui coexistent

Les appareils d'un même compte ne sont pas mis à jour en même temps : Obsidian ne met pas les plugins à jour tout seul,
et un portable peut rester des semaines sans être ouvert. Deux versions sont distinguées :

- **la version du plugin** (`0.4.2`), déclarée à chaque requête dans `X-Eactes-Client` ;
- **la version de format** : un entier qui couvre tout ce qu'un autre appareil doit savoir lire (en-tête des objets et
  suite cryptographique, profil CBOR des métadonnées, maillon de la chaîne, trousseau, sens des champs de l'API ;
  `BACKUP-CRYPTO.md`). Chaque plugin déclare l'intervalle de formats qu'il sait lire et écrire (`formats=1-2`).

**Version minimale imposée par le serveur.**

- Réglage de l'API : `EACTES_BACKUP_MIN_CLIENT_VERSION` (et, pour l'annoncer à l'avance,
  `EACTES_BACKUP_NEXT_MIN_CLIENT_VERSION` avec sa date d'effet).
- Une requête d'un plugin plus ancien, ou sans `X-Eactes-Client`, est refusée **sur toutes les routes de
  sauvegarde, lectures comprises** : `426 Upgrade Required`, code `CLIENT_TOO_OLD`, avec la version minimale. Les
  lectures aussi, parce qu'un plugin trop ancien pourrait mal interpréter ce qu'il reçoit et l'appliquer au coffre.
- Le plugin arrête alors la synchronisation **sans rien perdre** : les modifications locales restent en attente
  (`dirty`) et partiront après la mise à jour. Message `CLIENT_TOO_OLD` (section 7.9) avec un bouton qui ouvre la page
  des plugins communautaires d'Obsidian.
- **Annonce** : dès qu'une nouvelle version minimale est programmée, `GET /vault` la renvoie avec sa date ; le plugin
  affiche un bandeau « mettez à jour avant le … » et la page du compte signale les appareils concernés. Le délai
  d'annonce est d'au moins 14 jours, sauf faille de sécurité (effet immédiat).
- Les autres services (ocr, mcp) ne sont pas concernés : seul le plugin parle à la sauvegarde.

**Version de format d'un miroir.**

- `backup_vault.format_version` est la plus haute version de format écrite dans le miroir. Le serveur refuse
  (`409 FORMAT_UNSUPPORTED`) toute requête d'un plugin dont le format maximal est inférieur : il ne saurait pas lire
  ce que les autres appareils ont écrit.
- Un plugin n'écrit jamais un format que le serveur n'a pas autorisé : il écrit le plus haut format commun à son
  intervalle et au format autorisé (`allowedFormat` dans `GET /vault`).
- **Changer de format se fait en deux temps** :
  1. une version K du plugin sait **lire** le format N+1, mais écrit toujours N ;
  2. une fois K installée partout (version minimale relevée à K, après annonce), le serveur autorise N+1 ; les
     plugins l'écrivent alors, et `format_version` passe à N+1 au premier commit qui l'utilise.

  Aucun appareil n'est ainsi jamais mis devant un format qu'il ne sait pas lire.
- Les entrées anciennes ne sont pas réécrites : un plugin sait lire tous les formats de son intervalle, et le
  rechiffrement d'une rotation (section 7.7) les réécrit au format courant au passage.
- Une version du plugin ne retire la lecture d'un ancien format que lorsque plus aucun miroir ne contient d'entrée à
  ce format (mesuré côté serveur par les versions de format de chaque objet).

**Ce qui n'est pas versionné ainsi** : la disposition des clés S3 (`v1/`, section 2.1), interne au serveur, et le chemin
de l'API (`/backup/v1`), qui ne changerait que pour une refonte complète.

Routes de la session du site (cookie), pour la page « Mon compte » (section 6.1) : `GET /api/account/backup`,
`POST /api/account/backup/confirmations/{id}` (confirmer un remplacement ou une suppression),
`POST /api/account/backup/confirmations/{id}:cancel` (refuser), `POST /api/account/backup/quarantine/{n}:confirm`
(confirmer une destruction massive : ses contenus seront effacés après 30 jours) et
`POST /api/account/backup/quarantine/{n}:restore` (rétablir l'état d'avant : le prochain poste connecté, qui seul
détient la clé, republie les métadonnées et contenus précédents, puis appelle `quarantine:restored`).

## 6. Quota et consommation

- **Ce qui compte** : la taille **chiffrée** des objets encore dans S3 (`AVAILABLE`, `ORPHAN`, `QUARANTINED`) ; les
  métadonnées (quelques centaines d'octets par fichier) sont négligées. Sans déduplication, un contenu en double
  compte autant de fois qu'il y a de copies ; un renommage ne change rien. Pendant le rechiffrement après une
  rotation, l'ancien et le nouvel objet coexistent brièvement : ce surplus n'est pas décompté du quota.
- **Réservation** : `objects:prepare` ajoute à `reserved_bytes`, sous verrou de la ligne `backup_usage`, et refuse
  (`QUOTA_EXCEEDED`) si `stored + reserved + annoncé > app_user.backup_quota_bytes` ; `complete` transfère la taille **vérifiée** de
  `reserved` à `stored` ; une réservation non confirmée expire (1 h) et est rendue.
- **Libération** : effacement d'un objet orphelin après le délai de grâce → `stored_bytes` diminue dans la même
  transaction.
- **Contrôle** : réconciliation quotidienne de `backup_usage` avec la base (somme des objets) et avec l'inventaire du
  bucket (objets inconnus, tailles divergentes) ; écarts journalisés.
- **Dépassement** : le plugin cesse d'envoyer, garde ses modifications en attente et le dit ; rien n'est perdu sur
  le poste.
- **Quota** : colonne `backup_quota_bytes` du compte (`app_user`), réglée selon l'offre souscrite (par
  l'administration ou la facturation) ; `0` = pas de sauvegarde ; affiché dans les réglages du plugin et sur le site.
  Le quota s'applique au compte, quels que soient ses rôles (`FREEBIE` compris, si on lui accorde un volume).

### 6.1 Espace du compte sur le site

La page « Mon compte » de www.e-actes.app présente la sauvegarde, avec la session du site (cookie, comme le reste de
la page), par `GET /api/account/backup`, et l'action sur les appareils par les routes existantes
(`/api/account/devices`). Le site ne détient pas la clé du coffre : il n'affiche que ce que le serveur connaît
(section 0), jamais un nom de fichier, un chemin ni un contenu.

**Le coffre sauvegardé** (un par compte)

- **Nom** : le nom du coffre est chiffré, le site ne peut pas le lire. Il affiche un **libellé d'affichage en clair**,
  facultatif, choisi par l'avocat dans le plugin (ex. « Cabinet »), avec l'avertissement qu'il est visible
  d'e-actes.app ; à défaut, « Coffre sauvegardé ».
- **Taille** : espace utilisé (`stored_bytes`) sur le quota de l'abonnement, en valeur et en pourcentage ; espace
  **en attente de libération** (contenus remplacés ou supprimés, gardés 30 jours) avec la date de libération.
- Nombre de fichiers, date de création du miroir, **dernière synchronisation** (dernier `commit`) et
  l'appareil qui l'a faite.

**Les appareils** (liste existante des appareils du compte, complétée)

- Pour chaque appareil qui synchronise : empreinte courte du jeton de tête qu'il a vérifié (comparable à celle
  affichée dans le plugin), dernière synchronisation (envoi, réception), et alerte « **en retard** »
  au-delà de 30 jours sans réception, « **à resynchroniser** » au-delà de 180 jours (section 7.5) ; Claudian
  apparaît sans activité de sauvegarde (il n'y a pas accès).
- **Chiffrement du disque** de chaque appareil (déclaré par le plugin : chiffré, non chiffré, inconnu), avec une
  alerte rouge pour un appareil non chiffré.
- **Révoquer** l'appareil (coupe aussi la sauvegarde), qui déclenche une rotation d'époque ; l'état de la rotation et
  du rechiffrement (date de fin) est affiché. En tête de page, un bouton **« Appareil perdu ou volé ? »** (section
  7.7).

**L'évolution et l'activité**

- Courbe de l'espace utilisé (un point par jour) et volumes envoyés et téléchargés du mois.
- **Journal des événements sensibles** : création, remplacement ou suppression du miroir, suppression massive
  confirmée (nombre de fichiers, appareil), appareil révoqué, quota atteint ; sans nom de fichier.

**Les alertes** (aussi par courriel)

- Quota à 80 % et à 100 % (les envois s'arrêtent).
- Appareil en retard ; suppression massive confirmée sur un appareil ; miroir remplacé ; **destruction massive en
  quarantaine** (à confirmer ou à rétablir) ; **retour en arrière du miroir** détecté par un appareil.

**Les actions**

- Changer d'offre (volume).
- **Confirmer** (ou refuser) un remplacement ou une suppression du miroir demandé depuis un appareil ; confirmer ou
  **rétablir** une destruction massive en quarantaine. Ces confirmations, hors du poste, sont ce qui protège d'un poste
  compromis.
- Consulter les fichiers, appairer un appareil : **dans le plugin seulement**, qui détient la clé ; le site le dit. Pas de téléchargement des fichiers depuis le site (ils ne seraient pas lisibles).
- Demandes d'appairage en cours (appareil, date) ; le code ne s'affiche **que** sur l'appareil autorisé, jamais sur le
  site.
- Rappel : la phrase de récupération ne peut pas être retrouvée par e-actes.app ; le site rappelle de la garder
  notée et rangée, et que tous les appareils et la phrase perdus rendent la sauvegarde irrécupérable.

Données ajoutées pour cette page :

```sql
-- Préfixes S3 à effacer en entier (compte supprimé, miroir remplacé) ; sans lien avec le compte, qui n'existe plus.
CREATE TABLE backup_purge (
    storage_prefix  text        PRIMARY KEY,
    requested_at    timestamptz NOT NULL DEFAULT now(),
    attempts        integer     NOT NULL DEFAULT 0
);

-- Activité de sauvegarde de chaque appareil (grant OAuth).
CREATE TABLE backup_device (
    user_id         uuid        NOT NULL REFERENCES backup_vault (user_id) ON DELETE CASCADE,
    grant_id        uuid        NOT NULL,                -- eactes.oauth_grant (appareil)
    last_push_at    timestamptz,
    last_pull_at    timestamptz,
    last_pull_seq   bigint,                              -- curseur, pour mesurer le retard
    disk_encryption text        NOT NULL DEFAULT 'UNKNOWN', -- ON, OFF, UNKNOWN (déclaré par le plugin, section 7.7)
    os              text,                                -- windows, macos, linux
    status_at       timestamptz,                         -- dernière déclaration
    wipe_requested  boolean     NOT NULL DEFAULT false,  -- effacement à distance demandé (au mieux, section 7.7)
    PRIMARY KEY (user_id, grant_id)
);

-- Un point par jour et par compte : courbe de l'espace utilisé, volumes transférés.
CREATE TABLE backup_usage_daily (
    user_id         uuid        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    day             date        NOT NULL,
    stored_bytes    bigint      NOT NULL,
    uploaded_bytes  bigint      NOT NULL DEFAULT 0,
    downloaded_bytes bigint     NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
);

-- Événements sensibles, affichés au compte (jamais de nom de fichier).
CREATE TABLE backup_event (
    id              bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         uuid        NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    kind            text        NOT NULL,                -- VAULT_CREATED, VAULT_REPLACED, VAULT_DELETED,
                                                         -- MASS_DELETE, QUARANTINE, DEVICE_REVOKED, ROTATION, WIPE_DONE,
                                                         -- ROLLBACK_DETECTED, QUOTA_REACHED
    grant_id        uuid,                                -- appareil à l'origine, s'il y en a un
    detail          jsonb,                               -- nombres seulement (fichiers, octets)
    created_at      timestamptz NOT NULL DEFAULT now()
);
```

`backup_vault` gagne `display_label text` (le libellé d'affichage en clair, facultatif). Le plugin signale la
suppression massive confirmée par `POST /events` (`{kind: "MASS_DELETE", files: n}`) ; les autres événements sont
enregistrés par l'API.

## 7. Synchronisation

### 7.1 Identité du coffre (`vaultId`)

Le contenu d'un coffre, son nom et son chemin changent : l'empreinte n'est pas calculée, elle est **tirée au hasard
une fois** et enregistrée des deux côtés.

- **Génération** : 128 bits aléatoires (`crypto.getRandomValues`), à la création du miroir.
- **Côté serveur** : `backup_vault.vault_id`, en clair (aléatoire, il ne révèle rien).
- **Côté poste** : dans l'état du plugin (`data.json`, section `state`, sous `.obsidian/`, jamais synchronisé), avec
  `authDeviceId`.
- **Remplacement** : remplacer le miroir tire un **nouveau** `vaultId` (et un nouveau trousseau). Un appareil qui a encore
  l'ancien est refusé (`VAULT_MISMATCH`) au lieu de pousser son vieil état dans le nouveau miroir.
- **Lien avec l'emplacement** : copier le dossier d'un coffre copie aussi `.obsidian/`, donc `vaultId` et
  `authDeviceId`. Sur un autre ordinateur, sans danger (l'index local, dans IndexedDB, y manque : l'appareil repasse
  par « rejoindre »). Sur le même ordinateur, les deux dossiers partageraient l'index local, la clé DPoP et le jeton
  du compte. L'état du plugin garde donc aussi l'identifiant qu'Obsidian donne au coffre sur cette machine
  (`app.appId`, propre au dossier, pas copié avec lui ; API interne, par `core/obsidian-internals.ts` avec son
  contrôle `has…()`). S'il ne correspond plus, le dossier est traité comme une copie : nouvel `authDeviceId` (nouvel
  appareil, nouvelle connexion au compte), `vaultId` effacé, passage par la décision 7.2. Ce contrôle protège aussi
  la connexion au compte, qui a le même défaut aujourd'hui.

### 7.2 Décision à la connexion

| État local | Serveur | Décision |
|---|---|---|
| `vaultId` = celui du miroir | miroir existant | même coffre : synchroniser |
| pas de `vaultId` | pas de miroir | proposer de **créer** le miroir (phrase de récupération affichée et vérifiée, nouveau `vaultId`) |
| pas de `vaultId`, coffre vide (ou seulement la structure créée par le plugin) | miroir existant | **rejoindre** : appairage depuis un appareil autorisé (ou phrase de récupération), tout télécharger, enregistrer le `vaultId` |
| pas de `vaultId`, coffre non vide | miroir existant | **comparer** (7.3), puis l'avocat choisit : rejoindre, remplacer, ne pas synchroniser |
| `vaultId` ≠ celui du miroir | miroir existant | miroir remplacé ailleurs, ou autre compte : bloqué, mêmes trois choix |

- **Rejoindre** un coffre non vide fusionne : les fichiers locaux absents du miroir y sont ajoutés, ceux du miroir
  absents localement sont téléchargés, les fichiers de même chemin et de contenu différent suivent les règles de
  conflit (7.5). Confirmation obligatoire.
- **Remplacer** efface le miroir et y envoie ce coffre (`vault:replace`) ; les autres appareils seront bloqués.
  Confirmation forte dans le plugin (saisie du nom du coffre), **puis sur le site**.
- **Ne pas synchroniser** : la sauvegarde reste désactivée pour ce coffre ; rien n'est envoyé.
- Jamais de fusion silencieuse.

### 7.3 Comparaison par contenu (aide à la décision)

Une fois l'appareil appairé (clé du coffre ouverte), le plugin calcule le `contentMac` de chaque fichier local (`HMAC(K_cmp, contenu)`) et
le compare à ceux du miroir, qu'il lit dans les métadonnées déchiffrées (reçues par `changes`) :
« 4 812 fichiers sur 4 900 sont déjà dans la sauvegarde ; 88 n'y sont pas ; 312 fichiers de la sauvegarde manquent
ici ». Proche de 100 % : une copie du même coffre (rejoindre). Proche de 0 % : un autre coffre (ne pas fusionner). Le
serveur n'apprend rien : la comparaison se fait entièrement sur le poste.

### 7.4 Index local

Pour chaque fichier connu : `fileId`, chemin, `revision`, `objectId`, `contentMac`, taille et date sur le disque
(l'état de base des fusions, section 7.5), et l'état d'envoi (`dirty` : modifié localement, pas encore confirmé par un
commit) ; plus le curseur `seq` et la **tête vérifiée** de la chaîne (`n`, jeton). Stocké hors du coffre (IndexedDB, nommé par `authDeviceId`), **chiffré** (`K_local`),
reconstructible : perdu, le plugin relit tout le journal (`since=0`) et rapproche par `contentMac` — il perd alors
la tête mémorisée, comme un nouvel appareil (section 7.6).

### 7.5 Envoi, réception, conflits

**Envoi (push) : déclenchement**

L'envoi suit l'enregistrement des fichiers, sans envoyer chaque frappe : Obsidian enregistre une note pendant la
saisie toutes les deux secondes environ, et un fichier entier est envoyé à chaque fois qu'il part.

1. **Sources de changements** :
   - événements du coffre d'Obsidian : `create`, `modify`, `rename`, `delete` (y compris les fichiers écrits par
     d'autres programmes pendant qu'Obsidian est ouvert, qu'Obsidian détecte) ;
   - **au démarrage**, comparaison du coffre avec l'index (taille et date d'abord ; `contentMac` seulement si elles
     diffèrent) : modifications faites quand Obsidian était fermé (dossier du Bureau, Outlook, Word, autre
     logiciel) ;
   - **rescan de sûreté** toutes les heures, de la même façon, pour rattraper un événement manqué ;
   - commande « **Sauvegarder maintenant** » (et bouton dans la barre d'état), qui vide la file sans attendre.
2. **Ce qui est ignoré** : les chemins exclus (section 8) ; les événements causés par la synchronisation elle-même
   (application d'un lot reçu) ; un `modify` sans changement de contenu (même `contentMac` que l'index : Obsidian
   réécrit parfois un fichier à l'identique) ; les dossiers (création, suppression, vides).
3. **Délai de calme par fichier** : un fichier modifié est marqué `dirty` et part quand il n'a plus bougé depuis
   **30 secondes** ; s'il est modifié sans interruption, il part quand même au plus tard **5 minutes** après sa première
   modification non envoyée (saisie longue). Les fichiers écrits par d'autres programmes (PDF téléchargé, document
   Word enregistré dans le coffre) ne sont lus que lorsque leur taille et leur date sont stables sur deux relevés à
   5 secondes d'intervalle ; les fichiers de verrou (`~$*`) et temporaires sont ignorés.
4. **Lots** : les fichiers prêts sont regroupés dans un même `commit` (fenêtre de 10 secondes ; au plus les limites de
   la section 9) ; un renommage de dossier (tous ses fichiers, nouveaux chemins) part toujours dans **un seul** commit.
5. **File et reprise** : l'état `dirty` est dans l'index local : une coupure de réseau, la fermeture d'Obsidian ou un
   plantage ne perdent rien ; au retour du réseau ou au démarrage suivant, la file reprend. Nouvel essai avec un délai
   croissant (de 10 secondes à 10 minutes) ; les envois d'objets se font deux à quatre à la fois, les gros fichiers
   en multipart repris là où ils s'étaient arrêtés.
6. **À la fermeture d'Obsidian** : un dernier envoi est tenté, sans le garantir (Obsidian n'attend pas la fin) ; ce qui
   n'est pas parti reste `dirty` et part au démarrage suivant.
7. **Premier envoi d'un coffre** (création du miroir ou rejoindre un miroir vide) : par lots, les notes avant les
   pièces volumineuses, avec la progression affichée ; Obsidian reste utilisable pendant ce temps.
8. **Barre d'état** : « Sauvegarde à jour », « n fichiers en attente », « hors ligne », « quota atteint », « en
   erreur » (un clic ouvre le détail) ; la date du dernier envoi réussi est dans les réglages.

**Envoi (push) : étapes**

1. **Renommage ou déplacement** : l'événement `rename` d'Obsidian donne l'ancien chemin ; l'index retrouve le
   `fileId` ; même `fileId`, nouvelles métadonnées, pas d'envoi de contenu. **Dossier** renommé ou déplacé : chacun de
   ses fichiers (nouveau chemin) part dans **un seul** `commit`, appliqué d'un bloc. Hors d'Obsidian (fichier disparu
   à un endroit, apparu ailleurs avec le même contenu), le rapprochement se fait par `contentMac` ; s'il est ambigu
   (plusieurs fichiers identiques) ou si le contenu a aussi changé, c'est une suppression et une création (sans
   historique, rien n'est perdu).
2. Contenus nouveaux : un `objectId` aléatoire neuf par contenu, chiffrement (`BACKUP-CRYPTO.md` §5),
   `objects:prepare`, envoi direct vers S3, `complete`.
3. `files:commit` du lot, chaîné sur la tête connue ; `409 HEAD_MOVED` : réception, puis nouveau calcul ;
   `409 REVISION_CONFLICT` : fusion (ci-dessous) ; dans les deux cas, les métadonnées sont **rechiffrées** (révision et
   commit changent) avant le nouvel essai. Les fichiers du lot ne quittent l'état `dirty` qu'une fois le commit
   accepté.

**Fichiers du coffre envoyés** : tous ceux de la section 8, y compris les **vues Bases** (`.base` : tableaux de bord,
catalogues), petites et que l'avocat peut personnaliser, et les fichiers que le plugin crée lui-même (`AGENTS.md`,
skills, modèles) : comme deux appareils créent ces derniers à l'identique, les règles de fusion les rapprochent sans
conflit (ci-dessous).

**Réception (pull)**

1. **Déclenchement** : au démarrage d'Obsidian, après chaque envoi réussi, à la commande « Sauvegarder maintenant », au
   retour du réseau, et **toutes les 10 minutes** un relevé de la tête (`GET /head`, point d'accès léger : `headN` et
   `headToken` comparés à la tête mémorisée) ; si elle a avancé, `changes?since=<curseur>` ; si elle a reculé, ou si le
   jeton diffère pour un numéro déjà vérifié, retour en arrière (section 7.6). Le même relevé signale une rotation
   requise et un format plus récent ; `GET /vault`, plus complet (usage, versions du plugin en vigueur), n'est lu qu'au
   démarrage et à l'ouverture des réglages. Une modification faite sur un appareil apparaît donc sur
   les autres dans les 10 minutes (ou dès qu'ils envoient eux-mêmes).
2. **Vérifications avant toute application** (`BACKUP-CRYPTO.md` §6 et §7) : chaîne des commits recalculée depuis la
   tête mémorisée ; chaque entrée présente dans un commit vérifié ; champs visibles égaux à ceux des métadonnées
   déchiffrées ; révisions jamais en recul ; `sha256` de chaque objet téléchargé vérifié. Un échec arrête la
   synchronisation (rien n'est appliqué) et alerte ; un recul de la tête est un **retour en arrière** (section 7.6).
3. Ordre d'application d'un lot : **renommages et déplacements**, puis **contenus** nouveaux ou modifiés, puis
   **suppressions**. Un chemin libéré dans le lot est ainsi disponible avant d'être réutilisé ; les dossiers
   nécessaires sont créés au passage.
4. Renommage appliqué par **`vault.rename`**, et **pas** par `fileManager.renameFile` : ce dernier réécrit aussi les
   liens des autres notes, ce que l'appareil d'origine a déjà fait (les notes modifiées arrivent dans le même
   journal) ; les liens seraient réécrits deux fois, d'où de fausses modifications et des conflits.
5. Fichier supprimé → corbeille d'Obsidian. Un dossier **vidé par la synchronisation** (dont elle a retiré ou déplacé
   le dernier fichier) est retiré ; un dossier qui contient encore des fichiers locaux, ou qui était déjà vide, est
   laissé tel quel.
6. Pendant l'application, les réactions du plugin aux créations et modifications sont **suspendues** (OCR automatique,
   synchronisation de l'agenda, classement) : un fichier reçu n'est pas un nouveau fichier du cabinet.
6 bis. **Fichier ouvert dans l'éditeur** quand sa nouvelle version arrive :
   - ouvert **avec** une modification locale pas encore envoyée (`dirty`, ou une saisie dans les dernières secondes que
     l'éditeur n'a pas encore enregistrée) : on n'écrit pas par-dessus ; la version locale est enregistrée et traitée
     comme une modification concurrente (règles de fusion ci-dessous : copie de conflit si le contenu diffère) ;
   - ouvert **sans** modification locale : la nouvelle version est écrite par l'API d'Obsidian (`vault.modify`), qui
     recharge l'éditeur ; la position de lecture est conservée autant que possible ;
   - fichier **renommé ou supprimé** à distance alors qu'il est ouvert : renommé sous l'éditeur (l'onglet suit) ;
     supprimé : l'onglet est fermé et le fichier mis à la corbeille, sauf modification locale en attente (alors il est
     recréé, règle « supprimé contre modifié »).
7. Le curseur et la tête mémorisée n'avancent qu'une fois le lot appliqué.

**Conflits : fusion champ par champ**

Le verrou par révision renvoie `409` au second appareil dès que la même entrée a changé ailleurs. Le plugin compare
alors, pour chaque champ, l'état distant, son état local et l'état de base (dernier état connu, dans l'index) :

| Distant / local | Règle |
|---|---|
| Chemin changé d'un côté, contenu changé de l'autre | Fusion : nouveau chemin de l'un, nouveau contenu de l'autre ; pas de conflit |
| Chemin changé des deux côtés (deux déplacements) | Le premier arrivé (distant) l'emporte ; le fichier local est déplacé au chemin distant, et c'est signalé ; pas de copie |
| Contenu changé des deux côtés, **à l'identique** (même `contentMac` : fichier réécrit de la même façon par le plugin sur deux appareils) | Aucun conflit : la version distante est adoptée |
| Contenu changé des deux côtés | Version distante au chemin ; version locale enregistrée comme **nouvelle entrée** `<nom> (conflit <appareil> <date>).<ext>`, signalée ; rien n'est fusionné ni écrasé |
| Supprimé d'un côté, modifié (contenu ou chemin) de l'autre | La modification l'emporte (l'entrée est recréée), signalé |

**Règles de chemin** (appliquées par le plugin, le serveur ne lisant pas les chemins) :

- **Noms normalisés à l'enregistrement** : à chaque création ou renommage d'un fichier ou d'un dossier dans le coffre
  (événements `create` et `rename`, comparaison au démarrage, rescan), le plugin vérifie le nom et, s'il ne respecte
  pas les règles ci-dessous, le **renomme aussitôt** (`fileManager.renameFile`, qui met à jour les liens des notes) ;
  une notice indique l'ancien et le nouveau nom (`NAME_NORMALIZED`). Rien n'est refusé à l'envoi : un nom non conforme
  n'atteint jamais le miroir.
  - **Accents** : forme Unicode composée **NFC** (`é` en un seul caractère). macOS écrit souvent la forme décomposée
    (NFD : `e` suivi de l'accent) ; sans normalisation, un même nom aurait deux encodages et apparaîtrait en double, ou
    en conflit sans fin, entre un Mac et un PC. Les accents eux-mêmes sont conservés (les dossiers du plugin en
    contiennent : `15 Bac à sable`, `60 Documentation/Modèles`).
  - **Caractères interdits sous Windows** (`< > : " \ | ? *`, caractères de contrôle) : remplacés par `-` ; **point
    ou espace final** retirés ; **noms réservés** (`CON`, `PRN`, `AUX`, `NUL`, `COM1` à `COM9`, `LPT1` à `LPT9`, avec ou
    sans extension) : suffixés de `_`. Un poste Windows peut ainsi toujours reproduire le coffre.
  - Si le nouveau nom est déjà pris, suffixe ` (2)`, ` (3)`…
  - À la **création du miroir**, une première passe normalise tout le coffre, après en avoir montré la liste à
    l'avocat (« 12 noms vont être corrigés »).
  - À la **réception**, un nom non conforme (écrit par un plugin plus ancien) est normalisé de la même façon avant
    d'être appliqué, et le renommage est renvoyé au miroir.

- **Collision** : deux entrées distinctes au même chemin (créées sur deux appareils) : si leur contenu est identique
  (même `contentMac` ; cas des vues Bases, d'`AGENTS.md` ou des modèles créés par le plugin sur chaque appareil), elles
  sont **rapprochées** : l'entrée locale adopte le `fileId` distant, sans conflit ; sinon la seconde reçoit le suffixe
  de conflit.
- **Casse** : sous Windows et macOS, `Note.md` et `note.md` sont le même fichier ; deux chemins égaux à la casse près
  sont traités comme une collision sur tous les appareils (même sous Linux), pour que le coffre reste identique
  partout.
- **Longueur** : chemin limité à 240 caractères (marge sous la limite historique de Windows) ; au-delà, refusé à
  l'envoi avec un message.
- **Appareil absent** plus longtemps que la conservation des marques de suppression (180 jours) : resynchronisation
  complète, où l'état du serveur l'emporte pour les entrées que l'appareil n'a pas modifiées.

### 7.6 Garde-fous (sans historique)

- **Délai de grâce** : un contenu remplacé ou supprimé (objet `ORPHAN`) reste dans S3 **30 jours** avant effacement,
  avec la métadonnée précédente de son entrée.
- **Suppression massive, sur le poste** : si un lot reçu supprimerait plus de 50 fichiers ou 10 % du coffre, le plugin
  demande confirmation avant d'appliquer ; un envoi équivalent est aussi confirmé.
- **Quarantaine, côté serveur** (ce qu'un poste compromis ne peut pas contourner) : un commit qui supprime ou remplace
  plus de 10 % du coffre ou plus de 200 entrées en une heure est accepté mais mis en quarantaine ; ses objets
  remplacés passent `QUARANTINED` (pas d'effacement), l'avocat est alerté et doit **confirmer sur le site**, ou
  **rétablir** l'état d'avant (métadonnées et objets précédents encore là).
- **Opérations destructrices** (remplacer, supprimer le miroir) : confirmées sur le site, pas seulement depuis un
  appareil.
- **Retour en arrière du miroir** (restauration de la base, serveur malveillant) : un appareil qui voit la tête
  reculer, ou un jeton différent pour un commit déjà vérifié, s'arrête **sans rien appliquer**, alerte, et signale
  l'événement (`ROLLBACK_DETECTED`). Reprendre exige un choix explicite sur un appareil : republier son état (nouveau
  commit chaîné sur sa tête vérifiée) ou accepter celui du serveur. Après une restauration de la base annoncée par le
  service (`restoredAt`, section 10.2), « republier » est proposé comme action recommandée (message
  `SERVICE_RESTORED`) : c'est sans risque même si l'annonce était fausse, puisque l'appareil ne publie que son propre
  état vérifié. Limite assumée : un appareil sans état (nouveau,
  ou index local perdu) ne peut pas détecter un miroir tronqué ; l'empreinte de la tête, affichée sur le site et dans
  chaque plugin, permet de comparer.
- Les fichiers supprimés localement par une synchronisation vont dans la corbeille d'Obsidian.

### 7.7 Vol ou perte d'un appareil : chiffrement du disque et révocation

Sans phrase de passe, un appareil autorisé ouvre le coffre seul : sa clé d'appareil est dans le profil d'Obsidian, sur
son disque. Le coffre lui-même y est d'ailleurs en clair. Deux protections en découlent, et l'UX doit les **pousser
fortement** :

1. **Le chiffrement du disque** protège ce qui est sur la machine volée (le coffre en clair, la clé d'appareil). Rien
   d'autre ne le fait : ni la révocation, ni la rotation.
2. **La révocation immédiate** protège tout le reste : plus d'accès au miroir, plus rien de nouveau lisible.

**Chiffrement du disque : ce que fait le plugin**

- **Détection**, sans droits d'administrateur, au démarrage et une fois par jour :
  - Windows : état BitLocker du volume du coffre (propriété `System.Volume.BitLockerProtection` par le Shell, via
    `core/process.ts`) ;
  - macOS : `fdesetup status` (FileVault) ;
  - Linux : le volume du coffre est-il sur un périphérique `crypt` (dm-crypt / LUKS, `lsblk`) ;
  - résultat : chiffré, non chiffré, inconnu ; déclaré au serveur (`PUT /devices/self/status`) pour la page du
    compte.
- **À la création du miroir et à chaque appairage**, une étape dédiée et non contournable sans réponse :
  - disque chiffré : confirmation, on continue ;
  - non chiffré ou inconnu : explication courte (« en cas de vol, toute personne qui démarre ce disque lit vos dossiers
    et peut ouvrir la sauvegarde »), lien vers la marche à suivre du système (BitLocker, FileVault, LUKS), et pour
    continuer quand même, case **« Je comprends le risque »** cochée explicitement ; le choix est enregistré.
- **Ensuite** : bandeau permanent dans la section « Sauvegarde » des réglages tant que le disque n'est pas chiffré ;
  rappel à chaque démarrage pendant les 7 premiers jours, puis chaque semaine ; alerte rouge sur la page du compte et
  dans le courriel récapitulatif.
- **Verrouillage de la session** : le plugin rappelle aussi de verrouiller l'écran automatiquement (une session
  ouverte donne tout, disque chiffré ou non).
- **Pourquoi c'est aussi une obligation** : la perte d'un ordinateur contenant des données personnelles de clients est
  une violation de données au sens du RGPD (notification à la CNIL sous 72 heures, article 33) ; la communication aux
  personnes concernées n'est pas exigée si les données étaient chiffrées (article 34, §3, a). Le plugin le mentionne,
  sans se substituer à l'analyse du cabinet.

**Révocation : comment elle fonctionne**

*Déclencher* — elle doit être possible en quelques secondes, de n'importe où :

- **Sur le site**, depuis n'importe quel navigateur (téléphone compris) : bouton **« Appareil perdu ou volé ? »** en
  tête de la page du compte, qui liste les appareils et révoque d'un clic, avec une seule confirmation (pas de lien par
  courriel ni de délai : la vitesse prime). L'adresse est imprimée sur la feuille de la phrase de récupération et
  rappelée dans chaque courriel d'alerte.
- **Depuis le plugin** d'un autre appareil autorisé (réglages, liste des appareils, `POST /devices/{grantId}:revoke`).
- Par le **support** d'e-actes.app, sur demande vérifiée, si l'avocat n'a plus accès à son compte.

*Effets immédiats* (une transaction, côté API) :

1. Le grant OAuth de l'appareil est révoqué : jetons de rafraîchissement morts ; et comme chaque requête de sauvegarde
   vérifie le grant (section 5), plus aucune requête n'est acceptée, sans attendre l'expiration du jeton d'accès.
2. Ses demandes d'appairage en cours sont annulées ; aucune nouvelle URL présignée ne lui est émise (celles déjà
   émises expirent dans leurs 10 minutes de validité : elles ne donnent que des chiffrés que l'appareil sait déjà lire).
3. Le coffre passe `rotation_required` : **toute écriture est refusée** (`ROTATION_REQUIRED`) jusqu'à la rotation,
   pour que rien de nouveau ne soit chiffré avec une clé que l'appareil révoqué connaît.
4. Événement `DEVICE_REVOKED`, courriel de confirmation à l'avocat (et alerte si la révocation n'a pas été faite par
   lui : une révocation abusive se remarque aussitôt).

*Rotation* (`BACKUP-CRYPTO.md` §8.3) :

- Le premier appareil autorisé en ligne la fait **automatiquement**, sans saisie : il voit `rotationRequired`
  dans le relevé de la tête (`GET /head`, au démarrage et toutes les 10 minutes) ; si la rotation est requise, il tire la clé de l'époque suivante, l'enveloppe
  pour la clé de secours et pour les appareils restants, retire l'appareil révoqué du trousseau, puis reprend ses
  envois.
- **Avocat qui n'avait qu'un appareil** (le cas le plus courant de vol) : personne ne peut faire la rotation, mais
  personne n'écrit non plus. Au premier poste neuf, rejoint par la **phrase de récupération**, la rotation est faite
  avant toute autre chose.
- **Rechiffrement progressif** des objets de l'ancienne époque, en tâche de fond, en 30 jours au plus ; la page du
  compte montre l'avancement.

*Ce que la révocation ne fait pas*, dit clairement à l'avocat au moment où il révoque : elle ne protège pas les
fichiers déjà présents sur le disque volé (seul le chiffrement du disque le fait), ni ce que l'appareil a pu copier
avant.

*L'appareil révoqué lui-même* : à sa prochaine requête, il reçoit `403 DEVICE_REVOKED`. Le plugin efface alors sa clé
d'appareil, son index local et sa session de sauvegarde, et l'affiche (« cet appareil a été retiré de la sauvegarde ;
appairez-le à nouveau pour reprendre »). Ce nettoyage ne sert qu'à un appareil légitime révoqué par erreur : un voleur
n'a aucune raison de laisser Obsidian se connecter.

*Effacement à distance (au mieux)* : à la révocation, l'avocat peut aussi demander l'**effacement du coffre** sur cet
appareil (`wipe_requested`, sur le grant). Si l'appareil se connecte encore une fois, il l'apprend soit par le refus
de la sauvegarde (`403 DEVICE_REVOKED` avec `"wipe": true`, tant que son jeton d'accès vit), soit au rafraîchissement de
son jeton (`invalid_grant` avec `"eactes_wipe": true`, donné seulement après vérification de sa clé DPoP) ; le plugin
met alors les fichiers du coffre à la corbeille du système (il ne peut pas la vider), efface sa clé d'appareil et son
index, et le signale s'il le peut encore (`POST /devices/self:wiped`, événement `WIPE_DONE`). C'est une mesure
d'appoint, jamais une garantie : elle ne fonctionne que si l'appareil volé est démarré, ouvre Obsidian et se connecte.

### 7.8 Reconstitution d'un poste neuf

Cas d'un appareil qui rejoint un miroir avec un coffre vide (nouveau poste, poste réinstallé, appareil volé remplacé).

1. **Préalables** : appairage ou phrase de récupération (section 7.2), puis rotation si elle est requise (section 7.7).
2. **Inventaire** : tout le journal (`changes?since=0`, par pages), chaîne vérifiée, métadonnées déchiffrées ; liste
   des fichiers à créer et taille totale.
3. **Place disque** : la taille totale (plus 10 %) est comparée à l'espace libre du disque du coffre ; si elle manque,
   la reconstitution ne démarre pas et l'avocat est prévenu.
4. **Mode reconstitution** : les fonctions d'e-actes qui réagissent aux fichiers (synchronisation de l'agenda, OCR
   automatique, classement, contrôles) sont **en pause** jusqu'à la fin ; la création de la structure du coffre par le
   plugin attend aussi la fin, pour ne pas créer en double ce que le miroir apporte.
5. **Ordre** : d'abord les notes et les vues (`.md`, `.base`), qui rendent le coffre consultable très vite ; puis les
   autres fichiers par taille croissante ; quatre téléchargements à la fois.
6. **Écriture** : chaque objet est vérifié (`sha256`), déchiffré, écrit dans un fichier temporaire du dossier cible
   puis renommé (un fichier n'apparaît que complet), directement sur le disque (`vault.adapter`), pas par une création
   Obsidian que d'autres plugins (Templater) interpréteraient.
7. **Pendant ce temps** : le coffre est utilisable en lecture ; un fichier pas encore téléchargé est simplement absent.
   Progression affichée (fichiers, octets, temps restant estimé). Les modifications faites pendant la reconstitution
   sont envoyées normalement ensuite.
8. **Reprise** : chaque fichier reconstitué est inscrit dans l'index local ; une coupure ou une fermeture d'Obsidian
   reprend là où elle s'est arrêtée.
9. **Fin** : vérification complète (nombre de fichiers, `contentMac` de chacun), compte rendu (« 4 900 fichiers,
   18,2 Gio reconstitués »), fin du mode reconstitution, puis structure du coffre complétée par le plugin si besoin.

Ordre de grandeur : un coffre de 20 Gio sur une connexion de 50 Mbit/s demande environ une heure ; l'estimation est
affichée avant de commencer.

### 7.9 Messages à l'avocat

Un catalogue unique, partagé par le plugin et le site, pour que chaque situation ait un seul message, une action et un
endroit. Textes courts, sans jargon ; jamais de chemin de fichier dans un message envoyé par courriel.

| Code | Situation | Message (résumé) | Action proposée | Où |
|---|---|---|---|---|
| `SYNC_OK` | Tout est envoyé | « Sauvegarde à jour » (heure du dernier envoi) | — | barre d'état |
| `SYNC_PENDING` | Fichiers en attente | « n fichiers en attente » | Sauvegarder maintenant | barre d'état |
| `OFFLINE` | Pas de réseau ou service injoignable | « Hors ligne : les modifications partiront au retour du réseau » | — | barre d'état ; courriel si plus de 24 h sans envoi alors que des fichiers attendent |
| `QUOTA_80`, `QUOTA_FULL` | Quota à 80 %, atteint | « Espace de sauvegarde presque plein / plein : les envois sont suspendus » | Voir l'offre | bandeau, site, courriel |
| `FILE_TOO_LARGE` | Fichier au-delà de la limite | « Ce fichier n'est pas sauvegardé (trop volumineux) » | Le réduire ou l'exclure | notice, liste dans les réglages |
| `NAME_NORMALIZED` | Nom corrigé à l'enregistrement (accents, caractères interdits sous Windows) | « “a:b.pdf” renommé en “a-b.pdf” pour être sauvegardé » | — | notice |
| `PATH_REFUSED` | Chemin trop long | « Nom à modifier pour être sauvegardé » (le nom, sur le poste seulement) | Renommer | notice, liste dans les réglages |
| `CONFLICT_COPY` | Contenu modifié sur deux appareils | « Version de l'autre appareil gardée ; la vôtre est enregistrée à côté » | Ouvrir les deux | notice, liste des conflits |
| `MOVE_ALIGNED` | Deux déplacements concurrents | « Fichier déplacé comme sur l'autre appareil » | — | notice |
| `MASS_DELETE_CONFIRM` | Suppression massive à appliquer ou à envoyer | « n fichiers vont être supprimés » | Confirmer / annuler | fenêtre |
| `QUARANTINE` | Destruction massive retenue par le serveur | « Suppression massive retenue : à confirmer » | Confirmer / rétablir (site) | site, courriel, bandeau |
| `ROLLBACK_DETECTED` | Retour en arrière du miroir | « État de la sauvegarde plus ancien que prévu : synchronisation arrêtée » | Republier / accepter | fenêtre, site, courriel |
| `DEVICE_REVOKED` | Cet appareil a été retiré | « Appareil retiré de la sauvegarde » | Appairer à nouveau | fenêtre |
| `ROTATION` | Rotation en cours, rechiffrement | « Mise à jour des clés après le retrait d'un appareil » (avancement) | — | réglages, site |
| `DISK_NOT_ENCRYPTED` | Disque non chiffré | « En cas de vol, vos dossiers sont lisibles » | Marche à suivre du système | bandeau, site, courriel récapitulatif |
| `RECOVERY_REMINDER` | Rappel de la phrase de récupération | « Gardez vos 12 mots en lieu sûr » | — | site (périodique) |
| `PAIRING_PENDING`, `PAIRING_FAILED` | Demande d'appairage, code faux ou expiré | « Nouvel appareil en attente » / « Code refusé » | Accepter / refuser / recommencer | réglages, notice |
| `VAULT_MISMATCH` | Miroir remplacé ailleurs | « La sauvegarde a été remplacée depuis un autre appareil » | Rejoindre / remplacer / ne pas synchroniser | fenêtre |
| `VAULT_COPY` | Dossier de coffre copié détecté | « Ce coffre est une copie » | Choisir (section 7.2) | fenêtre |
| `RESTORE_PROGRESS`, `RESTORE_NO_SPACE`, `RESTORE_DONE` | Reconstitution d'un poste neuf | Avancement / « Espace disque insuffisant » / compte rendu | — / libérer de la place | fenêtre, barre d'état |
| `CLIENT_TOO_OLD`, `UPDATE_SOON` | Plugin sous la version minimale, ou bientôt | « Mettez à jour le plugin pour reprendre la sauvegarde » / « … avant le … » ; rien n'est perdu | Ouvrir les plugins communautaires | fenêtre, bandeau ; site (appareils concernés) |
| `FORMAT_UNSUPPORTED` | Un autre appareil écrit un format plus récent | « Une version plus récente du plugin est nécessaire sur cet appareil » | Mettre à jour | fenêtre |
| `SERVICE_RESTORED` | Base du service restaurée (section 10.2) | « Le service a été restauré : republiez vos dernières modifications » | Republier (recommandé) | fenêtre, site, courriel |
| `OTHER_SYNC_DETECTED` | Coffre synchronisé par un autre service (section 7.10) | « Ce coffre est aussi synchronisé par OneDrive / Obsidian Sync… » | Marche à suivre ; « Je comprends le risque » (dossiers cloud seulement) | fenêtre, bandeau |
| `SERVER_ERROR` | Erreur répétée du service | « La sauvegarde rencontre une erreur » (code) | Copier le diagnostic (section 10.1) | barre d'état ; courriel si elle dure plus de 24 h |

### 7.10 Coffre déjà synchronisé par un autre service

Beaucoup de coffres sont rangés dans OneDrive, Dropbox, iCloud ou Google Drive, ou synchronisés par Obsidian Sync ou
git. Deux synchronisations sur les mêmes fichiers produisent des conflits croisés, de fausses modifications (fichiers
« à la demande » dont le contenu n'est pas sur le disque, dates réécrites) et des **suppressions qui se propagent**
d'un service à l'autre.

**Détection**, à la création du miroir, à l'appairage, au démarrage et une fois par jour :

| Service | Indices |
|---|---|
| Obsidian Sync | plugin principal « Sync » activé (`core/obsidian-internals.ts`) |
| Plugins de synchronisation | `remotely-save`, `obsidian-livesync`, `obsidian-git` (avec tirage automatique) activés |
| OneDrive | coffre sous `%OneDrive%`, `%OneDriveCommercial%` (Windows) ou `~/Library/CloudStorage/OneDrive-*` (macOS) |
| Dropbox | un dossier parent contient `.dropbox` ou `.dropbox.cache` ; `~/Library/CloudStorage/Dropbox` |
| iCloud Drive | `~/Library/Mobile Documents/com~apple~CloudDocs` ; `iCloudDrive` (Windows) |
| Google Drive | `~/Library/CloudStorage/GoogleDrive-*` ; lecteur virtuel de Google Drive (Windows, nom du volume) |
| Nextcloud, ownCloud, Syncthing, Resilio | un dossier parent contient `.sync_*.db`, `.owncloudsync.log`, `.stfolder` ou `.sync` |
| git | `.git/` à la racine du coffre ou dans un dossier parent |

**Décision** :

- **Obsidian Sync ou un plugin de synchronisation activé** : la sauvegarde **refuse** de s'activer (et se met en pause
  si elle l'était), avec un message qui explique pourquoi et comment désactiver l'autre synchronisation. Deux services
  qui répliquent le coffre entre appareils se renverraient sans fin leurs modifications.
- **Dossier OneDrive, Dropbox, iCloud, Google Drive ou équivalent** : avertissement fort à la création et à
  l'appairage, avec la marche à suivre recommandée (déplacer le coffre hors du dossier synchronisé, ou exclure ce
  dossier du service) ; pour continuer quand même, case **« Je comprends le risque »** cochée explicitement, choix
  enregistré. Ensuite :
  - un fichier **« à la demande »** (contenu absent du disque : attributs Windows `OFFLINE` ou
    `RECALL_ON_DATA_ACCESS`, lus par `core/process.ts` ; taille sur disque nulle sous macOS) n'est **ni lu ni
    envoyé** (le lire déclencherait son téléchargement) et n'est **jamais** traité comme supprimé ; il est signalé ;
  - le seuil de confirmation des suppressions massives (section 7.6) est abaissé de moitié ;
  - bandeau permanent dans la section « Sauvegarde » des réglages.
- **git** sans tirage automatique : simple information (git ne modifie le coffre que sur une commande de l'avocat) ;
  `.git/` est de toute façon exclu (section 8).
- Une détection **après** l'activation (coffre déplacé, Obsidian Sync activé ensuite) met la sauvegarde en pause et
  alerte (`OTHER_SYNC_DETECTED`) jusqu'à la décision de l'avocat.

## 8. Fichiers synchronisés

Tout le coffre, sauf :

- `.obsidian/` (configuration et données des plugins, dont `data.json`, propres à chaque appareil), `.trash/`,
  `.git/`, fichiers temporaires (`~$*`, `*.tmp`, `.DS_Store`) ;
- **`agenda.ics`** (le fichier désigné par le réglage `icsPath`) : régénéré en permanence par chaque appareil à partir
  de l'agenda ; le synchroniser produirait des envois en boucle ;
- **`00 A classer/`** (le dossier désigné par `inboxFolder`) : la boîte d'arrivée de chaque poste (courriels importés,
  fichiers du dossier du Bureau, téléchargements). La synchroniser ferait importer et classer les mêmes éléments sur
  deux postes (doublons). Un élément y reste propre au poste qui l'a reçu ; une fois **classé** dans un dossier
  d'affaire, il est synchronisé comme un fichier nouveau ;
- une liste d'exclusions réglable.

Les exclusions suivent les réglages : un `icsPath` ou un `inboxFolder` modifié déplace l'exclusion.

**Réglages du cabinet** : `data.json` reste exclu, mais la sauvegarde y ajoute une **entrée virtuelle**,
`.e-actes/reglages.json` (aucun fichier dans le coffre ; `src/shared-settings.ts`). Son contenu est une copie filtrée
des réglages, liste fermée `SHARED_KEYS` : avocat par défaut, rappels, honoraires, TVA, serveurs et identifiants de
messagerie, mots de passe de la messagerie et des copies anonymisées, OCR, restrictions de Claudian. Jamais la section
`state` (identité du poste, clés), ni les réglages propres au poste (messagerie choisie, chemins locaux, affichage).
À la réception, chaque réglage est repris un par un dans `data.json` ; à la jonction, la version reçue l'emporte.
Elle n'est jamais renommée ni supprimée.
`.claude/` (instructions et skills de l'assistant, réécrites par le plugin) : à décider (section 11).

### 8.1 Compression

Avant le chiffrement, chaque fichier est compressé ou non, selon la règle ci-dessous ; le choix est inscrit dans l'objet
(octet de codec, `BACKUP-CRYPTO.md` §5.3) et lu à la réception. La compression est **sans perte** : un fichier
restitué est identique à l'octet près (pièces à valeur probante, PDF signés) ; aucun fichier n'est réécrit ni
« optimisé ».

1. **Jamais compressés** (déjà compressés, essai inutile) : vidéo et audio (`mp4`, `mov`, `m4a`, `mp3`…), archives et
   formats Office modernes (`zip`, `7z`, `docx`, `xlsx`, `pptx`, `odt`…), images compressées (`jpg`, `jpeg`, `png`,
   `webp`, `heic`, `gif`) : codec `0x00`.
2. **Tous les autres** (Markdown, vues Bases, courriels `.eml` et `.msg`, PDF, `.doc`, XML, JSON, texte, images non
   compressées…) : compression Brotli (qualité 5), **gardée si elle fait gagner plus de 10 %**, sinon codec `0x00`.
3. **Gros fichiers** (plus de 4 Mio) : l'essai se fait d'abord sur le premier Mio ; si cet échantillon gagne moins de
   10 %, le fichier part brut sans être compressé en entier.

Mesure sur un coffre réel de cabinet (`scripts/measure-compression.mjs`, 41 654 fichiers, 7,5 Gio) : 6,4 Gio avec
cette règle, soit **14 %** de moins ; les postes principaux sont les PDF (9 % sur 5,2 Gio, 42 % des PDF gardés
compressés), les courriels `.eml` (36 % sur 0,9 Gio) et le XML (96 %). Le Markdown, la moitié des fichiers, pèse moins
de 1 % du volume (58 % de gain). Vidéos, archives et images : rien.

## 9. Limites

| Limite | Valeur de départ |
|---|---|
| Miroirs par compte | 1 |
| Taille maximale d'un fichier | 200 Mio (chiffrement en mémoire) |
| Envoi multipart | au-delà de 16 Mio, parts de 8 Mio |
| Entrées avec un nouveau contenu par `commit` | 500 |
| Entrées sans contenu (renommages, suppressions) par `commit` | 20 000 |
| Délai de calme avant envoi d'un fichier modifié | 30 secondes (au plus 5 minutes en saisie continue) |
| Rescan de sûreté | toutes les heures |
| Longueur d'un chemin | 240 caractères |
| Validité d'une URL présignée | 10 minutes |
| Réservation de quota non confirmée | 1 heure |
| Conservation des marques de suppression | 180 jours |
| Délai de grâce des contenus orphelins | 30 jours |
| Conservation de la chaîne des commits | 180 jours |
| Rechiffrement après une révocation | 30 jours |
| Quarantaine | plus de 10 % du coffre ou plus de 200 entrées supprimées ou remplacées en une heure |

Un fichier plus grand est signalé et n'est pas synchronisé.

## 10. Exploitation et tests

- **Effacement** (tâche périodique, seule à détenir des identifiants S3 avec droit d'effacement) : objets `ORPHAN`
  depuis plus de 30 jours et toujours non référencés → `DeleteObject`, `DELETED`, `stored_bytes` diminué ;
  idempotent, par lots, journalisé. Préfixe entier pour un miroir
  remplacé ou supprimé.
- **Compte supprimé : effacement immédiat**, sans délai de grâce ni quarantaine. Dans la même transaction que la
  suppression du compte : lignes de la base effacées (`ON DELETE CASCADE`), grants révoqués, préfixe S3 inscrit dans
  `backup_purge` (préfixe seul, sans lien avec le compte) ; la tâche d'effacement est déclenchée aussitôt (pas à son
  prochain passage) et efface tout le préfixe, objets et uploads multipart en cours ; terminé en quelques minutes pour
  un coffre de 20 Gio, réessayé jusqu'au succès, puis la ligne de `backup_purge` est effacée. Une confirmation est
  envoyée par courriel une fois l'effacement terminé. **Confirmation par courriel obligatoire** : la suppression
  se demande sur le site (qui dit ce qui sera effacé et que c'est irréversible), puis un courriel est envoyé à
  l'adresse du compte avec un lien à usage unique, valable 30 minutes ; **rien n'est effacé avant le clic sur ce
  lien**, qui ouvre une dernière page de confirmation. Un mot de passe volé ne suffit donc pas à détruire le compte et
  sa sauvegarde : il faut aussi la boîte aux lettres. Une demande non confirmée expire sans effet ; une demande
  confirmée est signalée aux appareils (`DEVICE_REVOKED` à leur requête suivante).
- **Purge** des marques de suppression et des commits de plus de 180 jours.
- **Rotation** : suivi des coffres `rotation_required` et du rechiffrement (`reencrypt_before`) ; relance de
  l'appareil autorisé le plus récent si la rotation tarde.
- **Métriques** : octets stockés par compte, envois et téléchargements, conflits, échecs, durée de synchronisation ;
  jamais de chemin ni d'identifiant de fichier dans les journaux.
- **Tests** : vecteurs cryptographiques publiés par `BACKUP-CRYPTO.md`, vérifiés par le plugin et par l'API ; attaques
  du serveur simulées (objet ou métadonnée recombinés, suppression basculée, révision rejouée, chaîne tronquée ou
  réordonnée, clé de secours ou d'appareil substituée, appairage avec un code faux ou expiré) : toutes refusées ; rotation
  après révocation (l'appareil révoqué ne lit rien de nouveau ; écritures refusées tant que la rotation n'est pas
  faite ; requête d'un appareil révoqué refusée avant l'expiration de son jeton ; coffre à un seul appareil rejoint
  par la phrase de récupération puis rotation) ; détection du chiffrement du disque sur les trois systèmes ; quarantaine et rétablissement ; isolation entre comptes (chaque route avec le jeton
  d'un autre compte) ; décision à la connexion (chaque ligne du tableau 7.2, `VAULT_MISMATCH` après remplacement,
  dossier copié sur le même poste) ; deux appareils simulés (modifications concurrentes, renommage contre
  modification, deux renommages concurrents, suppression contre modification, renommage d'un dossier de plusieurs
  milliers de fichiers en un commit, fichiers créés à l'identique sur deux appareils (vues Bases, `AGENTS.md`) sans
  conflit, déclenchement de l'envoi (délai de calme, saisie continue, fichier écrit par un autre programme, coupure
  réseau puis reprise, fermeture d'Obsidian avec envoi en attente), fichier ouvert dans l'éditeur modifié à distance (avec et sans saisie
  locale), reconstitution d'un poste neuf (ordre, reprise, place disque insuffisante, vérification finale), exclusion
  d'`agenda.ics` et de `00 A classer/` (y compris après changement des réglages), collisions de chemin et de casse,
  rattrapage après longue absence) ; liens des notes non réécrits à la réception d'un renommage ; reprise après coupure à chaque
  étape (prepare, envoi, complete, commit) ; nouvel appareil reconstituant un coffre complet ; quota (réservations
  concurrentes, dépassement) ; noms normalisés à l'enregistrement (NFD reçu d'un Mac, caractères interdits, noms réservés, collision après
  correction, liens mis à jour) ; autre service de synchronisation détecté (Obsidian Sync refusé, dossier OneDrive avec
  fichiers à la demande jamais lus ni supprimés, détection après activation) ; suppression du compte (rien n'est
  effacé sans le clic sur le lien du courriel, lien expiré, lien réutilisé) ; versions (plugin sous la version minimale refusé sur toutes les routes, lectures
  comprises, sans perte des modifications en attente ; annonce et bandeau ; format plus récent refusé ; passage de
  format en deux temps avec deux appareils de versions différentes) ; restauration de la base (sauvegarde d'essai
  restaurée, retour en arrière détecté, republication, objets inconnus effacés après réconciliation) ; réconciliation avec l'inventaire du bucket. Un essai de bout en bout (deux coffres, un
  bucket de test) tourne dans l'intégration continue.

### 10.1 Diagnostic pour le support

- **Dans le plugin**, commande « Copier le diagnostic de la sauvegarde » : un texte que l'avocat colle lui-même dans sa
  demande (rien n'est envoyé automatiquement). Il contient : versions du plugin et d'Obsidian, système, chiffrement du
  disque, empreinte courte du coffre, époque, tête mémorisée et tête du serveur, curseur, nombre de fichiers indexés,
  en attente, en conflit, refusés (par motif), dernières dates d'envoi et de réception, usage et quota, et les 20
  dernières erreurs (code, statut HTTP, date). **Jamais** de chemin, de nom de fichier, d'identifiant de fichier ou
  d'objet, ni de contenu.
- **Côté support**, une vue de l'administration sur les mêmes indicateurs, lus dans les tables du compte (appareils,
  usage, événements, tête, rotation, quarantaine), sans aucun accès au contenu ni aux métadonnées chiffrées.
- **Journal du plugin** (`journal.log`) : le module de sauvegarde n'y écrit que des codes, des nombres et des durées,
  jamais de chemin.

### 10.2 Sauvegarde de la base PostgreSQL

Le journal des commits, les métadonnées chiffrées, le trousseau et la correspondance entre comptes et préfixes sont
dans PostgreSQL, pas dans S3 : **sans la base, les objets du bucket sont des chiffrés orphelins**. La base se
sauvegarde donc elle-même sur S3.

- **Quoi** : la base entière (comptes, OAuth, sauvegarde : le schéma `eactes`), par `pg_dump` au format personnalisé
  (`-Fc`), cohérente (une transaction), une fois par jour à 3 h (heure de Paris), par une tâche planifiée de l'hôte
  (`deploy/db-backup.sh` de l'API et son minuteur systemd : l'image de l'API n'a pas `pg_dump`, et la base est un
  schéma de l'instance PostgreSQL partagée). Un battement de cœur (`ops_job`) permet à l'API d'alerter.
- **Où** : un bucket dédié, **distinct** de celui des coffres et de celui d'exploitation (`eactes-db-backup-prod`,
  `-staging`), chez le même type d'hébergeur compatible S3, dans l'Union européenne, avec ses propres identifiants
  (`EACTES_DB_BACKUP_S3_*`) : la tâche de sauvegarde peut écrire et effacer dans ce bucket et rien d'autre ; l'API et
  la tâche d'effacement des coffres n'y ont aucun accès. Clés : `daily/AAAA-MM-JJ.dump`, `weekly/AAAA-Wss.dump`,
  `monthly/AAAA-MM.dump`.
- **Chiffrement** : la sauvegarde contient des données de comptes en clair (adresses, factures) ; elle est chiffrée
  avant l'envoi (`age`, clé publique de sauvegarde dans la configuration ; la clé privée est hors de l'hébergement,
  conservée par l'équipe dans deux endroits distincts). Le contenu des coffres y reste chiffré de bout en bout, comme
  dans la base.
- **Rotation standard** (grand-père, père, fils) : **7** sauvegardes quotidiennes, **4** hebdomadaires (celle du
  dimanche), **12** mensuelles (celle du premier du mois) ; les plus anciennes sont effacées par la même tâche, après
  l'envoi réussi de la nouvelle. Une règle de cycle de vie du bucket efface en plus tout fichier de plus de 400 jours,
  au cas où la tâche cesserait de le faire.
- **Contrôles** : taille et somme de contrôle de chaque sauvegarde vérifiées après l'envoi ; alerte si aucune
  sauvegarde du jour n'existe à 6 h ; **restauration d'essai mensuelle** automatique dans une base jetable (comptage des
  tables, intégrité des chaînes de commits d'un échantillon de miroirs).
- **Perte maximale** : 24 heures d'état du service. Les fichiers eux-mêmes ne sont pas perdus : ils sont sur les
  appareils (section 7.6).

**Restaurer** (procédure écrite, phase 8 du plan) :

1. Restaurer la sauvegarde la plus récente ; marquer chaque miroir `restored_at = now()`.
2. Les appareils voient la tête reculer : retour en arrière détecté, synchronisation arrêtée sans rien appliquer ;
   `restoredAt` leur fait proposer « republier » (section 7.6). Les modifications des dernières 24 heures, présentes
   sur les appareils, repartent ainsi vers le miroir.
3. Les objets envoyés après la sauvegarde sont dans le bucket mais inconnus de la base. En republiant, l'appareil
   renvoie les fichiers que la base restaurée ne connaît pas (version actuelle : nouvel objet ; la réannonce du même
   `objectId`, que l'API sait adopter — section 5 —, est une économie de transfert prévue, pas encore faite). Le quota
   n'est pas compté deux fois : les anciens objets, inconnus de la base, ne sont pas décomptés ; la réconciliation
   (inventaire S3, section 6) les efface après 7 jours.
4. Les objets référencés par la base restaurée existent toujours dans le bucket : l'effacement n'agit que sur des
   objets orphelins depuis plus de 30 jours, plus longtemps que l'âge de la sauvegarde quotidienne. Restaurer une
   sauvegarde **plus ancienne que 30 jours** (hebdomadaire ou mensuelle) exige d'abord la réconciliation : les entrées
   dont l'objet a disparu sont signalées, et ce sont les appareils qui les republient.

**Effacement d'un compte et sauvegardes** : les données d'un compte supprimé sont effacées **immédiatement** de la base
et du bucket des coffres (section 10). Dans les sauvegardes de la base déjà faites :

- le **contenu du coffre** n'y est pas (il est dans le bucket, déjà effacé) ; les métadonnées et le trousseau qui y
  restent sont chiffrés de bout en bout et ne désignent plus aucun objet : ils sont inutilisables ;
- le compte n'est **jamais restauré** : une restauration réapplique les suppressions postérieures à la sauvegarde
  (journal des comptes supprimés, réduit à un identifiant aléatoire, conservé hors de la base, dans le bucket des
  sauvegardes) avant toute remise en service ;
- les données du compte disparaissent des sauvegardes au fil de la rotation (au plus 12 mois) ; c'est dit dans la
  politique de confidentialité.

## 11. Hors périmètre et décisions

Hors périmètre : historique et restauration à une date, découpage des fichiers, **plusieurs coffres sauvegardés sur
un même compte**, partage d'un coffre entre comptes, cabinet en tant que tenant (organisation, membres), application
mobile, déduplication côté serveur, **imports en double** (courriels ou calendrier Outlook importés sur plusieurs
appareils : chacun importe dans sa boîte `00 A classer/`, non synchronisée ; un élément classé sur deux appareils
apparaît deux fois, le cabinet choisit sur quel appareil il importe).

Décisions prises :

- **Hébergeur** : n'importe quel stockage **compatible S3** offrant les URL présignées et l'upload multipart ; le
  point de terminaison, la région et les identifiants sont de la configuration (section 2.1). Les écritures
  conditionnelles et les sommes de contrôle SHA-256 sont utilisées si l'hébergeur les propose ; la réplication ou la
  sauvegarde du bucket est une mesure d'exploitation.
- **Volume** : colonne `backup_quota_bytes` du compte (section 6).
- **Pas de phrase de passe** : appareils appairés et **phrase de récupération** BIP-39 (12 mots, liste française
  officielle, licence MIT), encodage écrit dans le plugin sans dépendance et testé contre les vecteurs officiels ;
  plus d'Argon2id ni de bibliothèque WebAssembly pour la sauvegarde (`BACKUP-CRYPTO.md` §4.1 et §8.2).
- **Protocole cryptographique** : `BACKUP-CRYPTO.md`, relu.
- **Vecteurs de test** : fichier de référence dans le dépôt `e-actes.app`
  (`backend/src/test/resources/backup-vectors/v1.json`), copie dans le plugin (`test/fixtures/` (fichier `backup-vectors-v1.json`, créé en phase 1)),
  avec un contrôle en intégration continue que les deux sont identiques (empreinte SHA-256 inscrite dans les deux
  dépôts).
- **Environnements** : Garage (S3 compatible, image `dxflrs/garage` ; MinIO ne publie plus d'images depuis fin 2025) dans le `docker compose` de `e-actes.app` (bucket `eactes-backup-dev`) pour le
  développement et les tests d'intégration ; buckets `eactes-backup-staging` et `eactes-backup-prod`, accès public
  bloqué, règle de cycle de vie des uploads multipart inachevés, chacun avec ses identifiants (section 2.1).

Reste à décider :

- **`.claude/`** (instructions et skills de l'assistant) synchronisé ou non (section 8).

## 12. Étapes

1. **Fondations** : ressource `backup` dans l'API, tables, Row Level Security, connexion S3 (identifiants séparés),
   quotas.
2. **Identité et clés** : protocole de `BACKUP-CRYPTO.md` et ses vecteurs de test ; création du miroir, trousseau,
   phrase de récupération, clés d'appareil, appairage, `vaultId`, décision à la connexion, contrôle de copie
   (`app.appId`).
3. **Envoi** : index local, déclenchement (événements, délai de calme, lots, file et reprise, rescan), objets,
   `commit`, barre d'état.
4. **Réception** : relevé de la tête toutes les 10 minutes, journal, ordre d'application, renommages
   (`vault.rename`), fichier ouvert dans l'éditeur, dossiers vidés, reconstitution d'un poste neuf, suspension des
   réactions du
   plugin.
5. **Conflits et garde-fous** : fusion champ par champ, règles de chemin, chaîne des commits et détection d'un
   retour en arrière, quarantaine, confirmations sur le site, rotation après révocation.
6. **Exploitation** : effacement, réconciliation, métriques, diagnostic pour le support, catalogue des messages,
   sauvegarde quotidienne de la base et restauration d'essai, version minimale du plugin.
7. **Espace du compte** : page « Mon compte » du site (section 6.1), alertes par courriel.

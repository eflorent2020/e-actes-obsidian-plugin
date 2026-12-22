# Spécification technique — Sauvegarde et multi-appareil e-actes.app

Zero-knowledge · Compte e-actes.app · Stockage objet S3 · Snapshots immuables · Déduplication par coffre ·
Multi-appareil

Version : 1.1 — Stack : plugin Obsidian (TypeScript) · API e-actes.app (Java, Spring Boot) · PostgreSQL · stockage
objet compatible S3.

## Introduction

### Pourquoi

Le coffre Obsidian d'un cabinet est la source de vérité de toute son activité : dossiers, actes, pièces, courriels,
agenda, factures. Il vit aujourd'hui sur un seul ordinateur. Deux besoins en découlent :

1. **Sauvegarder** : perdre l'ordinateur ou le disque, ou supprimer un dossier par erreur, ne doit jamais faire perdre
   le travail du cabinet ; il faut pouvoir revenir à l'état d'un fichier, d'un dossier ou du coffre entier à une date
   donnée.
2. **Travailler sur plusieurs appareils** : le même coffre sur le poste du bureau et sur l'ordinateur portable (audience,
   domicile), sans copie à la main ni service de synchronisation tiers qui verrait les dossiers des clients.

Le plugin a eu une **sauvegarde git** (isomorphic-git, poussée vers un dépôt choisi par l'utilisateur). Elle a été
retirée : le coffre entier partait **en clair** vers un serveur tiers, le jeton du dépôt était enregistré en clair dans
`data.json`, les gros fichiers (PDF, pièces) se prêtaient mal à git, et il n'y avait ni restauration granulaire ni
multi-appareil. Ce document décrit ce qui la remplace.

### Ce qui change : chaque utilisateur a un compte e-actes.app

Depuis la version 0.1.0 du plugin, chaque coffre se connecte au **compte e-actes.app** de l'avocat (connexion dans le
navigateur, PKCE, clé DPoP propre à l'appareil ; voir le dépôt e-actes.app, `DESIGN.md` §1, et `PLAN-auth.md`). Ce
compte sert déjà à l'OCR (`ocr.e-actes.app`) et aux outils juridiques de l'assistant (`mcp.e-actes.app`). La
sauvegarde s'appuie dessus au lieu de créer une identité à part :

- **Identité, tenant, appareils** : l'utilisateur et ses appareils sont ceux du compte. Un « appareil » de ce document
  est un appareil du compte (une connexion du plugin, visible et révocable sur le site, identifiée par `sid` dans les
  jetons). Le tenant est d'abord l'utilisateur ; l'organisation (cabinet de plusieurs avocats) vient plus tard.
- **Autorisation** : une nouvelle ressource OAuth de l'API, `https://backup.e-actes.app`, scope `backup:rw`, accordée
  au client `eactes-desktop` (le plugin, jetons DPoP) et **jamais** au client `eactes-assistant` (Claudian) : un
  assistant ne doit pas pouvoir lire ni effacer les sauvegardes. Rôles admis : ceux de l'abonnement (`CUSTOMER`, et
  `FREEBIE` selon l'offre). Le plugin appelle le service avec `Account.fetch("backup", …)`, comme l'OCR. Les contrats de
  la section 5 utilisent `Authorization: DPoP` + preuve.
- **Backend** : **l'API e-actes.app**, multi-tenant, qui porte déjà les comptes, les rôles et les appareils, porte aussi
  la sauvegarde : un module `backup` (Spring Boot, schéma `eactes` de PostgreSQL) et une connexion à un stockage objet
  **S3 générique**. Pas de service séparé : la ressource `https://backup.e-actes.app` est l'audience des jetons, servie
  par l'API sous `https://api.e-actes.app/backup/v1`. Elle reste le point de contrôle : le plugin ne reçoit jamais
  d'identifiants du stockage, seulement des URL de transfert signées et de courte durée.
- **Quotas et facturation** : par compte, d'après l'abonnement ; le volume stocké (chiffré) est connu du backend.

### Principe non négociable : zero-knowledge (secret professionnel)

Les dossiers des clients sont couverts par le secret professionnel de l'avocat. Le service de sauvegarde ne doit
**jamais** pouvoir les lire : chiffrement côté client, clé du coffre dérivée d'une **phrase de passe de sauvegarde**
que seul le cabinet connaît (distincte du mot de passe du compte), clé de secours (« recovery key ») à imprimer et à
ranger. Ni e-actes.app, ni l'hébergeur du stockage, ni une fuite de la base ou du bucket ne donnent accès aux noms
de fichiers, aux chemins ou aux contenus (section 0.1). Conséquence assumée : phrase de passe **et** clé de secours
perdues = sauvegarde irrécupérable ; le plugin doit le dire clairement à la création, et e-actes.app ne peut pas
« réinitialiser » une sauvegarde.

### Stockage objet S3 générique

Le contenu chiffré est stocké dans un stockage objet **compatible S3**, sans dépendance à un fournisseur : l'API
e-actes.app y accède par l'API S3 standard (point de terminaison, région et identifiants configurables), et
l'hébergeur peut changer sans toucher au plugin. Hébergeur dans l'Union européenne, de préférence en France : les
données sont chiffrées, mais leur localisation et le contrat de l'hébergeur restent un sujet de conformité (RGPD,
attentes des barreaux). Mécanismes S3 utilisés :

| Besoin | Mécanisme S3 |
|---|---|
| Espace de stockage | bucket privé, accès public bloqué, clés d'objet opaques `r/<id>/chunks/…` (section 2) |
| Transfert direct client ↔ stockage | URL présignée `PUT` / `GET` (petit objet) ; upload **multipart** à parts présignées (gros objet) ; durée de vie courte |
| Création seulement, jamais d'écrasement | `PutObject` / `CompleteMultipartUpload` avec `If-None-Match: *` (écriture conditionnelle) |
| Version exacte d'un objet | `ETag` (et `VersionId` si le versioning est actif), mémorisés dans PostgreSQL |
| Protection contre l'effacement | **Object Lock** (mode gouvernance, puis conformité) et versioning, indépendants de l'application |
| Accès au stockage | identifiants S3 du seul backend (secret de l'API, jamais dans le plugin), droits limités au bucket |
| Code | `ObjectStorage` → `S3ObjectStorage` (AWS SDK pour Java v2, point de terminaison configurable) |

L'hébergeur retenu doit prendre en charge les **écritures conditionnelles** (`If-None-Match`) et **Object Lock** ;
c'est un critère de choix, à vérifier avant de signer.

### Multi-appareil : ce que cela veut dire ici

Le multi-appareil n'est **pas** une synchronisation en temps réel. Il repose sur les snapshots de la sauvegarde :

- chaque appareil **publie** un snapshot quand le coffre a changé (au fil de l'eau, et à la fermeture) ;
- au démarrage et périodiquement, il **récupère** le dernier snapshot publié (la « tête » du coffre) et applique les
  fichiers modifiés ailleurs, en téléchargeant seulement les morceaux manquants ;
- deux appareils qui ont modifié le **même fichier** depuis la même tête : rien n'est fusionné ni écrasé ; la version
  de l'autre appareil est gardée à côté (copie de conflit nommée, signalée), et c'est l'avocat qui tranche
  (section 6.2 : contrôle du parent attendu, une seule tête par coffre) ;
- un nouvel appareil rejoint le coffre en se connectant au compte, puis en saisissant la phrase de passe ou la clé de
  secours (section 9.1).

Un coffre = un dépôt de sauvegarde (« repository »). Le partage d'un même coffre entre plusieurs avocats d'un cabinet
relève du tenant « organisation » : hors du premier périmètre.

### Ce qui reste à adapter dans la spécification

La suite du document est l'architecture de référence ; ces points sont à reprendre lors de l'écriture des documents
de la section 16 (protocole cryptographique, OpenAPI, migrations) :

- **Identité et appareils** (sections 1.3, 5.3, 9) : réutiliser le compte et ses appareils (grants OAuth) plutôt
  qu'une table `device` indépendante ; la signature des snapshots (section 4.5) peut s'appuyer sur une clé d'appareil
  WebCrypto (P-256, comme la clé DPoP, ou Ed25519 si disponible dans Obsidian), non exportable.
- **Argon2id** n'existe pas dans WebCrypto : bibliothèque WebAssembly à intégrer (et à auditer), comme le moteur
  d'anonymisation ; paramètres adaptés aux postes des cabinets.
- **Stockage des secrets locaux** : clé du coffre déverrouillée en mémoire, clé d'appareil et index local selon les
  mêmes règles que le compte (secrets d'Obsidian, IndexedDB) ; jamais dans `data.json` ni dans le coffre.
- **Fichiers exclus** : `.obsidian/` (configuration, données des plugins), la corbeille, les fichiers temporaires ;
  liste à figer (le coffre contient aussi `.claude/`, `.mcp.json`…).
- **Restauration** (section 7) : toujours vers un emplacement ou un nom distinct par défaut, jamais en écrasant sans
  confirmation ; cohérent avec les règles du coffre (ne jamais supprimer de fichier).

### Périmètre et étapes

1. **Fondations** : ressource `backup` dans l'API, module `backup`, connexion S3, repository par coffre, quotas.
2. **Sauvegarde chiffrée** : phrase de passe, clé de secours, chiffrement des fichiers, upload présigné.
3. **Snapshots** : manifestes chiffrés, commit atomique, historique.
4. **Incrémental** : chunking, déduplication, index local.
5. **Restauration** : fichier, dossier, coffre complet.
6. **Multi-appareil** : rejoindre un coffre, récupérer la tête, conflits.
7. **Protection** : rétention, ramasse-miettes, Object Lock, révocation, supervision.

Hors périmètre de la première version : recherche ou aperçu côté serveur (impossible par construction), partage d'un
coffre entre plusieurs comptes, application mobile, rotation de la clé du coffre (section 9.3).

### Décisions à prendre avant de développer

- **Hébergeur S3** (UE, France de préférence) : écritures conditionnelles, Object Lock, prix du stockage et du trafic
  sortant (une restauration complète télécharge tout le coffre).
- **Offre** : volume inclus par abonnement, `FREEBIE` admis ou non, conservation de l'historique (durées).
- **Revue de sécurité** du protocole cryptographique par un spécialiste avant toute mise en production (section 4).

Les sections 0 à 16 détaillent l'architecture ; « le backend » y désigne l'API e-actes.app (module `backup`), « le
stockage » le bucket S3, « le tenant » le compte e-actes.app.

0. Décisions d'architecture

Je fixe les décisions suivantes pour rendre la spécification directement implémentable.

Sujet | Décision
Isolation | Un repository par vault
Tenant | Un utilisateur ou une organisation
Chiffrement | Zero-knowledge strict
Clé repository | DEK aléatoire de 256 bits
Dérivation utilisateur | Argon2id
Chiffrement données | AES-256-GCM
Identifiant chunk | HMAC-SHA-256
Chunking | CDC, moyenne 1 MiB
Déduplication | Limitée au repository
Manifeste | Complet par snapshot, chiffré
Snapshot | Immuable
Stockage | S3 générique, bucket privé
Upload | Direct vers S3 par URL présignées (multipart pour les gros objets)
Base de données | PostgreSQL
Cohérence | Commit atomique logique
Restauration | Fichier, dossier ou vault complet
Versioning S3 / Object Lock | Protection supplémentaire, recommandée

0.1 Principe fondamental

Le backend ne doit jamais connaître :

- Le mot de passe de backup.
- La clé de chiffrement du repository.
- Les noms des fichiers.
- Les chemins des dossiers.
- Les contenus des fichiers.
- Les métadonnées des snapshots en clair.
- La structure de l'arborescence.

Le backend connaît uniquement :

- Les identifiants opaques.
- Le tenant propriétaire.
- Les volumes transférés.
- Les tailles des objets chiffrés.
- Les relations techniques nécessaires à la gestion des snapshots.
- Les quotas et les états des jobs.

Le backend ne peut donc pas proposer une recherche textuelle dans les notes ou une prévisualisation des fichiers. Ces fonctionnalités doivent être exécutées côté client.

1. Architecture logicielle

1.1 Vue globale

Architecture logique

Obsidian Plugin

Trusted client

Vault Scanner

Change Detector

Chunk Engine

Content Index

Crypto Engine

Upload Manager

Snapshot Manager

Restore Manager

Les opérations cryptographiques et la lecture du vault sont effectuées ici.

HTTPS / JSON / jetons DPoP du compte e-actes.app

API e-actes.app — module backup (Spring Boot)

Identity & Tenant

Repository API

Backup Coordinator

Snapshot Registry

Blob Registry

Quota & Billing

Retention Engine

Audit & Jobs

API S3

PostgreSQL

Metadata et transactions

Stockage S3

Objets chiffrés

1.2 Organisation des modules TypeScript

Je recommande une architecture hexagonale, avec séparation entre logique métier et accès aux API Obsidian.

text

src/
├── main.ts
├── plugin/
│   ├── BackupPlugin.ts
│   ├── BackupSettings.ts
│   └── BackupCommands.ts
│
├── application/
│   ├── BackupUseCase.ts
│   ├── RestoreUseCase.ts
│   ├── SnapshotUseCase.ts
│   └── RepositoryUseCase.ts
│
├── domain/
│   ├── Repository.ts
│   ├── Snapshot.ts
│   ├── Manifest.ts
│   ├── Chunk.ts
│   └── BackupPlan.ts
│
├── scanner/
│   ├── VaultScanner.ts
│   ├── ChangeDetector.ts
│   └── FileFilter.ts
│
├── chunking/
│   ├── Chunker.ts
│   ├── CdcChunker.ts
│   └── ContentIndex.ts
│
├── crypto/
│   ├── KeyManager.ts
│   ├── CryptoEngine.ts
│   ├── KeyDerivation.ts
│   └── ManifestCrypto.ts
│
├── storage/
│   ├── BackupApiClient.ts
│   ├── S3TransferClient.ts
│   └── TransferQueue.ts
│
├── snapshot/
│   ├── SnapshotBuilder.ts
│   └── SnapshotVerifier.ts
│
├── restore/
│   ├── RestorePlanner.ts
│   ├── RestoreExecutor.ts
│   └── ConflictResolver.ts
│
├── persistence/
│   ├── LocalIndex.ts
│   ├── LocalJobStore.ts
│   └── KeyStore.ts
│
└── ui/
    ├── BackupDashboard.ts
    ├── SnapshotHistory.ts
    ├── RestoreExplorer.ts
    └── BackupSettingsTab.ts

Point important : ne pas considérer le stockage local du plugin comme une source de vérité. Il s'agit uniquement d'un cache reconstructible.

1.3 Organisation du backend Java

text

app.eactes.api.backup
├── identity/
├── tenant/
├── repository/
├── device/
├── backup/
│   ├── BackupController.java
│   ├── BackupService.java
│   ├── BackupCoordinator.java
│   └── BackupValidator.java
├── snapshot/
├── blob/
├── storage/
│   ├── ObjectStorage.java
│   └── S3ObjectStorage.java
├── retention/
├── restore/
├── quota/
├── audit/
├── security/
└── infrastructure/
    ├── persistence/
    ├── jobs/
    └── observability/

Le backend ne contient volontairement aucun service DecryptService ou ManifestParser : il ne doit pas interpréter le contenu des données sauvegardées.

2. Modèle de stockage S3

2.1 Convention d'objets

Je recommande un préfixe aléatoire par repository, sans informations personnelles.

text

s3://eactes-backup-production/
    r/
      7fa2c9.../
        chunks/
          01/
            <opaque-object-id>
          02/
            <opaque-object-id>

        manifests/
          <opaque-object-id>

        commits/
          <opaque-object-id>

Les noms d'objets ne doivent pas contenir les chemins Obsidian, les noms de tenants ou les noms de vault.

Le backend conserve la correspondance entre identifiants techniques et objets S3 dans PostgreSQL.

2.2 Nature des objets

Objet | Contenu | Chiffré
Chunk | Fragment de fichier | Oui
Manifest | Arborescence complète | Oui
Commit record | Identifiant du snapshot et références | Oui côté client
Métadonnées S3 | Identifiants techniques opaques | Pas nécessairement

Le commit record est un élément particulier : le backend a besoin de connaître le statut et les références techniques pour garantir la cohérence. On conserve donc un enregistrement technique minimal dans PostgreSQL, et une preuve cryptographique chiffrée côté client.

2.3 Immutabilité

Chaque objet est créé avec l'écriture conditionnelle S3 `If-None-Match: *` (sur `PutObject` et sur `CompleteMultipartUpload`).

Cela signifie : créer l'objet uniquement s'il n'existe pas déjà à cet emplacement.

Le backend mémorise l'`ETag` (et le `VersionId` si le versioning est actif) retourné à la création et l'utilise pour les lectures conditionnelles (`If-Match`) et les suppressions ciblées (`VersionId`).

Il faut également :

- Interdire l'écrasement d'un objet existant.
- Ne jamais modifier un manifeste publié.
- Ne jamais modifier un snapshot COMMITTED.
- Ne jamais supprimer un chunk référencé par un snapshot conservé.
- Utiliser des préconditions (`If-None-Match`, `If-Match`, `VersionId`) pour toutes les opérations sensibles.

L'immutabilité logique de l'application est distincte de l'immutabilité physique du stockage : pour une protection contre un administrateur ou des identifiants compromis, il faudra aussi activer S3 Object Lock (rétention en mode gouvernance, puis conformité) et le versioning, avec des droits d'accès séparés.

3. Modèle SQL PostgreSQL

Je recommande PostgreSQL comme registre de métadonnées et S3 comme stockage de contenu.

La base ne contient jamais de chemins de fichiers, de noms de notes ou de contenus en clair.

3.1 Diagramme relationnel

mermaid

erDiagram
    TENANTS ||--o{ REPOSITORIES : owns
    TENANTS ||--o{ DEVICES : registers
    REPOSITORIES ||--o{ DEVICES : authorizes
    REPOSITORIES ||--o{ SNAPSHOTS : contains
    REPOSITORIES ||--o{ BLOBS : stores
    SNAPSHOTS ||--o{ SNAPSHOT_BLOBS : references
    BLOBS ||--o{ SNAPSHOT_BLOBS : used_by
    REPOSITORIES ||--o{ BACKUP_JOBS : processes
    REPOSITORIES ||--o{ UPLOAD_SESSIONS : manages
    TENANTS ||--o{ USAGE_LEDGER : accounts
    REPOSITORIES ||--o{ RESTORE_JOBS : restores

3.2 DDL principal

Le schéma ci-dessous constitue une base de migration initiale. Il faudra ajouter les index de reporting et les politiques de partitionnement selon les volumes réels.

sql


CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    external_subject VARCHAR(255) NOT NULL UNIQUE,
    plan_code VARCHAR(32) NOT NULL DEFAULT 'FREE',
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE repositories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    storage_prefix VARCHAR(128) NOT NULL UNIQUE,
    name_ciphertext BYTEA,
    crypto_version SMALLINT NOT NULL DEFAULT 1,
    wrapped_dek BYTEA NOT NULL,
    wrapped_dek_recovery BYTEA NOT NULL,
    kdf_salt BYTEA NOT NULL,
    kdf_params JSONB NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    quota_bytes BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    UNIQUE (id, tenant_id)
);

CREATE TABLE devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    repository_id UUID NOT NULL REFERENCES repositories(id),
    device_public_key BYTEA NOT NULL,
    device_name_ciphertext BYTEA,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    last_seen_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    repository_id UUID NOT NULL REFERENCES repositories(id),
    parent_id UUID,
    device_id UUID NOT NULL REFERENCES devices(id),
    sequence_number BIGINT NOT NULL,
    manifest_object_id UUID NOT NULL,
    manifest_etag VARCHAR(128),
    manifest_ciphertext_hash BYTEA NOT NULL,
    manifest_size BIGINT NOT NULL,
    file_count BIGINT,
    logical_size BIGINT,
    status VARCHAR(24) NOT NULL DEFAULT 'PREPARING',
    client_signature BYTEA,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    committed_at TIMESTAMPTZ,
    UNIQUE(repository_id, sequence_number),
    UNIQUE(repository_id, id),
    FOREIGN KEY(repository_id, parent_id)
        REFERENCES snapshots(repository_id, id)
);

CREATE TABLE blobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    repository_id UUID NOT NULL REFERENCES repositories(id),
    content_id BYTEA NOT NULL,
    object_key VARCHAR(512) NOT NULL,
    object_etag VARCHAR(128),
    encrypted_size BIGINT NOT NULL,
    ciphertext_hash BYTEA,
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(repository_id, content_id),
    UNIQUE(repository_id, object_key)
);

CREATE TABLE snapshot_blobs (
    snapshot_id UUID NOT NULL,
    repository_id UUID NOT NULL,
    blob_id UUID NOT NULL,
    PRIMARY KEY(snapshot_id, blob_id),
    FOREIGN KEY(repository_id, snapshot_id)
        REFERENCES snapshots(repository_id, id),
    FOREIGN KEY(repository_id, blob_id)
        REFERENCES blobs(repository_id, id)
);

CREATE TABLE backup_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    repository_id UUID NOT NULL REFERENCES repositories(id),
    device_id UUID NOT NULL REFERENCES devices(id),
    base_snapshot_id UUID,
    status VARCHAR(24) NOT NULL DEFAULT 'PREPARING',
    expected_objects INTEGER NOT NULL DEFAULT 0,
    uploaded_objects INTEGER NOT NULL DEFAULT 0,
    bytes_uploaded BIGINT NOT NULL DEFAULT 0,
    idempotency_key VARCHAR(128) NOT NULL,
    lease_expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(repository_id, idempotency_key),
    FOREIGN KEY(repository_id, base_snapshot_id)
        REFERENCES snapshots(repository_id, id)
);

CREATE TABLE upload_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    repository_id UUID NOT NULL REFERENCES repositories(id),
    job_id UUID NOT NULL REFERENCES backup_jobs(id),
    blob_id UUID NOT NULL REFERENCES blobs(id),
    status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    expected_size BIGINT NOT NULL,
    actual_etag VARCHAR(128),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE restore_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    repository_id UUID NOT NULL REFERENCES repositories(id),
    snapshot_id UUID NOT NULL,
    device_id UUID NOT NULL REFERENCES devices(id),
    status VARCHAR(24) NOT NULL DEFAULT 'PREPARING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    FOREIGN KEY(repository_id, snapshot_id)
        REFERENCES snapshots(repository_id, id)
);

CREATE TABLE usage_ledger (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    repository_id UUID REFERENCES repositories(id),
    event_type VARCHAR(32) NOT NULL,
    stored_bytes_delta BIGINT NOT NULL DEFAULT 0,
    transfer_bytes_delta BIGINT NOT NULL DEFAULT 0,
    event_reference UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_repo_snapshots
    ON snapshots(repository_id, committed_at DESC)
    WHERE status = 'COMMITTED';

CREATE INDEX idx_repo_blobs
    ON blobs(repository_id, status);

CREATE INDEX idx_snapshot_blobs_blob
    ON snapshot_blobs(repository_id, blob_id);

CREATE INDEX idx_backup_jobs_status
    ON backup_jobs(status, lease_expires_at);

CREATE INDEX idx_upload_sessions_expiry
    ON upload_sessions(status, expires_at);

CREATE INDEX idx_usage_tenant_date
    ON usage_ledger(tenant_id, created_at);


3.3 Ajustements importants avant production

Le DDL est volontairement minimal sur certains points.

A. Contraintes d'isolation

Chaque requête métier doit vérifier que le repository appartient au tenant authentifié.

Ne jamais accepter un tenant_id fourni par le plugin comme preuve d'autorisation.

Ajouter :

- Row Level Security sur les tables métier.
- Un contexte tenant initialisé par transaction.
- Des contraintes composites tenant/repository pour les relations sensibles.
- Des tests automatisés d'accès croisé entre tenants.

B. Immutabilité SQL

Pour snapshots, les états COMMITTED doivent être protégés contre UPDATE et DELETE par des triggers ou des permissions SQL spécifiques.

Pour les blobs, les métadonnées peuvent évoluer de PENDING à AVAILABLE, puis à DELETING et DELETED, mais leur contenu ne doit jamais être remplacé.

C. Comptabilité des références

Ne pas utiliser un simple reference_count comme unique garantie de sécurité. Il peut être désynchronisé après un crash.

La table snapshot_blobs doit être la source de vérité des références. Les compteurs éventuels sont des caches reconstructibles.

D. Objets non référencés

Prévoir une table gc_candidates avec :

- repository_id
- blob_id
- marked_at
- not_before
- gc_status

Un objet ne devient supprimable qu'après vérification qu'aucun snapshot conservé ou en cours de publication ne le référence.

4. Protocole cryptographique Zero-Knowledge

C'est la partie que je traiterais comme un sous-projet autonome, avec revue de sécurité avant toute mise en production.

4.1 Hiérarchie des clés

Je recommande de ne pas utiliser directement une seule clé AES pour tous les usages.

Passphrase utilisateur

Argon2id

KEK — 256 bits

Clé de protection du DEK

DEK — 256 bits

Clé aléatoire propre au repository

HKDF-SHA-256 avec labels distincts

K_chunk_id

HMAC des contenus

K_chunk_enc

Chiffrement des blocs

K_manifest

Chiffrement des manifestes

K_manifest_mac

Authenticité des manifestes

Algorithmes

Usage | Algorithme
Génération aléatoire | CSPRNG
Dérivation passphrase | Argon2id
KDF interne | HKDF-SHA-256
Chiffrement données | AES-256-GCM
Identification chunks | HMAC-SHA-256
Signature appareils | Ed25519
Hash ciphertext | SHA-256

Les clés dérivées doivent être indépendantes grâce à des labels de domaine explicites, par exemple obsidian-backup/v1/chunk-id.

4.2 Création d'un repository

À l'initialisation :

1. Le client génère une DEK aléatoire de 32 octets.
2. Il génère un salt aléatoire.
3. Il dérive la KEK depuis la passphrase via Argon2id.
4. Il enveloppe la DEK avec AES-256-GCM.
5. Il génère une recovery key aléatoire.
6. Il dérive une seconde clé de wrapping à partir de cette recovery key.
7. Il enveloppe une seconde copie de la DEK.
8. Il envoie au backend les deux enveloppes chiffrées, les paramètres KDF et le salt.

Le backend stocke les enveloppes sans pouvoir les ouvrir.

Recovery key : afficher une chaîne encodée avec checksum, demander une confirmation de sauvegarde à l'utilisateur et ne jamais la transmettre au serveur.

Le backend ne peut pas récupérer un repository si l'utilisateur perd à la fois sa passphrase et sa recovery key. C'est une conséquence intentionnelle du zero-knowledge.

4.3 Chiffrement des chunks

Pour chaque chunk :

1. Calculer content_id = HMAC-SHA256(K_chunk_id, plaintext).
2. Déduire une clé de chiffrement spécifique au chunk via HKDF, en utilisant le content_id comme contexte.
3. Générer un nonce aléatoire de 96 bits.
4. Chiffrer avec AES-256-GCM.
5. Utiliser comme AAD le repository ID, le content ID et la version du format.
6. Calculer SHA-256 du ciphertext pour contrôler son intégrité de transport.

Structure logique du conteneur :

json

{
  "formatVersion": 1,
  "algorithm": "AES-256-GCM",
  "nonce": "base64...",
  "ciphertext": "base64...",
  "tag": "base64..."
}

En production, je stockerais les octets binaires dans un format compact versionné, pas dans du JSON Base64.

Pourquoi une clé par chunk ? Cela permet de maintenir l'identité déterministe des blocs tout en isolant les opérations cryptographiques. Le nonce reste unique et aléatoire pour chaque chiffrement sous cette clé.

La déduplication se fait sur content_id, avant chiffrement. Si le chunk existe déjà dans le repository, il n'est pas réuploadé.

4.4 Chiffrement des manifestes

Les manifestes sont chiffrés avec une clé dérivée indépendante.

Le format logique doit inclure :

json

{
  "formatVersion": 1,
  "repositoryId": "opaque-id",
  "snapshotId": "opaque-id",
  "parentSnapshotId": "opaque-id",
  "createdAt": "2026-12-17T22:30:00Z",
  "files": [
    {
      "path": "Notes/Architecture.md",
      "size": 12500,
      "modifiedAt": 1797546600,
      "chunks": [
        {
          "contentId": "opaque-chunk-id",
          "length": 1048576
        }
      ]
    }
  ]
}

Le manifeste est :

- Sérialisé avec un format canonique.
- Chiffré avec AES-256-GCM.
- Authentifié avec son tag GCM.
- Identifié par le SHA-256 de son ciphertext.

Les chemins, les noms, les tailles logiques et les timestamps restent ainsi confidentiels.

Pour une implémentation plus avancée, tu peux remplacer le JSON par CBOR canonique. Cela réduit le volume et simplifie la sérialisation déterministe.

4.5 Signatures des appareils

Je recommande d'ajouter Ed25519 pour protéger l'intégrité de la publication des snapshots.

Chaque appareil possède :

- Une clé privée Ed25519 locale.
- Une clé publique enregistrée au backend.
- Un statut révocable.

La signature porte sur un objet canonique comprenant :

text

protocol_version
repository_id
snapshot_id
parent_snapshot_id
manifest_ciphertext_hash
sequence_number
device_id

Le backend vérifie la signature avec la clé publique enregistrée.

Cela empêche un client non autorisé de publier arbitrairement un commit au nom d'un autre appareil.

Attention : une signature appareil ne protège pas contre un appareil compromis. Il faut donc gérer la révocation et la rotation des clés d'appareils.

4.6 Modèle de menace

Menace | Protection
Lecture directe du stockage S3 | Chiffrement client
Accès PostgreSQL | Pas de contenu ni de clés en clair
Fuite des URLs upload | Durée de vie courte
Attaque cross-tenant | Isolation repository
Altération chunk | AES-GCM
Altération manifeste | AES-GCM + signature
Replay de commit | Séquence et idempotence
Perte passphrase | Recovery key
Appareil perdu | Révocation device
Suppression malveillante | Rétention et S3 Object Lock

Une nuance importante : le zero-knowledge protège la confidentialité des données, pas nécessairement leur disponibilité. Un serveur malveillant pourrait supprimer ou cacher des objets. Pour cela, je recommande des audits d'intégrité côté client et des politiques de rétention S3 (Object Lock) indépendantes du backend applicatif.

5. Contrats API REST

Je recommande une API REST versionnée, avec une séparation entre les opérations de contrôle et les transferts de données.

Le plugin ne reçoit jamais d'identifiants S3 et n'appelle jamais l'API de gestion du stockage. Il utilise l'API e-actes.app comme point de contrôle et le stockage S3 uniquement comme point de transfert des objets chiffrés, par des URL présignées.

5.1 Convention générale

Base URL :

text

https://api.e-actes.app/backup/v1

Headers :

http

Authorization: DPoP <access_token>
DPoP: <preuve>
Content-Type: application/json
X-Request-ID: <uuid>
Idempotency-Key: <unique-key>

Règles :

- Toutes les ressources sont associées au tenant authentifié.
- Le backend déduit le tenant du token.
- Les UUID ne constituent jamais une autorisation.
- Toutes les opérations mutantes sont idempotentes lorsque possible.
- Les dates sont en UTC ISO-8601.
- Les erreurs suivent un format uniforme.

Format d'erreur :

json

{
  "code": "QUOTA_EXCEEDED",
  "message": "Repository quota exceeded",
  "requestId": "req-123",
  "details": {
    "quotaBytes": 10737418240
  }
}

5.2 Repository API

Création

POST /repositories

Request :

json

{
  "nameCiphertext": "base64...",
  "crypto": {
    "version": 1,
    "kdf": "ARGON2ID",
    "salt": "base64...",
    "parameters": {
      "memoryKiB": 65536,
      "iterations": 3,
      "parallelism": 1
    },
    "wrappedDek": "base64...",
    "wrappedDekRecovery": "base64..."
  }
}

Response :

json

{
  "repositoryId": "uuid",
  "status": "ACTIVE",
  "quotaBytes": 10737418240,
  "createdAt": "2026-12-17T22:30:00Z"
}

Liste

GET /repositories

Response :

json

{
  "items": [
    {
      "id": "uuid",
      "status": "ACTIVE",
      "storedBytes": 1250000000,
      "quotaBytes": 10737418240,
      "lastBackupAt": "2026-12-17T22:30:00Z"
    }
  ]
}

5.3 Device API

http

POST   /repositories/{repositoryId}/devices
GET    /repositories/{repositoryId}/devices
DELETE /repositories/{repositoryId}/devices/{deviceId}

À l'enregistrement, le client transmet sa clé publique Ed25519.

Le backend conserve :

- La clé publique.
- La date d'enregistrement.
- Le statut.
- Le dernier accès.
- L'identité opaque du device.

La clé privée reste exclusivement sur l'appareil.

Pour un nouvel appareil, la récupération du repository passe par la passphrase ou la recovery key et l'enveloppe DEK correspondante.

5.4 Backup API

Je recommande un protocole en trois étapes : prepare, upload, commit.

A. Prepare

POST /repositories/{id}/backups/prepare

json

{
  "jobIdempotencyKey": "backup-20261217-001",
  "deviceId": "device-uuid",
  "baseSnapshotId": "snapshot-uuid",
  "expectedObjects": [
    {
      "contentId": "base64...",
      "encryptedSize": 1048576,
      "ciphertextHash": "base64..."
    }
  ],
  "manifest": {
    "encryptedSize": 32768,
    "ciphertextHash": "base64..."
  }
}

Response :

json

{
  "jobId": "job-uuid",
  "status": "PREPARING",
  "missingObjects": [
    {
      "contentId": "base64...",
      "blobId": "blob-uuid",
      "uploadSessionId": "session-uuid"
    }
  ],
  "alreadyPresent": 12,
  "expiresAt": "2026-12-18T00:00:00Z"
}

Le backend vérifie les quotas, l'autorisation, la propriété du repository et la disponibilité des objets.

Il réserve les nouveaux objets dans une transaction PostgreSQL.

B. Upload

POST /repositories/{id}/backups/{jobId}/objects/{blobId}/upload-session

Le backend renvoie une URL présignée `PUT` (ou, pour un gros objet, ouvre un upload multipart et renvoie les URL présignées de ses parts), valable quelques minutes, avec l'en-tête `If-None-Match: *` imposé.

Le plugin transfère le ciphertext directement vers le stockage S3.

Une fois le transfert terminé :

POST /repositories/{id}/backups/{jobId}/objects/{blobId}/complete

Request :

json

{
  "etag": "\"9b2cf535f27731c974343645a3985328\"",
  "encryptedSize": 1048576,
  "ciphertextHash": "base64..."
}

Le backend récupère lui-même les métadonnées de l'objet (`HeadObject`) et compare les valeurs. Il ne fait pas confiance aux seules informations envoyées par le plugin.

Le contrôle du hash peut être effectué sur le ciphertext en streaming par le backend ou via une vérification d'intégrité prise en charge par le stockage. Le client ne doit jamais pouvoir déclarer un objet disponible sans preuve de son existence.

C. Commit

POST /repositories/{id}/backups/{jobId}/commit

json

{
  "snapshotId": "snapshot-uuid",
  "parentSnapshotId": "parent-uuid",
  "sequenceNumber": 42,
  "manifest": {
    "objectId": "manifest-uuid",
    "ciphertextHash": "base64...",
    "encryptedSize": 32768,
    "etag": "\"6f3a1c0d9e8b7a6f5e4d3c2b1a090807\""
  },
  "signature": "base64..."
}

Response :

json

{
  "snapshotId": "snapshot-uuid",
  "status": "COMMITTED",
  "committedAt": "2026-12-17T22:45:00Z"
}

Le backend valide les objets, la signature, les références et la cohérence du snapshot avant publication.

D. Statut

GET /repositories/{id}/backups/{jobId}

Permet de reprendre un backup interrompu et de connaître les objets restant à transférer.

5.5 Snapshot API

http

GET    /repositories/{id}/snapshots
GET    /repositories/{id}/snapshots/{snapshotId}
GET    /repositories/{id}/snapshots/{snapshotId}/manifest

Le endpoint manifest renvoie uniquement :

- L'identifiant de l'objet.
- Son `ETag`.
- Son hash ciphertext.
- Une autorisation de lecture temporaire.

Le plugin télécharge et déchiffre le manifeste localement.

Pour une restauration complète, il n'est pas nécessaire que le backend connaisse la liste des fichiers du snapshot.

5.6 Restore API

http

POST /repositories/{id}/restore/prepare
GET  /repositories/{id}/restore/{jobId}
POST /repositories/{id}/restore/{jobId}/complete

Prepare :

json

{
  "snapshotId": "snapshot-uuid",
  "deviceId": "device-uuid",
  "selection": {
    "type": "FILES",
    "pathsCiphertext": "base64..."
  }
}

Pour un zero-knowledge strict, je recommande de ne pas envoyer de chemins en clair au backend.

La solution la plus simple est de télécharger le manifeste complet chiffré et de calculer localement les chunks nécessaires.

Pour de très gros repositories, tu pourras optimiser avec un protocole de sélection opaque, mais je ne le mettrais pas dans la première version.

Response :

json

{
  "restoreJobId": "restore-uuid",
  "status": "PREPARING",
  "manifestDownload": {
    "objectId": "manifest-uuid",
    "downloadUrl": "https://...",
    "etag": "\"6f3a1c0d9e8b7a6f5e4d3c2b1a090807\""
  }
}

Le client déchiffre le manifeste, identifie les chunks requis et demande les autorisations de lecture nécessaires.

5.7 Codes d'erreur normalisés

Code | Signification | Action client
AUTH_EXPIRED | Session expirée | Renouveler token
DEVICE_REVOKED | Appareil révoqué | Bloquer backup
QUOTA_EXCEEDED | Quota dépassé | Informer utilisateur
SNAPSHOT_CONFLICT | Parent obsolète | Réconciliation
OBJECT_ALREADY_EXISTS | Chunk déjà présent | Réutiliser
UPLOAD_EXPIRED | Session expirée | Recréer session
OBJECT_INCOMPLETE | Upload incomplet | Reprendre
INTEGRITY_ERROR | Hash incorrect | Rejeter objet
REPOSITORY_LOCKED | Repository suspendu | Bloquer opération
RETENTION_BLOCKED | Snapshot protégé | Refuser suppression

6. Séquence complète de backup

Voici le workflow de référence.

mermaid


sequenceDiagram
    autonumber
    participant P as Obsidian Plugin
    participant C as Crypto Engine
    participant API as API e-actes.app
    participant DB as PostgreSQL
    participant S3 as Stockage S3

    P->>P: Scan vault
    P->>P: Compare local index
    P->>P: Build backup plan
    P->>C: Chunk modified files
    C->>C: Compute HMAC chunk IDs
    C->>C: Encrypt new chunks
    C->>C: Encrypt complete manifest

    P->>API: POST backup prepare
    API->>DB: Check tenant, quota, base snapshot
    API->>DB: Reserve job and missing blobs
    DB-->>API: Reservation
    API-->>P: Job + missing objects

    loop For each missing chunk
        P->>API: Request upload session
        API->>API: Presign PUT (If-None-Match: *)
                API-->>P: Presigned URL
        P->>S3: PUT ciphertext
        S3-->>P: ETag
        P->>API: Confirm object
        API->>S3: HeadObject (ETag, size)
        API->>DB: Mark blob available
    end

    P->>API: Request manifest upload
    API->>S3: PutObject manifest (If-None-Match: *)
    S3-->>API: ETag
    P->>API: Submit signed commit
    API->>DB: Validate all references
    API->>DB: Transaction: COMMITTED
    DB-->>API: Commit successful
    API-->>P: Snapshot committed
    P->>P: Update local index


6.1 Cas particulier : crash pendant le backup

Il faut prévoir tous les points de panne :

Moment du crash | Reprise
Avant prepare | Recommencer le scan
Après prepare | Récupérer le job
Pendant upload | Reprendre la session
Après upload | Vérifier les objets existants
Avant commit | Rejouer le commit
Après commit | Récupérer le snapshot
Pendant mise à jour locale | Reconstruire l'index depuis le snapshot

L'API prepare doit être idempotente grâce à son Idempotency-Key.

Le client doit pouvoir perdre son index local sans perdre la capacité de restaurer les données.

6.2 Gestion des snapshots concurrents

Scénario :

- Device A commence depuis snapshot 10.
- Device B commence également depuis snapshot 10.
- A publie snapshot 11.
- B tente de publier son snapshot.

B ne doit pas pouvoir écraser A.

Je recommande :

- Une séquence monotone par repository.
- Un contrôle du parent attendu.
- Une transaction de commit.
- Un mécanisme de conflit explicite.

Pour la première version, un seul snapshot de tête par repository est suffisant. En cas de conflit, le client B doit télécharger le snapshot 11, réconcilier son état et produire un nouveau snapshot 12.

Ne pas fusionner automatiquement les fichiers en conflit côté serveur : il ne connaît pas leur contenu.

7. Séquence de restauration granulaire

C'est une fonctionnalité particulièrement importante pour la qualité perçue du produit.

Je distinguerais trois modes.

7.1 Restauration d'un fichier

Exemple : l'utilisateur a modifié accidentellement Notes/Architecture.md.

Workflow :

1. Il ouvre l'historique.
2. Il choisit un snapshot.
3. Le plugin télécharge le manifeste chiffré.
4. Il déchiffre le manifeste localement.
5. Il retrouve le chemin du fichier.
6. Il identifie les chunks nécessaires.
7. Il télécharge uniquement ces chunks.
8. Il vérifie et déchiffre chaque chunk.
9. Il reconstitue le fichier.
10. Il présente un aperçu ou propose de restaurer.

mermaid


sequenceDiagram
    participant U as User
    participant P as Obsidian Plugin
    participant C as Crypto Engine
    participant API as API e-actes.app
    participant G as Stockage S3

    U->>P: Select file and snapshot
    P->>API: Request snapshot metadata
    API-->>P: Manifest object reference
    P->>G: Download encrypted manifest
    G-->>P: Ciphertext
    P->>C: Decrypt manifest
    C-->>P: File mapping and chunks
    P->>API: Request chunk downloads
    API-->>P: Temporary download URLs
    P->>G: Download required chunks
    G-->>P: Encrypted chunks
    P->>C: Verify and decrypt
    C-->>P: Reconstructed file
    P->>U: Preview / Restore
    U->>P: Confirm
    P->>P: Write restored file


7.2 Restauration d'un dossier

Le principe est identique, mais le plugin sélectionne tous les fichiers dont le chemin appartient au dossier choisi.

Attention aux opérations de restauration :

- Préserver les fichiers actuels par défaut.
- Ne pas supprimer les fichiers qui ne figurent pas dans l'ancien snapshot sans confirmation.
- Prévoir les collisions de noms.
- Écrire les fichiers dans un dossier temporaire avant leur publication.
- Vérifier les tailles et les tags d'authenticité.

7.3 Restauration complète

Je propose deux possibilités UX :

- Restore to new vault : créer un nouveau vault indépendant.
- Restore into current vault : remplacer les fichiers existants après confirmation.

Le premier mode doit être le comportement par défaut.

Le plugin peut télécharger tous les objets nécessaires en parallèle, vérifier chaque bloc et reconstruire l'arborescence.

Le dossier .obsidian doit être traité comme une partie du backup, mais sa restauration peut être proposée séparément pour éviter de remplacer involontairement la configuration active.

8. Gestion de la rétention et Garbage Collection

La rétention doit être indépendante du backup. Un snapshot conservé doit rester restaurable même si d'autres snapshots sont supprimés.

8.1 Principe de référence

Exemple :

Références des chunks

Snapshot A

Chunk 1Chunk 2Chunk 3

Snapshot B

Chunk 1Chunk 2Chunk 4

Snapshot C

Chunk 1Chunk 4Chunk 5

Suppression du snapshot B

Chunk 1 conservéChunk 2 conservé par AChunk 4 conservé par CChunk 3 conservé par AChunk 5 conservé par C

Point architectural essentiel : index des références

Il y a une contrainte inhérente au zero-knowledge :

Le backend ne peut pas lire le manifeste chiffré pour découvrir les chunks qu'il référence.

Il faut donc lui transmettre un index de références opaque.

Je recommande de faire envoyer au client, pendant le commit :

json

{
  "referencedContentIds": [
    "hmac-id-001",
    "hmac-id-002",
    "hmac-id-003"
  ],
  "referenceSetHash": "base64..."
}

Le backend :

1. Vérifie que chaque identifiant correspond à un blob du repository.
2. Vérifie que chaque blob est disponible.
3. Enregistre les relations dans snapshot_blobs.
4. Vérifie la signature de l'appareil sur le manifeste et l'empreinte de l'ensemble des références.

Le client signe donc le hash du manifeste chiffré et le hash de l'ensemble des références.

Cela permet au backend de faire son travail sans connaître le contenu des notes.

Compromis de confidentialité à documenter : le backend connaît les identifiants HMAC des chunks, leur fréquence de réutilisation et les relations entre snapshots. Il ne connaît ni les fichiers ni leurs chemins. Il s'agit d'un modèle zero-knowledge sur les contenus, avec fuite limitée de métadonnées techniques.

8.2 Algorithme Mark & Sweep

Je recommande ce processus :

mermaid


flowchart TD
    A[Start GC for repository] --> B[Acquire repository GC lock]
    B --> C[Load protected snapshots]
    C --> D[Collect all referenced blobs]
    D --> E[Identify unreferenced blobs]
    E --> F[Mark candidates with grace period]
    F --> G[Wait 7 days]
    G --> H{Still unreferenced?}
    H -->|No| I[Cancel deletion]
    H -->|Yes| J[Check active backup jobs]
    J --> K{Referenced by pending job?}
    K -->|Yes| I
    K -->|No| L[Delete exact object version (VersionId)]
    L --> M[Mark blob DELETED]
    M --> N[Release GC lock]


La période de grâce de sept jours permet de récupérer un objet si un backup interrompu ou un commit retardé l'avait encore prévu.

La collecte doit être :

- Idempotente.
- Limitée à un repository.
- Exécutable en plusieurs lots.
- Journalisée.
- Réexécutable après crash.

Ne pas utiliser une simple règle de cycle de vie S3 (Lifecycle) qui supprime les chunks après X jours : elle ne connaît pas les références entre snapshots.

8.3 Snapshots protégés

Prévoir trois catégories :

- Snapshots normaux : soumis à la rétention.
- Snapshots favoris : conservation manuelle.
- Snapshots protégés : suppression interdite tant qu'une protection explicite est active.

Je recommande également une protection contre la suppression de tous les snapshots d'un repository sans confirmation renforcée.

9. Gestion des clés et des appareils

Cette partie doit être intégrée dès la conception, car elle détermine la possibilité de restaurer les données sur un autre ordinateur.

9.1 Ajout d'un nouvel appareil

Séquence :

1. L'utilisateur se connecte au service.
2. Le plugin génère une paire de clés Ed25519.
3. L'utilisateur saisit sa passphrase ou sa recovery key.
4. Le client récupère l'enveloppe DEK.
5. Il dérive la clé de déverrouillage localement.
6. Il déchiffre la DEK.
7. Il enregistre la clé privée de signature localement.
8. Il enregistre la clé publique auprès du backend.

La DEK ne transite jamais en clair vers le backend.

Pour la conservation locale, utiliser les mécanismes de stockage sécurisé disponibles sur la plateforme, avec une solution de repli explicitement documentée. Ne jamais considérer les paramètres ordinaires du plugin comme un coffre-fort cryptographique.

9.2 Révocation

Quand un utilisateur perd son ordinateur :

- Révoquer son device côté backend.
- Refuser immédiatement les nouveaux uploads et commits signés par cet appareil.
- Invalider ses sessions et ses autorisations de transfert lorsque possible.
- Conserver les snapshots déjà validés.

La révocation ne doit pas supprimer les données sauvegardées.

9.3 Rotation des clés

Il faut distinguer deux opérations :

Rotation des clés de wrapping

On déverrouille le DEK puis on le ré-enveloppe avec une nouvelle KEK.

Aucun chunk n'a besoin d'être téléchargé ou rechiffré.

Rotation de la DEK

C'est une opération plus lourde :

- Générer une nouvelle DEK.
- Rechiffrer tous les chunks.
- Rechiffrer tous les manifestes.
- Reconstruire les références.
- Publier une nouvelle génération de repository.

Je ne proposerais pas cette seconde opération dans le MVP.

10. Stratégie de synchronisation et cohérence

Un vault Obsidian peut être modifié pendant le backup. Il faut donc éviter de produire des snapshots incohérents.

10.1 Snapshot logique

Le scanner construit un inventaire de fichiers.

Pour chaque fichier :

- Capturer la taille et la date de modification.
- Lire le contenu.
- Calculer les chunks.
- Vérifier que le fichier n'a pas changé pendant la lecture.

Si le fichier a changé pendant sa lecture, il est relu.

Pour les gros fichiers, il faut éviter de charger toute la donnée en mémoire.

10.2 Fichiers temporaires

Exclure par défaut les fichiers temporaires et caches, avec une liste configurable.

Je suggère d'inclure :

- Les fichiers Markdown.
- Les pièces jointes.
- Les images.
- Les PDF.
- .obsidian, avec exclusions ciblées pour certains fichiers volatils.
- Les fichiers cachés du vault si l'utilisateur le souhaite.

Ne pas exclure arbitrairement tous les fichiers cachés : certains utilisateurs peuvent y stocker des données importantes.

10.3 Index local

L'index local est une optimisation.

Il peut contenir :

json

{
  "path": "Notes/Architecture.md",
  "size": 12500,
  "mtime": 1797546600,
  "contentHash": "local-hash",
  "chunks": [
    "opaque-id-1",
    "opaque-id-2"
  ],
  "lastSnapshotId": "snapshot-uuid"
}

Il faut pouvoir le reconstruire à partir du vault et d'un manifeste restauré.

L'index local peut lui-même être chiffré au repos.

11. Observabilité, sécurité et exploitation

11.1 Métriques backend

Je suivrais au minimum :

Métrique | Description
backup_jobs_total | Nombre de backups
backup_duration_seconds | Durée
backup_bytes_uploaded | Volume transféré
backup_dedup_ratio | Efficacité déduplication
restore_duration_seconds | Durée restauration
restore_failures_total | Échecs restauration
s3_storage_bytes | Stockage physique
s3_requests_total | Nombre de requêtes au stockage
gc_candidates_total | Objets candidats
gc_deleted_bytes_total | Volume supprimé
tenant_quota_usage | Consommation par tenant

Ne jamais inclure les noms de fichiers, les chemins ou les identifiants de chunks dans les logs applicatifs ordinaires.

11.2 Protection du backend

Je recommande :

- Le compte e-actes.app pour l'identité (OAuth, jetons DPoP liés à l'appareil).
- Tokens courts.
- Refresh tokens avec rotation.
- Clés publiques par device.
- Rate limiting par tenant.
- Quotas et limites de concurrence.
- Identifiants S3 à privilèges minimaux (bucket de sauvegarde seulement, sans droit de lever Object Lock).
- Identifiants S3 dans les secrets de l'hébergement de l'API (fichier `.env` protégé), jamais dans le code ni dans le plugin.
- PostgreSQL avec sauvegardes chiffrées.
- Audit des opérations administratives.
- TLS partout.

Le backend doit également disposer d'un mécanisme de protection contre les abus de stockage et les uploads excessifs.

11.3 Protection du stockage S3

Configuration recommandée :

Paramètre | Recommandation
Public access | Bloqué
Droits | Moindre privilège (identifiants dédiés à l'API)
Object versioning | Activé (requis par Object Lock)
Object Lock | Rétention en mode gouvernance, puis conformité
Retention policy | Selon niveau de protection
Lifecycle | Uniquement pour nettoyage maîtrisé
Object creation | `If-None-Match: *`
Object deletion | Version exacte (`VersionId`), hors période de rétention
Bucket location | Région dans l'Union européenne (France de préférence)

Je séparerais idéalement les buckets de production et de staging, et je prévoirais une stratégie de restauration du backend PostgreSQL indépendante du stockage S3.

12. Tests et critères d'acceptation

Je considère cette partie comme non négociable pour un service qui promet de protéger des données personnelles.

12.1 Tests cryptographiques

Test | Résultat attendu
Mauvaise passphrase | Déverrouillage impossible
Mauvaise recovery key | Déverrouillage impossible
Ciphertext modifié | Rejet AES-GCM
Manifest modifié | Rejet authentification
Chunk associé à un autre repository | Rejet
Nonce incorrect | Rejet
Device non autorisé | Commit refusé
DEK ré-enveloppée | Anciennes données toujours lisibles
Révocation device | Nouveaux commits refusés

Je recommande d'utiliser des bibliothèques cryptographiques reconnues, plutôt que d'implémenter soi-même Argon2id, AES-GCM, HKDF ou Ed25519.

12.2 Tests de fiabilité

Simuler :

- Arrêt brutal d'Obsidian pendant un upload.
- Perte réseau.
- Expiration d'une URL présignée ou d'un upload multipart en cours.
- Crash backend pendant un commit.
- Crash du processus GC.
- Deux appareils qui publient simultanément.
- Suppression accidentelle d'un snapshot.
- Perte de l'index local.
- Restauration d'un vault de plusieurs dizaines de Go.
- Restauration d'un snapshot ancien après plusieurs mois.

12.3 Critères de validation du MVP

Je fixerais les objectifs suivants :

- Un backup complet est restaurable sur un nouvel appareil.
- Un backup incrémental ne transfère aucun chunk inchangé.
- Un snapshot incomplet n'est jamais visible comme valide.
- Une restauration granulaire ne télécharge que les chunks nécessaires.
- Une suppression de snapshot ne détruit pas les données encore référencées.
- Une perte de l'index local n'empêche pas la restauration.
- Le backend ne peut pas déchiffrer les fichiers.
- Un tenant ne peut accéder aux objets d'un autre tenant.
- Un utilisateur peut récupérer son repository avec sa recovery key.
- Tous les scénarios de crash permettent une reprise ou un état d'échec explicite.

Un test de restauration complet doit être automatisé dans la CI, pas seulement vérifié manuellement.

13. Plan d'implémentation détaillé

Je découperais le développement en huit lots.

Lot | Contenu | Livrable
1 | Repository, tenants, devices | Backend initial
2 | Cryptographie et gestion des clés | Crypto Engine
3 | Scanner et stockage local | Vault Engine
4 | Stockage S3 et protocole d'upload | Storage Engine
5 | Manifeste et snapshots | Snapshot Engine
6 | Déduplication et GC | Incremental Engine
7 | Restauration granulaire | Restore Engine
8 | UX, monitoring et hardening | Version de production

Ordre de livraison que je privilégierais

Roadmap produit

1. Fondations
   Backend multitenant, PostgreSQL, authentification, repository et devices.
   Première priorité
2. Backup sécurisé
   Création DEK, recovery key, chiffrement des fichiers et upload S3 présigné.
3. Snapshots
   Manifestes chiffrés, commit atomique, historique immuable.
4. Optimisation
   Chunking, HMAC, déduplication par repository, index local.
5. Restore
   Fichier individuel, dossier, vault complet.
6. Protection avancée
   Rétention, GC, protection des snapshots, révocation des appareils.
7. Multi-appareil et exploitation
   Rejoindre un coffre, récupérer la tête, conflits ; tableau de bord, statistiques, quotas, supervision.

14. Les cinq décisions que je figerais avant développement

Il reste quelques arbitrages importants. Voici mes choix recommandés.

Sujet | Choix
Granularité | Repository = un vault
Déduplication | CDC + HMAC, par repository
Chiffrement | E2E, aucun déchiffrement serveur
Manifestes | Snapshot complet chiffré
Restauration | Téléchargement sélectif des chunks

Deux précisions supplémentaires méritent une attention particulière :

1. Ne pas confondre snapshot immuable et snapshot indépendant.

Un snapshot est logiquement complet, mais ses données peuvent être partagées avec d'autres snapshots grâce à la déduplication. La suppression d'un snapshot ne doit jamais supprimer un chunk encore référencé.

2. Ne pas confondre zero-knowledge et absence totale de métadonnées.

Pour gérer les quotas, les références et le garbage collector, ton backend devra connaître des identifiants opaques de chunks. Le contenu, les noms de fichiers et les chemins restent confidentiels, mais le volume et les relations de déduplication ne sont pas totalement masqués.

15. Architecture cible finale

Plateforme de sauvegarde e-actes.app — zero-knowledge

Composant | Choix
Client | Plugin Obsidian (TypeScript) : clés et chiffrement sur le poste, chunks définis par le contenu, déduplication
Identité | Compte e-actes.app : appareils, jetons DPoP, ressource `https://backup.e-actes.app`, scope `backup:rw`
Backend | API e-actes.app (Java, Spring Boot), multi-tenant, module `backup` : isolation des repositories par compte
Base de données | PostgreSQL (schéma `eactes`) : registre des repositories, snapshots, objets, quotas
Stockage objet | S3 générique, bucket privé dans l'UE, Object Lock, transferts par URL présignées
Snapshots | Immuables et restaurables
Restauration | Fichier, dossier, coffre complet
Multi-appareil | Tête unique par coffre, publication et récupération par snapshots, conflits gardés à côté

16. Ma recommandation pour la suite : construire un véritable socle technique

Avant de coder les huit lots, je produirais trois documents complémentaires qui permettront d'éviter les erreurs coûteuses :

1. Crypto Protocol Specification : formats binaires exacts, enveloppes de clés, dérivation HKDF, AAD, gestion des nonces, rotation et recovery. À faire relire par un spécialiste sécurité.
2. API OpenAPI 3.1 : contrats complets, schémas JSON, codes d'erreur, idempotence et authentification.
3. Database Migrations + State Machines : migrations PostgreSQL, contraintes, transitions de statuts et invariants transactionnels.

Il y a notamment un point que je traiterais avant tout développement : la cohérence entre le registre PostgreSQL, les objets S3 et les références opaques des snapshots. C'est le cœur de la fiabilité du système.

Mon conseil : commencer par un prototype vertical complet : un vault Obsidian, un repository, un backup chiffré, un snapshot immuable, puis une restauration sur un deuxième appareil. Une fois ce scénario parfaitement fiable, la déduplication et le multitenancy pourront être industrialisés sans remettre en cause le protocole de base.
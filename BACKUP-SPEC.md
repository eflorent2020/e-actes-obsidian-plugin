Spécification technique — Obsidian Premium Backup

Zero-knowledgeMulti-tenantGoogle Cloud StorageSnapshots immuablesDéduplication par repository

Version : 1.0 — Architecture de référence Stack : Obsidian Plugin (TypeScript) · Backend Java (Spring Boot) · PostgreSQL · Google Cloud Storage Objectif : sauvegarde incrémentale, chiffrée côté client, avec restauration granulaire et historique indépendant des mécanismes de versioning du fournisseur de stockage.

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
Stockage | GCS privé
Upload | Direct GCS avec sessions resumable
Base de données | PostgreSQL
Cohérence | Commit atomique logique
Restauration | Fichier, dossier ou vault complet
Versioning GCS | Protection supplémentaire, non requis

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

HTTPS / JSON / OAuth2

Backend Java — Spring Boot

Identity & Tenant

Repository API

Backup Coordinator

Snapshot Registry

Blob Registry

Quota & Billing

Retention Engine

Audit & Jobs

Google Cloud Storage API

PostgreSQL

Metadata et transactions

GCS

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
│   ├── GcsUploadClient.ts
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

com.example.backup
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
│   └── GcsObjectStorage.java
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

2. Modèle de stockage GCS

2.1 Convention d'objets

Je recommande un préfixe aléatoire par repository, sans informations personnelles.

text

gs://backup-production/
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

Le backend conserve la correspondance entre identifiants techniques et objets GCS dans PostgreSQL.

2.2 Nature des objets

Objet | Contenu | Chiffré
Chunk | Fragment de fichier | Oui
Manifest | Arborescence complète | Oui
Commit record | Identifiant du snapshot et références | Oui côté client
Metadata GCS | Identifiants techniques opaques | Pas nécessairement

Le commit record est un élément particulier : le backend a besoin de connaître le statut et les références techniques pour garantir la cohérence. On conserve donc un enregistrement technique minimal dans PostgreSQL, et une preuve cryptographique chiffrée côté client.

2.3 Immutabilité

Chaque objet est créé avec une condition GCS ifGenerationMatch=0.

Cela signifie : créer l'objet uniquement s'il n'existe pas déjà à cet emplacement.

Le backend mémorise la génération GCS retournée à la création et utilise cette génération pour les lectures et suppressions conditionnelles.

Il faut également :

- Interdire l'écrasement d'un objet existant.
- Ne jamais modifier un manifeste publié.
- Ne jamais modifier un snapshot COMMITTED.
- Ne jamais supprimer un chunk référencé par un snapshot conservé.
- Utiliser des préconditions de génération pour toutes les opérations sensibles.

L'immutabilité logique de l'application est distincte de l'immutabilité physique GCS : pour une protection contre un administrateur ou un compte de service compromis, il faudra aussi étudier GCS Bucket Lock / Retention Policy et les permissions IAM associées.

3. Modèle SQL PostgreSQL

Je recommande PostgreSQL comme registre de métadonnées et GCS comme stockage de contenu.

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
    manifest_generation VARCHAR(64),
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
    object_generation VARCHAR(64),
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
    actual_generation VARCHAR(64),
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
Lecture directe GCS | Chiffrement client
Accès PostgreSQL | Pas de contenu ni de clés en clair
Fuite des URLs upload | Durée de vie courte
Attaque cross-tenant | Isolation repository
Altération chunk | AES-GCM
Altération manifeste | AES-GCM + signature
Replay de commit | Séquence et idempotence
Perte passphrase | Recovery key
Appareil perdu | Révocation device
Suppression malveillante | Rétention et protection GCS

Une nuance importante : le zero-knowledge protège la confidentialité des données, pas nécessairement leur disponibilité. Un serveur malveillant pourrait supprimer ou cacher des objets. Pour cela, je recommande des audits d'intégrité côté client et des politiques de rétention GCS indépendantes du backend applicatif.

5. Contrats API REST

Je recommande une API REST versionnée, avec une séparation entre les opérations de contrôle et les transferts de données.

Le plugin ne doit jamais appeler directement les API GCS de gestion de buckets. Il utilise ton backend comme point de contrôle et GCS uniquement comme endpoint de transfert des objets chiffrés.

5.1 Convention générale

Base URL :

text

https://backup.example.com/api/v1

Headers :

http

Authorization: Bearer <access_token>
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

Le backend initie une session GCS resumable et renvoie une URI temporaire au client.

Le plugin transfère le ciphertext directement vers GCS.

Une fois le transfert terminé :

POST /repositories/{id}/backups/{jobId}/objects/{blobId}/complete

Request :

json

{
  "generation": "1734471000123456",
  "encryptedSize": 1048576,
  "ciphertextHash": "base64..."
}

Le backend récupère lui-même les métadonnées GCS et compare les valeurs. Il ne fait pas confiance aux seules informations envoyées par le plugin.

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
    "generation": "1734471000123457"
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
- Sa génération GCS.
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
    "generation": "1734471000123457"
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
    participant API as Java Backend
    participant DB as PostgreSQL
    participant GCS as Google Cloud Storage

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
        API->>GCS: Initiate resumable upload
        GCS-->>API: Session URI
        API-->>P: Upload URI
        P->>GCS: Upload ciphertext
        GCS-->>P: Generation + result
        P->>API: Confirm object
        API->>GCS: Verify generation and metadata
        API->>DB: Mark blob available
    end

    P->>API: Request manifest upload
    API->>GCS: Create immutable manifest object
    GCS-->>API: Generation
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
    participant API as Java Backend
    participant G as GCS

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
    K -->|No| L[Delete using GCS generation precondition]
    L --> M[Mark blob DELETED]
    M --> N[Release GC lock]


La période de grâce de sept jours permet de récupérer un objet si un backup interrompu ou un commit retardé l'avait encore prévu.

La collecte doit être :

- Idempotente.
- Limitée à un repository.
- Exécutable en plusieurs lots.
- Journalisée.
- Réexécutable après crash.

Ne pas utiliser une simple règle Lifecycle GCS qui supprime les chunks après X jours : elle ne connaît pas les références entre snapshots.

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
gcs_storage_bytes | Stockage physique
gcs_operations_total | Nombre d'opérations
gc_candidates_total | Objets candidats
gc_deleted_bytes_total | Volume supprimé
tenant_quota_usage | Consommation par tenant

Ne jamais inclure les noms de fichiers, les chemins ou les identifiants de chunks dans les logs applicatifs ordinaires.

11.2 Protection du backend

Je recommande :

- OAuth2/OIDC pour l'identité utilisateur.
- Tokens courts.
- Refresh tokens avec rotation.
- Clés publiques par device.
- Rate limiting par tenant.
- Quotas et limites de concurrence.
- IAM GCP à privilèges minimaux.
- Secret Manager pour les credentials techniques.
- PostgreSQL avec sauvegardes chiffrées.
- Audit des opérations administratives.
- TLS partout.

Le backend doit également disposer d'un mécanisme de protection contre les abus de stockage et les uploads excessifs.

11.3 Protection GCS

Configuration recommandée :

Paramètre | Recommandation
Public access | Bloqué
IAM | Least privilege
Object versioning | Facultatif
Soft Delete | Activé selon budget
Retention policy | Selon niveau de protection
Lifecycle | Uniquement pour nettoyage maîtrisé
Object creation | Condition ifGenerationMatch=0
Object deletion | Condition de génération
Bucket location | Région choisie selon résidence des données

Je séparerais idéalement les buckets de production et de staging, et je prévoirais une stratégie de restauration du backend PostgreSQL indépendante de GCS.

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
- Expiration d'une session GCS.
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
4 | GCS et protocole d'upload | Storage Engine
5 | Manifeste et snapshots | Snapshot Engine
6 | Déduplication et GC | Incremental Engine
7 | Restauration granulaire | Restore Engine
8 | UX, monitoring et hardening | Version Premium

Ordre de livraison que je privilégierais

Roadmap produit

1. Fondations
   Backend multitenant, PostgreSQL, authentification, repository et devices.
   Première priorité
2. Backup sécurisé
   Création DEK, recovery key, chiffrement des fichiers et upload GCS.
3. Snapshots
   Manifestes chiffrés, commit atomique, historique immuable.
4. Optimisation
   Chunking, HMAC, déduplication par repository, index local.
5. Restore
   Fichier individuel, dossier, vault complet.
6. Protection avancée
   Rétention, GC, protection des snapshots, révocation des appareils.
7. Premium
   Dashboard, statistiques, quotas, multi-device et monitoring.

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

Premium Backup Platform

Architecture recommandéeZero-knowledge

Clés et chiffrement côté client

Deduplication

Content-defined chunks

Snapshots

Immuables et restaurables

Recovery

Fichier, dossier, vault

Multi-tenant

Isolation des repositories

Google Cloud

Stockage objet privé

Client

Obsidian / TypeScript

Backend

Java / Spring Boot

Database

PostgreSQL

Object storage

Google Cloud Storage

16. Ma recommandation pour la suite : construire un véritable socle technique

Avant de coder les huit lots, je produirais trois documents complémentaires qui permettront d'éviter les erreurs coûteuses :

1. Crypto Protocol Specification : formats binaires exacts, enveloppes de clés, dérivation HKDF, AAD, gestion des nonces, rotation et recovery. À faire relire par un spécialiste sécurité.
2. API OpenAPI 3.1 : contrats complets, schémas JSON, codes d'erreur, idempotence et authentification.
3. Database Migrations + State Machines : migrations PostgreSQL, contraintes, transitions de statuts et invariants transactionnels.

Il y a notamment un point que je traiterais avant tout développement : la cohérence entre le registre PostgreSQL, les objets GCS et les références opaques des snapshots. C'est le cœur de la fiabilité du système.

Mon conseil : commencer par un prototype vertical complet : un vault Obsidian, un repository, un backup chiffré, un snapshot immuable, puis une restauration sur un deuxième appareil. Une fois ce scénario parfaitement fiable, la déduplication et le multitenancy pourront être industrialisés sans remettre en cause le protocole de base.
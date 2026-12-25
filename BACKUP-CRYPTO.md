# Protocole cryptographique — Sauvegarde et multi-appareil alex-app.fr

Version : 2.2 (relue ; sans phrase de passe, phrase de récupération BIP-39 ; formats précisés par l'implémentation de la phase 1, section 14 ; compression, section 5.3) — complète `BACKUP-SPEC.md` (v2.3), dont
elle détaille la section 3.

Ce document fixe les clés, les formats, les liaisons et les vérifications. Il répond aux sept points de la revue
(section 12). Les choix sont limités aux primitives de WebCrypto (disponibles dans Obsidian et dans la JVM).

**Aucun secret choisi par l'humain** : pas de phrase de passe. Le coffre s'ouvre par les **clés des appareils**
(non exportables) ; un nouvel appareil est **appairé** depuis un appareil déjà autorisé ; la **phrase de récupération**
(12 mots, BIP-39, liste française) sert quand aucun appareil autorisé n'est disponible. Rien de ce que stocke le
serveur ne permet d'attaque hors ligne par essais de mots de passe.

## 1. Modèle d'attaquant

| Attaquant | Peut | Objectif du protocole |
|---|---|---|
| Serveur curieux (API, base, bucket, hébergeur) | Tout lire de ce qui est stocké | Ne rien apprendre des noms, chemins, contenus |
| Serveur malveillant | Modifier, rejouer, cacher, effacer, substituer des clés publiques ou des paramètres | Toute modification ou tout rejeu **détectés** par les appareils ; aucune substitution de clé acceptée ; effacement limité (garde-fous) |
| Fuite du bucket ou de la base | Lire hors ligne | Ne rien apprendre ; aucune enveloppe dérivée d'un secret humain, donc rien à attaquer par essais |
| Appareil révoqué | Garde ce qu'il a déjà déchiffré et les clés qu'il avait | Ne plus pouvoir lire ce qui est écrit **après** sa révocation, ni écrire |
| Appareil compromis (logiciel malveillant) | Tout ce que peut l'utilisateur sur ce poste | Hors de portée pour la confidentialité ; limiter la destruction (section 10) |

Hors périmètre : un attaquant qui contrôle un appareil autorisé pendant qu'il est déverrouillé lit le coffre, comme il
lirait les fichiers sur le disque.

## 2. Primitives et encodages

| Usage | Primitive |
|---|---|
| Phrase de récupération | BIP-39 (liste française officielle, 2 048 mots) : **encodage seulement** de 128 bits d'entropie en 12 mots avec somme de contrôle ; ni graine PBKDF2 ni dérivation BIP-32 |
| Dérivation de clés | HKDF-SHA-256 (RFC 5869) |
| Chiffrement authentifié | AES-256-GCM, nonce 96 bits **aléatoire**, tag 128 bits |
| MAC | HMAC-SHA-256 |
| Échange de clés (enveloppes vers une clé publique) | ECDH P-256 + HKDF + AES-256-GCM (schéma « ECIES » défini en 4.3) |
| Empreinte | SHA-256 |
| Aléa | `crypto.getRandomValues` (CSPRNG) |

**Encodage canonique** de toute donnée liée (AAD, `info` de HKDF, corps MAC) : concaténation de champs, chacun préfixé
par sa longueur sur 4 octets (big-endian), précédée d'une étiquette ASCII :

```
enc(label, f1, f2, …) = LP("eab1") ‖ LP(label) ‖ LP(f1) ‖ LP(f2) ‖ …      LP(x) = uint32be(len(x)) ‖ x
```

Entiers : 8 octets big-endian. UUID : 16 octets. Chaînes : UTF-8, NFC. Aucune donnée liée n'est sérialisée en JSON
(ambiguïtés d'ordre et d'espaces). Les structures chiffrées (métadonnées, trousseau) sont en CBOR déterministe (RFC
8949, §4.2.1).

> **Note — deux implémentations, un seul octet de vérité.** CBOR déterministe et encodage à longueurs préfixées sont
> le bon choix, mais le plugin (TypeScript) et l'API (Java) les produisent avec des bibliothèques différentes, qui
> divergent facilement : ordre des clés, types numériques, chaînes. Un octet de différence suffit à rendre un MAC, une
> AAD ou un jeton de chaîne invalide d'un côté et valide de l'autre. D'où un **profil restreint**, appliqué par les
> deux côtés, et des **vecteurs de test croisés exhaustifs** (section 11.1).

**Profil CBOR du protocole** (sous-ensemble strict de RFC 8949 §4.2.1) :

- **Clés de map** : petits entiers non signés (0 à 23), dans l'ordre croissant ; pas de clés texte (leur ordre varie
  selon les bibliothèques : ordre des octets encodés pour RFC 8949, longueur d'abord pour l'ancien « canonique » de RFC
  7049) ; la table des numéros de champs est fixée par version de format.
- **Types admis** : entier non signé, entier négatif (si un champ l'exige), booléen, `null`, chaîne d'octets, chaîne de
  texte (UTF-8, NFC), tableau, map. **Interdits** : flottants, tags, longueurs indéfinies, `undefined`, valeurs
  simples autres que `true`, `false`, `null`.
- **Entiers** : forme la plus courte ; tailles, dates (millisecondes depuis l'époque Unix, entier), révisions et
  numéros de commit sont des **entiers**, jamais des flottants. Côté TypeScript, tout entier qui peut dépasser
  2^53 − 1 (révisions, numéros de commit, tailles) est manipulé en `bigint` ; côté Java en `long`, en refusant les
  valeurs négatives là où le champ est non signé.
- **Champs absents ou nuls** : un champ facultatif est toujours présent, avec `null` s'il n'a pas de valeur (jamais
  omis d'un côté et écrit à `null` de l'autre).
- **Identifiants** (`vaultId`, `fileId`, `objectId`, `deviceId`) : chaînes d'octets (16 octets), jamais leur forme
  texte.
- **Décodage strict** : après décodage, l'objet est réencodé et comparé octet à octet à l'entrée ; toute différence
  (encodage non minimal, ordre des clés, champ inconnu ou dupliqué) est un **refus**.
- **Bibliothèques** : un encodeur et un décodeur propres au protocole, limités à ce profil (quelques centaines de
  lignes de chaque côté), plutôt qu'une bibliothèque générale dont le mode « canonique » diffère d'une version et d'un
  langage à l'autre.

**Encodage à longueurs préfixées** : longueurs sur `uint32` big-endian, entiers sur `uint64` big-endian (côté
TypeScript `DataView.setBigUint64`, jamais une multiplication sur `number`), chaînes en UTF-8 après normalisation NFC,
booléens sur un octet (`0x00` / `0x01`), `null` interdit (un champ absent a sa propre étiquette ou sa propre forme).

**Versions** : chaque objet chiffré commence par un octet de version de format et un octet de suite (`0x01` =
AES-256-GCM / HKDF-SHA-256 / HMAC-SHA-256 / P-256). Toute valeur inconnue est refusée (pas de repli silencieux).

## 3. Hiérarchie des clés

```
 phrase de récupération (12 mots) → 128 bits → HKDF → clé de secours P-256 ── ECDH ─┐
 clé de chaque appareil (paire P-256 non exportable) ──────────────────── ECDH ─┴──► enveloppes de MK_e (section 4)
                                        │
     MK_e : clé maîtresse de l'époque e (256 bits aléatoires, renouvelée à chaque révocation)
       ├─ K_content_e = HKDF(MK_e, enc("content"))      → K_obj  = HKDF(K_content_e, enc("obj", objectId))
       ├─ K_meta_e    = HKDF(MK_e, enc("meta"))         → K_ent  = HKDF(K_meta_e, enc("entry", fileId))
       ├─ K_chain_e   = HKDF(MK_e, enc("chain"))           MAC de la chaîne des commits (section 7)
       ├─ K_cert_e    = HKDF(MK_e, enc("device-cert"))     certificats des clés d'appareil (section 8)
       ├─ K_ring_e    = HKDF(MK_e, enc("keyring"))         chiffrement des clés des époques précédentes
       ├─ K_cmp       = HKDF(MK_0, enc("compare"))         MAC de contenu pour les comparaisons locales (section 9)
       └─ K_local     = HKDF(MK_e, enc("local-index"))     chiffrement de l'index local
```

Règles :
- **Une clé, un usage, un algorithme.** Chaque clé dérivée a une étiquette distincte ; l'`info` HKDF lie toujours
  `vaultId` et l'époque : `info = enc(label, vaultId, uint64(e), contexte…)`, sel HKDF = 32 octets nuls (MK_e est
  uniformément aléatoire).
- **Clés par objet et par entrée** : chaque objet a sa propre clé (`K_obj`), chaque entrée la sienne (`K_ent`). Une
  clé ne chiffre qu'un très petit nombre de messages, ce qui écarte tout risque de collision de nonces aléatoires
  (section 5.1).
- `K_cmp` est dérivée de la clé de la première époque et ne tourne pas : elle sert seulement à comparer des contenus
  sur le poste, jamais à protéger une donnée envoyée en clair.

## 4. Enveloppes de clés authentifiées

Le serveur stocke, pour l'époque courante e, des enveloppes de MK_e : une vers la clé de secours, une vers chaque
appareil. Il ne peut ni en créer de valides, ni en substituer sans que l'appareil le détecte.

### 4.1 Phrase de récupération et clé de secours

À la création du miroir, le plugin tire 16 octets d'entropie et en fait la **phrase de récupération** :

```
entropie  = 16 octets aléatoires
mots      = BIP-39(entropie) : 128 bits + 4 bits de somme de contrôle (SHA-256), 12 index de 11 bits, liste française
pour c = 0, 1, … :
  d = HKDF(entropie, sel = 0, info = enc("recovery-key", vaultId, uint64(c)), 32 octets) lu en big-endian
  retenir le premier d tel que 1 ≤ d < n (n = ordre du groupe P-256)
RecPriv = d ;  RecPub = d·G
env_rec = ECIES(RecPub, MK_e, AAD = enc("wrap-rec", vaultId, uint64(e)))
```

- **Encodage seulement** : BIP-39 ne sert qu'à écrire 128 bits avec des mots et une somme de contrôle. Pas de graine
  PBKDF2 (sel « mnemonic »), pas de dérivation BIP-32 : la clé est dérivée par HKDF, liée au coffre (`vaultId`). 128
  bits correspondent au niveau de sécurité de P-256.
- **Saisie** : les 2 048 mots de la liste française sont distincts sans leurs accents et identifiés par leurs **quatre
  premières lettres** : la saisie accepte minuscules ou majuscules, avec ou sans accents, et complète dès la quatrième
  lettre ; la somme de contrôle détecte un mot faux.
- **Affichage** : une seule fois, 12 mots numérotés, avec l'empreinte courte du coffre (pour savoir à quel coffre la
  feuille correspond) ; à la création, l'avocat ressaisit trois mots tirés au hasard pour prouver qu'il les a notés.
  La phrase ne part jamais au serveur ; seule `RecPub` y est stockée.
- **Rotation sans la feuille** : `RecPub` étant publique, une rotation (section 8.3) ré-enveloppe MK pour la clé de
  secours sans que l'avocat ait la feuille sous la main.
- **Pas de substitution** : `RecPub` figure dans l'**en-tête du trousseau** (section 4.3), authentifié par MK ; un
  client ne ré-enveloppe jamais vers une clé de secours dont l'empreinte n'est pas celle du trousseau.
- **Implémentation** : la liste française officielle de BIP-39 (licence MIT) intégrée au plugin et l'encodage (une
  quarantaine de lignes) écrit dans le plugin, sans dépendance ; testés contre les vecteurs officiels de BIP-39
  (correspondance entropie ↔ index, indépendante de la langue).

### 4.2 ECIES (enveloppe vers une clé publique)

```
eph   = paire P-256 éphémère
Z     = ECDH(eph.priv, Pub)
K     = HKDF(Z, sel = 0, info = enc("ecies", ctx, eph.pub, Pub))
env   = 0x01 ‖ 0x01 ‖ eph.pub ‖ nonce ‖ AES-GCM(K, nonce, message, AAD = enc("ecies", ctx))
```

### 4.3 Trousseau (keyring)

Le serveur stocke, par époque, un **trousseau** dont l'en-tête est authentifié :

```
header_e = enc("keyring", vaultId, uint64(e), SHA-256(RecPub), uint64(nb appareils),
               puis pour chaque appareil trié par deviceId : deviceId, SHA-256(DevPub))
tag_e    = HMAC(K_cert_e, header_e)
prev_e   = 0x01 ‖ 0x01 ‖ nonce ‖ AES-GCM(K_ring_e, nonce, MK_{e-1}, AAD = enc("prev", vaultId, uint64(e)))  (e > 0)
```

- Un appareil qui ouvre une enveloppe vérifie `tag_e` avant toute chose : un en-tête modifié, une clé de secours ou
  une clé d'appareil substituée sont refusés.
- `prev_e` chaîne les clés des époques : un appareil autorisé à l'époque e lit aussi les objets plus anciens, encore
  chiffrés avec une époque précédente (section 8.3).

## 5. Contenus (objets)

### 5.1 Identifiant, clé et nonce

```
objectId = 16 octets ALÉATOIRES (tirés à chaque nouvel envoi de contenu ; pas dérivés du contenu)
K_obj    = HKDF(K_content_e, info = enc("obj", vaultId, uint64(e), objectId))
nonce    = 12 octets aléatoires
clair    = codec (1 octet, section 5.3) ‖ données (le fichier, compressé ou non)
blob     = 0x01 ‖ 0x01 ‖ uint64(e) ‖ objectId ‖ nonce ‖ AES-GCM(K_obj, nonce, clair,
                                                         AAD = enc("object", vaultId, uint64(e), objectId))
```

- **Pas de réutilisation de nonce** : l'identifiant étant aléatoire et neuf, chaque `K_obj` ne chiffre qu'**un**
  contenu, une fois. Même un nonce répété (probabilité négligeable) ne compromettrait rien : il faudrait la même clé.
- **Pas de déduplication par le serveur** : deux contenus identiques donnent deux objets sans lien visible (section 9).
- `sha256(blob)` est placé dans les métadonnées chiffrées de l'entrée (5.2), et vérifié à chaque téléchargement avant
  déchiffrement.

### 5.2 Taille

Le chiffrement d'un fichier entier en mémoire impose la limite de `BACKUP-SPEC.md` (section 9). Pour des fichiers plus
grands, la version suivante du format (octet de version `0x02`) découpera le contenu en segments chiffrés avec une
construction STREAM (nonce = préfixe ‖ compteur ‖ drapeau du dernier segment), toujours dans **un** objet.

### 5.3 Compression

Compresser, **puis** chiffrer (un chiffré ne se compresse plus). La compression est **sans perte** : le fichier
restitué est identique à l'octet près à celui qui a été envoyé ; rien n'est réécrit (ni PDF réenregistré, ni image
recompressée).

- **Octet de codec**, premier octet du clair de l'objet (section 5.1) : `0x00` = données telles quelles ; `0x01` =
  Brotli (RFC 7932). Toute autre valeur est **refusée** (pas de repli) ; un futur codec prendra une nouvelle valeur.
- **Décidé à l'envoi, lu à la réception** : le plugin choisit par fichier (règle de `BACKUP-SPEC.md` §8.1) et inscrit
  son choix ; à la réception, il lit l'octet après déchiffrement. Rien n'est recalculé ni deviné.
- **Authentifié et caché** : l'octet est dans le clair chiffré par AES-GCM, donc lié au reste de l'objet ; le serveur ne
  peut pas le basculer (le déchiffrement échouerait) et n'apprend pas quels fichiers se compressaient. Il ne voit que
  la taille chiffrée, qu'il voyait déjà.
- **Garde-fous à la décompression** :
  - la décompression s'arrête dès que la sortie dépasse `size` (taille d'origine, dans les métadonnées chiffrées,
    section 6) : un objet piégé ne peut pas gonfler sans limite ;
  - la sortie doit faire **exactement** `size` octets, puis `HMAC(K_cmp, sortie)` doit égaler `contentMac` ; sinon
    l'objet est refusé, et rien n'est écrit sur le disque.
- **Ce qui porte sur quoi** : `size`, `mtime` et `contentMac` décrivent le fichier d'origine ; `blobSha256` et la taille
  comptée au quota (`encrypted_size`) décrivent l'objet chiffré, donc compressé.
- **Paramètres de Brotli** (qualité, fenêtre) : libres à la compression ; seule la décompression est normative.

## 6. Entrées (métadonnées) : liaison complète

Le serveur manipule pour chaque entrée des champs visibles (`fileId`, `revision`, `objectId`, `deleted`,
`seq`). Tous sont **recopiés dans la partie chiffrée** et liés à l'AAD : le serveur ne peut ni associer une entrée à
l'objet d'une autre, ni basculer une marque de suppression, ni servir une révision ancienne comme courante sans être
détecté.

```
meta_plain = CBOR {
  v: 1, vaultId, epoch: e, fileId, revision, commit: n,             ← liés au journal (section 7)
  deleted, objectId (ou null), objectEpoch, blobSha256,             ← liés au contenu
  path (NFC), size, mtime, contentMac                               ← données du poste
}
K_ent  = HKDF(K_meta_e, info = enc("entry", vaultId, uint64(e), fileId))
meta   = 0x01 ‖ 0x01 ‖ nonce ‖ AES-GCM(K_ent, nonce, meta_plain,
                                       AAD = enc("meta", vaultId, uint64(e), fileId, uint64(revision), uint64(n)))
```

- À la réception, le client vérifie que les champs visibles sont **égaux** à ceux de `meta_plain` ; sinon, l'entrée
  est rejetée et signalée.
- Un nouvel essai après un `409` change `revision` et `n`, donc l'AAD : le client **rechiffre toujours** avec un nonce
  neuf, jamais en réutilisant un message préparé.
- `contentMac = HMAC(K_cmp, contenu)` : sert aux comparaisons sur le poste (section 9), sans être visible du serveur.

## 7. Journal authentifié : anti-rejeu et anti-retour en arrière

Chaque `commit` est un maillon d'une **chaîne authentifiée par la clé du coffre**, que le serveur ne peut ni forger, ni
réordonner, ni tronquer sans que les appareils qui ont vu la suite le détectent.

```
body_n  = enc("commit", vaultId, uint64(e), uint64(n), token_{n-1}, deviceId, uint64(nb entrées),
              puis pour chaque entrée triée par fileId : fileId, uint64(revision), deleted (1 octet),
                                                       objectId (vide si supprimée), SHA-256(meta))
token_n = HMAC(K_chain_e, body_n)                    token_0 = chaîne vide (premier commit : n = 1)
```

- Le client propose `n = n_tête + 1` et `token_{n-1}` = le jeton de tête qu'il connaît. Le serveur n'accepte que si la
  tête n'a pas bougé (verrou optimiste **sur la tête**, en plus du verrou par entrée) ; sinon `409 HEAD_MOVED` : le
  client reçoit les commits manquants, les vérifie, recalcule, renvoie. Les commits d'un même coffre sont ainsi
  totalement ordonnés.
- Le serveur conserve les corps (empreintes seulement, pas de contenu) et jetons des commits pendant 180 jours, comme
  les marques de suppression ; `changes` les renvoie avec les entrées.
- **Vérifications par l'appareil** :
  - chaque jeton recalculé à partir du précédent ; chaque entrée reçue présente dans un commit vérifié, avec la même
    empreinte de métadonnées ;
  - `n` et `token` de tête mémorisés dans l'index local : un `n` qui recule, un jeton différent pour un `n` déjà vu,
    ou une révision d'entrée plus petite que celle connue = **retour en arrière** du miroir : la synchronisation
    s'arrête, rien n'est appliqué, l'avocat est alerté (section 10.3).
- Changement d'époque : le premier commit de l'époque e+1 chaîne sur le dernier jeton de l'époque e (inclus dans
  `body`).
- Limite assumée : un **nouvel** appareil, sans état, ne peut pas détecter qu'on lui présente un miroir tronqué
  (cohérence par bifurcation, « fork consistency ») ; il le détecte dès qu'un appareil qui a vu la suite se
  synchronise. Le site affiche l'empreinte courte du jeton de tête, comparable à celle affichée par chaque appareil.

## 8. Appareils et révocation

### 8.1 Clé d'appareil

Chaque appareil tire une paire **ECDH P-256 non exportable** (WebCrypto, gardée dans IndexedDB comme la clé DPoP),
liée à son grant OAuth (`deviceId` = identifiant du grant). Il ne garde **pas** MK sur disque : à chaque démarrage, il
ouvre son enveloppe `env_dev = ECIES(DevPub, MK_e, AAD = enc("wrap-dev", vaultId, uint64(e), deviceId))` avec sa clé
privée, qui ne quitte jamais WebCrypto. Rien à saisir au démarrage ; MK seulement en mémoire.

### 8.2 Ajout d'un appareil : appairage

Un nouvel appareil (nouveau poste, ou poste réinstallé) rejoint le coffre de l'une de deux façons.

**Depuis un appareil déjà autorisé** (cas normal) :

1. Le nouvel appareil se connecte au compte alex-app.fr, tire sa paire (`DevPub`) et crée une demande d'appairage
   (`requestId` aléatoire).
2. Sur un appareil autorisé et ouvert, l'avocat accepte la demande : celui-ci affiche un **code d'appairage** à usage
   unique, 10 caractères d'un alphabet sans ambiguïté (50 bits, groupés par 5), valable 10 minutes.
3. L'avocat saisit ce code sur le nouvel appareil, qui envoie :
   ```
   K_pair = HKDF(code, sel = 0, info = enc("pair", vaultId, requestId))
   tag    = HMAC(K_pair, enc("pair-key", vaultId, requestId, deviceId, DevPub))
   ```
4. L'appareil autorisé vérifie `tag` (seul le détenteur du code peut l'avoir calculé : le serveur ne peut pas
   substituer sa propre clé), ajoute `DevPub` à l'en-tête du trousseau, recalcule `tag_e` avec `K_cert_e`, et dépose
   `env_dev` pour le nouvel appareil.
5. Le nouvel appareil ouvre MK_e, vérifie le trousseau (`tag_e`) et la présence de sa clé dans l'en-tête.

Le code ne transite que par l'avocat (lu sur un écran, saisi sur l'autre) ; le serveur ne voit que `DevPub` et `tag`.
Deviner le code pendant ses 10 minutes de validité (2^50 essais, hors ligne) est hors de portée ; une demande expirée,
ou un `tag` faux, est refusée et l'appareil autorisé le signale.

**Par la phrase de récupération** (aucun appareil autorisé disponible : poste unique perdu ou volé) :

1. Le nouvel appareil se connecte au compte et tire sa paire.
2. L'avocat saisit les 12 mots ; le plugin dérive `RecPriv` (section 4.1) et ouvre `env_rec`.
3. Il vérifie le trousseau, s'ajoute à l'en-tête, recalcule `tag_e`, dépose son `env_dev`.

Dans les deux cas, seul un détenteur de MK_e certifie une clé d'appareil : le serveur ne peut pas en introduire une.
Les autres appareils ne ré-enveloppent jamais vers une clé absente d'un trousseau vérifié.

### 8.3 Révocation et rotation

La révocation coupe immédiatement l'accès à l'API (grant révoqué, vérifié à chaque requête : plus de jetons, plus
d'URL présignées). Mais l'appareil révoqué connaît MK_e. La révocation déclenche donc une **rotation d'époque** :

1. Le serveur marque le coffre « rotation requise » et **refuse toute écriture** jusqu'à ce qu'elle soit faite (rien
   de nouveau n'est chiffré sous MK_e) ; le premier appareil autorisé en ligne s'en charge. S'il n'en reste aucun
   (appareil unique volé), la rotation est la première action du poste neuf rejoint par la phrase de récupération.
2. Il tire MK_{e+1} et écrit l'époque e+1 : `env_rec` (vers `RecPub`, sans la feuille de récupération), `env_dev`
   pour chaque appareil restant (vers sa clé certifiée), `prev_{e+1}` (MK_e chiffrée sous MK_{e+1}), en-tête et
   `tag_{e+1}`. Aucune saisie n'est nécessaire : la rotation est entièrement automatique.
3. Toute écriture nouvelle utilise l'époque e+1 : l'appareil révoqué ne peut plus rien lire de ce qui est écrit après.
4. **Rechiffrement progressif** des objets de l'époque e (téléchargés, déchiffrés, rechiffrés en e+1, renvoyés, les
   anciens effacés), en tâche de fond, sur un délai annoncé (par défaut 30 jours) : passé ce délai, même un bucket
   volé ne contient plus rien que l'appareil révoqué sache déchiffrer.

Ce que la rotation ne peut pas faire : effacer ce que l'appareil révoqué a déjà déchiffré et copié. C'est dit à
l'avocat au moment de la révocation.

## 9. Déduplication et égalité des contenus

Décision : **pas de déduplication côté serveur**. L'identifiant d'objet est aléatoire (section 5.1) ; deux fichiers
identiques donnent deux objets distincts ; le serveur n'apprend pas que des contenus sont égaux, ni qu'un fichier est
revenu à un contenu antérieur.

- Coût : les copies identiques (une pièce reprise dans plusieurs dossiers) sont stockées plusieurs fois. Les
  **déplacements** ne coûtent rien : l'entrée garde son objet (`fileId` stable).
- Les comparaisons de contenu restent possibles **sur le poste** : `contentMac` (dans les métadonnées chiffrées) remplace
  l'ancien identifiant dérivé du contenu, pour la comparaison à la connexion (`BACKUP-SPEC.md` 7.3) et la détection
  des déplacements faits hors d'Obsidian.
- Si la déduplication devenait nécessaire, elle serait **choisie par le client** pour des contenus qu'il sait égaux
  (même `contentMac`), en réutilisant un objet existant : l'égalité ne serait alors révélée que pour ces fichiers-là.

## 10. Compromission d'un poste et retour en arrière du miroir

### 10.1 Ce qui reste local

- MK n'est jamais écrite sur disque (section 8.1) ; la clé d'appareil est non exportable (aucun code, y compris le
  plugin, ne peut la lire par WebCrypto).
- **Mais** sa matière est conservée dans le profil d'Obsidian, sur le disque, comme le reste du coffre : sans phrase
  de passe, la protection d'un poste éteint repose sur le **chiffrement du disque** du système (BitLocker, FileVault,
  LUKS) et sur la session de l'utilisateur. Le plugin le rappelle à la création du miroir et lors d'un appairage ;
  c'est de toute façon déjà la condition de la confidentialité du coffre lui-même, qui est en clair sur ce disque.
- Poste perdu ou volé : **révocation** sur le site (section 8.3), qui coupe l'accès et déclenche la rotation.
- L'index local (chemins, révisions, jetons) est chiffré avec `K_local`.

### 10.2 Limiter la destruction

Un poste compromis peut supprimer ou corrompre le coffre ; sans historique, cela se propagerait. Garde-fous **côté
serveur**, qu'un logiciel malveillant sur le poste ne peut pas contourner :

- **Opérations destructrices confirmées hors du poste** : remplacer ou supprimer le miroir exige une confirmation sur
  le site (session du site, lien envoyé par courriel), pas seulement un jeton d'appareil.
- **Quarantaine** : un commit qui supprime ou remplace plus de 10 % du coffre ou plus de 200 entrées en une heure est
  accepté mais **mis en attente** : les objets remplacés restent `ORPHAN` sans délai d'effacement, et l'avocat doit
  confirmer sur le site ; il peut aussi demander le rétablissement de l'état d'avant (les objets et les métadonnées
  précédentes sont encore là).
- Les métadonnées précédentes d'une entrée sont gardées avec l'objet orphelin pendant le délai de grâce (30 jours) :
  c'est ce qui rend le rétablissement possible (les chiffrés seulement ; un appareil autorisé les déchiffre).

### 10.3 Retour en arrière du miroir

Une restauration de la base par l'exploitant, ou un serveur malveillant, peut présenter un état ancien. La chaîne
(section 7) le fait détecter par tout appareil qui a vu un état plus récent : il **s'arrête** au lieu d'appliquer des
suppressions issues d'un état ancien, et alerte. Le site signale aussi qu'une restauration a eu lieu. Reprendre exige
un choix explicite de l'avocat sur un appareil : republier son état (nouvelle branche de la chaîne, nouveau commit
chaîné sur le dernier jeton qu'il a vérifié) ou accepter l'état du serveur.

## 11. Limites d'usage et vérifications

| Élément | Limite |
|---|---|
| Messages chiffrés par `K_obj` | 1 |
| Messages chiffrés par `K_ent` | une révision d'entrée chacun (nonce aléatoire ; borne pratique très en dessous de 2^32) |
| Rotation d'époque | à chaque révocation, à la demande, et au plus tard tous les 2^30 commits |
| Phrase de récupération | 12 mots, 128 bits d'entropie + 4 bits de somme de contrôle |
| Code d'appairage | 10 caractères (50 bits), usage unique, 10 minutes |
| Taille d'un objet en format `0x01` | celle de `BACKUP-SPEC.md` section 9 |

### 11.1 Vecteurs de test croisés

Indispensables, et à garder **exhaustifs** : tout changement de format ou de champ ajoute ses vecteurs avant le code.

- **Un seul fichier de vecteurs** (`backup-vectors-v1.json` : entrées et sorties attendues en hexadécimal), versionné
  avec le protocole et lu **à l'identique** par la suite de tests du plugin (TypeScript) et par celle de l'API (Java),
  dans l'intégration continue des deux dépôts. Les aléas (sels, nonces, clés éphémères, identifiants) y sont fixés,
  pour que chaque sortie soit reproductible octet à octet.
- **Couverture** : chaque dérivation HKDF (une par étiquette), la phrase de récupération (entropie ↔ 12 mots ↔ index,
  avec les vecteurs officiels de BIP-39, puis dérivation de `RecPriv` ; le rejet d'un candidat, de probabilité 2^-32,
  est vérifié sur la fonction de choix avec des candidats fixés : 0, n, au-delà de n, n − 1 accepté), l'appairage (`K_pair`, `tag`), chaque enveloppe (secours, appareil),
  l'en-tête et le tag du trousseau, un objet, une métadonnée de fichier, une métadonnée supprimée, un
  maillon de chaîne et une chaîne de plusieurs commits, un changement d'époque, chaque encodage à longueurs préfixées,
  un objet brut (codec `0x00`) et un objet compressé (codec `0x01`, flux Brotli fixé).
- **Cas limites** : chaînes vides, chemins non ASCII (accents, écritures non latines), chemin fourni en NFD (le
  vecteur attend sa forme NFC), entiers aux bornes (0, 23, 24, 255, 256, 65 535, 2^32 − 1, 2^32, 2^53 − 1, 2^53 + 1,
  2^63 − 1), dates négatives refusées, tailles nulles, nombre maximal d'entrées dans un commit.
- **Vecteurs négatifs** : encodages non minimaux, clés dans le désordre, longueur indéfinie, flottant à la place d'un
  entier, champ inconnu, champ dupliqué, tag ajouté, octet de version ou de suite inconnu, phrase à la somme de
  contrôle fausse, mot hors de la liste, code d'appairage faux, codec inconnu, flux Brotli qui dépasse `size` ou
  n'y arrive pas, contenu décompressé dont le `contentMac` diffère, AAD modifiée d'un octet, chaîne au jeton précédent faux : chacun doit être **refusé** par les deux
  implémentations.
- **Aller-retour croisé** : en plus du fichier, un test d'intégration fait produire des structures par le plugin et les
  fait vérifier par l'API, et inversement.

Le fichier est produit par un **générateur indépendant** des deux implémentations (`scripts/backup-vectors.mjs` dans
le dépôt du plugin : primitives de `node:crypto`, c'est-à-dire OpenSSL, encodages réécrits) et rangé dans
`test/fixtures/backup-vectors-v1.json` ; le build du plugin vérifie qu'il est à jour (`--check`). Sa copie dans le
dépôt `alex-app.fr` (`backend/src/test/resources/backup-vectors/v1.json`) est comparée à celle du plugin par
l'intégration continue de l'API. Trois implémentations doivent donc s'accorder : le générateur, le plugin (WebCrypto)
et l'API (JCA).

## 12. Réponses aux points de la revue

| Point | Réponse | Section |
|---|---|---|
| Réutilisation des nonces lors de la déduplication | Identifiant d'objet aléatoire et clé propre à chaque objet (`K_obj`, un seul message) ; clé propre à chaque entrée pour les métadonnées ; rechiffrement obligatoire après un `409` | 5.1, 6 |
| Séparation des usages des clés | Hiérarchie formalisée, une étiquette par usage, `vaultId` et époque dans chaque dérivation, encodage canonique à longueurs préfixées | 2, 3 |
| Rejeu de métadonnées et d'états anciens | Champs visibles recopiés dans les métadonnées chiffrées et liés à l'AAD ; journal chaîné par MAC ; révisions et tête mémorisées par chaque appareil | 6, 7 |
| Enveloppes et paramètres non authentifiés | Plus de paramètres de mot de passe (pas de phrase de passe) ; enveloppes ECIES liées au coffre et à l'époque ; trousseau à en-tête authentifié (clé de secours et clés d'appareil) ; appairage authentifié par un code saisi par l'avocat | 4, 8.2 |
| Appareil révoqué gardant la clé | Clés par époque ; MK jamais sur disque ; rotation automatique à la révocation (enveloppes vers des clés publiques) ; rechiffrement progressif | 8 |
| Égalité des contenus révélée par la déduplication | Plus de déduplication côté serveur ; comparaisons sur le poste par `contentMac` chiffré | 9 |
| Compromission du poste et retour en arrière du miroir | MK en mémoire seulement, index local chiffré, chiffrement du disque requis, révocation ; confirmations hors du poste, quarantaine des destructions massives ; chaîne qui fait détecter et refuser un état ancien | 10 |

## 13. Conséquences sur `BACKUP-SPEC.md`

Reportées dans `BACKUP-SPEC.md` (version 2.3) :

- Section 3 remplacée par un renvoi à ce document.
- `objectId` aléatoire (16 octets) ; plus de déduplication serveur ; quota : un contenu en double compte deux fois ;
  comparaison à la connexion (7.3) par `contentMac`.
- Tables : `backup_keyring` (époque, en-tête, tag, `prev`, enveloppe de secours), `backup_pairing` (demandes
  d'appairage),
  `backup_device_key` (clé publique et enveloppe par appareil et par époque), `backup_commit` (n, jeton, corps, 180
  jours) ; `backup_file` garde aussi la métadonnée précédente pendant le délai de grâce.
- API : `files:commit` avec `n` et `token_{n-1}` (`409 HEAD_MOVED`) ; routes du trousseau, des clés d'appareil et de
  l'appairage ;
  remplacement et suppression du miroir confirmés sur le site ; quarantaine des destructions massives.
- Révocation d'un appareil sur le site : déclenche la rotation d'époque.

## 14. Formats précisés par l'implémentation (phase 1)

Points que le texte laissait ouverts, fixés par le code (`src/backup/crypto/`) et par les vecteurs :

- **Clés publiques** P-256 : forme non compressée SEC1 (`0x04 ‖ x ‖ y`, 65 octets), partout (enveloppes, en-tête du
  trousseau, appairage). Secret ECDH : coordonnée x (32 octets).
- **HKDF** : sel de 32 octets nuls, sortie de 32 octets, pour toutes les dérivations (y compris `K_pair` et la clé de
  secours).
- **Clair d'un objet** : octet de codec (`0x00` brut, `0x01` Brotli) puis les données (section 5.3).
- **En-têtes des chiffrés** : tous commencent par `0x01 ‖ 0x01` (version, suite) : objet (`‖ uint64(e) ‖ objectId ‖
  nonce ‖ chiffré`), métadonnée (`‖ nonce ‖ chiffré`), enveloppe ECIES (`‖ eph.pub ‖ nonce ‖ chiffré`), `prev_e`
  (`‖ nonce ‖ chiffré`). Le chiffré AES-GCM est suivi de son tag de 16 octets.
- **Listes dans `enc`** : précédées de leur nombre (`uint64`), puis chaque élément champ par champ (trousseau, corps
  d'un commit) ; doublons refusés.
- **Champ absent dans `enc`** : chaîne d'octets vide (`objectId` d'une entrée supprimée, `token_0`).
- **Table des champs de `meta_plain`** (format 1) : 0 `v` (= 1), 1 `vaultId`, 2 `epoch`, 3 `fileId`, 4 `revision`,
  5 `commit`, 6 `deleted`, 7 `objectId`, 8 `objectEpoch`, 9 `blobSha256`, 10 `path`, 11 `size`, 12 `mtime` (ms depuis
  l'époque Unix, non signé), 13 `contentMac` ; les 14 champs sont toujours présents ; une entrée supprimée a les champs
  7, 8, 9, 11, 12, 13 à `null`, une entrée présente n'en a aucun à `null`.
- **Code d'appairage** : alphabet de Crockford (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`), 10 caractères tirés chacun d'un
  octet aléatoire modulo 32 (uniforme), affiché `XXXXX-XXXXX` ; saisie : majuscules, espaces et tirets ignorés, `O` lu
  `0`, `I` et `L` lus `1` ; `K_pair` est dérivée de la forme canonique (10 caractères ASCII, sans tiret).
- **Phrase de récupération** : la liste française officielle est en NFD dans le dépôt de BIP-39 (empreinte du fichier
  vérifiée par les tests) ; le plugin l'affiche en NFC. Saisie : mots séparés par des espaces, virgules, points-virgules
  ou retours à la ligne ; chaque mot reconnu par ses quatre premières lettres sans accents, la suite devant correspondre
  si elle est saisie.
- **Clé de secours dans WebCrypto** : la clé publique de `d` est calculée par le plugin (multiplication du point de
  base, vérifiée contre OpenSSL par les vecteurs), puis la paire est importée en JWK (`d`, `x`, `y`), non exportable.

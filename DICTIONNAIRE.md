# Dictionnaire des propriétés (frontmatter)

Référence des clés YAML attendues par type de note. Version exécutable : `src/schema.ts` (à garder
alignée). `AGENTS.md` du coffre reste la règle. Une clé n'entre dans le schéma qu'une fois validée dans `AGENTS.md`
(plus de propriétés « proposées » : retirées le 2026-12-07).

**Origine** — `H` saisie humaine · `P` calculée/écrite par le plugin (ne pas modifier) · `I` posée à l'import (Outlook ou REDACTES).
**Formats** — dates `AAAA-MM-JJ` · liens entre guillemets `"[[Note]]"` · listes YAML.
Clé de jointure : toujours une propriété stable (`numero_dossier`), jamais un chemin de fichier.

## Modèle

```
dossier (affaire)  1 ── 0..n  procédure   une procédure = une saisine = un n° RG, une juridiction
dossier            1 ── 0..n  pièce       un sous-dossier par pièce (note `piece` + PDF, image, OCR…), SANS numéro
dossier            1 ── 0..n  acte        UN DOSSIER par acte : `Actes/<acte>/` = _Acte.md (propriétés + contenu) + Bordereau des pièces.md + Correspondances.md + fichier propre (PDF…)
acte               0..1 ── 1  procédure   liaison FACULTATIVE : propriété `procedure` de _Acte.md (vide = acte hors procédure)
acte               1 ── 0..n  pièce       BORDEREAU : note `Bordereau des pièces.md` du dossier d'acte = liste `pieces` (ordonnée) + tableau numéroté « ## Pièces », posé par « Communiquer des pièces… » (créé vide)
pièce              0..n ── 0..n acte/procédure   liens CALCULÉS `actes` / `procedures` (une pièce sert plusieurs actes)
correspondance     0..1 ── 1  acte/dossier/procédure   liens facultatifs `acte`, `dossier`, `procedure` (au plus un chacun)
```

```
10 Dossiers/2026-014 Dupont c. Dupont/
  _Dossier.md                          affaire : client, parties, matière, statut (pas de RG ni de juridiction)
  Agenda/  Correspondance/  Notes/  Facturation/
  Actes/                               actes du dossier : UN DOSSIER par acte ; procédure facultative (propriété `procedure` de _Acte.md)
    2026-03-12 Conclusions n°1 (nous)/
      _Acte.md                         note `acte` : propriétés (sans `pieces`) + contenu (sans titre), lien vers le fichier propre
      Bordereau des pièces.md          note `bordereau` : `pieces` + tableau « ## Pièces » (créé vide, rempli par « Communiquer des pièces… »)
      Correspondances.md                note libre : base des correspondances pointant vers _Acte.md
      2026-03-12 Conclusions n°1 (nous).pdf  fichier propre (même nom que le dossier ; pas une pièce, non numéroté)
  Pièces/
    2018-01-25 Livret de famille/       <date du document> <Description>[ (adverse)]
      _Piece.md                         note `piece`
      2018-01-25 Livret de famille.pdf  un ou plusieurs fichiers (PDF, images, tableurs, autres)
      scan.ocr.json …                   conversions déposées par d'autres plugins
  Procédures/
    2026-02-20 Divorce - JAF Lyon/     <date de saisine> <Nature> - <Juridiction>
      _Procédure.md                    RG, juridiction, rôle du client… ; « ## Actes » et « ## Pièces » = vues liées
```

Un acte est un dossier `Actes/<acte>/` (_Acte.md + Bordereau des pièces.md + Correspondances.md + fichier propre).

**Pièces et bordereaux**
- Une pièce appartient au **dossier** (pas à une procédure) et **n'a pas de numéro**. Elle peut servir **plusieurs actes et procédures** (liens calculés `actes` / `procedures`).
- Un **bordereau** est construit pour un acte : c'est la note **`Bordereau des pièces.md`** du dossier d'acte, créée **vide** automatiquement à la création de l'acte. Elle porte la propriété `pieces` (liens vers les notes de pièce, dans l'ordre) + le tableau « ## Pièces » `N° | Pièce | Description` **qui fait foi**. « Communiquer des pièces … » (clic droit sur l'acte, son dossier ou son fichier, ou Ctrl+P) écrit la liste `pieces` + le tableau dans cette note.
- Dans une procédure (ou, pour les actes hors procédure, dans le dossier), une pièce garde son numéro d'un bordereau à l'autre ; une nouvelle pièce prend le suivant. Un numéro communiqué est définitif.
- Pièce adverse : sous-dossier « … (adverse) » ; son numéro est celui du bordereau adverse, repris dans le bordereau de l'acte adverse.
- Le fichier propre d'un acte (PDF des conclusions, jugement…) est rangé dans le **dossier d'acte `Actes/<acte>/`** (même nom que le dossier). Ce n'est **pas une pièce** : il n'est pas numéroté au bordereau (le bordereau ne liste que les pièces de `Pièces/`).
- Chemins : `…/Actes/<acte>/_Acte.md` ; sous Windows, rester sous 260 caractères (noms courts).

## Communes à toutes les notes

| Clé | Format | Orig. | Rôle |
|---|---|---|---|
| `type` | `dossier` `procedure` `acte` `bordereau` `piece` `personne` `juridiction` `echeance` `audience` `correspondance` `note` `facturation` `documentation` `action` `delai` `matiere` `type_acte` | H | Discriminant lu par les `.base` et le plugin. Obligatoire, et cohérent avec l'emplacement (`Agenda/` → `echeance`/`audience`, `Actes/<acte>/_Acte.md` → `acte`, `Actes/<acte>/Bordereau des pièces.md` → `bordereau`, `Actes/<acte>/Correspondances.md` → libre, `Pièces/<pièce>/_Piece.md` → `piece`, `Correspondance/` → `correspondance`, `Notes/` → `note`, `Facturation/` → `facturation`, `40 Personnes/` → `personne`, `50 Juridictions/` → `juridiction`, `60 Documentation/Actions/` → `action`, `60 Documentation/Délais/` → `delai`, `60 Documentation/Matières/` → `matiere`, `60 Documentation/Actes/` → `type_acte`) : un type absent ou inconnu fait sortir la note de l'agenda et des tableaux de bord. |
| `dossier` | `"[[AAAA-NNN Intitulé/_Dossier\|AAAA-NNN]]"` | H | Rattachement à l'affaire (vide = cabinet). |
| `procedure` | `"[[AAAA-NNN Intitulé/Procédures/<proc>/_Procédure\|<Nature - Juridiction>]]"` | H | Rattachement à une procédure : audiences (obligatoire), actes, échéances et correspondance (facultatif : si elles relèvent de la procédure). |
| `tags` | liste | H | Classement libre, voir « Tags » en fin de fichier. |

## `dossier` — `_Dossier.md` (l'affaire)

| Clé | Format | Orig. | Statut | Rôle / source REDACTES |
|---|---|---|---|---|
| `numero_dossier` | `AAAA-NNN` | H | actuel | Identifiant ; = préfixe du dossier. ← `NUMDOS` (`20170371` → `2017-371`) |
| `client` | lien | H | actuel | Client principal. ← `DOSPART` rôle 1 |
| `partie_adverse` | lien ou texte | H | actuel | Adversaire principal. ← rôle 2 |
| `avocat_adverse` | lien | H | actuel | Avocat adverse habituel ; une procédure peut en avoir un autre. ← `P2CLEUNIK2` / `AVOPERS` |
| `matiere` | **code d'une note du catalogue des matières** (`60 Documentation/Matières`) | H | actuel | Une valeur hors catalogue est signalée (le bandeau propose les codes). Choix : bouton (liste) de la ligne dans le panneau Propriétés, commande « Dossier : choisir la matière… », liste de « Nouveau dossier ». ← `TYPAFF` |
| `statut` | `ouvert` `en attente` `sursis` `clos` | H | actuel | ← `CLOTURE` |
| `ouverture` | date | H | actuel | ← `DTCREE` |
| `prochaine_audience` | date | P | actuel | Audience « à venir » la plus proche, à partir d'aujourd'hui (`Agenda/`). |
| `prochaine_echeance` | date | P | actuel | Échéance « à faire » la plus proche, à partir d'aujourd'hui (les retards n'y figurent plus). |
| `echeance_en_retard` | date | P | actuel | Échéance « à faire » dépassée la plus ancienne. Les trois sont vidées si le dossier n'a pas d'agenda actif. |
| ~~`juridiction`~~, ~~`numero_rg`~~ | | | **retiré** | Portés par chaque procédure (← `ROLE` va dans `procedure.numero_rg`). |
| `intitule` | texte (`"Dupont c. Dupont"`, `"Said - Nationalite"`) | H | actuel | Intitulé de l'affaire = nom du dossier sans le numéro (écrit par « Nouveau dossier »). Le nom du dossier fait foi pour les liens : en cas de renommage, mettre les deux à jour. Reprise : nom du dossier, à défaut `Client c. Adversaire` ou `Client - Matière`. |
| ~~`numdos_legacy`~~ | texte (`"20170371"`) | I | **retiré du schéma** | Ancien numéro REDACTES : la valeur reste dans les notes importées mais n'est plus écrite, contrôlée ni lue (toujours égale à `numero_dossier`). |
| `clients_associes`, `autres_adverses`, `tiers` | listes de liens | H | actuel | Parties multiples (140 dossiers multi-clients). Vides : `[]`. Choisis dans l'annuaire (bouton de la ligne dans le panneau Propriétés, ou commande « Dossier : choisir … ») : Clients, Parties adverses, Experts et intervenants. |
| `avocat_charge` | lien (`"[[Me Martin]]"`) | H | actuel | Avocat du cabinet en charge : fiche de `40 Personnes/Avocats`, choisie comme ci-dessus ; « Nouveau dossier » y met l'avocat du réglage « Avocat par défaut ». ← `INICOL` (initiales, à faire correspondre à une fiche) |
| `mode_honoraires` | valeur de la liste du réglage « Modes d'honoraires » (par défaut `Horaire`, `Forfait`, `Aide Juridictionnelle`) | H | actuel | Mode d'honoraires (anciennement `honoraires`) ; une valeur hors de la liste est signalée. Choix : bouton de la ligne dans le panneau Propriétés ou commande « Dossier : choisir le mode d'honoraires… ». ← `AJUR` (texte libre dans REDACTES) |
| `taux_horaire` / `montant_forfait` | nombre (€ HT ; type « nombre » dans Obsidian) | H | actuel | Taux horaire (honoraires au temps passé), **obligatoire si `mode_honoraires` = Horaire** / montant du forfait, **obligatoire si `mode_honoraires` = Forfait** (casse ignorée). ← `AJUR` (« 200 ht », « FO 2000 HT ») |
| `aj_numero` | texte | H | actuel | N° de décision d'aide juridictionnelle, **obligatoire si `mode_honoraires` = Aide Juridictionnelle** (casse ignorée). ← `BUFDOS` |
| `cote_archive` | texte | H | actuel | Cote d'archive (dossiers clos repris). ← `COTARCH` |

**Matières de départ** (`MATIERES` de `schema.ts` : amorce du catalogue des matières dans un coffre neuf ; ensuite, c'est le catalogue qui fait foi) :

| Domaine | Valeurs |
|---|---|
| Famille et personnes | `divorce` `séparation de corps` `après divorce` `garde` `pension alimentaire` `autorité parentale` `filiation` `adoption` `violences conjugales` `régimes matrimoniaux` `pacs et concubinage` `succession` `libéralités` `partage` `protection des majeurs` `état civil` `nationalité` `droit des étrangers` |
| Obligations et responsabilité | `contrat` `responsabilité civile` `dommage corporel` `responsabilité médicale` `accident de la circulation` `assurances` `crédit` `consommation` `surendettement` `recouvrement` `voies d'exécution` |
| Immobilier | `vente immobilière` `bail` (habitation) `bail commercial` `bail rural` `copropriété` `construction` `troubles du voisinage` `saisie immobilière` `urbanisme` `expropriation` |
| Travail et protection sociale | `prud'hommes` `sécurité sociale` `accident du travail` `fonction publique` |
| Affaires | `droit des sociétés` `procédures collectives` `commercial` `concurrence` `propriété intellectuelle` `données personnelles` `fiscal` |
| Public, pénal, divers | `administratif` `environnement` `pénal` `pénal des affaires` `pénal routier` `mineurs` `victimes` `conseil` `divers` |

Reprise REDACTES : JAF → `divorce` / `garde`…, CPH → `prud'hommes`, VENTES → `vente immobilière`, ADJUDICATION → `saisie immobilière`, ENVOI EN POSSESSION → `succession`.

Corps : synthèse, `## Procédures` (vue des procédures), `## Intervenants` (← `REFDOS`, `CONTACT`). Une affaire peut n'avoir **aucune procédure** (conseil, amiable).

## `procedure` — `Procédures/<proc>/_Procédure.md`

| Clé | Format | Orig. | Rôle |
|---|---|---|---|
| `dossier` | lien | H | Obligatoire. |
| `nature` | voir liste ci-dessous (ouverte) | H | Obligatoire. |
| `juridiction` | lien vers `50 Juridictions/` | H | Juridiction saisie. |
| `chambre` | texte | H | Formation, cabinet du JAF, chambre de la cour (`Cabinet 3`, `2e ch. B`). |
| `numero_rg` | texte | H | **Un RG par procédure** : `AA/NNNNN` ; pourvoi `AA-NN.NNN` ; n° de parquet en pénal. Vide tant que non attribué. |
| `numero_portalis` | texte | H | Cour d'appel ; écrit seulement s'il est renseigné. |
| `role_client` | liste `ROLES_CLIENT`, simple, sans distinguer la juridiction (ci-dessous), **ouverte** : « Autre… » pour une saisie libre | H | |
| `avocat_adverse` | lien | H | Peut différer d'une procédure à l'autre (postulant en appel, nouveau conseil). |
| `date_saisine` | date | H | Date de l'acte introductif ; préfixe du nom de dossier. Obligatoire. |
| `acte_introductif` | lien vers un acte | H | Assignation, requête, déclaration d'appel… |
| `procedure_parente` | lien vers une procédure | H | Appel → fond, pourvoi → appel, exécution → jugement, fond → référé expertise. |
| `statut` | `en cours` `sursis` `radiée` `jugée` `désistement` `caduque` `close` | H | |
| `date_decision` / `decision` | date / lien vers l'acte | H | Décision qui met fin à l'instance. |

Corps : objet, calendrier, `## Actes` (**vue liée** : les actes du dossier dont `procedure` pointe vers cette procédure, où qu'ils soient rangés), `## Pièces` (**vue liée** : les pièces de ces actes, propriété calculée `procedures` ; un registre manuel `N° | Description | …` de l'import REDACTES est conservé sous la base).

**Rôles du client** (`role_client`, liste ouverte : valeurs proposées + « Autre… » ; un même rôle sert en plusieurs matières) :

| Contexte | Valeurs |
|---|---|
| Civil, commercial, prud'homal | `demandeur` `défendeur` `intervenant volontaire` `intervenant forcé` `appelé en garantie` `requérant` `tiers opposant` |
| Pénal | `victime` `partie civile` `plaignant` `mis en cause` `gardé à vue` `suspect libre` `témoin assisté` `mis en examen` `prévenu` `accusé` `civilement responsable` `condamné` `détenu` |
| Administratif | `requérant` `défendeur` `intervenant` |
| Stade du recours | `appelant` `intimé` `demandeur au pourvoi` `défendeur au pourvoi` |
| Exécution (JEX) | `créancier poursuivant` `débiteur saisi` |

**Natures de procédure** (chacune reçoit son propre numéro quand une juridiction est saisie) :

| Nature | Juridiction / numéro | Remarque |
|---|---|---|
| `référé` | TJ (président), RG propre | Distinct du fond, même entre les mêmes parties. |
| `référé expertise` | TJ, RG propre | Mesure d'instruction avant procès ; souvent parente d'un futur fond. |
| `requête` | ordonnance sur requête | Non contradictoire ; rétractation possible dans la même procédure. |
| `fond` | TJ, tribunal de commerce, RG propre | Assignation ou requête au fond ; incidents devant le JME = même RG. |
| `divorce` | JAF, RG propre | AOMP, mesures provisoires et mise en état restent dans le même RG. |
| `après divorce` | JAF, nouveau RG | Modification de résidence, pension, droit de visite. |
| `appel` | cour d'appel, RG de la cour + n° Portalis | Procédure parente = la décision attaquée. |
| `appel à bref délai` | cour d'appel, RG propre | Appel d'ordonnance de référé, de mesures provisoires… |
| `pourvoi` | Cour de cassation, n° de pourvoi | |
| `opposition` | même juridiction, nouveau RG | Contre un jugement par défaut, une injonction de payer. |
| `injonction de payer` | requête puis ordonnance, RG propre | |
| `exécution` | JEX, RG propre | Contestation de saisie, délais de grâce. |
| `saisie immobilière` | JEX, RG propre | Orientation, adjudication. |
| `expertise` | contrôle des expertises | Parfois un RG distinct ; sinon, suivre dans la procédure qui l'a ordonnée. |
| `prud'hommes` | CPH, RG propre | Conciliation/orientation puis jugement dans le même RG. |
| `surendettement` | commission (n° BdF), puis juge | Le recours devant le juge prend un RG. |
| `partage judiciaire` | TJ, RG propre | |
| `pénal` | n° de parquet / d'instruction | Plainte, constitution de partie civile, audience correctionnelle. |
| `procédure participative`, `médiation` | aucune juridiction | Pas de RG avant une éventuelle homologation. |

## `acte` — `Actes/<acte>/_Acte.md` (un dossier par acte)

Un **dossier** par acte, nommé `AAAA-MM-JJ <Nature> n°<N> (<partie>)`, contenant **`_Acte.md`** (la note d'acte),
**`Bordereau des pièces.md`** (le bordereau, voir ci-dessous), **`Correspondances.md`** (la base des correspondances)
et le **fichier propre** (PDF des conclusions, jugement…, même nom que le dossier ; pas une pièce, non numéroté).
L'acte appartient au **dossier** ; sa liaison à une procédure est **facultative** (propriété `procedure` de `_Acte.md`).
`_Acte.md` porte les propriétés de l'acte (**sans `pieces`**, qui est sur le bordereau) et le contenu ; un lien
« Fichier de l'acte » pointe vers le fichier propre. Pas de section « ## Pièces » ni « ## Correspondance » dans `_Acte.md`
(elles sont des notes séparées du dossier).

| Clé | Format | Orig. | Rôle |
|---|---|---|---|
| `dossier` | lien | H | Obligatoire. |
| `procedure` | lien | H | **Facultative** : la procédure à laquelle l'acte est rattaché ; vide = acte hors procédure (mise en demeure, convention, amiable…). La procédure affichée (`_Procédure.md`) liste les actes qui la citent. |
| `nature` | voir liste ci-dessous (ouverte) | H | Obligatoire. |
| `partie` | `nous` `adverse` `juridiction` `tiers` | H | `tiers` = expert, commissaire de justice… |
| `numero` | entier | H | Conclusions n°… |
| `date` | date | H | Date de l'acte. Obligatoire. |
| `date_communication` | date | H | Notification RPVA, signification, dépôt. |
| `mode_communication` | `RPVA` `signification` `LRAR` `remise au greffe` `courriel` `audience` (ouverte) | H | |

Corps : pas de titre (le nom du dossier suffit) ; un emplacement « ajouter le contenu de l'acte ici », puis le lien « Fichier de l'acte ».

## `bordereau` — `Actes/<acte>/Bordereau des pièces.md`

Note du dossier d'acte, **créée vide automatiquement** à la création de l'acte. C'est le **bordereau** : la liste
`pieces` (liens vers les notes de pièce, dans l'ordre des numéros) + le tableau « ## Pièces » `N° | Pièce | Description`
**qui fait foi**, posés par « Communiquer des pièces … ». Le lien `acte` pointe vers `_Acte.md` du même dossier.

| Clé | Format | Orig. | Rôle |
|---|---|---|---|
| `dossier` | lien | H | Obligatoire. |
| `procedure` | lien | H | Celle de l'acte (vide si l'acte est hors procédure : la numérotation continue alors dans le dossier). |
| `acte` | lien | H | `_Acte.md` du même dossier d'acte (corrigé automatiquement sinon). |
| `date_communication` | date | H | Notification RPVA, signification, dépôt. |
| `pieces` | liste de liens vers des notes de pièce **du dossier** | H | Dans l'ordre des numéros ; le tableau `N° \| Pièce \| Description` du corps fait foi. Posée par « Communiquer des pièces … ». |

Corps : « ## Pièces » + tableau `| N° | Pièce | Description |` — **les numéros sont ici et seulement ici**. Dans un tableau, échappe la barre du lien : `[[…/_Piece\|2018-01-25 Livret de famille]]`.

## `piece` — `Pièces/<pièce>/_Piece.md`

Le dossier d'une pièce contient la note **`_Piece.md`** et **un ou plusieurs fichiers** : PDF, images, tableurs, autres.
D'autres plugins y déposent des conversions (images → PDF → `*.ocr.json`) ; le plugin les détecte (événement de création) et met
à jour les propriétés calculées. Lien vers une pièce : `[[<dossier>/Pièces/<pièce>/_Piece|<pièce>]]` (`pieceLink`).

| Clé | Format | Orig. | Rôle |
|---|---|---|---|
| `dossier` | lien | H | Obligatoire. |
| `partie` | `nous` `adverse` | H | Qui produit la pièce. Obligatoire. |
| `description` | texte | H | Obligatoire. |
| `date_document` | date | H | Préfixe du nom du sous-dossier (absent si inconnue). |
| `fichier_principal` | lien vers un fichier du dossier | H | Le fichier communiqué ; « Choisir le fichier principal… » (clic droit sur la pièce) ouvre un menu déroulant de tous les fichiers de la pièce (hors `_Piece.md`). La propriété elle-même propose aussi ces fichiers à la saisie (autocomplétion). Le contrôle propose le premier PDF. |
| `echeance` | lien **facultatif** vers une note `echeance` (au plus une) | H | La note d'échéance affiche ses pièces (« ## Pièces »). Posé par « Ajouter une pièce… » (clic droit sur l'échéance). |
| `fichiers` | liste de liens | P | Tous les fichiers du dossier (hors notes). |
| `actes` | liste de liens | P | CALCULÉ : les actes dont le bordereau (`pieces`) référence cette pièce — une pièce peut servir plusieurs actes. |
| `procedures` | liste de liens | P | CALCULÉ : les procédures de ces actes (dédoublonnées). |

Pas de numéro (il est dans le bordereau de chaque acte). Une pièce peut être liée à **plusieurs actes et procédures**
(`actes` / `procedures`, calculés). Corps : observations. Toute autre note du dossier (ex. OCR en markdown) est libre.

**Natures d'acte** : `assignation` · `requête` · `déclaration d'appel` · `constitution` · `conclusions` · `conclusions récapitulatives` ·
`conclusions d'incident` · `communication de pièces` (l'acte se réduit à son bordereau) · `sommation de communiquer` · `demande de renvoi` ·
`message RPVA` (échange avec le greffe ou le confrère) · `avis du greffe` (convocation, avis de fixation) · `calendrier de procédure` ·
`ordonnance de mise en état` · `ordonnance de clôture` · `ordonnance sur mesures provisoires` · `ordonnance de référé` · `jugement` · `arrêt` ·
`signification` · `dires à expert` · `rapport d'expertise` · `note en délibéré` · `dossier de plaidoirie` · `désistement` · `mémoire` (cassation).

Les échanges par courriel ou courrier restent des notes `correspondance` (envoi Outlook) ; leur propriété `procedure` les rattache à la procédure.

## `personne` — `40 Personnes/…`

| Clé | Format | Orig. | Statut | Rôle |
|---|---|---|---|---|
| `role` | `client` `adverse` `avocat` `expert` `notaire` `commissaire de justice` `médiateur` `assureur` `organisme` | H | actuel | Catégorie habituelle (le rôle **dans une procédure** se lit dans `_Procédure.md` / `_Dossier.md`). |
| `civilite` | `Monsieur` `Madame` (liste fermée) | H | actuel | **Obligatoire pour `client`/`adverse`/`partie adverse`.** Civilité de la personne ; variable `{{civilite}}` des modèles d'actes. |
| `prenom`, `nom` | texte | H | actuel | **Obligatoires pour `client`/`adverse`/`partie adverse`.** Identité de la personne. |
| `nom_naissance` | texte | H | actuel | Nom de naissance (si différent du nom d'usage). |
| `domicile_adresse_ligne1`, `domicile_code_postal`, `domicile_ville` | texte | H | actuel | **Obligatoires pour `client`/`adverse`/`partie adverse`.** Adresse du domicile (ligne 1, code postal, ville). |
| `domicile_pays` | texte | H | actuel | Pays du domicile. |
| `nationalite` | texte | H | actuel | **Obligatoire pour `client`/`adverse`/`partie adverse`.** |
| `date_naissance` | date | H | actuel | **Obligatoire pour `client`/`adverse`/`partie adverse`.** Format AAAA-MM-JJ. |
| `naissance_ville` | texte | H | actuel | **Obligatoire pour `client`/`adverse`/`partie adverse`.** Ville de naissance. |
| `naissance_departement`, `naissance_pays` | texte | H | actuel | Département / pays de naissance. |
| `profession` | texte | H | actuel | Profession. |
| `email` | adresse | H | actuel | Lue par « Nouveau courriel » et l'import Outlook. ← `MAILCTCT` pour les clients |
| `telephone`, `adresse` | texte | H | actuel | |
| `cabinet` | texte ou lien | H | actuel | Avocats et intervenants. |
| ~~`id_redactes`~~ | texte (`"FRADIN OLIVIER"`) | I | **retiré du schéma** | Ancienne clé REDACTES (`NOMCOURTPE`) : la valeur reste dans les fiches importées mais n'est plus écrite ni contrôlée. |
| `nature` | `physique` `morale` | H | actuel | Personne physique ou morale. |
| `barreau`, `formule_politesse` | texte | H | actuel | Avocats. ← `BAROAVOPE`, `AVOPERS` |

## `juridiction` — `50 Juridictions/`

| Clé | Format | Orig. | Statut |
|---|---|---|---|
| `ville`, `adresse`, `greffe`, `telephone`, `email` | texte | H | actuel |
| `alias` | liste (`TGI LYON JAF`, `JAF`) | H | actuel — autres libellés de la juridiction (dont ceux de REDACTES) ; vide : `[]` |

## `echeance` — `Agenda/` ou `30 Agenda Cabinet/`

| Clé | Format | Orig. |
|---|---|---|
| `procedure` | lien (vide si hors procédure : relance, prescription avant action) | H |
| `action` | **lien** vers une note du catalogue `60 Documentation/Actions/` (ex. `"[[60 Documentation/Actions/CCLS\|CCLS]]"`) ; suggéré par « Nouvelle échéance » et « Choisir l'action… ». Un code libre (hors catalogue, anciennes échéances, import REDACTES) est accepté tel quel. Facultative. Remplace l'ancienne propriété `nature` (doublon). | H (I à la reprise) |
| `date` / `point_de_depart` | date | H |
| `criticite` | `fatale` `importante` `interne` | H |
| `rappels` | liste de jours `[1, 0]` (0 = le jour même) | H |
| `statut` | `à faire` `fait` `caduc` | H (accord requis) |
| `fait_le` | date | H |
| `date_a_verifier` | `true` | P pose / H retire |
| `debut_alerte`, `prochain_rappel` | date | P |

Corps : « ## Notes », puis « ## Correspondance » et « ## Pièces » (bases des éléments liés, recalculées en direct).
Clic droit sur l'échéance → « Ajouter une correspondance… » / « Ajouter une pièce… » : choisit un élément existant du
dossier, pose le lien retour `echeance` sur sa note et garantit la section dans la note d'échéance.

## `action` — `60 Documentation/Actions/`

Catalogue des actions : une note par action (nom de fichier = code, sans les caractères interdits : `CCLS S/INJ` → `CCLS S-INJ.md`), reprise de REDACTES (table ACTION) par l'import. Vue et saisie : `60 Documentation/Actions.base` (Toutes les actions, Actions d'agenda, Hors agenda ; le code est un lien vers la note, pour la modifier), ouverte par un clic sur le dossier `Actions` de l'explorateur (son contenu y est masqué). Création : bouton « Nouvelle action » de la vue, commande ou clic droit sur le dossier. Suppression : bouton « Supprimer l'action » de la barre en haut de la note (aussi commande et menu ⋮ de la note), avec la liste des échéances qui l'utilisent ; elles gardent le code. Dossier : `60 Documentation/Actions` (`actionsFolder`, emplacement fixe, src/arborescence.ts).

| Clé | Format | Orig. |
|---|---|---|
| `code` | texte, unique (`CCLS`, `AUDIENCE JAF`) : identifiant de l'action ; les échéances la référencent par un **lien** vers cette note (propriété `action`) ; ne pas le changer si elle est déjà utilisée | I / H |
| `libelle` | texte affiché par le sélecteur | I / H |
| `agenda` | case à cocher : action d'agenda (PLANNING de REDACTES) | I / H |

## `delai` — `60 Documentation/Délais/`

Catalogue des délais de procédure : une note par délai (nom de fichier = code), utilisé par « Nouvelle échéance » → « Calculer à partir d'un délai ». Mêmes vue et outils que le catalogue des actions (`src/catalogues.ts`) : `60 Documentation/Délais.base` (Tous les délais, Délais fatals, Fondement à vérifier), ouverte par un clic sur le dossier `Délais` ; « Nouveau délai » ; barre en haut de la note (retour à la liste, « Supprimer le délai »). Dossier : `60 Documentation/Délais` (`delaisFolder`, emplacement fixe, src/arborescence.ts). Catalogue indicatif : vérifier chaque délai ; un fondement « À VÉRIFIER » n'a pas été contrôlé. Règles de calcul appliquées : art. 641 et 642 CPC, jours fériés français (option Alsace-Moselle), délais de distance (art. 643 et 644 CPC) non ajoutés ; toute date calculée porte `date_a_verifier: true`.

| Clé | Format | Orig. |
|---|---|---|
| `code` | texte, unique (`appel`, `appel-refere`) : identifiant du délai (sert au calcul ; n'est plus recopié dans une propriété `nature`, supprimée) | H |
| `libelle` | texte (`Appel d'une ordonnance de référé`) | H |
| `duree` | nombre > 0 | H |
| `unite` | `jours` `semaines` `mois` `ans` | H |
| `depart` | texte : événement qui fait courir le délai (≠ `point_de_depart`, date de l'échéance) | H |
| `criticite` | `fatale` `importante` `interne` (reprise par l'échéance) | H |
| `fondement` | texte (`Art. 538 CPC`, `À VÉRIFIER`) | H |

## `matiere` — `60 Documentation/Matières/`

Catalogue des matières : une note par matière (nom de fichier = code), amorcé avec la liste `MATIERES` de `schema.ts` (59 valeurs). Même vue et mêmes outils que les autres catalogues (`src/catalogues.ts`) : `60 Documentation/Matières.base` (code, libellé, famille, nombre d'actes liés), ouverte par un clic sur le dossier ; « Nouvelle matière » ; barre en haut de la note (retour à la liste, « Supprimer la matière »). Chaque note affiche en direct, dans sa section « Actes », les actes types qui la citent (vue liée `ACTES_LIES`). Dossier : `60 Documentation/Matières` (`matieresFolder`, emplacement fixe, src/arborescence.ts). La valeur `matiere` d'un dossier est contrôlée par ce catalogue : une matière ajoutée au catalogue est aussitôt proposée et acceptée.

| Clé | Format | Orig. |
|---|---|---|
| `code` | texte, unique (`divorce`, `saisie immobilière`) : la valeur de `matiere` d'un dossier | H |
| `libelle` | texte (`Saisie immobilière`) | H |
| `famille` | texte (`Famille et personnes`, `Immobilier`, `Affaires`…) | H |

## `type_acte` — `60 Documentation/Actes/`

Catalogue des actes types (à ne pas confondre avec la note `acte`, acte déposé dans une procédure) : une note par acte (nom de fichier = nom de l'acte), liée à ses matières. Vue `60 Documentation/Actes.base` (acte, matières, description) ; « Nouvel acte » (les matières se saisissent par leurs codes, séparés par des virgules) ; barre en haut de la note. Dossier : `60 Documentation/Actes` (`actesFolder`, emplacement fixe, src/arborescence.ts).

| Clé | Format | Orig. |
|---|---|---|
| `code` | texte, unique : nom de l'acte (`Assignation en divorce`) | H |
| `description` | texte | H |
| `matieres` | liste de liens vers les notes de matière (`"[[60 Documentation/Matières/divorce\|divorce]]"`) | H |

## `audience` — `Agenda/`

| Clé | Format | Orig. |
|---|---|---|
| `procedure` | lien — **obligatoire** : une audience relève toujours d'une procédure (pas d'audience dans un dossier sans procédure, ni au cabinet) ; la juridiction est reprise de la procédure | H |
| `date`, `heure` (`"09:30"`), `juridiction` (lien), `salle` | | H |
| `objet` | `plaidoirie` `AOMP` `mise en état` `délibéré` `médiation` … | H |
| `rappels` | liste `[1]` | H |
| `statut` | `à venir` `tenue` `renvoyée` `radiée` | H |
| `renvoi_au` / `renvoi_de` | date / lien | H ou P (commande « Renvoyer ») |
| `debut_alerte`, `prochain_rappel` | date | P |

## `correspondance` — `Correspondance/`

| Clé | Format | Orig. |
|---|---|---|
| `procedure` | lien si l'échange relève d'une procédure (greffe, confrère) ; posé par l'assistant de classement | H |
| `acte` | lien **facultatif** vers une note `acte` du même dossier (au plus un) ; la note d'acte affiche ses correspondances (« ## Correspondance »). Proposé à la création d'un courriel sortant. | H |
| `echeance` | lien **facultatif** vers une note `echeance` (au plus une) ; la note d'échéance affiche ses correspondances (« ## Correspondance »). Posé par « Ajouter une correspondance… » (clic droit sur l'échéance). | H |
| `support` | `email` `courrier postal` | H |
| `sens` | `entrant` `sortant` | H |
| `date_reception` / `date_envoi` | date (une seule, selon `sens`) | H |
| `de`, `a`, `cc` | lien, `nous`, adresse ; `a`/`cc` en liste pour un sortant | H |
| `objet` | texte | H |
| `pieces_jointes` | liste de liens complets | H |
| `envoye` | booléen — jamais à la main | P |
| `outlook_id`, `outlook_prepare_le`, `envoye_le`, `copie_msg` | | P |
| `outlook_message_id`, `importe_le` | | I — anti-doublon import |
| `dossier_suggere`, `raison_suggestion` | | I — supprimées au classement |

## `note` — `Notes/`

| Clé | Format | Orig. |
|---|---|---|
| `date` | date | H |
| `participants` | liste de liens | H |


## `facturation` — `Facturation/`

Notes de facturation : factures créées par « Nouvelle facture … » (clic droit sur `Facturation/`, nom `AAAA-MM-JJ Facture [n°] - Objet.md`) et récapitulatifs repris de REDACTES. Clés facultatives (les notes REDACTES n'ont que `dossier`).

| Clé | Format | Orig. |
|---|---|---|
| `date` | date de la facture | H |
| `numero` | texte | H |
| `objet` | texte | H |
| `montant_ht` | nombre (euros) | H |

## Tags

- `type`, `statut`, `matiere`, `nature`, `role`… **ne sont jamais recopiés en tags** : les tableaux de bord filtrent sur les propriétés.
- `tags` sert au classement transversal que les propriétés ne couvrent pas. Familles admises :
  - `suivi/urgent`, `suivi/attente-client`, `suivi/attente-adverse`, `suivi/a-relire`
  - `theme/<sujet>` (ex. `theme/prestation-compensatoire`, surtout pour `60 Documentation/`)
  - `source/redactes` — posé par l'import REDACTES (seul tag écrit automatiquement)
  - `exemple` — notes de démonstration
- Minuscules, sans accent, tirets ; pas de nom de personne, de numéro de dossier ni de date dans un tag.

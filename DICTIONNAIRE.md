# Dictionnaire des propriétés (frontmatter)

Référence des clés YAML attendues par type de note. Version exécutable : `src/schema.ts` (à garder
alignée). `AGENTS.md` du coffre reste la règle ; les lignes **proposé** ne s'appliquent qu'après validation
et mise à jour de `AGENTS.md`.

**Origine** — `H` saisie humaine · `P` calculée/écrite par le plugin (ne pas modifier) · `I` posée à l'import (Outlook ou REDACTES).
**Formats** — dates `AAAA-MM-JJ` · liens entre guillemets `"[[Note]]"` · listes YAML.
Clé de jointure : toujours une propriété stable (`numero_dossier`, `id_redactes`), jamais un chemin de fichier.

## Modèle

```
dossier (affaire)  1 ── 0..n  procédure   une procédure = une saisine = un n° RG, une juridiction
dossier            1 ── 0..n  pièce       un sous-dossier par pièce (note `piece` + PDF, image, OCR…), SANS numéro
procédure          1 ── 0..n  acte        un sous-dossier par acte (note `acte` + PDF)
acte               1 ── 0..1  bordereau   note `bordereau` dans le dossier de l'acte : liste ET numérote des pièces du dossier
```

```
10 Dossiers/2026-014 Dupont c. Dupont/
  _Dossier.md                          affaire : client, parties, matière, statut (pas de RG ni de juridiction)
  Chronologie.md  Agenda/  Correspondance/  Notes/  Facturation/
  Pièces/
    2018-01-25 Livret de famille/       <date du document> <Description>[ (adverse)]
      _Piece.md                         note `piece`
      2018-01-25 Livret de famille.pdf  un ou plusieurs fichiers (PDF, images, tableurs, autres)
      scan.ocr.json …                   conversions déposées par d'autres plugins
  Procédures/
    2026-02-20 Divorce - JAF Lyon/     <date de saisine> <Nature> - <Juridiction>
      _Procédure.md                    RG, juridiction, rôle du client…
      Actes/
        2026-03-12 Conclusions n°1 (nous)/
          2026-03-12 Conclusions n°1 (nous).md              note `acte`
          2026-03-12 Conclusions n°1 (nous).pdf
          Bordereau - 2026-03-12 Conclusions n°1 (nous).md  note `bordereau`
```

**Pièces et bordereaux**
- Une pièce appartient au **dossier** (pas à une procédure) et **n'a pas de numéro**.
- Le numéro appartient au **bordereau** de l'acte : `pieces` (liens vers les notes de pièce, dans l'ordre) et le tableau
  `N° | Pièce | Description` du corps, qui fait foi.
- Dans une procédure, une pièce garde son numéro d'un bordereau à l'autre ; une nouvelle pièce prend le suivant. Un numéro communiqué est définitif.
- Pièce adverse : sous-dossier « … (adverse) » ; son numéro est celui du bordereau adverse, repris dans la note `bordereau` de l'acte adverse.
- Chemins : `…/Actes/<acte>/<acte>.pdf` répète le nom de l'acte ; sous Windows, rester sous 260 caractères (noms courts).

## Communes à toutes les notes

| Clé | Format | Orig. | Rôle |
|---|---|---|---|
| `type` | `dossier` `procedure` `acte` `bordereau` `piece` `personne` `juridiction` `echeance` `audience` `correspondance` `note` `chronologie` `facturation` `documentation` | H | Discriminant lu par les `.base` et le plugin. Obligatoire, et cohérent avec l'emplacement (`Agenda/` → `echeance`/`audience`, `Actes/<acte>/<acte>.md` → `acte`, `Actes/<acte>/Bordereau - …` → `bordereau`, `Pièces/<pièce>/_Piece.md` → `piece`, `Correspondance/` → `correspondance`, `Notes/` → `note`, `Facturation/` → `facturation`, `40 Personnes/` → `personne`, `50 Juridictions/` → `juridiction`) : un type absent ou inconnu fait sortir la note de l'agenda et des tableaux de bord. |
| `dossier` | `"[[AAAA-NNN Intitulé/_Dossier\|AAAA-NNN]]"` | H | Rattachement à l'affaire (vide = cabinet). |
| `procedure` | `"[[AAAA-NNN Intitulé/Procédures/<proc>/_Procédure\|<Nature - Juridiction>]]"` | H | Rattachement à une procédure : actes et audiences (obligatoire), échéances et correspondance (si elles relèvent de la procédure). |
| `tags` | liste | H | Classement libre, voir « Tags » en fin de fichier. |

## `dossier` — `_Dossier.md` (l'affaire)

| Clé | Format | Orig. | Statut | Rôle / source REDACTES |
|---|---|---|---|---|
| `numero_dossier` | `AAAA-NNN` | H | actuel | Identifiant ; = préfixe du dossier. ← `NUMDOS` (`20170371` → `2017-371`) |
| `client` | lien | H | actuel | Client principal. ← `DOSPART` rôle 1 |
| `partie_adverse` | lien ou texte | H | actuel | Adversaire principal. ← rôle 2 |
| `avocat_adverse` | lien | H | actuel | Avocat adverse habituel ; une procédure peut en avoir un autre. ← `P2CLEUNIK2` / `AVOPERS` |
| `matiere` | **liste fermée** (`MATIERES` dans `schema.ts`, ci-dessous) | H | actuel | ← `TYPAFF` |
| `statut` | `ouvert` `en attente` `sursis` `clos` | H | actuel | ← `CLOTURE` |
| `ouverture` | date | H | actuel | ← `DTCREE` |
| `prochaine_audience` | date | P | actuel | Audience « à venir » la plus proche, à partir d'aujourd'hui (`Agenda/`). |
| `prochaine_echeance` | date | P | actuel | Échéance « à faire » la plus proche, à partir d'aujourd'hui (les retards n'y figurent plus). |
| `echeance_en_retard` | date | P | actuel | Échéance « à faire » dépassée la plus ancienne. Les trois sont vidées si le dossier n'a pas d'agenda actif. |
| ~~`juridiction`~~, ~~`numero_rg`~~ | | | **retiré** | Portés par chaque procédure (← `ROLE` va dans `procedure.numero_rg`). |
| `numdos_legacy` | texte (`"20170371"`) | I | proposé | Clé de reprise REDACTES ; aussi vérifiée pour attribuer le prochain `NNN`. |
| `clients_associes`, `autres_adverses`, `tiers` | listes de liens | H | proposé | Parties multiples (140 dossiers multi-clients). |
| `avocat_charge` | initiales (`CL`, `LP`, `IRT`) | H | proposé | ← `INICOL` |
| `honoraires` / `taux_horaire` | `horaire` `forfait` `aj` / nombre (€ HT) | H | proposé | ← `AJUR` / `ZONELIBRE` |
| `aj_numero` | texte | H | proposé | N° de décision d'aide juridictionnelle. ← `BUFDOS` |
| `cote_archive` | texte | I | proposé | Dossiers clos repris. ← `COTARCH` |

**Matières** (liste fermée ; une valeur hors liste est signalée et le bandeau propose la liste) :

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

Corps : objet, calendrier, `## Actes` (vue), `## Pièces` et `## Pièces adverses` (**registre**, colonnes `N° | Description | Date du document | Communiquée le / Reçue le | Acte | Statut / Observations`).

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

## `acte` — `Procédures/<proc>/Actes/<acte>/<acte>.md`

Un sous-dossier par acte, nommé `AAAA-MM-JJ <Nature> n°<N> (<partie>)` ; la note et le PDF portent le même nom.

| Clé | Format | Orig. | Rôle |
|---|---|---|---|
| `dossier` | lien | H | |
| `procedure` | lien | H | **Obligatoire** : un acte appartient toujours à une procédure. |
| `nature` | voir liste ci-dessous (ouverte) | H | Obligatoire. |
| `partie` | `nous` `adverse` `juridiction` `tiers` | H | `tiers` = expert, commissaire de justice… |
| `numero` | entier | H | Conclusions n°… |
| `date` | date | H | Date de l'acte. Obligatoire. |
| `date_communication` | date | H | Notification RPVA, signification, dépôt. |
| `mode_communication` | `RPVA` `signification` `LRAR` `remise au greffe` `courriel` `audience` (ouverte) | H | |

Corps : résumé, demandes / dispositif, lien vers son bordereau s'il en a un.

## `bordereau` — `Procédures/<proc>/Actes/<acte>/Bordereau - <acte>.md`

| Clé | Format | Orig. | Rôle |
|---|---|---|---|
| `dossier`, `procedure` | liens | H | Obligatoires ; la procédure est celle où se trouve le bordereau. |
| `acte` | lien | H | L'acte du même sous-dossier (corrigé automatiquement sinon). |
| `date_communication` | date | H | |
| `pieces` | liste de liens vers des notes de pièce **du dossier** | H | Dans l'ordre des numéros ; chaque lien doit mener à une pièce de ce dossier. |

Corps : tableau `| N° | Pièce | Description |` — **les numéros sont ici et seulement ici**.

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
| `fichier_principal` | lien vers un fichier du dossier | H | Le fichier communiqué ; le contrôle propose le premier PDF, ou la liste des fichiers. |
| `fichiers` | liste de liens | P | Tous les fichiers du dossier (hors notes). |
| `formats` | liste `pdf` `image` `tableur` `texte` `ocr` `autre` | P | D'après les extensions (`fileFormat`) ; `*.ocr.json` = `ocr`. |
| `ocr` | lien | P | Le résultat d'OCR s'il existe. |

Pas de numéro ni de procédure. Corps : observations. Toute autre note du dossier (ex. OCR en markdown) est libre.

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
| `email` | adresse | H | actuel | Lue par « Nouveau courriel » et l'import Outlook. ← `MAILCTCT` pour les clients |
| `telephone`, `adresse` | texte | H | actuel | |
| `cabinet` | texte ou lien | H | actuel | Avocats et intervenants. |
| `id_redactes` | texte (`"FRADIN OLIVIER"`) | I | proposé | Clé stable = `NOMCOURTPE`. |
| `nature` | `physique` `morale` | H | proposé | |
| `barreau`, `formule_politesse` | texte | H | proposé | Avocats. ← `BAROAVOPE`, `AVOPERS` |

## `juridiction` — `50 Juridictions/`

| Clé | Format | Orig. | Statut |
|---|---|---|---|
| `ville`, `adresse`, `greffe`, `telephone`, `email` | texte | H | actuel |
| `alias` | liste (`TGI LYON JAF`, `JAF`) | I | proposé — libellés REDACTES rattachés à cette note |

## `echeance` — `Agenda/` ou `30 Agenda Cabinet/`

| Clé | Format | Orig. |
|---|---|---|
| `procedure` | lien (vide si hors procédure : relance, prescription avant action) | H |
| `nature` | `appel` `conclusions` `communication de pièces` `prescription` `relance` … | H |
| `date` / `point_de_depart` | date | H |
| `fondement` | texte (article, décision, calendrier) | H |
| `criticite` | `fatale` `importante` `interne` | H |
| `rappels` | liste de jours `[1, 0]` (0 = le jour même) | H |
| `statut` | `à faire` `fait` `reporté` `caduc` | H (accord requis) |
| `fait_le` | date | H |
| `date_a_verifier` | `true` | P pose / H retire |
| `debut_alerte`, `prochain_rappel` | date | P |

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

## `chronologie`

Uniquement `type` (et `dossier`). Le contenu fait foi (lignes datées).

## Tags

- `type`, `statut`, `matiere`, `nature`, `role`… **ne sont jamais recopiés en tags** : les tableaux de bord filtrent sur les propriétés.
- `tags` sert au classement transversal que les propriétés ne couvrent pas. Familles admises :
  - `suivi/urgent`, `suivi/attente-client`, `suivi/attente-adverse`, `suivi/a-relire`
  - `theme/<sujet>` (ex. `theme/prestation-compensatoire`, surtout pour `60 Documentation/`)
  - `source/redactes` — posé par l'import REDACTES (seul tag écrit automatiquement)
  - `exemple` — notes de démonstration
- Minuscules, sans accent, tirets ; pas de nom de personne, de numéro de dossier ni de date dans un tag.

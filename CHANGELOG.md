# Changelog

Les notes détaillées de chaque version sont celles des [releases GitHub](https://github.com/eflorent2020/e-actes-obsidian-plugin/releases).

## À venir

- Retiré : accès direct à Légifrance et Judilibre (API PISTE) — identifiants PISTE, serveur MCP local
  `e-actes-droit` pour Claudian, vérification des références d'un acte, création de fiches depuis Judilibre,
  jurisprudence locale, contrôle des fondements des délais. L'accès passera par mcp.e-actes.app (compte e-actes.app).
- Au démarrage : identifiants PISTE et réglages du serveur MCP effacés de `data.json`, entrée `e-actes-droit` retirée
  de `.mcp.json`, ancien cache `piste-cache.sqlite` supprimé.
- Compte e-actes.app : connexion de l'appareil depuis les réglages (navigateur du système, sans mot de passe dans
  Obsidian), un appareil par coffre, jetons DPoP par service renouvelés automatiquement, déconnexion.
- OCR : par le compte e-actes.app au lieu de la clé d'API (retirée de `data.json`) ; réglage « OCR automatique des
  nouvelles pièces ».
- Claudian : outils juridiques de mcp.e-actes.app (serveur `e-actes` déclaré à Claude Code pour le coffre, sans
  secret) ; réglage « Outils juridiques pour Claudian », bouton « Connecter Claudian » (connexion dans le navigateur).
- Fiches de jurisprudence : saisies à la main (référence, juridiction, date, numéro, lien) ; les fiches existantes
  sont conservées.
- Configuration initiale du cabinet par l'assistant (onboarding) : tant qu'elle n'est pas terminée, Claudian s'ouvre
  comme une note au démarrage et suit les instructions cachées `.claude/AGENT-onboarding.md` (liste de contrôle :
  identité du cabinet, avocat par défaut, messagerie, connexion au compte e-actes.app proposée, mot de passe
  d'anonymisation, réglages de Claudian). Il enregistre les réglages dans `data.json`, relu aussitôt par le plugin ;
  la restriction au bac à sable est suspendue pendant la configuration et rétablie quand l'assistant la marque
  terminée (`state.onboardingDone`), panneau replacé à son emplacement d'avant. Coffre existant : considéré
  configuré si tout est déjà renseigné. Réglage « Configuration initiale terminée » (décocher pour relancer).
- Coffre neuf : modèle d'acte de départ dans `60 Documentation/Modèles/Actes/` (assignation en divorce devant le JAF,
  variables du client, de la partie adverse et de l'avocat du cabinet).
- Installation pas à pas sur https://www.e-actes.app/demarrer (compte, Obsidian, coffre de départ, emplacement hors
  OneDrive, configuration, Claude Code pour l'assistant facultatif) ; `INSTALL.md` y renvoie.
- Configuration initiale par un assistant du plugin (fenêtres classiques, sans Claudian) : coffre neuf ou
  restauration, connexion au compte (et jonction de la sauvegarde), avocat par défaut, identité du cabinet reprise de
  l'annuaire des entreprises par SIREN / SIRET (n° de TVA calculé), messagerie Outlook ou IMAP / SMTP avec préréglages
  des fournisseurs courants, puis premier dossier. Commande « Configuration initiale… ». Claudian reste possible, en
  option. Le mot de passe des copies anonymisées est tiré au hasard et n'est plus affiché (ni demandé), sauf s'il
  protège déjà des copies.
- Coffre de départ à télécharger, construit à chaque release (`e-actes-coffre.zip`) : e-actes.app, Templater et
  Claudian déjà présents et activés (versions fixées, empreintes vérifiées), mode d'emploi et licences ; la structure
  du cabinet et la configuration initiale se lancent à la première ouverture.
- Sauvegarde : les réglages du cabinet (avocat par défaut, rappels, honoraires, messagerie IMAP / SMTP avec son mot
  de passe, mot de passe des copies anonymisées, OCR, restrictions de Claudian) sont synchronisés entre les postes et
  reviennent à la restauration : entrée virtuelle chiffrée, copie filtrée de `data.json` (aucun fichier dans le
  coffre), reprise réglage par réglage. L'identité du poste et ses réglages propres (messagerie choisie, chemins,
  affichage) n'en font pas partie.
- Restauration sur un coffre neuf : la configuration initiale demande d'abord « coffre neuf ou restauration ? » et,
  pour une restauration, guide la connexion et la jonction de la sauvegarde avant les réglages (avocat par défaut
  choisi parmi les fiches revenues, sans nouvelle fiche ni remplissage des modèles). À la jonction, les fichiers de
  départ du plugin restés intacts sont remplacés par ceux de la sauvegarde au lieu d'une copie « (reçu) », et ceux
  qu'elle ne contient plus (supprimés ailleurs) mis à la corbeille au lieu d'être renvoyés.
- Courriel sortant non envoyé sans messagerie utilisable sur ce poste (ex. « Outlook local » hors Windows) : « Envoyer le
  courriel… » reste proposé (clic droit, bouton de la note) et explique quoi régler, puis ouvre les réglages.
- Échéance : « Choisir l'action… » renomme aussi la note « Échéance - <libellé de l'action> » (liens mis à jour).
- Échéance : clic droit → « Fait » (statut `fait` et `fait_le` du jour) ; dans l'explorateur, l'horloge devient une coche
  quand l'échéance est faite.
- Nouvelle échéance : rappel par défaut le jour même (`[0]`, au lieu de la veille et du jour même), pour les trois
  criticités (Paramètres → Rappels).
- Clic droit : « Supprimer » gardé aussi dans l'agenda du cabinet (échéances et audiences hors dossier), comme dans
  les dossiers ; retiré des sous-dossiers de structure d'un dossier (Agenda/, Actes/, Pièces/…), gardé sur leur contenu.
  Corrigé : sur un fichier, l'entrée native s'appelle « Supprimer le fichier » et était masquée.
- Nouvelle échéance nommée « Échéance - <libellé> » (sans la date, qui reste dans la propriété `date`) ; dans
  l'explorateur, `Agenda/` (et l'agenda du cabinet) trié par `date`, la plus récente en haut ; icône horloge devant le
  nom des échéances.
- Nouvelle échéance : note sobre, sans sections Notes, Correspondance ni Pièces (ces vues s'ajoutent au premier
  rattachement d'une correspondance ou d'une pièce).
- Sauvegarde : Obsidian Sync n'est plus signalé comme actif quand son plugin principal est seulement activé (réglage
  par défaut d'Obsidian) sans coffre distant configuré.
- Clic droit sur un fichier d'un acte (`Actes/` du dossier ou d'une procédure) → « Ajouter comme pièce au dossier… »
  (copie dans `Pièces/`, partie de l'acte proposée), comme pour une pièce jointe de correspondance.
- Configuration initiale : une fois la fiche de l'avocat écrite, l'assistant fait remplir l'en-tête et le pied de page
  de `Modèles/Présentations/Standard.docx` avec l'identité du cabinet (`state.remplirPresentation`, appliqué par le
  plugin) et présente ce modèle Word à l'utilisateur ; la signature des courriels (`Modèles/Courriels/Signature.md`)
  est remplie dans la foulée si elle est encore générique.
- Modèles d'actes : variables `{{avocat}}` et `{{avocat_barreau}}` de l'avocat du cabinet (fiche `avocat_charge` du
  dossier, à défaut l'avocat par défaut), affichées dans la confirmation.
- Démarrage plus rapide : moteur d'anonymisation (WebAssembly et dictionnaires) intégré compressé dans `main.js`
  (28 → 12 Mo), décompressé au premier usage ; lecture et compilation de `main.js` au lancement ~2× plus rapides.
  jszip et pdf-lib chargés au premier export / à la première facture (code exécuté au chargement : 30 → 14 ms).
  « Mesures de performance » : étapes du démarrage chronométrées (`démarrage · …`).
- Coffre neuf : modèle de présentation `60 Documentation/Modèles/Présentations/Standard.docx` livré (en-tête et
  pied de page génériques `[Nom du cabinet]`… à personnaliser), avec `Courriels/Signature.md` et `Factures/Facture.md`.
- Registre des factures déplacé dans `20 Tableaux de bord/Facturation/` (à côté des vues de facturation) ; un registre
  à l'ancien emplacement (`Facturation/`, racine du coffre) est déplacé au démarrage, liens mis à jour.
- Facture imprimée : modèle Markdown du cabinet `60 Documentation/Modèles/Factures/Facture.md` (variables
  `{{titre}}`, `{{destinataires}}`, `{{honoraires}}`, `{{totaux}}`, `{{mentions}}`, `{{cabinet_tva}}`…), rempli puis
  mis en page par le modèle Word choisi ; le modèle livré ne répète plus l'identité du cabinet (portée par le papier à
  en-tête) ; « sans modèle » garde le texte intégré, identité comprise ; une variable inconnue bloque l'émission.
- Facturation (étape 1) : notes `facture` (un dossier par facture, brouillon, plusieurs clients, lignes et débours,
  totaux recalculés), `reglement` et `temps` (Temps passés.md, « Saisir du temps passé … ») ; dossier neuf initialisé
  avec Facturation/Factures, Facturation/Règlements et Temps passés.md ; tableaux de bord
  20 Tableaux de bord/Facturation (Factures, Règlements, Temps non facturé).
- Facturation (étape 2) : « Émettre la facture » (numéro AAAA-NNNN du registre Facturation/Registre des factures.md,
  Word et PDF depuis un modèle du cabinet, empreinte, facture figée), contrôle d'inaltérabilité et du registre,
  « Facturer le temps non facturé », réglages de facturation (identité du cabinet, délai, mentions).
- Facturation (étape 3) : « Nouveau règlement » / « Enregistrer un règlement » (imputation sur une ou plusieurs
  factures), réglé / reste dû / état de paiement calculés (factures et dossier), contrôles des imputations et du
  trop-perçu, « Relancer le client » (courriel avec la facture jointe), vues Impayées, À relancer, CA du mois et de
  l'année, règlements de l'année par mode.
- Factur-X : la facture émise est une Factur-X (PDF/A-3 avec le XML CII EN 16931 intégré, avant l'empreinte) ;
  « Générer la Factur-X (copie) » pour une facture déjà émise ; SIREN et n° de TVA sur la fiche d'un client
  professionnel ; code postal et ville du cabinet dans les réglages.
- Facturation (étape 5) : « Exporter le livre des recettes et le journal des factures (CSV) » (encaissements ventilés
  HT / TVA / débours, pour le comptable) ; « Générer la facture électronique (XML) » (CII EN 16931, non encore validé
  par la plateforme agréée).
- Facturation (étape 4) : « Annuler par un avoir » (total ou partiel ; facture « annulée » ou reste dû réduit),
  « Déduire des provisions » (net à payer), « Solder sans règlement » (état « soldée »), contrôles des avoirs et des
  provisions.

## 0.0.1 — première version publiée

- Gestion de dossiers d'un cabinet d'avocat dans Obsidian : dossiers, procédures, actes, pièces et bordereaux,
  agenda (délais des art. 641 et 642 CPC, audiences, rappels, export .ics, Outlook), correspondance (Outlook, IMAP /
  SMTP), contrôle des propriétés, modèles d'actes, export Word / PDF, OCR, bac à sable anonymisé.
- Légifrance et Judilibre (PISTE) : serveur MCP pour l'assistant Claudian, vérification des références d'un acte ou
  d'une pièce (bac à sable), fiches de jurisprudence, jurisprudence locale, contrôle des fondements des délais.
- Claudian restreint au bac à sable par défaut.
- Installation par zip, un par système, avec le moteur d'anonymisation.

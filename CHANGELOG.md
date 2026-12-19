# Changelog

Les notes détaillées de chaque version sont celles des [releases GitHub](https://github.com/eflorent2020/e-actes-obsidian-plugin/releases).

## À venir

- Configuration initiale du cabinet par l'assistant (onboarding) : tant qu'elle n'est pas terminée, Claudian s'ouvre
  comme une note au démarrage et suit les instructions cachées `.claude/AGENT-onboarding.md` (liste de contrôle :
  identité du cabinet, avocat par défaut, messagerie, clé OCR, identifiants PISTE pas à pas, mot de passe
  d'anonymisation, réglages de Claudian). Il enregistre les réglages dans `data.json`, relu aussitôt par le plugin ;
  la restriction au bac à sable est suspendue pendant la configuration et rétablie quand l'assistant la marque
  terminée (`state.onboardingDone`), panneau replacé à son emplacement d'avant. Coffre existant : considéré
  configuré si tout est déjà renseigné. Réglage « Configuration initiale terminée » (décocher pour relancer).
- Coffre neuf : modèle d'acte de départ dans `60 Documentation/Modèles/Actes/` (assignation en divorce devant le JAF,
  variables du client et de la partie adverse ; avocat du cabinet à compléter : `Maître [Prénom NOM]`).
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

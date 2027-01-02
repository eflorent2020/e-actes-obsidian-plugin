# Changelog

Les notes détaillées de chaque version sont celles des [releases GitHub](https://github.com/eflorent2020/e-actes-obsidian-plugin/releases).

## À venir

- Relicensing : le plugin passe de **GPL-3.0-only à AGPL-3.0-only** (GNU Affero GPL v3), comme les services
  e-actes.app, MCP et OCR : une version modifiée proposée en service réseau doit offrir son code source aux
  utilisateurs qui interagissent avec elle (section 13). Les composants tiers embarqués gardent leur licence.
- « Classer dans un dossier… », étape 2 : « Tout sélectionner » avec le compte des pièces copiées, et la partie de
  toutes les pièces cochées en un choix (« Les N pièces cochées sont produites par » : notre pièce, pièce adverse ou
  autre) ; chaque pièce garde son propre choix (« Selon la pièce » quand elles diffèrent).
- « Nouvelle juridiction » : après une recherche dans l'annuaire officiel, **Ajouter les N fiches** crée toutes les
  juridictions nouvelles trouvées, avec une phrase de synthèse et le statut de chaque ligne ; celles déjà dans les
  fiches ne sont pas proposées à la création (**Ouvrir**).
- Libellés uniformisés : « Nouvelle échéance » (fenêtre, commande) et « Nouvel événement » (agenda du cabinet)
  deviennent « Nouvelle action », comme le menu des dossiers.
- Skill `critique-conclusions` : chaque référence vérifiée (Légifrance, Judilibre) est citée en lien vers sa source.
- AGENTS.md du bac à sable : les diagrammes de l'assistant sont en Mermaid dans la note (anonymisés et restitués avec
  elle), jamais en Excalidraw ni en Canvas.
- Explorateur : le dossier `copilot/` (dossier de travail du plugin Copilot) est masqué, comme `AGENTS.md` et
  `CLAUDE.md`.
- Performances pendant l'indexation d'Obsidian (nouveau poste, reconstruction du cache) : les changements de notes
  sont regroupés (`src/core/change-batch.ts`) ; rien n'est recalculé pendant l'indexation, puis un seul passage à sa
  fin. Ensuite, un passage par rafale : retri de l'explorateur seulement si une valeur de tri a changé (date d'un
  courriel, d'une note d'agenda), décorations (échéances, pièces, courriels non envoyés) et en-têtes seulement si une
  note qui les concerne a changé (les courriels non envoyés se recalculaient à chaque note du coffre).
- Synchronisation : aucune passe automatique pendant l'indexation, et aucune note pas encore lue n'est réécrite
  (`writeCaseDates` et `syncPayments` réécrivaient des _Dossier.md inchangés, faute de propriétés encore lues) ;
  `writeCaseDates` ne parcourt que les affaires modifiées.
- Import et envoi Outlook, conversion Word → PDF : leurs scripts (PowerShell, AppleScript) sont intégrés au plugin et
  écrits dans son dossier au premier usage. Aucune installation ne les recevait (« Import Outlook : Script
  introuvable » dans un coffre neuf).
- Diagnostic des éléments internes d'Obsidian : `properties.property-key` n'est plus signalé absent quand le panneau
  Propriétés est replié ou pas encore affiché (l'attribut existe toujours, vérifié dans Obsidian 1.16.2).
- AGENTS.md du bac à sable : la structure d'une copie (fiche, procédures et actes, pièces, correspondance, agenda),
  qui constitue le contexte du dossier, et la manière d'en prendre connaissance sans tout lire (fiche et notes
  d'abord, liste des fichiers de la copie, en-têtes des pièces, lecture ciblée, synthèse enregistrée dans `Notes/`).
  Courriels et téléphones désormais anonymisés : mention mise à jour.
- Coffres de départ (`alex-coffre.zip`) : le contenu est à la racine du zip, sans dossier englobant. « Extraire tout »
  de Windows (et l'utilitaire d'archives de macOS) donne un seul dossier `alex-coffre`, et non plus
  `alex-coffre/alex-coffre`.
- Choix de l'agent de l'assistant : « IA via alex-app » (avec le badge « Inclus dans votre abonnement » quand l'offre
  comprend l'IA) et « Amenez votre IA » ; plus de texte explicatif sous les boutons.
- Page « Connexion réussie » (retour de la connexion au compte, dans le navigateur) à la charte d'alex-app.fr :
  logo, fond et police du site, sobre ; autonome (rien n'est chargé du réseau).
- Connexion au compte alex-app.fr : relancer « Se connecter » alors qu'une connexion attend dans le navigateur (page
  abandonnée, « Retour » dans l'assistant de configuration) annule la précédente et rouvre la page, au lieu de refuser
  (« Connexion déjà en cours »).
- Anonymisation : les adresses de courriel (`courriel-1@anonyme.invalid`) et les numéros de téléphone (`TEL-1` ;
  formats français, aussi ceux que stella rate, points compris) sont remplacés, et restitués à l'identique. Les noms
  des en-têtes de courriel (« Margaux Rotivel <…> », que stella ne voit pas sans civilité) et les prénoms des enfants
  des fiches (`enfant_N_prenoms`) sont remplacés partout dans le dossier. Corrigé : `de: nous` d'une correspondance
  était pris pour un nom, et chaque « nous » des copies devenait un jeton (`NOU_6`).
- Modèle proposé par Alex : « nombre maximal de clés atteint » (chaque poste ou coffre relié garde une clé
  d'assistant IA) affiché dans l'étape « Assistant IA » et les réglages, avec **Gérer mes clés** (Mon compte →
  Assistant IA) et **Réessayer** ; autres échecs de configuration de Copilot affichés de même.
- Agent de l'assistant : **Modèle proposé par Alex** (OpenCode avec le fournisseur « alex-app.fr » de l'offre IA) au
  lieu de « Mistral / compatible OpenAI » ; **Amenez votre propre agent** remplace « Claude » : une fenêtre propose
  Claude Code (compte Claude) ou un modèle avec la clé API du cabinet (Mistral, format OpenAI), règle Copilot sur cet
  agent et ouvre ses paramètres pour finir la configuration. Choix retenu (réglage `assistantByo`, partagé entre les
  postes).
- Configuration initiale, étape « Assistant IA » : sans la liste de vérification (de « Plugin Copilot » à
  « L'assistant est prêt ») ; restent le choix de l'agent, **Tout configurer** et, s'il le faut, l'installation de
  Copilot ou de Claude Code (nouvelle vérification au retour dans la fenêtre, sans « Vérifier à nouveau » ni
  « Réglages de Copilot »). Bouton principal : « Tout configurer » (« Plus tard » à côté) ; échec du modèle proposé par Alex signalé.
  Assistant prêt : « Continuer » vers l'écran de fin (premier dossier), quel que soit l'agent. La liste reste dans Paramètres → alex-app.fr → Assistant.
- Configuration initiale : les étapes « Avocat par défaut » et « Identité du cabinet » ne font plus qu'une
  (« Votre cabinet ») ; la fiche de l'avocat par défaut est créée à l'enregistrement, nommée d'après la raison sociale
  (à défaut « Me Prénom Nom »).
- Outils juridiques avec OpenCode : « Connecter l'assistant » échouait (« Failed ») sur un coffre neuf. Le service
  de fond d'OpenCode 2, s'il a découvert le coffre avant l'écriture de `.opencode/opencode.json`, n'en relit pas les
  serveurs MCP : serveur « alex » absent → `opencode reload`, puis attente de sa déclaration avant l'autorisation. Message d'échec d'OpenCode affiché en
  entier.
- Assistant IA (configuration initiale et réglages) : **Tout configurer** active Copilot, le règle sur l'agent choisi,
  télécharge OpenCode s'il manque (paquets npm officiels `@opencode/cli-…`, empreinte sha512 vérifiée, installé dans
  `~/.opencode/bin`), puis connecte les outils juridiques (Légifrance, Judilibre). Bouton
  **Télécharger OpenCode** sur sa ligne, **Réglages de Copilot** toujours proposé. Les copies d'OpenCode téléchargées
  par Copilot (`~/.obsidian-copilot/opencode/<version>`) sont reconnues, même venues d'un autre coffre. La copie
  trouvée est indiquée à Copilot dans le profil du poste (`agentMode.deviceProfiles.<poste>`, seul endroit qu'il lit ;
  copie de Copilot : « managed », qu'il continue de mettre à jour) : il ne propose plus de retélécharger OpenCode à la
  première conversation. Corrigé :
  l'assistant se disait « prêt » sans OpenCode ni outils juridiques connectés. Réglages de Copilot modifiables dans
  un coffre neuf (Copilot jamais ouvert).
- Configuration initiale : par l'assistant de configuration du plugin seulement. La configuration menée par l'assistant
  IA est retirée (instructions cachées `.claude/AGENT-onboarding.md`, version « configuration initiale » d'AGENTS.md,
  autorisations temporaires de Claude Code et d'OpenCode sur data.json et les fiches, demandes `connecterAssistant`,
  `remplirPresentation`, `assistantOutils`). La restriction au bac à sable (active par défaut) n'est plus suspendue
  pendant la configuration.
- Assistant de configuration revu (legal design) : frise des étapes, une phrase « pourquoi » par étape ; il suit l'offre
  du compte : services inclus ou non (reconnaissance de texte, outils juridiques, sauvegarde, assistant IA) avec le
  lien vers l'abonnement, restauration impossible signalée sans la sauvegarde, assistant IA d'alex-app.fr annoncé
  quand l'offre l'inclut.
- AGENTS.md : avec la restriction au bac à sable, et pendant la configuration initiale, le fichier est **remplacé** par
  une version propre à la situation (au lieu d'une section ajoutée à la fin des instructions complètes). Version bac à
  sable, complète et concise : accès permis, six règles impératives, copies anonymisées. Configuration initiale :
  renvoi aux instructions de configuration et règles impératives (reprises d'AGENTS.md par `{{AGENTS:<titre>}}`).
- Courriel pas encore envoyé : le bouton « Envoyer » en haut à droite de la note est orange, comme le courriel dans
  l'explorateur.
- Mots de passe de la messagerie (IMAP / SMTP) et des copies anonymisées rangés dans le trousseau d'Obsidian (chiffré
  par le système), plus en clair dans `data.json` ; repris du fichier s'il en contient encore, puis retirés. La
  sauvegarde chiffrée les partage entre les postes comme avant. Obsidian avant 1.11.4 : `data.json`, comme avant.
- Explorateur : une échéance faite affiche une coche verte au lieu de l'horloge ; au survol, l'infobulle donne sa date
  (« Échéance du 12/01/2027 — faite le 05/01/2027 ») au lieu des dates de création et de modification du fichier.
- Échéances nommées « <action> - <libellé> » (ex. « Quid - retour commissaire ») au lieu de « Échéance - <libellé> » ;
  changer l'action par le menu renomme la note de la même façon, libellé gardé. Les anciennes gardent leur nom. L'icône horloge de l'explorateur suit les dossiers d'agenda (hors audiences).
- « Nouvelle échéance » : l'action choisie s'affiche comme un lien (son libellé) au lieu du texte
  `[[…/Actions/…|…]]` ; un clic sur le lien rouvre l'autocomplétion.
- Agenda exporté : `.agenda.ics` (fichier caché) au lieu de `agenda.ics`, absent de l'explorateur ; l'ancien fichier
  par défaut part dans la corbeille au premier export, un chemin choisi est conservé. Ancien nom de calendrier
  Outlook « e-actes.app » renommé « alex-app.fr ».
- Clic droit : « Supprimer » proposé sur toutes les notes et fichiers du coffre (corbeille d'Obsidian), sauf le
  dictionnaire d'une copie anonymisée.
- Propriétés à corriger : quand la correction se fait dans une autre note (ex. barreau manquant sur la fiche de
  l'avocat adverse), un lien et un bouton « Ouvrir la fiche » remplacent « À corriger à la main » (champ générique
  `fixIn` des anomalies).
- Coffres de départ épurés : plus de `LISEZ-MOI.txt` ni de `THIRD-PARTY-NOTICES.md` à la racine ; la licence de chaque
  plugin tiers est dans son dossier (`.obsidian/plugins/<id>/LICENSE`, texte complet et lien vers le code source).
- Coffres de départ : le plugin Print 0.6.7 (MIT, marijnbent/obsidian-print) est inclus et activé dans les deux
  versions : impression et PDF d'une note, d'une sélection ou d'un dossier, sans envoi de contenu.
- Anonymisation plus rapide à lancer : le moteur (≈ 1 s, 160 Mo de mémoire) est préchargé 20 s après le chargement du
  coffre, quand Obsidian est inactif, si ce poste est connecté au compte alex-app.fr ; et dès le clic droit sur un
  dossier d'affaire. Le démarrage n'est pas alourdi ; un poste sans compte ne charge rien.
- Outils juridiques de l'assistant : l'ancien serveur MCP « e-actes » (mcp.e-actes.app, qui ne répond plus), laissé par
  les versions d'avant alex-app.fr, est retiré au démarrage de Claude Code, d'OpenCode et de `.mcp.json` : plus
  d'erreur de connexion à un serveur « e-actes ».
- Anonymiser à nouveau un dossier met sa copie à jour au lieu de la refaire : seules les notes nouvelles, ou modifiées
  depuis la date d'anonymisation (contenu changé), sont anonymisées, avec le dictionnaire existant (mêmes jetons pour
  les mêmes noms, nouveaux noms ajoutés) ; date, dictionnaire et carte mis à jour.
- Coffre neuf : une fois le poste connecté au compte alex-app.fr, l'étape « Identité du cabinet » de la configuration
  initiale est préremplie depuis le compte (raison sociale, adresse, SIRET, TVA intracommunautaire, courriel), à vérifier
  puis enregistrer dans la fiche de l'avocat par défaut (nouvelle route `GET /desktop/v1/account`).
- Coffre de départ en deux versions : `alex-coffre.zip` et `alex-coffre-accessible.zip`, qui ajoute Accessibility
  Enhancer 0.7.2 (MIT, KnobeDev/obsidian-a11y) : navigation au clavier, rôles et noms ARIA, focus visible, annonces,
  animations réduites dans l'interface d'Obsidian. Plugin tiers fixé et vérifié par son empreinte, comme les autres
  (`variants` dans starter-vault.json).
- Assistant IA de l'abonnement alex-app.fr : connecté au compte avec une offre IA, le plugin configure Copilot sans
  copier-coller — clé d'appareil `alx_…` demandée au compte (POST /desktop/llm/v1/key, jeton DPoP), rangée dans le
  trousseau d'Obsidian sous l'identifiant de Copilot, renouvelée quand le serveur le recommande, révoquée à la
  déconnexion ; fournisseur « alex-app.fr » (compatible OpenAI) et modèles de l'offre (dont « auto ») ajoutés et
  activés pour OpenCode, « auto » par défaut. Nouvelle ressource `https://api.alex-app.fr/llm` demandée à la
  connexion ; postes déjà connectés : message au démarrage avec le bouton « Autoriser l'assistant IA » (un clic dans
  le navigateur, sans déconnexion, puis configuration de Copilot). Hors offre IA, Copilot n'est pas touché. État et
  bouton « Configurer Copilot » dans la section Compte des réglages.
- Anonymisation : toujours le même dossier de copie pour un dossier d'affaire (`… - anonymisé`, sans date et heure
  dans le nom). Anonymiser à nouveau remplace la copie (corbeille) si aucune note modifiée ou ajoutée n'attend la
  dé-anonymisation ; sinon rien n'est écrasé, un message signale les notes en attente (journal). Dictionnaire illisible
  ou dossier du même nom sans dictionnaire : message aussi.
- OCR : « service occupé » (503) et « trop de demandes » (429) sont retentés automatiquement (jusqu'à 4 fois, délai
  `Retry-After` du service suivi, plafonné à 120 s, sinon 3/8/15/30 s ; journalisé). Les numérisations par lot ne
  perdent plus de pièces sur un refus passager du service.
- Bac à sable : clic droit sur un sous-dossier ou une note d'une copie anonymisée → l'entrée native « Supprimer »
  d'Obsidian est gardée (corbeille). Le dossier de la copie garde « Supprimer la copie … » (avertissement des notes
  non restituées) ; le dictionnaire `_Anonymisation.md` est protégé.
- Anonymisation : les noms de fichiers trop longs ne font plus échouer la copie (ENAMETOOLONG sur un home chiffré
  eCryptfs, 143 octets par nom ; un nom anonymisé peut être plus long que l'original). Noms raccourcis à la limite
  du système de fichiers (détectée), empreinte « ~xxxxxxxx » pour départager, extension conservée ; en cas d'échec,
  la copie partielle sans dictionnaire est retirée.
- Skills de l'assistant visibles avec OpenCode dans Copilot 4.2 : copies aussi dans `.opencode/skills/` (Copilot 4.2
  ne propose une skill à un agent que si elle est présente dans le dossier de cet agent ; la mention
  `copilot-enabled-agents` du SKILL.md n'est plus lue pour les copies). OpenCode déduplique par nom : pas de doublon.
- Skills : descriptions YAML valides pour Copilot — « : » remplacé dans `critique-conclusions`, `controler-projet`,
  `point-client` et `preparer-audience` (un « : » dans une description non quotée invalide le frontmatter : skill
  rejetée). Après
  chaque synchronisation des copies, le plugin demande à Copilot 4.2 de re-scanner ses skills (`skills.refresh()`),
  sinon les copies des dossiers cachés pouvaient n'être vues qu'en partie.
- Modèles d'actes du CNB (cnb.avocat.fr/modeles) : 25 modèles dans `Modèles/Actes/CNB/<année>/<acte>/` — chacun avec sa
  note `_Notes.md` (mode d'emploi, avertissements et commentaires du CNB, notes du cabinet ; jamais proposée ni copiée
  par la baguette) : assignations, constitutions, requête, déclaration d'appel, actes d'avocat et procédure
  participative (2020), conclusions pénales (2023, 2024), clauses d'extranéité du divorce par consentement mutuel
  (2023), conventions d'instruction simplifiée, de désignation d'un technicien et d'honoraires (2026). Texte du CNB,
  blancs remplacés par les variables du plugin quand le dossier connaît la valeur. Créés dans tous les coffres, mis à
  jour tant qu'intacts, jamais recréés une fois supprimés (réglage partagé `modelesRemoved`). Natures d'acte
  ajoutées : « acte d'avocat », « convention », « convention d'honoraires ».
- Nouvelles variables des modèles d'actes : procédure et juridiction (`juridiction`, `juridiction_ville`,
  `juridiction_adresse`, `chambre`, `numero_rg`), prochaine audience (`audience_date`, `audience_heure`,
  `audience_salle`), acte (`date_acte`, `commissaire_justice`, `commissaire_justice_adresse`), avocat du cabinet
  (`avocat_structure`, `avocat_adresse`, `avocat_vestiaire`), personne morale (`forme_juridique`, `rcs_ville`,
  `representant`, `siren`). Propriétés ajoutées aux fiches : `vestiaire` (avocat), `forme_juridique`, `rcs_ville`,
  `representant` (personne morale) — facultatives, présentes vides dans les nouvelles fiches concernées.
- Autocomplétion à la place des listes déroulantes longues : choix du dossier (nouvelle procédure, nouveau courriel ou
  courrier, « Classer dans un dossier… », dossiers reconnus d'abord), nature de l'acte (nouvel acte, modèles), acte
  type, juridiction / nature / rôle du client d'une procédure (plus de « Autre… » : la saisie libre est permise quand
  la liste est ouverte), matière d'un nouveau dossier. Une seule recherche dans tout le plugin (`src/suggest.ts`) ;
  `NameSuggest` et `AvocatSuggest` fusionnés. Les listes courtes (civilité, partie, support…) restent déroulantes.
- Autocomplétion générique, déduite du schéma : toute propriété qui renvoie à des fiches, à un catalogue, à un réglage
  ou à une liste longue a son bouton dans le panneau Propriétés, dans toutes les notes (procédure, audience, échéance,
  facture, règlement, juridiction, personne, acte, dossier…) ; une seule fenêtre de suggestions au fil de la frappe
  (sans accents, choix multiple au clavier, création de fiche pour un nom inconnu) ; commande « Choisir une
  valeur… ». Remplace les fenêtres de choix du dossier (cases à cocher), des listes et du commissaire de justice.
- Acte : commissaire de justice facultatif (`commissaire_justice`, lien vers une fiche de 40 Personnes/Experts et
  intervenants, rôle « commissaire de justice ») ; ligne vide dans les nouveaux actes (option de schéma `seeded`), jamais
  exigée des actes existants ; saisie par autocomplétion (bouton de la ligne, commande « Acte : choisir le commissaire
  de justice… »), création de la fiche pour un nom inconnu.
- Skills `preparer-audience` (fiche d'audience : moyens forts et pièces du bordereau, points faibles, moyens adverses,
  questions du juge) et `point-client` (point d'étape au client en termes simples, en correspondance sortante dans la
  copie, jamais envoyée), dans le bac à sable, en s'appuyant sur les autres skills sans les refaire.
- Skills sans doublon : `raisonnement-juridique` porte seule la méthode des sources (versions applicables, poids des
  décisions, juridictions du fond) ; `critique-conclusions` (actes de procédure) adaptée au bac à sable — elle lisait
  le vrai dossier, refusé à l'assistant — avec anomalies classées et verdict ; `controler-projet` limitée aux
  courriers, courriels, notes et consultations.
- Skill `raisonnement-juridique` : raisonner sur un litige civil comme le juge (prétentions / moyens / arguments,
  syllogisme par demande, office du juge, jurisprudence pesée selon formation et publication, texte en version
  applicable avec `legifrance_consulter`), adaptée au bac à sable et aux outils `Alex` depuis la skill d'Amaury Fouret
  (licence MIT).
- Skill `dictee-correspondance` : liste des enregistrements Plaud, choix, dictée reprise mot pour mot (transcription
  brute, toutes les pages), une correspondance sortante par enregistrement dans `00 A classer/Dictées/` (propriété
  `dictee` : identifiant de l'enregistrement ; dossier suggéré pour « Classer dans un dossier… »). Avec Plaud activé,
  `00 A classer/Dictées/` est ouvert à l'assistant malgré la restriction (le reste de « A classer » reste refusé).
  Suppression d'un enregistrement : impossible par le serveur Plaud (lecture seule), renvoyée à l'application.
- Skills de l'assistant : `analyser-pieces`, `construire-chronologie`, `preparer-entretien-client`, `controler-projet`,
  adaptées au bac à sable (copie anonymisée, résultat en note de `Notes/` de la copie, restitué par « Dé-anonymiser »,
  jetons recopiés à l'identique, pas d'agenda) depuis skills-avocats-fr (licence MIT, Gauthier Huguenin).
- Assistant : enregistreur **Plaud** (réglage « Enregistreur Plaud », désactivé par défaut, partagé) : serveur MCP
  officiel `https://mcp.plaud.ai/mcp` déclaré à Claude Code (portée locale) et à OpenCode (`mcp.servers.plaud`),
  bouton « Connecter Plaud » dans la liste de vérification ; règles d'usage dans AGENTS.md (données non anonymisées).
- Nouveau dossier : noms du client, de la partie adverse et de l'avocat adverse mis en forme (majuscule initiale,
  civilité abrégée, particules gardées, formes de société en capitales) ; fiche créée aussi pour la partie adverse ;
  `civilite`, `prenom` et `nom` remplis (fiche existante : seulement les propriétés vides).
- Anonymisation : un dossier saisi en minuscules (« 2026-001 dupont c. durand », fiches « dupont », partie adverse
  « durand ») n'était pas anonymisé (0 remplacement, noms et nom du dossier en clair) : les noms DÉCLARÉS (intitulé,
  fiches liées, parties) sont désormais pris même sans majuscule ; les noms devinés par le moteur gardent la règle de
  la majuscule.
- Skills de l'assistant éditables dans Obsidian : `60 Documentation/Agent/Skills/<nom>/SKILL.md`. Le plugin les copie
  dans `.claude/skills/` (lu par Claude Code et OpenCode, sans lien symbolique : tous systèmes et disques), au démarrage
  et 10 s après une modification ; copie retirée si la skill est supprimée. Skills du plugin mises à jour tant que le
  cabinet ne les a pas modifiées ; supprimées par le cabinet, jamais recréées (réglage `skillsRemoved`, partagé). L'ancienne copie de `critique-conclusions` dans `.claude/skills/` est reprise.
- Coffre de départ : Copilot déjà réglé (`.obsidian/plugins/copilot/data.json`, sans secret) — agent OpenCode (téléchargé
  par Copilot à la première ouverture), mode Auto, modèles gratuits d'OpenCode masqués. Agent par défaut du plugin :
  OpenCode (modèle compatible OpenAI : Mistral…).
- Assistant : choix en deux boutons, « Mistral / compatible OpenAI » ou « Claude », qui règlent aussi Copilot (rechargé) ;
  bouton « Utiliser OpenCode / Claude » si Copilot utilise un autre agent. Modèles gratuits d'OpenCode (OpenCode Zen)
  refusés dans `.opencode/opencode.json` (politique `provider.use`). OpenCode pas encore téléchargé : signalé, sans
  bloquer.
- Outils juridiques avec OpenCode : Copilot rechargé après la connexion (son processus `opencode acp` ne charge les
  serveurs MCP qu'à son démarrage) ; plus besoin de redémarrer Obsidian.
- Assistant : plus de consigne de quota pour Judilibre (AGENTS.md, skill critique-conclusions) : le quota de l'API
  n'est pas une limite pour l'assistant.
- AGENTS.md : l'assistant répond toujours en français ; outils juridiques non connectés : il explique comment les
  connecter (Paramètres → alex-app.fr → Assistant → « Connecter l'assistant », puis nouvelle conversation).
- Assistant : moins de demandes de permission. Bouton « Passer en mode Auto » (liste de vérification) : Copilot
  démarre les conversations en mode Auto pour Claude Code et OpenCode (Copilot rechargé ; jamais « Bypass ») ; les
  refus du cabinet restent appliqués dans tous les modes. Écriture dans le bac à sable, la documentation et les Notes
  des dossiers, recherche web et outils juridiques permis sans demande (règles `allow` de `.claude/settings.json` et
  `.opencode/opencode.json`) ; Bash et WebFetch restent soumis à demande.
- Structure du coffre : plus de message « structure du coffre, N élément(s) créé(s) » au démarrage ; ce qui est
  créé est seulement journalisé, les échecs restent signalés.
- Configuration initiale : les champs (prénom, nom de l'avocat…) ne prenaient pas le clavier quand une autre fenêtre
  était ouverte dessous (« Dépendances requises », accueil de Copilot) ; l'assistant attend désormais qu'elle soit
  fermée, et le curseur est placé dans le prénom.
- Assistant : le plugin **Copilot** (logancyang/obsidian-copilot), avec **Claude Code** comme agent, remplace
  Claudian. Les protections sont inchangées : règles de `.claude/settings.json` (restriction au bac à sable, Notes des
  dossiers, autorisations de la configuration initiale), AGENTS.md / CLAUDE.md, skills, outils juridiques
  (serveur `Alex` déclaré à Claude Code pour le coffre). Elles ne valent qu'avec l'agent Claude Code : la liste de
  vérification le signale si Copilot utilise un autre agent (OpenCode, Codex).
- Configuration initiale : nouvelle étape « Assistant IA », liste de vérification avec un bouton pour chaque chose à
  faire — plugin Copilot (installer / activer), Claude Code (commande d'installation à copier), compte Claude
  (`claude auth status`), Copilot réglé sur l'agent Claude (réglages de Copilot ouverts), outils juridiques
  (connexion dans le navigateur). La même liste est dans Paramètres → alex-app.fr → Assistant. La configuration
  « en conversation » s'ouvre dans un onglet de Copilot.
- Retiré avec Claudian : réglages de Claudian demandés par l'assistant (`state.claudianReglages`), déplacement du
  panneau pendant la configuration. Clés de `state` renommées : `connecterAssistant`, `assistantOutils`. Commande
  « Connecter l'assistant aux outils juridiques » (nouvel identifiant : raccourci clavier à refaire).
- Coffre de départ : Copilot 4.2.0 au lieu de Claudian.
- Assistant avec un **modèle compatible OpenAI** (Mistral Large, ou tout fournisseur au format OpenAI) : réglage
  « Agent de l'assistant » (Claude Code ou OpenCode), choisi à l'étape « Assistant IA » de la configuration ; la
  liste de vérification suit l'agent (OpenCode téléchargé par Copilot, modèle activé pour OpenCode dans Copilot →
  Models). Protections pour OpenCode dans `.opencode/opencode.json` (règles `permissions` d'OpenCode 2 : lecture et
  écriture refusées hors bac à sable, Notes des dossiers, configuration initiale), serveur `alex` des outils
  juridiques (`mcp.servers.alex`, client `alex-assistant`), connexion par `opencode mcp auth alex`.

- Retiré : accès direct à Légifrance et Judilibre (API PISTE) — identifiants PISTE, serveur MCP local
  pour Claudian, vérification des références d'un acte, création de fiches depuis Judilibre,
  jurisprudence locale, contrôle des fondements des délais. L'accès passera par mcp.alex-app.fr (compte alex-app.fr).
- Au démarrage : identifiants PISTE et réglages du serveur MCP effacés de `data.json`, ancienne entrée retirée
  de `.mcp.json`, ancien cache `piste-cache.sqlite` supprimé.
- Compte alex-app.fr : connexion de l'appareil depuis les réglages (navigateur du système, sans mot de passe dans
  Obsidian), un appareil par coffre, jetons DPoP par service renouvelés automatiquement, déconnexion.
- OCR : par le compte alex-app.fr au lieu de la clé d'API (retirée de `data.json`) ; réglage « OCR automatique des
  nouvelles pièces ».
- Claudian : outils juridiques de mcp.alex-app.fr (serveur `Alex` déclaré à Claude Code pour le coffre, sans
  secret) ; réglage « Outils juridiques pour Claudian », bouton « Connecter Claudian » (connexion dans le navigateur).
- Fiches de jurisprudence : saisies à la main (référence, juridiction, date, numéro, lien) ; les fiches existantes
  sont conservées.
- Configuration initiale du cabinet par l'assistant (onboarding) : tant qu'elle n'est pas terminée, Claudian s'ouvre
  comme une note au démarrage et suit les instructions cachées `.claude/AGENT-onboarding.md` (liste de contrôle :
  identité du cabinet, avocat par défaut, messagerie, connexion au compte alex-app.fr proposée, mot de passe
  d'anonymisation, réglages de Claudian). Il enregistre les réglages dans `data.json`, relu aussitôt par le plugin ;
  la restriction au bac à sable est suspendue pendant la configuration et rétablie quand l'assistant la marque
  terminée (`state.onboardingDone`), panneau replacé à son emplacement d'avant. Coffre existant : considéré
  configuré si tout est déjà renseigné. Réglage « Configuration initiale terminée » (décocher pour relancer).
- Coffre neuf : modèle d'acte de départ dans `60 Documentation/Modèles/Actes/` (assignation en divorce devant le JAF,
  variables du client, de la partie adverse et de l'avocat du cabinet).
- Installation pas à pas sur https://www.alex-app.fr/demarrer (compte, Obsidian, coffre de départ, emplacement hors
  OneDrive, configuration, Claude Code pour l'assistant facultatif) ; `INSTALL.md` y renvoie.
- Configuration initiale par un assistant du plugin (fenêtres classiques, sans Claudian) : coffre neuf ou
  restauration, connexion au compte (et jonction de la sauvegarde), avocat par défaut, identité du cabinet reprise de
  l'annuaire des entreprises par SIREN / SIRET (n° de TVA calculé), messagerie Outlook ou IMAP / SMTP avec préréglages
  des fournisseurs courants, puis premier dossier. Commande « Configuration initiale… ». Claudian reste possible, en
  option. Le mot de passe des copies anonymisées est tiré au hasard et n'est plus affiché (ni demandé), sauf s'il
  protège déjà des copies.
- Coffre de départ à télécharger, construit à chaque release (`alex-coffre.zip`) : alex-app.fr, Templater et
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

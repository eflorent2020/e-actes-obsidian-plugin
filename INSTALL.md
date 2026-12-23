# Installer e-actes.app

> Ce guide est aussi en ligne, mis en page : **https://www.e-actes.app/demarrer**

Aucune connaissance technique n'est nécessaire, sauf pour l'étape facultative de l'assistant (une commande à
copier-coller). Comptez une vingtaine de minutes.

| Étape | Obligatoire ? | Durée |
|---|---|---|
| 1. Installer Obsidian | oui | 3 min |
| 2. Télécharger le coffre de départ | oui | 1 min |
| 3. Le ranger au bon endroit (pas dans OneDrive) | oui | 2 min |
| 4. L'ouvrir dans Obsidian | oui | 1 min |
| 5. Configuration du cabinet | oui | 5 à 10 min |
| 6. L'assistant IA (Claude Code) | facultatif | 5 min |

Ordinateur requis : **Windows, macOS ou Linux** (pas de tablette ni de téléphone pour l'instant).

---

## 1. Installer Obsidian

Obsidian est le logiciel dans lequel fonctionne e-actes.app. Il est gratuit.

- Téléchargez-le sur **https://obsidian.md/download** et installez-le comme n'importe quel logiciel.
- Ouvrez-le une fois pour vérifier qu'il démarre, puis fermez la fenêtre d'accueil.

## 2. Télécharger le coffre de départ

Le « coffre » est le dossier du cabinet : il contiendra vos dossiers, vos pièces, votre agenda. Le coffre de départ
contient déjà e-actes.app et les deux modules dont il a besoin (**Templater** pour les modèles d'actes,
**Claudian** pour l'assistant).

- Téléchargez **e-actes-coffre.zip** :
  **https://github.com/eflorent2020/e-actes-obsidian-plugin/releases/latest/download/e-actes-coffre.zip**
- Toutes les versions : https://github.com/eflorent2020/e-actes-obsidian-plugin/releases

## 3. Le ranger au bon endroit

**Important : ne le mettez pas dans un dossier synchronisé** par OneDrive, Dropbox, iCloud ou Google Drive. Deux
synchronisations sur le même dossier abîment les fichiers ; la sauvegarde chiffrée d'e-actes.app s'en charge, et
elle refuse de fonctionner à côté d'un autre service.

Sous **Windows**, les dossiers **Documents** et **Bureau** sont souvent synchronisés par OneDrive sans qu'on le
sache (petit nuage dans l'Explorateur de fichiers). Choisissez donc plutôt :

| Système | Emplacement conseillé |
|---|---|
| Windows | `C:\e-actes\Cabinet` |
| macOS | dossier `e-actes` dans votre dossier personnel (pas dans « Documents » si iCloud Drive est activé) |
| Linux | `~/e-actes/Cabinet` |

Puis **décompressez** le fichier téléchargé à cet endroit (Windows : clic droit → « Extraire tout… » ; macOS :
double-clic). Vous obtenez un dossier `e-actes-coffre` : renommez-le à votre convenance, par exemple « Cabinet ».

Le chiffrement du disque de l'ordinateur est fortement conseillé (BitLocker sous Windows, FileVault sous macOS) :
en cas de vol, c'est ce qui protège les données de vos clients.

## 4. L'ouvrir dans Obsidian

1. Dans Obsidian : **Ouvrir un dossier comme coffre** (ou, s'il est déjà ouvert, icône du coffre en bas à gauche →
   « Gérer les coffres »), puis choisissez le dossier de l'étape 3.
2. Obsidian demande si vous faites confiance à l'auteur : cliquez sur **Faire confiance à l'auteur et activer les
   plugins**. C'est ce qui active e-actes.app, Templater et Claudian.

e-actes.app crée alors l'arborescence du cabinet (dossiers, agenda, modèles) et ouvre la configuration.

## 5. Configuration du cabinet

Une fenêtre **Configuration du cabinet** vous guide en cinq étapes ; chacune peut être faite plus tard
(Ctrl+P, ou Cmd+P sur Mac → « Configuration initiale… ») :

1. **Coffre neuf, ou restauration** d'une sauvegarde existante (voir plus bas).
2. **Compte e-actes.app** : « Se connecter » ouvre votre navigateur ; connectez-vous puis acceptez. Le compte
   apporte la lecture des pièces scannées (OCR), les outils juridiques de l'assistant et la sauvegarde chiffrée.
3. **Avocat par défaut** : votre fiche (prénom, nom).
4. **Identité du cabinet** : saisissez votre SIREN ou SIRET puis « Rechercher » ; raison sociale, adresse et n° de
   TVA sont repris de l'annuaire public des entreprises. Complétez le barreau, le téléphone, le courriel. Elle
   s'imprime sur les factures, l'en-tête des documents Word et la signature des courriels.
5. **Messagerie** : « Outlook sur ce poste » (Windows, Outlook classique installé), ou votre messagerie habituelle
   (adresse, mot de passe, fournisseur : Gmail, Microsoft 365, OVH, Gandi, IONOS, Orange, Free…). Gmail demande un
   « mot de passe d'application » (compte Google → Sécurité), pas votre mot de passe habituel.

Puis **Ouvrir mon premier dossier**. C'est terminé.

## 6. L'assistant IA (facultatif) : Claude Code

L'assistant **Claudian**, déjà installé dans le coffre, aide à rédiger et à rechercher (Légifrance, Judilibre). Il
s'appuie sur **Claude Code**, d'Anthropic, qu'il faut installer à part.

- **Claude Desktop** (l'application de bureau de Claude) **ne suffit pas** et n'est pas nécessaire : c'est
  **Claude Code** qu'il faut.
- Il faut un **abonnement Claude** (Pro, Max, Team ou Enterprise) : https://claude.com/pricing

Installation (une commande, à copier-coller) :

- **Windows** : ouvrez **PowerShell** (menu Démarrer → tapez « PowerShell »), collez puis Entrée :
  ```
  irm https://claude.ai/install.ps1 | iex
  ```
- **macOS / Linux** : ouvrez le **Terminal**, collez puis Entrée :
  ```
  curl -fsSL https://claude.ai/install.sh | bash
  ```

Puis, dans la même fenêtre, tapez `claude` et Entrée : votre navigateur s'ouvre pour vous connecter à votre compte
Claude. Une fois connecté, fermez la fenêtre et redémarrez Obsidian ; l'assistant s'ouvre par l'icône du robot.
Documentation : https://code.claude.com/docs/en/setup

**Secret professionnel** : par défaut, l'assistant ne voit que le **bac à sable** (copies anonymisées des dossiers),
la documentation et, si vous l'autorisez, les notes des dossiers. Il n'a pas accès aux dossiers clients eux-mêmes.

---

## Ajouter un poste, ou remplacer un ordinateur

Mêmes étapes 1 à 4, avec un nouveau coffre de départ ; à l'étape 5, choisissez **Restaurer**. Après la connexion au
compte, **Rejoindre la sauvegarde** :

- **par appairage** (le plus simple) : sur un poste déjà relié, Réglages → e-actes.app → Sauvegarde chiffrée →
  **Appairer un nouveau poste**, puis saisissez sur le nouveau poste le code affiché ;
- **par la phrase de récupération** (les 12 mots imprimés à l'activation) si aucun autre poste n'est disponible.

Dossiers, fiches, modèles et réglages du cabinet reviennent ; l'avancement s'affiche en bas à droite.

## Mises à jour

- **Templater et Claudian** : depuis Obsidian, Réglages → **Plugins communautaires** → **Vérifier les mises à jour**.
- **e-actes.app** n'est pas encore dans la boutique d'Obsidian. Pour le mettre à jour :
  1. téléchargez le zip **e-actes-X.Y.Z.zip** de la dernière version :
     https://github.com/eflorent2020/e-actes-obsidian-plugin/releases/latest ;
  2. fermez Obsidian ;
  3. dans le dossier du cabinet, ouvrez le dossier caché `.obsidian`, puis `plugins` (macOS : dans le Finder,
     Cmd+Maj+point affiche les dossiers cachés) ; remplacez le dossier `e-actes` par celui du zip ;
  4. rouvrez Obsidian. Vos dossiers et vos réglages ne sont pas touchés.
- **Obsidian** propose lui-même ses mises à jour.

## En cas de problème

- **« Faire confiance à l'auteur » n'est pas apparu**, ou e-actes.app ne démarre pas : Réglages → Plugins
  communautaires → désactivez le **mode restreint**, puis activez e-actes.app, Templater et Claudian.
- **La sauvegarde refuse de s'activer** (« autre synchronisation ») : le coffre est dans OneDrive, Dropbox ou iCloud ;
  déplacez-le (étape 3), puis rouvrez-le dans Obsidian.
- **L'assistant ne répond pas** : Claude Code n'est pas installé ou pas connecté (étape 6) ; dans PowerShell ou le
  Terminal, tapez `claude` pour vérifier.
- Le **guide d'utilisation** complet : [GUIDE_UTILISATEUR.md](GUIDE_UTILISATEUR.md).

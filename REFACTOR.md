# REFACTOR : passage à alex-app.fr

Les services que le plugin appelle ont changé d'adresse et de noms, sans rétrocompatibilité ni redirection.
Tant que le plugin n'est pas mis à jour, la connexion au compte, l'OCR, le serveur MCP, la sauvegarde et la
synchronisation de facturation échouent. Côté serveurs :

- MCP : déployé (v0.10.x) sur `https://mcp.alex-app.fr` ;
- OCR : déployé (v0.3.0) sur `https://ocr.alex-app.fr` ;
- compte et API (dépôt e-actes.app) : branche `feature/package-fr-alex-app`, PR #69, **pas encore déployée** —
  à livrer en même temps que cette mise à jour du plugin.

## 1. Adresses (src/auth/config.ts, constantes de production)

| Rôle | Avant | Après |
|---|---|---|
| Émetteur des jetons (`iss`) | `https://api.e-actes.app` | `https://api.alex-app.fr` |
| Jetons | `https://api.e-actes.app/oauth/token` | `https://api.alex-app.fr/oauth/token` |
| Révocation | `https://api.e-actes.app/oauth/revoke` | `https://api.alex-app.fr/oauth/revoke` |
| Clés publiques (JWKS) | `https://api.e-actes.app/.well-known/jwks.json` | `https://api.alex-app.fr/.well-known/jwks.json` |
| Page de consentement | `https://www.e-actes.app/autoriser` | `https://www.alex-app.fr/autoriser` |
| Page du compte | `https://www.e-actes.app/compte` | `https://www.alex-app.fr/compte` |
| Service OCR | `https://ocr.e-actes.app` | `https://ocr.alex-app.fr` |
| Service MCP | `https://mcp.e-actes.app` | `https://mcp.alex-app.fr` |
| Point d'entrée MCP | `https://mcp.e-actes.app/mcp` | `https://mcp.alex-app.fr/mcp` |
| Sauvegarde (API) | `https://api.e-actes.app/backup/v1` | `https://api.alex-app.fr/backup/v1` |
| Compte (API) | `https://api.e-actes.app/account…` | `https://api.alex-app.fr/account…` |

Le `htu` des preuves DPoP suit ces adresses (il nomme l'URL exacte appelée).

## 2. Ressources OAuth (audiences des jetons)

Le paramètre `resource` des demandes d'autorisation et de jetons, et l'audience attendue :

| Avant | Après |
|---|---|
| `https://ocr.e-actes.app` | `https://ocr.alex-app.fr` |
| `https://mcp.e-actes.app` | `https://mcp.alex-app.fr` (alias accepté : `https://mcp.alex-app.fr/mcp`) |
| `https://api.e-actes.app/backup` | `https://api.alex-app.fr/backup` |
| `https://api.e-actes.app/account` | `https://api.alex-app.fr/account` |

Les autorisations déjà accordées sont réécrites côté serveur (migration V12) : un appareil relié garde son
accord, mais ses jetons doivent être redemandés avec les nouvelles ressources.

## 2 bis. Identifiants des clients OAuth

| Avant | Après | Où |
|---|---|---|
| `eactes-desktop` | **`alex-desktop`** | le plugin : `CLIENT_ID` (src/auth/config.ts), tests, test/e2e/harness.ts |
| `eactes-assistant` | **`alex-assistant`** | assistants MCP (Claudian, Claude Code) : src/claudian-mcp.ts, src/vault-init/mcp-config.ts, scripts/smoke-auth.mjs, tests |

Le serveur de compte (e-actes.app, PR #72) ne connaît plus que les nouveaux identifiants, et la base repart de
zéro : tous les appareils doivent être reliés à nouveau. Les configurations MCP déjà écrites dans les coffres
(client `eactes-assistant`) sont à réécrire. Les serveurs MCP et OCR vérifient eux aussi l'identifiant du client
dans les jetons : ils doivent être mis à jour en même temps (aujourd'hui `eactes-desktop` / `eactes-assistant`).

## 3. En-tête des appels à l'API

`X-Eactes-Client` devient **`X-Alex-Client`** (même valeur : nom et version du plugin), sur toutes les routes de
sauvegarde et de compte (src/auth/index.ts, src/backup/api.ts, test/e2e/harness.ts). L'ancien en-tête n'est plus
lu : sans le nouveau, le serveur refuse ces routes.

## 3 bis. Effacement à distance : `alex_wipe`

Quand un appareil est révoqué, la réponse d'erreur de `/oauth/token` porte le membre **`"alex_wipe": true`** (à la
place de `"eactes_wipe": true`) avec `invalid_grant` : c'est le signal pour effacer le coffre local. L'ancien
membre n'est plus envoyé : sans ce changement, un appareil révoqué garderait ses données.

## 4. Configuration MCP écrite dans le coffre

src/claudian-mcp.ts, src/vault-init/mcp-config.ts : l'URL du serveur (`https://mcp.alex-app.fr/mcp`) et la
ressource demandée par les assistants (`https://mcp.alex-app.fr`). Prévoir la réécriture des configurations
déjà générées dans les coffres existants (ancienne URL `https://mcp.e-actes.app/mcp`, qui ne répond plus).

## 5. Ce que le site annonce déjà (à aligner dans le plugin)

Le site décrit maintenant :

- le dossier du Bureau **« A classer Alex »** (aujourd'hui `DESKTOP_INBOX_NAME = "A classer e-actes"`,
  src/desktop-inbox-path.ts, et ses usages : desktop-inbox.ts, main.ts, settings.ts, tests) ;
- le réglage **« Compte alex-app.fr »** (aujourd'hui « Compte e-actes.app » : src/auth/index.ts, session.ts,
  main.ts, ocr.ts, onboarding-wizard.ts, facturation-emission.ts) ;
- le plugin nommé **« alex-app.fr »** dans la liste des plugins Obsidian (`manifest.json` : `name`) ;
- la marque **« Alex »** à la place de « e-actes » dans les textes.

Inchangés côté site, donc à garder tels quels pour l'instant : l'identifiant du plugin (`manifest.json` `id`
`e-actes`, dossier `.obsidian/plugins/e-actes`), les archives `e-actes-coffre.zip` et `e-actes-X.Y.Z.zip`, les
chemins du coffre (`~/e-actes/Cabinet`, `C:\e-actes\Cabinet`), le dépôt `eflorent2020/e-actes-obsidian-plugin`.

## 6. Tests et outillage

test/auth.test.ts, test/claudian-mcp.test.ts, test/vault-init.test.ts, test/e2e/harness.ts,
scripts/smoke-auth.mjs, scripts/e2e-backup/compose.yml : mêmes remplacements. La pile locale (src/auth/config.ts,
« Pile locale ») garde ses adresses `localhost`.

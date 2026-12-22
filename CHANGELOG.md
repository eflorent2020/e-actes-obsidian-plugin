# Changelog

Les notes détaillées de chaque version sont celles des [releases GitHub](https://github.com/eflorent2020/e-actes-obsidian-plugin/releases).

## Non publié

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

## 0.0.1 — première version publiée

- Gestion de dossiers d'un cabinet d'avocat dans Obsidian : dossiers, procédures, actes, pièces et bordereaux,
  agenda (délais des art. 641 et 642 CPC, audiences, rappels, export .ics, Outlook), correspondance (Outlook, IMAP /
  SMTP), contrôle des propriétés, modèles d'actes, export Word / PDF, OCR, bac à sable anonymisé.
- Légifrance et Judilibre (PISTE) : serveur MCP pour l'assistant Claudian, vérification des références d'un acte ou
  d'une pièce (bac à sable), fiches de jurisprudence, jurisprudence locale, contrôle des fondements des délais.
- Claudian restreint au bac à sable par défaut ; sauvegarde git du coffre (sans installation).
- Installation par zip, un par système, avec le moteur d'anonymisation.

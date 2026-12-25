---
type: documentation
---

# Délais de procédure

Ce catalogue alimente le calcul automatique des échéances du plugin **alex-app.fr** (commande « Nouvelle échéance » → « Calculer »).

> [!warning] Catalogue indicatif, à vérifier et à compléter
> Vérifie chaque ligne avant de t'en servir (Légifrance, version en vigueur). Les lignes dont le fondement est marqué `À VÉRIFIER` n'ont pas été contrôlées. Toute date calculée est créée avec `date_a_verifier: true` jusqu'à confirmation.

**Règles de calcul appliquées :**
- Art. 641 CPC : le jour de l'acte ou de l'événement qui fait courir le délai ne compte pas. Un délai en mois ou en années expire le jour qui porte le même quantième ; à défaut, le dernier jour du mois.
- Art. 642 CPC : un délai qui expirerait un samedi, un dimanche ou un jour férié ou chômé est prorogé jusqu'au premier jour ouvrable suivant.
- Jours fériés français calculés automatiquement (Pâques, Ascension, Pentecôte comprises) ; option Alsace-Moselle dans les réglages.
- Les délais de distance (art. 643 et 644 CPC) ne sont **pas** ajoutés automatiquement.

Pour ajouter un délai, ajoute une ligne au tableau. Unités acceptées : `jours`, `semaines`, `mois`, `ans`. Criticité : `fatale`, `importante` ou `interne`.

| Code | Libellé | Durée | Unité | Point de départ | Criticité | Fondement |
|------|---------|-------|-------|-----------------|-----------|-----------|
| appel | Appel d'un jugement (droit commun) | 1 | mois | Signification du jugement | fatale | Art. 538 CPC |
| appel-refere | Appel d'une ordonnance de référé | 15 | jours | Signification de l'ordonnance | fatale | Art. 490 CPC |
| appel-omp | Appel d'une ordonnance sur mesures provisoires (JAF) | 15 | jours | Notification de l'ordonnance | fatale | À VÉRIFIER |
| opposition | Opposition à un jugement par défaut | 1 | mois | Signification du jugement | fatale | Art. 538 CPC |
| pourvoi | Pourvoi en cassation | 2 | mois | Signification de la décision | fatale | Art. 612 CPC |
| concl-appelant | Conclusions de l'appelant | 3 | mois | Déclaration d'appel | fatale | Art. 908 CPC (À VÉRIFIER) |
| concl-intime | Conclusions de l'intimé | 3 | mois | Notification des conclusions de l'appelant | fatale | Art. 909 CPC (À VÉRIFIER) |
| signif-defaut | Signification d'un jugement par défaut ou réputé contradictoire | 6 | mois | Date du jugement | fatale | Art. 478 CPC |
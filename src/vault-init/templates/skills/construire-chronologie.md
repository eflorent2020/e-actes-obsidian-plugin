---
name: construire-chronologie
description: Construire la chronologie sourcée d'un dossier (copie anonymisée du bac à sable) à partir des pièces et du registre des faits, en distinguant dates certaines, alléguées, déduites, en intervalle ou contestées, et en relevant les périodes non documentées et les échéances à vérifier. À utiliser quand l'utilisateur demande une chronologie, une frise ou un historique des faits, le contrôle des dates d'un dossier, ou pour préparer un entretien, des conclusions ou une recherche.
metadata:
  copilot-enabled-agents: opencode, claude
---
<!-- Skill d'alex-app.fr, mise à jour avec le plugin tant que vous ne la modifiez pas. Modifiée, elle est conservée telle quelle (elle ne reçoit plus les améliorations). -->

# Construire la chronologie

Une chronologie n'est pas un récit : chaque événement garde son **statut** et sa **source**. N'aplatis pas les
incertitudes.

## Où travailler

- Avec la restriction au bac à sable, sur la **copie anonymisée** (`15 Bac à sable/<numéro> … - anonymisé …/`) ;
  sinon, demande à l'utilisateur d'anonymiser le dossier (clic droit → « Anonymiser »).
- Pars du registre des faits s'il existe (`Notes/… Registre des faits.md`, skill `analyser-pieces`) ; sinon des notes
  de pièces (`Pièces/<pièce>/_Piece.md`, texte dans le corps), de la `Correspondance/` et des `Notes/`.
- Jetons des personnes (`DUP_1`) recopiés **à l'identique** ; identités jamais recherchées.
- L'agenda du dossier n'est pas dans la copie : ne crée **aucune** note d'agenda.

## Procédure

1. Un événement `E-01`, `E-02`… par action, communication, émission, réception, paiement, livraison, échéance ou
   contestation utile ; chacun relié à ses faits (`F-`) et à ses pièces.
2. Ne confonds pas : date du **document**, d'**envoi**, de **réception**, d'**effet**, du **fait** matériel.
3. Statut de la date : `certaine`, `alléguée`, `déduite` (calcul exposé), `intervalle` (« entre le 3 et le 8 mars »),
   `contestée` (versions concurrentes, aucune supprimée).
4. Précision : garde `mars 2026` si seul le mois est connu ; n'invente pas d'heure ; deux événements du même jour sans
   heure fiable ne sont pas ordonnés arbitrairement. Une date relative (« sous huit jours ») garde le texte source et
   n'est calculée que si son point de départ est certain.
5. Une date de métadonnée (création d'un fichier) ne remplace pas une date écrite dans la pièce sans le dire.

## Délais et échéances

Ne calcule un délai que si sa règle est connue — catalogue `60 Documentation/Délais/` (une note `type: delai` par
délai) ou texte vérifié avec les outils `Alex` — et son point de départ certain, après avoir cherché les événements
qui l'interrompent ou le suspendent ; règles des art. 641 et 642 CPC, jours fériés français, délais de distance non
ajoutés. Présente toujours le résultat comme **calcul à vérifier par l'avocat** (comme `date_a_verifier: true`).
Propose les échéances à créer dans l'agenda du dossier après dé-anonymisation ; ne les crée pas.

## Résultat

Une **nouvelle note** dans `Notes/` de la copie : `AAAA-MM-JJ Chronologie.md`, propriétés `type: note` et `dossier`
(le même lien vers `_Dossier.md` que les autres notes de la copie) :

```markdown
## Chronologie
| ID | Date ou période | Statut | Événement | Faits | Pièces | Contradiction |

## Séquences déterminantes
1. …

## Dates contestées
| Sujet | Version A | Source A | Version B | Source B | Comment trancher |

## Périodes non documentées
- …

## Échéances à vérifier
| Échéance | Source | Règle (délai du catalogue, texte) | Calcul proposé | À valider par l'avocat |
```

Termine par les questions à poser avant tout calcul juridique, et rappelle que **« Dé-anonymiser »** (clic droit sur
la copie) ramène la note dans le dossier, avec les vrais noms.

---
type: documentation
---
%%
Modèle de la facture imprimée, utilisé à l'émission avec un modèle Word (60 Documentation/Modèles/Présentations).
Le modèle Word apporte la mise en page et le papier à en-tête (nom, adresse, barreau du cabinet) : ce modèle-ci ne
répète donc pas l'identité du cabinet. Choisir « sans modèle » à l'émission imprime le texte intégré du plugin, avec
l'identité du cabinet. Une facture déjà émise ne change pas (son PDF est figé).

Les variables {{…}} sont remplacées à l'émission. Une ligne dont toutes les variables sont vides disparaît (par
exemple la ligne du n° de TVA si les réglages n'en ont pas). Une variable inconnue bloque l'émission.

Facture : {{titre}} (Facture / Avoir / Facture de provision n° …), {{numero}}, {{date}}, {{echeance}}, {{dossier}},
{{objet}}, {{reference}} (avoir : facture d'origine).
Client : {{destinataires_libelle}} (Destinataire / Destinataires), {{destinataires}} (noms et adresses).
Montants, titres compris (disparaissent s'il n'y a rien) : {{honoraires}}, {{debours}}, {{totaux}}.
Mentions : {{provisions}}, {{mention_tva}} (TVA à 0 %), {{reglement}} (IBAN, BIC), {{mentions}} (réglages).
Cabinet (réglages, section Facturation) : {{cabinet_identite}} (bloc complet), {{cabinet_raison_sociale}},
{{cabinet_adresse}}, {{cabinet_siret}}, {{cabinet_tva}}, {{cabinet_barreau}}.

Ce commentaire n'est pas imprimé.
%%
# {{titre}}

**{{destinataires_libelle}}**

{{destinataires}}

Date : {{date}}  
Échéance : {{echeance}}  
Dossier : {{dossier}}  
Objet : {{objet}}  
{{reference}}

{{honoraires}}

{{debours}}

{{totaux}}

{{provisions}}

{{mention_tva}}

{{reglement}}

N° TVA intracommunautaire : {{cabinet_tva}}

{{mentions}}

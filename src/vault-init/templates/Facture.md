---
type: documentation
delai_paiement_jours: 30
mentions_facture: |-
  Pas d'escompte pour paiement anticipé. En cas de retard de paiement, pénalités au taux d'intérêt appliqué par la Banque centrale européenne à son opération de refinancement la plus récente, majoré de 10 points, et, pour un client professionnel, indemnité forfaitaire pour frais de recouvrement de 40 € (C. com., art. L. 441-10 et D. 441-5).
message_relance: |-
  Sauf erreur de notre part, notre facture n° {numero} du {date}, d'un montant de {ttc} TTC, échue le {echeance}, reste impayée à hauteur de {reste}.

  Nous vous remercions de bien vouloir procéder à son règlement dans les meilleurs délais. Vous la trouverez en pièce jointe. Si votre règlement a été effectué entre-temps, nous vous prions de ne pas tenir compte de ce message.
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
Mentions : {{provisions}}, {{mention_tva}} (TVA à 0 %), {{reglement}} (IBAN, BIC), {{mentions}} (propriété
mentions_facture ci-dessus : conditions de paiement, pénalités de retard, indemnité forfaitaire ; texte par défaut à
faire vérifier par votre expert-comptable ; reprise aussi dans la facture électronique).
Échéance : la propriété delai_paiement_jours ci-dessus donne la date d'échéance (date d'émission + ce délai), sauf
date d'échéance plus tardive saisie dans le brouillon.
Relance : la propriété message_relance est le courriel de « Relancer le client » (facture impayée), placé entre la
formule d'appel et la formule finale ; variables {numero} {date} {ttc} {echeance} {reste} (accolades simples).
Cabinet (fiche de l'avocat par défaut) : {{cabinet_identite}} (bloc complet), {{cabinet_raison_sociale}},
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

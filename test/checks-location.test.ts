import { test } from "node:test";
import * as assert from "node:assert/strict";
import { checkLinks } from "../src/checks";
import { DEFAULT_SETTINGS } from "../src/settings";
import { fakeVault } from "./helpers";

// Contrôle des propriétés (src/checks.ts, checkLinks) sur un coffre factice qui exerce chaque règle d'emplacement
// (dossier, procédure, pièce, bordereau, correspondance, échéance, notes du cabinet). Le résultat attendu a été relevé
// sur le code avant sa réorganisation : il ne doit pas changer (2026-12-07 : propriétés du dossier validées —
// clients_associes… — ajoutées aux « Propriétés absentes » des _Dossier.md ; acte de procédure rangé dans le dossier :
// signalé).

const D = "10 Dossiers/2026-014 Dupont c. Dupont";
const E = "10 Dossiers/2026-015 Martin c. Martin";
const P1 = `${D}/Procédures/2026-02-20 Divorce - JAF Lyon`;
const P2 = `${D}/Procédures/2026-05-01 Appel - CA Lyon`;
const A1 = `${D}/Actes/2026-03-12 Conclusions n°1 (nous)`;
const A2 = `${D}/Actes/2026-04-01 Requête n°2 (nous)`;
const A3 = `${D}/Actes/2026-04-02 Note n°3 (nous)`;
const dl = (c: string) => `[[${c}/_Dossier|${c.split("/")[1].split(" ")[0]}]]`;
const pl = (p: string) => `[[${p}/_Procédure|x]]`;
const RDV = `${D}/Notes/2026-01-20 RDV`;

const { app } = fakeVault({
  [`${D}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-099" } },
  [`${E}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-015" } },
  [`${P1}/_Procédure.md`]: { fm: { type: "procedure", dossier: dl(D) } },
  [`${P2}/_Procédure.md`]: { fm: { type: "procedure", dossier: dl(D) } },
  [`${P1}/autre.md`]: { fm: { type: "procedure", dossier: dl(D) } },
  [`${P1}/Notes de procédure.md`]: { fm: { type: "note", dossier: dl(D), procedure: "" } },
  [`${P1}/Autre note.md`]: { fm: { type: "note", dossier: dl(D), procedure: pl(P2) } },
  [`${E}/Procédures/2026-01-01 Fond - TJ/_Procédure.md`]: { fm: { type: "procedure", dossier: dl(E) } },
  [`${D}/Agenda/2026-12-04 Audience - Mise en état.md`]: { fm: { type: "audience", dossier: dl(D), procedure: "" } },
  [`${D}/Agenda/2026-12-01 Échéance - A.md`]: { fm: { type: "echeance", dossier: "Dupont", procedure: pl(`${E}/Procédures/2026-01-01 Fond - TJ`) } },
  [`${D}/Agenda/2026-12-02 Échéance - B.md`]: { fm: { type: "echeance", dossier: "[[introuvable]]", procedure: `[[${D}/Correspondance/2026-02-03 Courriel de X]]` } },
  [`${D}/Agenda/2026-12-03 Échéance - C.md`]: { fm: { type: "echeance", dossier: dl(E), procedure: "[[nulle part]]" } },
  [`${RDV}.md`]: { fm: { type: "note", dossier: "" } },
  [`${D}/Notes/2026-01-21 Appel.md`]: { fm: { type: "note", dossier: `[[${RDV}]]` } },
  [`${D}/Pièces/2018-01-25 Livret/_Piece.md`]: { fm: { type: "piece", dossier: dl(D), fichier_principal: "" } },
  [`${D}/Pièces/2018-01-25 Livret/Livret.pdf`]: {},
  [`${D}/Pièces/2018-01-25 Livret/scan.ocr.json`]: {},
  [`${D}/Pièces/2019 Bulletin/_Piece.md`]: { fm: { type: "piece", dossier: dl(D), fichier_principal: `[[${D}/Pièces/2018-01-25 Livret/Livret.pdf|Livret.pdf]]`, echeance: `[[${RDV}]]` } },
  [`${D}/Pièces/2019 Bulletin/b.pdf`]: {},
  [`${D}/Pièces/2020 Acte/_Piece.md`]: { fm: { type: "piece", dossier: dl(D), fichier_principal: `[[${D}/Pièces/2020 Acte/a.pdf|a.pdf]]`, echeance: "[[pas là]]" } },
  [`${D}/Pièces/2020 Acte/a.pdf`]: {},
  [`${D}/Pièces/Sous/Deep/_Piece.md`]: { fm: { type: "piece", dossier: dl(D) } },
  [`${E}/Pièces/2017 X/_Piece.md`]: { fm: { type: "piece", dossier: dl(E) } },
  [`${A1}/_Acte.md`]: { fm: { type: "acte", dossier: dl(D), procedure: pl(P1) } },
  [`${A1}/Bordereau des pièces.md`]: {
    fm: { type: "bordereau", dossier: dl(D), procedure: pl(P1), acte: "[[perdu]]", pieces: [`[[${D}/Pièces/2018-01-25 Livret/_Piece|Livret]]`, `[[${RDV}]]`, `[[${E}/Pièces/2017 X/_Piece|X]]`] },
  },
  [`${A2}/_Acte.md`]: { fm: { type: "acte", dossier: dl(D), procedure: "" } },
  [`${A2}/Bordereau des pièces.md`]: { fm: { type: "bordereau", dossier: dl(D), procedure: "", acte: `[[${A1}/_Acte|A1]]`, pieces: [] } },
  [`${A3}/_Acte.md`]: { fm: { type: "acte", dossier: dl(D), procedure: "" } },
  [`${A3}/Bordereau des pièces.md`]: { fm: { type: "bordereau", dossier: dl(D), procedure: "", acte: `[[${RDV}]]`, pieces: [] } },
  [`${E}/Actes/2026-01-02 Assignation (nous)/_Acte.md`]: { fm: { type: "acte", dossier: dl(E), procedure: "" } },
  [`${D}/Correspondance/2026-02-03 Courriel de X.md`]: { fm: { type: "correspondance", dossier: dl(D), acte: "[[aucun]]" } },
  [`${D}/Correspondance/2026-02-04 Courriel de Y.md`]: { fm: { type: "correspondance", dossier: dl(D), acte: `[[${RDV}]]`, echeance: `[[${D}/Agenda/2026-12-03 Échéance - C]]` } },
  [`${D}/Correspondance/2026-02-05 Courriel de Z.md`]: { fm: { type: "correspondance", dossier: dl(D), acte: `[[${E}/Actes/2026-01-02 Assignation (nous)/_Acte|E]]` } },
  ["30 Agenda Cabinet/2026-12-10 Échéance - TVA.md"]: { fm: { type: "echeance", dossier: dl(D) } },
  ["30 Agenda Cabinet/2026-12-11 Audience - Erreur.md"]: { fm: { type: "audience", dossier: "" } },
});

/** Anomalie en une ligne : chemin | clé | message | correction | choix. */
const line = (a: ReturnType<typeof checkLinks>[number]) =>
  [a.file.path, a.key, a.message, a.fix ? JSON.stringify(a.fix) : "", a.choices ? JSON.stringify(a.choices) : ""].join(" | ");

const actual = () => checkLinks(app, { ...DEFAULT_SETTINGS }).map(line);

test("contrôle d'emplacement : chaque règle (relevé avant réorganisation)", () => {
  assert.deepEqual(actual(), EXPECTED);
});

const EXPECTED: string[] = [
  "10 Dossiers/2026-014 Dupont c. Dupont/_Dossier.md | numero_dossier | numero_dossier « 2026-099 » ≠ préfixe du dossier « 2026-014 ». Corrige l'un ou l'autre (un numéro ne se réutilise pas). |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/_Dossier.md | cles | Propriétés absentes : matiere, statut, intitule, avocat_charge, client, clients_associes, partie_adverse, avocat_adverse, autres_adverses, tiers, ouverture, mode_honoraires, cote_archive. | {\"matiere\":null,\"statut\":\"ouvert\",\"intitule\":null,\"avocat_charge\":null,\"client\":null,\"clients_associes\":[],\"partie_adverse\":null,\"avocat_adverse\":null,\"autres_adverses\":[],\"tiers\":[],\"ouverture\":null,\"mode_honoraires\":null,\"cote_archive\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-03-12 Conclusions n°1 (nous)/_Acte.md | emplacement | Acte rattaché à une procédure mais rangé dans le dossier : déplace son dossier dans Procédures/2026-02-20 Divorce - JAF Lyon/Actes/. |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-03-12 Conclusions n°1 (nous)/_Acte.md | cles | Propriétés absentes : nature, partie, numero, date, date_communication, mode_communication. | {\"nature\":null,\"partie\":null,\"numero\":null,\"date\":null,\"date_communication\":null,\"mode_communication\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-03-12 Conclusions n°1 (nous)/Bordereau des pièces.md | acte | « acte » ne mène à aucune note ([[perdu]]). | {\"acte\":\"[[10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-03-12 Conclusions n°1 (nous)/_Acte.md|2026-03-12 Conclusions n°1 (nous)]]\"} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-03-12 Conclusions n°1 (nous)/Bordereau des pièces.md | pieces | « pieces » : 2 entrée(s) ne mènent pas à une pièce de ce dossier ([[10 Dossiers/2026-014 Dupont c. Dupont/Notes/2026-01-20 RDV]], [[10 Dossiers/2026-015 Martin c. Martin/Pièces/2017 X/_Piece|X]]). |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-03-12 Conclusions n°1 (nous)/Bordereau des pièces.md | cles | Propriétés absentes : date_communication. | {\"date_communication\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-04-01 Requête n°2 (nous)/_Acte.md | cles | Propriétés absentes : nature, partie, numero, date, date_communication, mode_communication. | {\"nature\":null,\"partie\":null,\"numero\":null,\"date\":null,\"date_communication\":null,\"mode_communication\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-04-01 Requête n°2 (nous)/Bordereau des pièces.md | acte | « acte » doit être l'acte de ce dossier (2026-04-01 Requête n°2 (nous)). | {\"acte\":\"[[10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-04-01 Requête n°2 (nous)/_Acte.md|2026-04-01 Requête n°2 (nous)]]\"} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-04-01 Requête n°2 (nous)/Bordereau des pièces.md | cles | Propriétés absentes : date_communication. | {\"date_communication\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-04-02 Note n°3 (nous)/_Acte.md | cles | Propriétés absentes : nature, partie, numero, date, date_communication, mode_communication. | {\"nature\":null,\"partie\":null,\"numero\":null,\"date\":null,\"date_communication\":null,\"mode_communication\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-04-02 Note n°3 (nous)/Bordereau des pièces.md | acte | « acte » pointe vers une note qui n'est pas un acte (2026-01-20 RDV). |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Actes/2026-04-02 Note n°3 (nous)/Bordereau des pièces.md | cles | Propriétés absentes : date_communication. | {\"date_communication\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-01 Échéance - A.md | dossier | « dossier » n'est pas un lien (« Dupont »). | {\"dossier\":\"[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]\"} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-01 Échéance - A.md | procedure | « procedure » pointe vers une procédure d'un autre dossier (2026-015 Martin c. Martin). |  | [{\"value\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]\",\"label\":\"Divorce - JAF Lyon\"},{\"value\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-05-01 Appel - CA Lyon/_Procédure|Appel - CA Lyon]]\",\"label\":\"Appel - CA Lyon\"}]",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-01 Échéance - A.md | cles | Propriétés absentes : date, point_de_depart, criticite, rappels, statut, fait_le. | {\"date\":null,\"point_de_depart\":null,\"criticite\":\"importante\",\"rappels\":[],\"statut\":\"à faire\",\"fait_le\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-02 Échéance - B.md | dossier | « dossier » ne mène à aucune note ([[introuvable]]). | {\"dossier\":\"[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]\"} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-02 Échéance - B.md | procedure | « procedure » pointe vers une note qui n'est pas une procédure (2026-02-03 Courriel de X). |  | [{\"value\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]\",\"label\":\"Divorce - JAF Lyon\"},{\"value\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-05-01 Appel - CA Lyon/_Procédure|Appel - CA Lyon]]\",\"label\":\"Appel - CA Lyon\"}]",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-02 Échéance - B.md | cles | Propriétés absentes : date, point_de_depart, criticite, rappels, statut, fait_le. | {\"date\":null,\"point_de_depart\":null,\"criticite\":\"importante\",\"rappels\":[],\"statut\":\"à faire\",\"fait_le\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-03 Échéance - C.md | dossier | « dossier » pointe vers un autre dossier (2026-015 Martin c. Martin). | {\"dossier\":\"[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]\"} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-03 Échéance - C.md | procedure | « procedure » ne mène à aucune note ([[nulle part]]). |  | [{\"value\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]\",\"label\":\"Divorce - JAF Lyon\"},{\"value\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-05-01 Appel - CA Lyon/_Procédure|Appel - CA Lyon]]\",\"label\":\"Appel - CA Lyon\"}]",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-03 Échéance - C.md | cles | Propriétés absentes : date, point_de_depart, criticite, rappels, statut, fait_le. | {\"date\":null,\"point_de_depart\":null,\"criticite\":\"importante\",\"rappels\":[],\"statut\":\"à faire\",\"fait_le\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-04 Audience - Mise en état.md | procedure | « procedure » obligatoire pour une audience. |  | [{\"value\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]\",\"label\":\"Divorce - JAF Lyon\"},{\"value\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-05-01 Appel - CA Lyon/_Procédure|Appel - CA Lyon]]\",\"label\":\"Appel - CA Lyon\"}]",
  "10 Dossiers/2026-014 Dupont c. Dupont/Agenda/2026-12-04 Audience - Mise en état.md | cles | Propriétés absentes : date, heure, juridiction, salle, objet, rappels, statut, renvoi_au. | {\"date\":null,\"heure\":null,\"juridiction\":null,\"salle\":null,\"objet\":null,\"rappels\":[],\"statut\":\"à venir\",\"renvoi_au\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Correspondance/2026-02-03 Courriel de X.md | acte | « acte » ne mène à aucune note ([[aucun]]). |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Correspondance/2026-02-03 Courriel de X.md | cles | Propriétés absentes : support, sens, date_reception, date_envoi, de, a, objet. | {\"support\":null,\"sens\":null,\"date_reception\":null,\"date_envoi\":null,\"de\":null,\"a\":[],\"objet\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Correspondance/2026-02-04 Courriel de Y.md | acte | « acte » pointe vers une note qui n'est pas un acte (2026-01-20 RDV). |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Correspondance/2026-02-04 Courriel de Y.md | cles | Propriétés absentes : support, sens, date_reception, date_envoi, de, a, objet. | {\"support\":null,\"sens\":null,\"date_reception\":null,\"date_envoi\":null,\"de\":null,\"a\":[],\"objet\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Correspondance/2026-02-05 Courriel de Z.md | acte | « acte » pointe vers un acte d'un autre dossier. |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Correspondance/2026-02-05 Courriel de Z.md | cles | Propriétés absentes : support, sens, date_reception, date_envoi, de, a, objet. | {\"support\":null,\"sens\":null,\"date_reception\":null,\"date_envoi\":null,\"de\":null,\"a\":[],\"objet\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Notes/2026-01-20 RDV.md | dossier | « dossier » vide. | {\"dossier\":\"[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]\"} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Notes/2026-01-20 RDV.md | cles | Propriétés absentes : date, participants. | {\"date\":null,\"participants\":[]} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Notes/2026-01-21 Appel.md | dossier | « dossier » pointe vers une note qui n'est pas un dossier (2026-01-20 RDV). | {\"dossier\":\"[[2026-014 Dupont c. Dupont/_Dossier|2026-014]]\"} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Notes/2026-01-21 Appel.md | cles | Propriétés absentes : date, participants. | {\"date\":null,\"participants\":[]} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret/_Piece.md | fichier_principal | « fichier_principal » vide : choisis le fichier communiqué (en général le PDF). | {\"fichier_principal\":\"[[10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret/Livret.pdf|Livret.pdf]]\"} | [{\"value\":\"[[10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret/Livret.pdf|Livret.pdf]]\",\"label\":\"Livret.pdf\"}]",
  "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret/_Piece.md | cles | Propriétés absentes : partie, description, date_document. | {\"partie\":null,\"description\":null,\"date_document\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2019 Bulletin/_Piece.md | fichier_principal | « fichier_principal » ne désigne pas un fichier de ce dossier ([[10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret/Livret.pdf|Livret.pdf]]). |  | [{\"value\":\"[[10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2019 Bulletin/b.pdf|b.pdf]]\",\"label\":\"b.pdf\"}]",
  "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2019 Bulletin/_Piece.md | echeance | « echeance » pointe vers une note qui n'est pas une échéance (2026-01-20 RDV). |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2019 Bulletin/_Piece.md | cles | Propriétés absentes : partie, description, date_document. | {\"partie\":null,\"description\":null,\"date_document\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2020 Acte/_Piece.md | echeance | « echeance » ne mène à aucune note ([[pas là]]). |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/2020 Acte/_Piece.md | cles | Propriétés absentes : partie, description, date_document. | {\"partie\":null,\"description\":null,\"date_document\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/Sous/Deep/_Piece.md | emplacement | Une pièce est une note « _Piece.md » dans son propre dossier : Pièces/<AAAA-MM-JJ Description>/_Piece.md. |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Pièces/Sous/Deep/_Piece.md | cles | Propriétés absentes : partie, description, date_document, fichier_principal. | {\"partie\":null,\"description\":null,\"date_document\":null,\"fichier_principal\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure.md | cles | Propriétés absentes : nature, juridiction, chambre, numero_rg, role_client, avocat_adverse, date_saisine, acte_introductif, procedure_parente, statut, date_decision, decision. | {\"nature\":null,\"juridiction\":null,\"chambre\":null,\"numero_rg\":null,\"role_client\":null,\"avocat_adverse\":null,\"date_saisine\":null,\"acte_introductif\":null,\"procedure_parente\":null,\"statut\":\"en cours\",\"date_decision\":null,\"decision\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/Autre note.md | procedure | « procedure » ≠ procédure où se trouve la note (2026-02-20 Divorce - JAF Lyon). | {\"procedure\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]\"} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/Autre note.md | cles | Propriétés absentes : date, participants. | {\"date\":null,\"participants\":[]} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/autre.md | emplacement | Note de type « procedure » ailleurs que Procédures/<procédure>/_Procédure.md. |  | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/autre.md | cles | Propriétés absentes : nature, juridiction, chambre, numero_rg, role_client, avocat_adverse, date_saisine, acte_introductif, procedure_parente, statut, date_decision, decision. | {\"nature\":null,\"juridiction\":null,\"chambre\":null,\"numero_rg\":null,\"role_client\":null,\"avocat_adverse\":null,\"date_saisine\":null,\"acte_introductif\":null,\"procedure_parente\":null,\"statut\":\"en cours\",\"date_decision\":null,\"decision\":null} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/Notes de procédure.md | procedure | Note rangée dans une procédure mais « procedure » vide. | {\"procedure\":\"[[2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure|Divorce - JAF Lyon]]\"} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Procédures/2026-02-20 Divorce - JAF Lyon/Notes de procédure.md | cles | Propriétés absentes : date, participants. | {\"date\":null,\"participants\":[]} | ",
  "10 Dossiers/2026-014 Dupont c. Dupont/Procédures/2026-05-01 Appel - CA Lyon/_Procédure.md | cles | Propriétés absentes : nature, juridiction, chambre, numero_rg, role_client, avocat_adverse, date_saisine, acte_introductif, procedure_parente, statut, date_decision, decision. | {\"nature\":null,\"juridiction\":null,\"chambre\":null,\"numero_rg\":null,\"role_client\":null,\"avocat_adverse\":null,\"date_saisine\":null,\"acte_introductif\":null,\"procedure_parente\":null,\"statut\":\"en cours\",\"date_decision\":null,\"decision\":null} | ",
  "10 Dossiers/2026-015 Martin c. Martin/_Dossier.md | cles | Propriétés absentes : matiere, statut, intitule, avocat_charge, client, clients_associes, partie_adverse, avocat_adverse, autres_adverses, tiers, ouverture, mode_honoraires, cote_archive. | {\"matiere\":null,\"statut\":\"ouvert\",\"intitule\":null,\"avocat_charge\":null,\"client\":null,\"clients_associes\":[],\"partie_adverse\":null,\"avocat_adverse\":null,\"autres_adverses\":[],\"tiers\":[],\"ouverture\":null,\"mode_honoraires\":null,\"cote_archive\":null} | ",
  "10 Dossiers/2026-015 Martin c. Martin/Actes/2026-01-02 Assignation (nous)/_Acte.md | cles | Propriétés absentes : nature, partie, numero, date, date_communication, mode_communication. | {\"nature\":null,\"partie\":null,\"numero\":null,\"date\":null,\"date_communication\":null,\"mode_communication\":null} | ",
  "10 Dossiers/2026-015 Martin c. Martin/Pièces/2017 X/_Piece.md | cles | Propriétés absentes : partie, description, date_document, fichier_principal. | {\"partie\":null,\"description\":null,\"date_document\":null,\"fichier_principal\":null} | ",
  "10 Dossiers/2026-015 Martin c. Martin/Procédures/2026-01-01 Fond - TJ/_Procédure.md | cles | Propriétés absentes : nature, juridiction, chambre, numero_rg, role_client, avocat_adverse, date_saisine, acte_introductif, procedure_parente, statut, date_decision, decision. | {\"nature\":null,\"juridiction\":null,\"chambre\":null,\"numero_rg\":null,\"role_client\":null,\"avocat_adverse\":null,\"date_saisine\":null,\"acte_introductif\":null,\"procedure_parente\":null,\"statut\":\"en cours\",\"date_decision\":null,\"decision\":null} | ",
  "30 Agenda Cabinet/2026-12-10 Échéance - TVA.md | dossier | Note du cabinet rattachée à un dossier : déplace-la dans ce dossier, ou vide « dossier ». |  | ",
  "30 Agenda Cabinet/2026-12-10 Échéance - TVA.md | cles | Propriétés absentes : procedure, date, point_de_depart, criticite, rappels, statut, fait_le. | {\"procedure\":null,\"date\":null,\"point_de_depart\":null,\"criticite\":\"importante\",\"rappels\":[],\"statut\":\"à faire\",\"fait_le\":null} | ",
  "30 Agenda Cabinet/2026-12-11 Audience - Erreur.md | type | type « audience » ne correspond pas à l'emplacement (attendu : echeance) : change le type ou déplace la note. Une audience relève toujours d'une procédure. |  | [{\"value\":\"echeance\",\"label\":\"echeance\"}]",
];

test("avocat_adverse (dossier, procédure) : fiche liée sans barreau → signalée ; avec barreau ou sans lien → rien", () => {
  const F = "10 Dossiers/2026-020 Roux c. Roux";
  const G = "10 Dossiers/2026-021 Blanc c. Blanc";
  const PR = `${F}/Procédures/2026-03-01 Divorce - JAF Lyon`;
  const v = fakeVault({
    ["40 Personnes/Avocats/Me Martin.md"]: { fm: { type: "personne", role: "avocat", civilite: "Maître", prenom: "Paul", nom: "MARTIN", barreau: "" } },
    ["40 Personnes/Avocats/Me Durand.md"]: { fm: { type: "personne", role: "avocat", civilite: "Maître", prenom: "Anne", nom: "DURAND", barreau: "Lyon" } },
    [`${F}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-020", avocat_adverse: "[[Me Martin]]" } },
    [`${PR}/_Procédure.md`]: { fm: { type: "procedure", dossier: `[[${F}/_Dossier|2026-020]]`, avocat_adverse: "[[Me Martin]]" } },
    [`${G}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-021", avocat_adverse: "[[Me Durand]]" } },
  }).app;
  const found = checkLinks(v, { ...DEFAULT_SETTINGS }).filter((a) => a.key === "avocat_adverse_barreau");
  assert.deepEqual(found.map((a) => a.file.path).sort(), [`${F}/_Dossier.md`, `${PR}/_Procédure.md`].sort());
  assert.ok(found[0].message.includes("Me Martin") && found[0].message.includes("barreau"));
  assert.ok(found.every((a) => a.fixIn?.path === "40 Personnes/Avocats/Me Martin.md"), "correction dans la fiche de l'avocat (lien)");
});

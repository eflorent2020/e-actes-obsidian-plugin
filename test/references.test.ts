import { test } from "node:test";
import * as assert from "node:assert/strict";
import { ArticleRef, DecisionRef, articleNum, citedDate, extractReferences, fold } from "../src/references/parse";

const arts = (t: string) => extractReferences(t).filter((r): r is ArticleRef => r.kind === "article").map((r) => `${r.num} ${r.code}`);
const decs = (t: string) => extractReferences(t).filter((r): r is DecisionRef => r.kind === "decision");

test("références : texte replié de même longueur (positions communes)", () => {
  const t = "Arrêt « Cass. 2e civ. » du 1er février, l’Œuvre été";
  assert.equal(fold(t).length, t.length);
  assert.equal(fold("Févr. Été Ç"), "fevr. ete c");
  assert.equal(articleNum("l. 1132-1"), "L1132-1");
  assert.equal(articleNum("r.4624-42"), "R4624-42");
  assert.equal(articleNum("1240"), "1240");
});

test("références : articles — abréviations, noms complets, préfixes L/R/D, listes", () => {
  assert.deepEqual(arts("en application de l'art. 1240 C. civ., le défendeur"), ["1240 Code civil"]);
  assert.deepEqual(arts("l'article L. 1132-1 du Code du travail"), ["L1132-1 Code du travail"]);
  assert.deepEqual(arts("les articles 1103 et 1104 du code civil"), ["1103 Code civil", "1104 Code civil"]);
  assert.deepEqual(arts("au titre de l'article 700 du code de procédure civile"), ["700 Code de procédure civile"], "pas confondu avec « code civil »");
  assert.deepEqual(arts("art. 700 CPC"), ["700 Code de procédure civile"]);
  assert.deepEqual(arts("C. civ., art. 1240"), ["1240 Code civil"], "code avant l'article");
  assert.deepEqual(arts("article R.4624-42 du code du travail"), ["R4624-42 Code du travail"]);
  assert.deepEqual(arts("articles L. 431-2 et L. 441-2 du code de la sécurité sociale"), ["L431-2 Code de la sécurité sociale", "L441-2 Code de la sécurité sociale"]);
  assert.deepEqual(arts("art. 1240, al. 2, C. civ."), ["1240 Code civil"], "alinéa ignoré");
  assert.deepEqual(arts("l'article 1240 et suivants du Code civil"), ["1240 Code civil"]);
  assert.deepEqual(arts("art. 9 CPC ; art. 6 CEDH"), ["9 Code de procédure civile", "6 null"], "texte inconnu : code null");
  assert.deepEqual(arts("l'article 3 de la loi du 6 juillet 1989"), ["3 null"]);
  assert.deepEqual(arts("art. L. 3121-1 C. trav. et art. 1240 C. civ."), ["L3121-1 Code du travail", "1240 Code civil"]);
  assert.deepEqual(arts("Pas d'article ici, ni d'artiste 12."), []);
});

test("références : articles cités plusieurs fois comptés une seule fois", () => {
  const r = extractReferences("art. 1240 C. civ. … puis l'article 1240 du code civil") as ArticleRef[];
  assert.equal(r.length, 1);
  assert.equal(r[0].count, 2);
});

test("références : dates citées (texte, abrégées, numériques, « 1er »)", () => {
  assert.equal(citedDate(fold("23 janv. 2020")), "2020-01-23");
  assert.equal(citedDate(fold("1er février 2019")), "2019-02-01");
  assert.equal(citedDate(fold("8 oct. 2014")), "2014-10-08");
  assert.equal(citedDate(fold("12/05/2021")), "2021-05-12");
  assert.equal(citedDate(fold("n° 18-19.080")), undefined);
});

test("références : Cour de cassation — chambre, date, numéro de pourvoi", () => {
  const [a] = decs("V. Cass. 2e civ., 23 janv. 2020, n° 18-19.080, publié.");
  assert.deepEqual({ court: a.court, number: a.number, chamber: a.chamber, date: a.date }, { court: "cc", number: "18-19.080", chamber: "civ2", date: "2020-01-23" });
  assert.equal(a.raw, "Cass. 2e civ., 23 janv. 2020, n° 18-19.080");
  const chambers = (t: string) => decs(t).map((d) => d.chamber);
  assert.deepEqual(chambers("Soc., 8 oct. 2014, n° 13-11.789"), ["soc"]);
  assert.deepEqual(chambers("Civ. 1re, 12/05/2021, pourvoi n° 19-20.123"), ["civ1"]);
  assert.deepEqual(chambers("Cass. com., 3 mars 2021, n°19-13.533"), ["comm"]);
  assert.deepEqual(chambers("Crim. 5 janv. 2022, n° 21-80.000"), ["cr"]);
  assert.deepEqual(chambers("Cass. ass. plén., 2 avr. 2021, n° 19-18.814"), ["pl"]);
  assert.deepEqual(chambers("Cass. ch. mixte, 21 juill. 2023, n° 20-10.763"), ["mi"]);
  assert.deepEqual(chambers("n° 18-19.080"), [undefined], "numéro seul : chambre inconnue");
  assert.equal(decs("pourvoi n° 1819080")[0]?.number, undefined, "sans tiret : non reconnu (trop ambigu)");
  assert.equal(decs("n° 18-19080")[0].number, "18-19.080", "point facultatif");
});

test("références : plusieurs décisions dans une phrase, chacune avec sa chambre et sa date", () => {
  const d = decs("(Soc., 8 oct. 2014, n° 13-11.789 ; Civ. 2e, 23 janv. 2020, n° 18-19.080)");
  assert.deepEqual(d.map((x) => [x.number, x.chamber, x.date]), [
    ["13-11.789", "soc", "2014-10-08"],
    ["18-19.080", "civ2", "2020-01-23"],
  ]);
});

test("références : texte sur plusieurs lignes, citations entre parenthèses (régression : début de citation)", () => {
  const text = "DISCUSSION\nSur la faute.\nEn application de l'article L. 452-1 du code de la sécurité sociale, la victime\npeut prétendre à réparation (Cass. 2e civ., 22 janv. 2015, n° 14-10.584, publié).\nLa déclaration tardive n'y fait pas obstacle (Soc., 23 janv. 2020, n° 18-19.080).";
  const d = decs(text);
  assert.deepEqual(d.map((x) => [x.raw, x.chamber, x.date]), [
    ["Cass. 2e civ., 22 janv. 2015, n° 14-10.584", "civ2", "2015-01-22"],
    ["Soc., 23 janv. 2020, n° 18-19.080", "soc", "2020-01-23"],
  ]);
});

test("références : ECLI seul, ou rattaché au numéro de la même citation", () => {
  const alone = decs("ECLI:FR:CCASS:2020:C200085");
  assert.deepEqual([alone[0].court, alone[0].ecli, alone[0].number], ["cc", "ECLI:FR:CCASS:2020:C200085", undefined]);
  const both = decs("Cass. 2e civ., 23 janv. 2020, n° 18-19.080, ECLI:FR:CCASS:2020:C200085");
  assert.equal(both.length, 1);
  assert.equal(both[0].ecli, "ECLI:FR:CCASS:2020:C200085");
  assert.equal(both[0].number, "18-19.080");
});

test("références : cour d'appel (la cour est nécessaire), Conseil d'État", () => {
  const [ca] = decs("CA Toulouse, 20 oct. 2023, n° 22/01234");
  assert.deepEqual([ca.court, ca.location, ca.number, ca.date], ["ca", "ca_toulouse", "22/01234", "2023-10-20"]);
  assert.equal(decs("cour d'appel d'Aix-en-Provence, 3 mai 2022, RG n° 21/04567")[0].location, "ca_aix_provence");
  assert.deepEqual(decs("notre dossier RG 26/01234 devant le JAF"), [], "RG sans cour d'appel : pas une citation");
  const [ce] = decs("CE, 10 févr. 2020, n° 423456");
  assert.deepEqual([ce.court, ce.number, ce.date], ["ce", "423456", "2020-02-10"]);
});

test("références : pas de faux positifs sur les dates, montants, téléphones, articles", () => {
  assert.deepEqual(decs("le 23/01/2020, la somme de 12 345,67 €, tél. 04 78 12-34-56, art. L. 1132-1"), []);
});

import { referenceDate, verifyTarget } from "../src/references/target";

test("vérification (bac à sable) : acte ou pièce désigné par son dossier ou un fichier qu'il contient", () => {
  assert.deepEqual(verifyTarget("Actes/2026-03-12 Conclusions n°1 (nous)"), { kind: "acte", note: "Actes/2026-03-12 Conclusions n°1 (nous)/_Acte.md", name: "2026-03-12 Conclusions n°1 (nous)" });
  assert.equal(verifyTarget("Procédures/2026-02-20 Divorce - JAF Lyon/Actes/2026-03-12 Conclusions n°1 (nous)/Bordereau des pièces.md")?.note, "Procédures/2026-02-20 Divorce - JAF Lyon/Actes/2026-03-12 Conclusions n°1 (nous)/_Acte.md");
  assert.deepEqual(verifyTarget("Pièces/2024-05-02 Jugement (adverse)/_Piece.md"), { kind: "piece", note: "Pièces/2024-05-02 Jugement (adverse)/_Piece.md", name: "2024-05-02 Jugement (adverse)" });
  assert.equal(verifyTarget("Actes"), null, "le dossier Actes/ lui-même");
  assert.equal(verifyTarget("Notes/2026-01-20 Rendez-vous.md")?.kind, "note", "une note de Notes/ : oui (2026-12-15)");
  assert.equal(verifyTarget("_Dossier.md"), null);
});

test("vérification (bac à sable) : date de référence — date de l'acte, date du document de la pièce", () => {
  assert.deepEqual(referenceDate({ date: "2026-03-12" }, "acte"), { date: "2026-03-12", origin: "date de l'acte" });
  assert.deepEqual(referenceDate({ date_document: "2024-05-02T00:00" }, "piece"), { date: "2024-05-02", origin: "date de la pièce" });
  assert.equal(referenceDate({ date: "" }, "acte"), null);
  assert.equal(referenceDate(undefined, "piece"), null);
});

test("références : note du sous-dossier Notes (date de la note : propriété, sinon en tête du nom)", () => {
  assert.deepEqual(verifyTarget("Notes/2026-12-10 Recherche prestation compensatoire.md"), { kind: "note", note: "Notes/2026-12-10 Recherche prestation compensatoire.md", name: "2026-12-10 Recherche prestation compensatoire" });
  assert.equal(verifyTarget("Notes"), null, "le dossier Notes lui-même");
  assert.equal(verifyTarget("Notes/scan.pdf"), null, "pas une note Markdown");
  assert.equal(verifyTarget("Pièces/2024-05-02 Jugement/Notes/x.md")?.kind, "note", "le dernier niveau fait foi");
  assert.deepEqual(referenceDate({}, "note", "2026-12-10 Recherche"), { date: "2026-12-10", origin: "date de la note" });
  assert.deepEqual(referenceDate({ date: "2026-01-05" }, "note", "2026-12-10 Recherche"), { date: "2026-01-05", origin: "date de la note" });
  assert.equal(referenceDate({}, "note", "Recherche"), null);
});

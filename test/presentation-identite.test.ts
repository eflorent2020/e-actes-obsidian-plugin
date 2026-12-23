import { test } from "node:test";
import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { fillLine, fillPartXml, fillPresentationDocx, fillSignatureNote, identiteFromFiche, signatureFromFiche } from "../src/presentation-identite";

const FICHE = { civilite: "Maître", prenom: "Jeanne", nom: "Martin", cabinet: "Cabinet Martin & Associés", adresse: "3 quai Saint-Antoine", code_postal: 6000, ville: "Nice", barreau: "Nice", telephone: "04 93 00 00 00", email: "contact@martin.fr", site_internet: "https://www.martin-avocat.fr/", siret: "529 672 735 00012" };

test("identiteFromFiche : raison sociale, adresse complète, site sans protocole, SIREN du SIRET", () => {
  assert.deepEqual(identiteFromFiche(FICHE), { nomCabinet: "Cabinet Martin & Associés", adresse: "3 quai Saint-Antoine, 06000 Nice", barreau: "Nice", telephone: "04 93 00 00 00", courriel: "contact@martin.fr", site: "www.martin-avocat.fr", siren: "529672735" });
  assert.equal(identiteFromFiche({ civilite: "Maître", prenom: "Paul", nom: "DUPONT" }).nomCabinet, "Maître Paul DUPONT");
});

test("fillLine : variables remplacées, segments sans valeur retirés (toque, téléphone absent)", () => {
  const id = identiteFromFiche(FICHE);
  assert.equal(fillLine("Avocat au Barreau de [ville] · Toque [n°]", id), "Avocat au Barreau de Nice");
  assert.equal(fillLine("[Adresse du cabinet]  ·  Tél. [téléphone]  ·  SIREN [n°]", id), "3 quai Saint-Antoine, 06000 Nice  ·  Tél. 04 93 00 00 00  ·  SIREN 529672735");
  const sans = identiteFromFiche({ ...FICHE, telephone: "", site_internet: "" });
  assert.equal(fillLine("[Adresse du cabinet]  ·  Tél. [téléphone]  ·  [courriel]  ·  [site internet]", sans), "3 quai Saint-Antoine, 06000 Nice  ·  contact@martin.fr");
  assert.equal(fillLine("[Nom du cabinet]", id), "Cabinet Martin &amp; Associés", "échappé pour le XML");
});

test("fillPartXml : rien de générique → null ; sinon chaque <w:t> rempli", () => {
  const id = identiteFromFiche(FICHE);
  assert.equal(fillPartXml("<w:t>Cabinet Martin</w:t>", id), null);
  assert.equal(fillPartXml('<w:t xml:space="preserve">[Nom du cabinet]</w:t><w:t>Page </w:t>', id), '<w:t xml:space="preserve">Cabinet Martin &amp; Associés</w:t><w:t>Page </w:t>');
});

test("Standard.docx de départ : en-têtes et pieds remplis, corps intact ; second passage → null", async () => {
  const src = readFileSync("src/vault-init/templates/Standard.docx");
  const out = await fillPresentationDocx(src, identiteFromFiche(FICHE));
  assert.ok(out);
  const zip = await JSZip.loadAsync(out);
  const header = await zip.file("word/header3.xml")!.async("string");
  assert.match(header, /Cabinet Martin &amp; Associés/);
  assert.match(header, /Avocat au Barreau de Nice</);
  assert.doesNotMatch(header, /\[(Nom du cabinet|ville|n°)\]/);
  const body = await zip.file("word/document.xml")!.async("string");
  assert.match(body, /\[Titre du document\]/, "texte d'exemple du corps conservé");
  assert.equal(await fillPresentationDocx(out, identiteFromFiche(FICHE)), null, "déjà personnalisé");
});

test("signature des courriels : lignes de la fiche, sans ligne vide ; modèle générique remplacé, personnalisé gardé", () => {
  assert.equal(
    signatureFromFiche(FICHE),
    "**Maître Jeanne Martin**  \nCabinet Martin & Associés  \nAvocat au Barreau de Nice  \n3 quai Saint-Antoine, 06000 Nice  \nTél. : 04 93 00 00 00 | Courriel : contact@martin.fr  \nwww.martin-avocat.fr"
  );
  assert.equal(signatureFromFiche({ prenom: "Paul", nom: "DUPONT", email: "p@d.fr" }), "**Maître Paul DUPONT**  \nCourriel : p@d.fr");
  const modele = readFileSync("src/vault-init/templates/Signature.md", "utf8");
  const out = fillSignatureNote(modele, FICHE);
  assert.ok(out);
  assert.ok(out.startsWith("---\ntype: documentation\n---\n%%"), "propriétés et commentaire gardés");
  assert.match(out, /%%\n\*\*Maître Jeanne Martin\*\*/);
  assert.doesNotMatch(out, /Prénom NOM|Adresse du cabinet/);
  assert.equal(fillSignatureNote(out, FICHE), null, "déjà personnalisée");
});

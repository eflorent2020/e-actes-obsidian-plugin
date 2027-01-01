import { test } from "node:test";
import * as assert from "node:assert/strict";
import { AnonManifest, buildManifestNote, newKdf, deriveKeys, seal } from "../src/anonymisation/core";
import {
  CarteRelais,
  CopieOuverte,
  choisirCopie,
  cleNom,
  desanonymiser,
  jetonsDepuisMappings,
  noteAvecDico,
  ouvrirCopie,
  reanonymiser,
  restituerRelais,
  surTexte,
} from "../src/anonymisation/relais-bodacc";

const SID = "k3f9";

/** Une copie « 2025-022 DUP_1 c. MAR_2 - anonymisé » : carte chiffrée avec son dictionnaire du relais. */
async function copie(root = "15 Bac à sable/2025-022 DUP_1 c. MAR_2 - anonymisé", withRelais = true): Promise<{ note: string; cle: Uint8Array }> {
  const kdf = newKdf();
  const k = await deriveKeys("mot de passe", kdf);
  const carte: CarteRelais = { source: "10 Dossiers/2025-022 Dupont c. Martin", fichiers: [], variantes: {} };
  if (withRelais)
    carte.relais = {
      jetons: jetonsDepuisMappings(
        [
          { placeholder: `[PERSON_${SID}_1]`, original: "Jeanne DUPONT" },
          { placeholder: `[PERSON_${SID}_2]`, original: "Paul MARTIN" },
          { placeholder: `[EMAIL_${SID}_1]`, original: "paul@exemple.fr" },
        ],
        SID,
        { [`[PERSON_${SID}_2_2]`]: "MARTIN" }
      ),
      noms: {},
      refs: {},
      archive: "x",
    };
  const m: AnonManifest = {
    format: 5, dateAnonymisation: "2027-01-01T10:00:00+01:00", session: SID, langue: "fr", moteur: "test", numeroDossier: "2025-022",
    nombreFichiers: 0, nombreRemplacements: 0, kdf, archive: "AAAA", carte: seal(carte, k.carte),
  };
  void root;
  return { note: buildManifestNote(m), cle: k.carte };
}

async function ouverte(root = "15 Bac à sable/2025-022 DUP_1 c. MAR_2 - anonymisé"): Promise<CopieOuverte> {
  const { note, cle } = await copie(root);
  const c = ouvrirCopie(root, note, cle);
  assert.ok(c);
  return c;
}

test("relais BODACC : jetons affichés exportés de la session (personnes et variantes seulement)", () => {
  const j = jetonsDepuisMappings(
    [
      { placeholder: `[PERSON_${SID}_1]`, original: "Jeanne DUPONT" },
      { placeholder: `[PERSON_${SID}_2]`, original: "Paul MARTIN" },
      { placeholder: `[PHONE_${SID}_1]`, original: "06 00 00 00 00" },
      { placeholder: `[PERSON_autre_3]`, original: "Hors session" },
    ],
    SID,
    { [`[PERSON_${SID}_2_2]`]: "MARTIN", [`[PERSON_${SID}_9_2]`]: "Sans base" }
  );
  assert.deepEqual(j, { JDU_1: "Jeanne DUPONT", PMA_2: "Paul MARTIN", PMA_2b: "MARTIN" });
});

test("relais BODACC : copie ouverte avec sa clé, refusée sans dictionnaire ou avec une autre clé", async () => {
  const { note, cle } = await copie();
  assert.ok(ouvrirCopie("c", note, cle));
  const autre = await copie();
  assert.equal(ouvrirCopie("c", note, autre.cle), null, "mauvaise clé");
  const sans = await copie("c", false);
  assert.equal(ouvrirCopie("c", sans.note, sans.cle), null, "copie sans dictionnaire du relais");
  assert.equal(ouvrirCopie("c", "pas une note", cle), null);
});

test("relais BODACC : jetons → noms, références → identifiants, copie retirée, masquage demandé", async () => {
  const c = await ouverte();
  c.dico.refs["BODACC-1"] = "A202602384036";
  const r = desanonymiser({ nom: "JDU_1", departement: "84", copie: "2025-022", liste: ["PMA_2b"] }, c);
  assert.deepEqual(r, { args: { nom: "Jeanne DUPONT", departement: "84", liste: ["MARTIN"], masquer_personnes: true } });
  assert.deepEqual(desanonymiser({ id: "BODACC-1" }, c), { args: { id: "A202602384036", masquer_personnes: true } });
  const e = desanonymiser({ nom: "ZZZ_9" }, c);
  assert.ok("erreur" in e && e.erreur.includes("ZZZ_9"), "jeton inconnu : jamais d'appel");
});

test("relais BODACC : choix de la copie (argument, jetons cités, copie unique)", async () => {
  const a = await ouverte("15 Bac à sable/2025-022 DUP_1 c. MAR_2 - anonymisé");
  const b = await ouverte("15 Bac à sable/2025-031 LEF_1 - anonymisé");
  b.dico.jetons = { LEF_1: "Luc LEFEVRE" };
  assert.equal(choisirCopie([a, b], { copie: "2025-031" }), b);
  assert.equal(choisirCopie([a, b], { nom: "LEF_1" }), b);
  assert.equal(choisirCopie([a], { siren: "552032534" }), a);
  assert.match(choisirCopie([a, b], { siren: "552032534" }) as string, /argument « copie »/);
  assert.match(choisirCopie([a, b], { copie: "2025" }) as string, /Plusieurs copies/);
  assert.match(choisirCopie([], {}) as string, /Aucune copie/);
});

test("relais BODACC : réponse ré-anonymisée (marques, noms connus, nouveaux jetons et références stables)", async () => {
  const c = await ouverte();
  const rep = "1. ⟦P:DUPONT, Jeanne⟧ (CAVAILLON) — id : ⟦ID:A202602384036⟧\nMandataire : ⟦P:TEODORE Carole⟧ ; voir aussi Paul Martin.";
  const r = reanonymiser(rep, c);
  assert.equal(r.texte, "1. JDU_1 (CAVAILLON) — id : BODACC-1\nMandataire : TCA_B1 ; voir aussi PMA_2.");
  assert.ok(r.change);
  assert.deepEqual(c.dico.noms, { TCA_B1: "TEODORE Carole" });
  assert.deepEqual(c.dico.refs, { "BODACC-1": "A202602384036" });
  const again = reanonymiser("⟦P:Carole TEODORE⟧ ⟦ID:A202602384036⟧", c);
  assert.equal(again.texte, "TCA_B1 BODACC-1", "même personne, même annonce : mêmes jetons");
  assert.equal(again.change, false);
  assert.equal(cleNom("DUPONT, Jeanne"), cleNom("Jeanne Dupont"));
});

test("relais BODACC : dictionnaire enregistré dans la note, restitué dans le dossier", async () => {
  const { note, cle } = await copie();
  const c = ouvrirCopie("r", note, cle)!;
  reanonymiser("⟦P:TEODORE Carole⟧ ⟦ID:A1⟧", c);
  const c2 = ouvrirCopie("r", noteAvecDico(c), cle)!;
  assert.deepEqual(c2.dico.noms, { TCA_B1: "TEODORE Carole" });
  assert.equal(restituerRelais("Voir BODACC-1 : TCA_B1, et JDU_1.", c2.dico), "Voir A1 : TEODORE Carole, et JDU_1.");
  assert.equal(restituerRelais("inchangé", undefined), "inchangé");
});

test("relais BODACC : texte des réponses MCP (chaîne, blocs, résultat d'OpenCode)", () => {
  const up = (s: string) => s.toUpperCase();
  assert.equal(surTexte("a", up), "A");
  assert.deepEqual(surTexte([{ type: "text", text: "a" }, { type: "image", data: "x" }], up), [{ type: "text", text: "A" }, { type: "image", data: "x" }]);
  assert.deepEqual(surTexte({ output: "a", content: [{ type: "text", text: "b" }], metadata: { x: 1 } }, up), { output: "A", content: [{ type: "text", text: "B" }], metadata: { x: 1 } });
});

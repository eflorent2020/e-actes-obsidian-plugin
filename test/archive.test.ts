import { test } from "node:test";
import * as assert from "node:assert/strict";
import { archiveZipPath, parseManifest, personsToRemove, restoreTargets, setStatut } from "../src/archive";

// « Archiver … » (src/archive.ts) : chemin du zip, fiches de personnes supprimées, statut clos dans l'archive.

const CASE = "10 Dossiers/2026-014 Dupont c. Dupont";
const P = (n: string) => `40 Personnes/Clients/${n}.md`;
const links = (o: Record<string, string[]>) => new Map(Object.entries(o).map(([k, v]) => [k, new Set(v)]));

test("archiveZipPath : 70 Archives/Dossiers/<année>/<dossier>.zip", () => {
  assert.equal(archiveZipPath("70 Archives", "2026", "2026-014 Dupont c. Dupont"), "70 Archives/Dossiers/2026/2026-014 Dupont c. Dupont.zip");
});

test("personsToRemove : liée seulement depuis le dossier → supprimée ; liée ailleurs → gardée", () => {
  const l = links({ [P("A")]: [`${CASE}/_Dossier.md`, `${CASE}/Notes/x.md`], [P("B")]: [`${CASE}/_Dossier.md`, "10 Dossiers/2026-020 Autre/_Dossier.md"] });
  assert.deepEqual(personsToRemove([P("A"), P("B")], l, CASE), [P("A")]);
});

test("personsToRemove : fiches qui ne se lient qu'entre elles partent ensemble ; un lien depuis une fiche gardée garde", () => {
  // A ↔ B seulement entre elles (et le dossier) : supprimées ; C liée ailleurs garde D, qu'elle lie
  const l = links({
    [P("A")]: [`${CASE}/_Dossier.md`, P("B")],
    [P("B")]: [`${CASE}/_Dossier.md`, P("A")],
    [P("C")]: [`${CASE}/_Dossier.md`, "30 Agenda Cabinet/rdv.md"],
    [P("D")]: [`${CASE}/_Dossier.md`, P("C"), P("D")],
  });
  assert.deepEqual(personsToRemove([P("A"), P("B"), P("C"), P("D")], l, CASE), [P("A"), P("B")]);
});

test("personsToRemove : fiche protégée (avocat par défaut) jamais supprimée, et elle garde ce qu'elle lie", () => {
  const av = "40 Personnes/Avocats/Me X.md";
  const l = links({ [av]: [`${CASE}/_Dossier.md`], [P("A")]: [`${CASE}/_Dossier.md`, av] });
  assert.deepEqual(personsToRemove([av, P("A")], l, CASE, new Set([av])), []);
  // dossier voisin au nom préfixe : « …Dupont bis » n'est pas dans le dossier
  assert.deepEqual(personsToRemove([P("A")], links({ [P("A")]: [`${CASE} bis/_Dossier.md`] }), CASE), []);
});

test("setStatut : statut remplacé, ajouté s'il manque ; sans frontmatter inchangé", () => {
  assert.equal(setStatut("---\ntype: dossier\nstatut: ouvert\n---\n# Titre\n", "clos"), "---\ntype: dossier\nstatut: clos\n---\n# Titre\n");
  assert.equal(setStatut("---\ntype: dossier\n---\ncorps", "clos"), "---\ntype: dossier\nstatut: clos\n---\ncorps");
  assert.equal(setStatut("---\nstatut: clos\n---", "en attente"), "---\nstatut: en attente\n---");
  assert.equal(setStatut("# pas de propriétés\nstatut: ouvert\n", "clos"), "# pas de propriétés\nstatut: ouvert\n");
});

test("restoreTargets : fichiers du dossier et fiches .md de 40 Personnes ; le reste ignoré, chemins dangereux refusés", () => {
  const t = restoreTargets(
    ["archive.json", `${CASE}/_Dossier.md`, `${CASE}/Pièces/01/scan.pdf`, P("A"), "40 Personnes/Clients/photo.jpg", "../evil.md", `${CASE}/../../x.md`, "/etc/passwd", "60 Documentation/x.md", `${CASE} bis/y.md`],
    CASE,
    "10 Dossiers",
    "40 Personnes"
  )!;
  assert.deepEqual(t.caseFiles, [`${CASE}/_Dossier.md`, `${CASE}/Pièces/01/scan.pdf`]);
  assert.deepEqual(t.persons, [P("A")]);
  assert.deepEqual(t.rejected, ["40 Personnes/Clients/photo.jpg", "../evil.md", `${CASE}/../../x.md`, "/etc/passwd", "60 Documentation/x.md", `${CASE} bis/y.md`]);
});

test("restoreTargets : dossier d'origine hors 10 Dossiers, imbriqué ou dangereux → null", () => {
  for (const d of ["40 Personnes/X", "10 Dossiers", "10 Dossiers/A/B", "10 Dossiers/..", "../10 Dossiers/A"]) assert.equal(restoreTargets([], d, "10 Dossiers", "40 Personnes"), null, d);
});

test("parseManifest : archive.json d'un dossier, sinon null", () => {
  assert.equal(parseManifest(JSON.stringify({ version: 1, dossier: CASE, fichiers: 2, personnes: [] }))?.dossier, CASE);
  for (const t of [null, "", "pas du json", "{}", JSON.stringify({ dossier: CASE })]) assert.equal(parseManifest(t), null);
});

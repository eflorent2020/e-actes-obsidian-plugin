import { test } from "node:test";
import * as assert from "node:assert/strict";
import { acteSeeds, matiereSeeds } from "../src/catalogue-seeds";
import { CATALOGUES, catalogueLink, parseCatalogueLinks } from "../src/catalogues";
import { MATIERES } from "../src/schema";
import { vaultSpec } from "../src/vault-init";
import { DEFAULT_SETTINGS } from "../src/settings";

test("matières de départ : une par valeur de MATIERES, avec une famille", () => {
  const m = matiereSeeds();
  assert.deepEqual(m.map((x) => x.code), MATIERES);
  assert.equal(m.find((x) => x.code === "divorce")!.libelle, "Divorce");
  assert.equal(m.find((x) => x.code === "saisie immobilière")!.famille, "Immobilier");
  assert.ok(m.every((x) => x.famille));
});

test("actes de départ : dédoublonnés, matières fusionnées, toutes connues", () => {
  const a = acteSeeds();
  const codes = a.map((x) => x.code.toLowerCase());
  assert.equal(new Set(codes).size, codes.length);
  const concl = a.find((x) => x.code === "Conclusions")!;
  assert.deepEqual(concl.matieres, ["divorce", "saisie immobilière"]);
  assert.ok(concl.description.startsWith("Présenter les demandes, les arguments juridiques"));
  assert.ok(a.every((x) => x.matieres.length && x.matieres.every((m) => MATIERES.includes(m))));
});

test("liens vers un catalogue : codes connus (casse ignorée), inconnus signalés", () => {
  const r = parseCatalogueLinks("Divorce, saisie immobilière ; divorce, foo", "60 Documentation/Matières", ["divorce", "saisie immobilière"]);
  assert.deepEqual(r.links, ["[[60 Documentation/Matières/divorce|divorce]]", "[[60 Documentation/Matières/saisie immobilière|saisie immobilière]]"]);
  assert.deepEqual(r.unknown, ["foo"]);
});

test("structure du coffre : matières et actes amorcés dans un dossier neuf, actes liés aux notes de matière", () => {
  const spec = vaultSpec({ ...DEFAULT_SETTINGS });
  const mat = spec.filter((i) => i.seedOf === "60 Documentation/Matières");
  const act = spec.filter((i) => i.seedOf === "60 Documentation/Actes");
  assert.equal(mat.length, MATIERES.length);
  assert.equal(act.length, acteSeeds().length);
  const assignation = act.find((i) => i.path === "60 Documentation/Actes/Assignation en divorce.md")!;
  assert.ok(assignation.content!.includes("type: type_acte"));
  assert.ok(assignation.content!.includes(`  - "${catalogueLink("60 Documentation/Matières", "divorce")}"`));
  // chaque lien d'acte vise une note de matière créée
  const matPaths = new Set(mat.map((i) => i.path.replace(/\.md$/, "")));
  for (const i of act) for (const m of i.content!.matchAll(/\[\[([^|\]]+)\|/g)) assert.ok(matPaths.has(m[1]), m[1]);
  // la note de matière liste ses actes en direct
  assert.ok(mat.find((i) => i.path.endsWith("/divorce.md"))!.content!.includes("## Actes\n```base"));
  assert.ok(CATALOGUES.find((c) => c.id === "matieres")!.linkedViews?.length);
  // la note d'acte type liste ses modèles en direct (lien facultatif acte_type des modèles)
  assert.ok(act.find((i) => i.path.endsWith("/Assignation en divorce.md"))!.content!.includes("## Modèles\n```base"));
  assert.ok(CATALOGUES.find((c) => c.id === "actes")!.linkedViews?.length);
});

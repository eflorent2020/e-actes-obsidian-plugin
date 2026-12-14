import { test } from "node:test";
import * as assert from "node:assert/strict";
import { acteSubjectLabel, pickActeFile } from "../src/mail";

test("correspondance depuis un acte : fichier propre de l'acte (même nom que son dossier, pas une note ni un projet)", () => {
  const f = (name: string) => ({ basename: name.replace(/\.[^.]+$/, ""), extension: name.split(".").pop()! });
  const acte = "2026-03-12 Conclusions n°1 (nous)";
  const files = [f("_Acte.md"), f("Bordereau des pièces.md"), f(`${acte} (projet).docx`), f(`${acte}.pdf`), f("annexe.pdf")];
  assert.equal(pickActeFile(acte, files)?.extension, "pdf");
  assert.equal(pickActeFile(acte, files)?.basename, acte);
  assert.equal(pickActeFile(acte, [f("_Acte.md"), f(`${acte} (projet).pdf`)]), null, "projet exporté : pas le fichier de l'acte");
  assert.equal(pickActeFile(acte, [f(`${acte}.md`)]), null, "une note : non");
});

test("correspondance depuis un acte : libellé de l'acte pour l'objet", () => {
  assert.equal(acteSubjectLabel("2026-03-12 Conclusions n°1 (nous)"), "Conclusions n°1");
  assert.equal(acteSubjectLabel("2026-05-07 Ordonnance sur mesures provisoires (juridiction)"), "Ordonnance sur mesures provisoires");
  assert.equal(acteSubjectLabel("Assignation"), "Assignation");
});

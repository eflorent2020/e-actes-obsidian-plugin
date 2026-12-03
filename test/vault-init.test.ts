import { test } from "node:test";
import * as assert from "node:assert/strict";
import { renderTemplate, vaultSpec } from "../src/vault-init";
import { DEFAULT_SETTINGS } from "../src/settings";

test("structure attendue : dossiers système, tableaux de bord, archives", () => {
  const paths = vaultSpec({ ...DEFAULT_SETTINGS }).map((i) => i.path);
  for (const p of [
    "00 A classer", "10 Dossiers", "20 Tableaux de bord/Agenda.base", "20 Tableaux de bord/Correspondance.base",
    "30 Agenda Cabinet", "40 Personnes/Avocats", "50 Juridictions", "60 Documentation/Modèles", "60 Documentation/Délais.md",
    "70 Archives/Dossiers", "70 Archives/Personnes/Clients", "70 Archives/Agenda Cabinet",
  ]) assert.ok(paths.includes(p), p);
  // parents avant enfants
  assert.ok(paths.indexOf("70 Archives") < paths.indexOf("70 Archives/Personnes/Clients"));
  assert.equal(new Set(paths).size, paths.length);
});

test("rien n'est créé DANS les archives à part des dossiers (règle 2)", () => {
  const files = vaultSpec({ ...DEFAULT_SETTINGS }).filter((i) => i.kind === "file" && i.path.startsWith("70 Archives"));
  assert.deepEqual(files, []);
});

test("modèles : dossiers renommés dans les réglages repris dans les tableaux de bord", () => {
  const s = { ...DEFAULT_SETTINGS, casesFolder: "10 Affaires", sidebarDashboard: "Bords/Agenda.base" };
  const spec = vaultSpec(s);
  const agenda = spec.find((i) => i.path === "Bords/Agenda.base")!;
  assert.match(agenda.content!, /file\.inFolder\("10 Affaires"\)/);
  assert.ok(!agenda.content!.includes("{{"));
  assert.ok(spec.some((i) => i.path === "Bords/Rôle.base"));
  assert.equal(renderTemplate("{{inconnu}} {{casesFolder}}", s), "{{inconnu}} 10 Affaires");
});

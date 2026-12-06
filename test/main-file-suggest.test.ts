import { test } from "node:test";
import * as assert from "node:assert/strict";
import { mainFileLink, mainFileQuery, mainFileTrigger } from "../src/ui/main-file-suggest";

test("mainFileTrigger : mode source (préfixe fichier_principal:) et panneau Propriétés (clé de la propriété)", () => {
  const line = "fichier_principal: [[ancien|alias]]";
  const t = mainFileTrigger(line, line.length, null);
  assert.equal(t?.query, "[[ancien|alias]]");
  assert.equal(t?.startCh, "fichier_principal: ".length);
  // panneau : la ligne ne contient que la valeur ; la clé vient du DOM
  assert.deepEqual(mainFileTrigger("[[ancien]]", 5, "fichier_principal"), { startCh: 0, query: "[[anc" });
  // autre propriété, ou ligne sans le préfixe : pas de suggestion
  assert.equal(mainFileTrigger("x", 1, "dossier"), null);
  assert.equal(mainFileTrigger("dossier: x", 10, null), null);
  assert.equal(mainFileTrigger("", 0, null), null);
});

test("mainFileLink : lien guillemeté en mode source (YAML), lien brut dans le panneau Propriétés", () => {
  assert.equal(mainFileLink("fichier_principal: x", "P/a.pdf", "a.pdf"), '"[[P/a.pdf|a.pdf]]"');
  assert.equal(mainFileLink("[[ancien]]", "P/a.pdf", "a.pdf"), "[[P/a.pdf|a.pdf]]");
});

test("mainFileQuery : requête nettoyée ([[ ]] et alias retirés, casse ignorée)", () => {
  assert.equal(mainFileQuery("[[2018-01-25 Livret|alias]]"), "2018-01-25 livret");
  assert.equal(mainFileQuery("Liv"), "liv");
  assert.equal(mainFileQuery(""), "");
});

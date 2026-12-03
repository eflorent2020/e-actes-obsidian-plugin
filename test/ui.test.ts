import { test } from "node:test";
import * as assert from "node:assert/strict";
import { casesFolderItems, reverseAlpha } from "../src/ui/case-view";
import { parseHideRules, shouldHide, OWN_MENU_SECTION } from "../src/ui/menu-hiding";
import { hiddenPathsCss, parseHiddenPaths } from "../src/ui/explorer-css";
import { folderIconFor } from "../src/ui/folder-icons";
import { DEFAULT_SETTINGS } from "../src/settings";

const folder = (name: string) => ({ file: { name, children: [] } });
const file = (name: string) => ({ file: { name } });
const names = (items: { file?: { name?: string } }[]) => items.map((i) => i.file?.name);

test("10 Dossiers : Z→A, dossiers avant fichiers, nombres comparés numériquement", () => {
  const items = [folder("2026-009 A"), file("note.md"), folder("2026-014 B"), folder("2025-120 C"), folder("2026-010 D")];
  assert.deepEqual(names(reverseAlpha(items)), ["2026-014 B", "2026-010 D", "2026-009 A", "2025-120 C", "note.md"]);
});

test("œil fermé : seulement le dossier ouvert (ou aucun), les fichiers restent", () => {
  const items = [folder("A"), folder("B"), file("f.md")];
  assert.deepEqual(names(casesFolderItems(items, false, undefined)), ["A", "B", "f.md"]);
  assert.deepEqual(names(casesFolderItems(items, false, "B")), ["B", "f.md"]);
  assert.deepEqual(names(casesFolderItems(items, true, null)), ["f.md"]);
});

test("clic droit : règles de masquage", () => {
  const r = parseHideRules("# commentaire\nSupprimer\nsection:Danger\n");
  assert.ok(shouldHide("supprimer ", undefined, r));
  assert.ok(shouldHide("Autre", "danger", r));
  assert.ok(!shouldHide("Renommer", "action", r));
  const all = parseHideRules("*");
  assert.ok(shouldHide("Renommer", "action", all));
  assert.ok(!shouldHide("Renommer", "action", all, false), "« * » ne s'applique pas au menu de l'éditeur");
  assert.ok(!shouldHide("Nouveau", OWN_MENU_SECTION, all), "notre section n'est jamais masquée");
});

test("fichiers masqués : chemins nettoyés, CSS échappé", () => {
  assert.deepEqual(parseHiddenPaths("/a/b/\n# x\n\n c.md "), ["a/b", "c.md"]);
  const css = hiddenPathsCss(['dir/"q".md']);
  assert.match(css, /data-path="dir\/\\"q\\"\.md"/);
});

test("icônes des dossiers racine (suivent les réglages)", () => {
  const s = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
  assert.deepEqual(folderIconFor("10 Dossiers", s), { icon: "briefcase", label: "Dossiers" });
  assert.deepEqual(folderIconFor("20 Tableaux de bord", s), { icon: "layout-dashboard", label: "Tableaux de bord" });
  assert.deepEqual(folderIconFor("99 Divers", s), { icon: "folder", label: "Divers" });
  assert.equal(folderIconFor("10 Dossiers/2026-014", s), null);
  assert.equal(folderIconFor("Sans numéro", s), null);
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { casesFolderItems, reverseAlpha } from "../src/ui/case-view";
import { parseHideRules, shouldHide, OWN_MENU_SECTION } from "../src/ui/menu-hiding";
import { hiddenPathsCss, parseHiddenPaths } from "../src/ui/explorer-css";
import { folderIconFor } from "../src/ui/folder-icons";
import { folderViews, folderViewsCss } from "../src/ui/folder-views";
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

test("dossiers vue des catalogues : contenu, flèche et .base masqués ; suivent les réglages", () => {
  const pairs = (s: typeof DEFAULT_SETTINGS) => folderViews(s).map(([d, b, c]) => [d, b, c.id]);
  assert.deepEqual(pairs({ ...DEFAULT_SETTINGS }), [
    ["60 Documentation/Actions", "60 Documentation/Actions.base", "actions"],
    ["60 Documentation/Délais", "60 Documentation/Délais.base", "delais"],
    ["60 Documentation/Matières", "60 Documentation/Matières.base", "matieres"],
    ["60 Documentation/Actes", "60 Documentation/Actes.base", "actes"],
    ["40 Personnes/Clients", "40 Personnes/Clients.base", "personnes-client"],
    ["40 Personnes/Parties adverses", "40 Personnes/Parties adverses.base", "personnes-adverse"],
    ["40 Personnes/Avocats", "40 Personnes/Avocats.base", "personnes-avocat"],
    ["40 Personnes/Experts et intervenants", "40 Personnes/Experts et intervenants.base", "personnes-expert"],
    ["50 Juridictions", "50 Juridictions.base", "juridictions"],
  ]);
  const custom = pairs({ ...DEFAULT_SETTINGS, actionsFolder: "Doc/Catalogue/", delaisFolder: "", peopleFolder: "Annuaire" });
  assert.deepEqual(custom[0], ["Doc/Catalogue", "Doc/Catalogue.base", "actions"]);
  assert.ok(!custom.some(([, , id]) => id === "delais"));
  assert.ok(custom.some(([d, , id]) => d === "Annuaire/Clients" && id === "personnes-client"));
  const css = folderViewsCss([['Doc/"A"', 'Doc/"A".base']]);
  assert.ok(css.includes('.nav-folder-title[data-path="Doc/\\"A\\""]) > .nav-folder-children { display: none; }'));
  assert.ok(css.includes('.nav-file-title[data-path="Doc/\\"A\\".base"]'));
  assert.ok(css.includes(".collapse-icon"));
});

import { isNativeDelete } from "../src/ui/menu-hiding";

test("clic droit : « Supprimer » natif restauré dans 10 Dossiers, même avec la règle « * »", () => {
  assert.ok(isNativeDelete("Supprimer") && isNativeDelete("supprimer ") && isNativeDelete("Delete"));
  assert.ok(!isNativeDelete("Supprimer la matière …") && !isNativeDelete("Renommer"));
  const all = parseHideRules("*");
  // dans un dossier d'affaire : Supprimer gardé, le reste masqué
  assert.ok(!shouldHide("Supprimer", "danger", all, true, true));
  assert.ok(!shouldHide("Delete", "danger", all, true, true));
  assert.ok(shouldHide("Renommer", "action", all, true, true));
  // hors dossier d'affaire : « * » masque tout, y compris Supprimer
  assert.ok(shouldHide("Supprimer", "danger", all, true, false));
  // règle explicite « Supprimer » : gardée dans un dossier, masquée ailleurs
  const explicit = parseHideRules("Supprimer");
  assert.ok(!shouldHide("Supprimer", "danger", explicit, true, true));
  assert.ok(shouldHide("Supprimer", "danger", explicit, true, false));
});

test("menu : « * » garde les entrées usuelles (FR / EN) partout ; une règle exacte les masque quand même", () => {
  const all = parseHideRules("*");
  for (const t of ["Nouvelle note", "Nouveau dossier", "Rechercher dans un dossier", "Copier le chemin", "Afficher le fichier dans l’explorateur de fichiers", "Afficher dans le dossier", "Révéler dans le Finder", "New note", "Search in folder", "Show in system explorer"])
    assert.ok(!shouldHide(t, "action", all), t);
  assert.ok(shouldHide("Créer une copie", "action", all));
  assert.ok(shouldHide("Supprimer", "danger", all), "hors dossier d'affaire : Supprimer reste masqué");
  assert.ok(shouldHide("Copier le chemin", "action", parseHideRules("*\nCopier le chemin")), "nommée explicitement : masquée");
});

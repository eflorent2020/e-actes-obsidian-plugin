import { test } from "node:test";
import * as assert from "node:assert/strict";
import { byCorrespondanceDate, casesFolderItems, correspondanceDate, isDescendingSubfolder, reverseAlpha, sortableDate } from "../src/ui/case-view";
import { shouldHide, OWN_MENU_SECTION, separatorFix } from "../src/ui/context-menu";
import { hiddenPathsCss, parseHiddenPaths } from "../src/ui/explorer-css";
import { unsentMailCss } from "../src/ui/unsent-mail";
import { previewFiles, startsCollapsed, thumbKind } from "../src/ui/attachments-preview";
import { formatSize } from "../src/mail";
import { folderIconFor } from "../src/ui/folder-icons";
import { folderViews, folderViewsCss } from "../src/ui/folder-views";
import { isReadonlyDashboard } from "../src/ui/readonly-dashboards";
import { DEFAULT_SETTINGS } from "../src/settings";

const folder = (name: string) => ({ file: { name, children: [] } });
const file = (name: string) => ({ file: { name } });
const names = (items: { file?: { name?: string } }[]) => items.map((i) => i.file?.name);

test("10 Dossiers : Z→A, dossiers avant fichiers, nombres comparés numériquement", () => {
  const items = [folder("2026-009 A"), file("note.md"), folder("2026-014 B"), folder("2025-120 C"), folder("2026-010 D")];
  assert.deepEqual(names(reverseAlpha(items)), ["2026-014 B", "2026-010 D", "2026-009 A", "2025-120 C", "note.md"]);
});

test("date triable : AAAA-MM-JJ[THH:mm] en tête, sinon vide", () => {
  assert.equal(sortableDate("2026-12-16T09:41"), "2026-12-16T09:41");
  assert.equal(sortableDate("2026-12-16 09:41"), "2026-12-16T09:41");
  assert.equal(sortableDate("2026-12-16"), "2026-12-16");
  assert.equal(sortableDate("2026-12-16 ← martin@avoca… - Objet"), "2026-12-16");
  assert.equal(sortableDate("Courriel à X"), "");
  assert.equal(sortableDate(undefined), "");
  assert.equal(sortableDate(null), "");
});

test("date d'une correspondance : envoi si sortante, réception si entrante, l'autre à défaut", () => {
  assert.equal(correspondanceDate({ sens: "sortant", date_envoi: "2026-12-16T10:00", date_reception: "2026-12-01" }), "2026-12-16T10:00");
  assert.equal(correspondanceDate({ sens: "entrant", date_envoi: "2026-12-16T10:00", date_reception: "2026-12-01T08:00" }), "2026-12-01T08:00");
  assert.equal(correspondanceDate({ sens: "sortant", date_envoi: "", date_reception: "2026-12-01" }), "2026-12-01");
  assert.equal(correspondanceDate({ sens: "entrant", date_reception: null, date_envoi: "2026-11-30" }), "2026-11-30");
  assert.equal(correspondanceDate({ sens: "sortant", date_envoi: "", date_reception: "" }), "");
  assert.equal(correspondanceDate(undefined), "");
});

test("Correspondance/ : par date (propriété, sinon nom), la plus récente en haut ; égalité → Z→A ; fichiers après", () => {
  const dates: Record<string, string> = { "2026-12-01 ← a": "2026-12-15T09:00", "2026-12-16 → b": "2026-12-16T08:00", "2026-12-16 ← c": "2026-12-16T17:30" };
  const items = [file("x.pdf"), folder("2026-12-01 ← a"), folder("2026-12-16 → b"), folder("2026-12-16 ← c"), folder("2026-12-10 → d"), folder("sans date"), folder("2026-12-10 → e")];
  const sorted = byCorrespondanceDate(items, (it) => dates[it.file?.name ?? ""] ?? "");
  // d et e : pas de propriété → date du nom, égalité → Z→A ; « sans date » en dernier des dossiers
  assert.deepEqual(names(sorted), ["2026-12-16 ← c", "2026-12-16 → b", "2026-12-01 ← a", "2026-12-10 → e", "2026-12-10 → d", "sans date", "x.pdf"]);
});

test("œil fermé : seulement le dossier ouvert (ou aucun), les fichiers restent", () => {
  const items = [folder("A"), folder("B"), file("f.md")];
  assert.deepEqual(names(casesFolderItems(items, false, undefined)), ["A", "B", "f.md"]);
  assert.deepEqual(names(casesFolderItems(items, false, "B")), ["B", "f.md"]);
  assert.deepEqual(names(casesFolderItems(items, true, null)), ["f.md"]);
});

test("clic droit : entrées d'Obsidian masquées, section du plugin jamais", () => {
  assert.ok(shouldHide("Renommer", "action"));
  assert.ok(shouldHide("Créer une copie", "action"));
  assert.ok(!shouldHide("Nouveau", OWN_MENU_SECTION), "notre section n'est jamais masquée");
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
    ["60 Documentation/Jurisprudence", "60 Documentation/Jurisprudence.base", "jurisprudence"],
    ["40 Personnes/Clients", "40 Personnes/Clients.base", "personnes-client"],
    ["40 Personnes/Parties adverses", "40 Personnes/Parties adverses.base", "personnes-adverse"],
    ["40 Personnes/Avocats", "40 Personnes/Avocats.base", "personnes-avocat"],
    ["40 Personnes/Experts et intervenants", "40 Personnes/Experts et intervenants.base", "personnes-expert"],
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

import { isNativeDelete, keepsNativeDelete } from "../src/ui/context-menu";

test("clic droit : « Supprimer » natif gardé dans 10 Dossiers, 00 A classer, l'agenda du cabinet et l'intérieur des copies du bac à sable", () => {
  const f = { casesFolder: "10 Dossiers", inboxFolder: "00 A classer", officeFolder: "30 Agenda Cabinet", agendaSubfolder: "Agenda", sandboxFolder: "15 Bac à sable" };
  assert.ok(!keepsNativeDelete("10 Dossiers/2026-001 Dupont c. Durand/Agenda", f), "sous-dossier de structure");
  assert.ok(!keepsNativeDelete("10 Dossiers/2026-001 Dupont c. Durand/Pièces", f));
  assert.ok(!keepsNativeDelete("10 Dossiers/2026-001 Dupont c. Durand/Facturation/Factures", f));
  assert.ok(!keepsNativeDelete("10 Dossiers/2026-001 Dupont c. Durand/Procédures/Appel/Actes", f));
  assert.ok(keepsNativeDelete("10 Dossiers/2026-001 Dupont c. Durand/Procédures/Appel", f), "une procédure se supprime");
  assert.ok(keepsNativeDelete("10 Dossiers/2026-001 Dupont c. Durand/Pièces/2026-01-02 Contrat", f));
  assert.ok(keepsNativeDelete("10 Dossiers/2026-001 Dupont c. Durand/Agenda/Échéance - A faire.md", f), "échéance d'un dossier");
  assert.ok(keepsNativeDelete("30 Agenda Cabinet/Échéance - Déclaration TVA.md", f), "échéance du cabinet");
  assert.ok(!keepsNativeDelete("30 Agenda Cabinet", f), "dossier système");
  assert.ok(keepsNativeDelete("00 A classer/2026-12-09 Courriel de X/2026-12-09 Courriel de X.md", f));
  assert.ok(keepsNativeDelete("00 A classer/scan.pdf", f));
  assert.ok(keepsNativeDelete("10 Dossiers/2026-014 Dupont c. Dupont", f));
  assert.ok(!keepsNativeDelete("00 A classer", f), "dossier système");
  assert.ok(!keepsNativeDelete("10 Dossiers", f), "dossier système");
  assert.ok(!keepsNativeDelete("00 A classer bis/x.md", f), "préfixe seulement");
  assert.ok(!keepsNativeDelete("40 Personnes/Clients/Jean Dupont.md", f));
  assert.ok(!keepsNativeDelete("15 Bac à sable", f), "dossier système");
  assert.ok(!keepsNativeDelete("15 Bac à sable/2025-022 BRI_1 - Divorce - anonymisé 2026-12-28 03h21", f), "dossier d'une copie : « Supprimer la copie … »");
  assert.ok(keepsNativeDelete("15 Bac à sable/2025-022 BRI_1 - Divorce - anonymisé 2026-12-28 03h21/Correspondance", f), "sous-dossier d'une copie");
  assert.ok(keepsNativeDelete("15 Bac à sable/2025-022 BRI_1 - Divorce - anonymisé 2026-12-28 03h21/Pièces/2026-07-24 BAIL", f));
  assert.ok(keepsNativeDelete("15 Bac à sable/2025-022 BRI_1 - Divorce - anonymisé 2026-12-28 03h21/Notes/note.md", f), "note d'une copie");
  assert.ok(!keepsNativeDelete("15 Bac à sable/2025-022 BRI_1 - Divorce - anonymisé 2026-12-28 03h21/_Anonymisation.md", f), "dictionnaire protégé");
  assert.ok(!keepsNativeDelete("15 Bac à sable bis/x/y.md", f), "préfixe seulement");

  assert.ok(isNativeDelete("Supprimer") && isNativeDelete("supprimer ") && isNativeDelete("Delete"));
  assert.ok(isNativeDelete("Supprimer le fichier") && isNativeDelete("Delete file"), "entrée native sur un fichier");
  assert.ok(!shouldHide("Supprimer le fichier", "danger", true));
  assert.ok(!isNativeDelete("Supprimer la matière …") && !isNativeDelete("Renommer"));
  assert.ok(!shouldHide("Supprimer", "danger", true));
  assert.ok(!shouldHide("Delete", "danger", true));
  assert.ok(shouldHide("Renommer", "action", true));
  assert.ok(shouldHide("Supprimer", "danger", false));
});

test("clic droit : entrées usuelles (FR / EN) gardées partout", () => {
  for (const t of ["Nouvelle note", "Nouveau dossier", "Rechercher dans un dossier", "Copier le chemin", "Afficher le fichier dans l’explorateur de fichiers", "Afficher dans le dossier", "Révéler dans le Finder", "New note", "Search in folder", "Show in system explorer"])
    assert.ok(!shouldHide(t, "action"), t);
  assert.ok(shouldHide("Créer une copie", "action"));
});

test("clic droit : sous-menu « Copier le chemin » (section info.copy) gardé en entier", () => {
  for (const t of ["Copier l'URL Obsidian", "Copier le chemin du fichier", "Copy Obsidian URL", "N'importe quoi"])
    assert.ok(!shouldHide(t, "info.copy"), t);
  assert.ok(shouldHide("Copier l'URL Obsidian", "info"));
});

import { expandFolder, foldersToExpand } from "../src/ui/explorer-api";

test("recherche d'un dossier : ancêtres puis dossier dépliés, sans animation ; API absente → false", () => {
  assert.deepEqual(foldersToExpand("10 Dossiers/2026-014 Dupont c. Dupont"), ["10 Dossiers", "10 Dossiers/2026-014 Dupont c. Dupont"]);
  const calls: string[] = [];
  const item = (path: string, collapsed: boolean) => ({ collapsed, setCollapsed: (c: boolean, anim: boolean) => calls.push(`${path}:${c}:${anim}`) });
  const view = { fileItems: { "10 Dossiers": item("10 Dossiers", true), "10 Dossiers/A": item("10 Dossiers/A", true), "10 Dossiers/B": item("10 Dossiers/B", true) } };
  assert.equal(expandFolder(view, "10 Dossiers/A"), true);
  assert.deepEqual(calls, ["10 Dossiers:false:false", "10 Dossiers/A:false:false"], "B reste replié");
  assert.equal(expandFolder({}, "10 Dossiers/A"), false);
});

import { acteNoteOfFolder } from "../src/ui/acte-folder-click";
import { DEFAULT_SETTINGS as DS } from "../src/settings";
import { isSettingsLabel } from "../src/ui/sidebar-buttons";

test("icône Paramètres native : libellé FR/EN reconnu, autres libellés non", () => {
  assert.ok(isSettingsLabel("Paramètres"));
  assert.ok(isSettingsLabel("Open settings"));
  assert.ok(isSettingsLabel("Settings"));
  assert.ok(!isSettingsLabel("Aide"));
  assert.ok(!isSettingsLabel(""));
  assert.ok(!isSettingsLabel(null));
});

test("clic sur un dossier d'acte : sa note _Acte.md ; autres dossiers : rien", () => {
  const D = "10 Dossiers/2025-022 Briche - Divorce";
  assert.equal(acteNoteOfFolder(`${D}/Actes/2026-12-06 Requête n°2 (nous)`, DS), `${D}/Actes/2026-12-06 Requête n°2 (nous)/_Acte.md`);
  assert.equal(acteNoteOfFolder(`${D}/Actes`, DS), null, "le dossier Actes lui-même");
  assert.equal(acteNoteOfFolder(`${D}/Actes/x/sous-dossier`, DS), null);
  assert.equal(acteNoteOfFolder(`${D}/Pièces/2018 Livret`, DS), null);
  assert.equal(acteNoteOfFolder("Ailleurs/2025-022/Actes/x", DS), null);
});

test("clic droit : un seul séparateur de chaque côté de la section alex-app.fr, aucun du côté où il n'y a rien", () => {
  // entrées natives avant et après, sans séparateur : un de chaque côté
  assert.deepEqual(separatorFix(["native", "own", "own", "native"]), { remove: [], insertBefore: [1, 3] });
  // séparateurs en trop retirés, un seul reposé
  assert.deepEqual(separatorFix(["native", "separator", "separator", "own", "own", "separator", "native"]), { remove: [2, 1, 5], insertBefore: [3, 6] });
  // section en tête ou seule : rien avant ; séparateur final orphelin retiré
  assert.deepEqual(separatorFix(["own", "own", "native"]), { remove: [], insertBefore: [2] });
  assert.deepEqual(separatorFix(["own", "separator"]), { remove: [1], insertBefore: [] });
  assert.deepEqual(separatorFix(["native", "native"]), { remove: [], insertBefore: [] }, "pas de section : rien");
});

import { cooldownOver, isInboxFolder } from "../src/ui/inbox-click";

test("clic sur « 00 A classer » : le dossier lui-même seulement ; un import au plus toutes les 30 s", () => {
  assert.ok(isInboxFolder("00 A classer", "00 A classer"));
  assert.ok(!isInboxFolder("00 A classer/2026-12-01 x@y.fr - Objet", "00 A classer"), "sous-dossier d'un courriel");
  assert.ok(!isInboxFolder(undefined, "00 A classer"));
  assert.ok(cooldownOver(1000, null));
  assert.ok(!cooldownOver(20_000, 1000));
  assert.ok(cooldownOver(31_000, 1000));
});

test("courriels non envoyés : note et dossier de la correspondance en orange", () => {
  const css = unsentMailCss(["10 Dossiers/A/Correspondance/2026-12-10 Courriel à X/_Correspondance.md", "Notes/vieux \"mail\".md"], "_Correspondance.md");
  assert.match(css, /nav-file-title\[data-path="10 Dossiers\/A\/Correspondance\/2026-12-10 Courriel à X\/_Correspondance\.md"\]/);
  assert.match(css, /nav-folder-title\[data-path="10 Dossiers\/A\/Correspondance\/2026-12-10 Courriel à X"\]/);
  assert.match(css, /data-path="Notes\/vieux \\"mail\\"\.md"/);
  assert.ok(!css.includes('nav-folder-title[data-path="Notes'), "note seule : pas de dossier coloré");
  assert.match(css, /color: var\(--color-orange\)/);
  assert.equal(unsentMailCss([], "_Correspondance.md"), "");
});

test("aperçu des pièces jointes : fichiers montrés, genre de vignette, repli", () => {
  const f = (name: string) => ({ name, extension: name.split(".").pop() ?? "" });
  const shown = previewFiles([f("b.pdf"), f("_Correspondance.md"), f("original.eml"), f("original (2).msg"), f("winmail.dat"), f("invite.ics"), f("a.png"), f("c.docx")]);
  assert.deepEqual(shown.map((x) => x.name), ["a.png", "b.pdf", "c.docx"]);
  assert.equal(thumbKind("JPG"), "image");
  assert.equal(thumbKind("pdf"), "pdf");
  assert.equal(thumbKind("docx"), "other");
  assert.equal(startsCollapsed(4), false);
  assert.equal(startsCollapsed(5), true);
});

test("formatSize : Ko / Mo", () => {
  assert.equal(formatSize(10), "1 Ko");
  assert.equal(formatSize(20480), "20 Ko");
  assert.equal(formatSize(3.4 * 1048576), "3.4 Mo");
});

test("libellé d'une pièce dans l'explorateur : nom s'il diffère du dossier, numéros de bordereau", async () => {
  const { pieceLabel, pieceLabelsCss } = await import("../src/ui/piece-labels");
  assert.equal(pieceLabel("2018-01-25 Livret de famille", "Livret de famille", [3]), "n° 3");
  assert.equal(pieceLabel("2018-01-25 Acte (adverse)", "Livret de famille", [3, 7]), "Livret de famille · n° 3, 7");
  assert.equal(pieceLabel("2018-01-25 Acte", "", []), "");
  assert.equal(pieceLabel("2018-01-25 Acte", "Copie", []), "Copie");
  const css = pieceLabelsCss([{ path: 'D/Pièces/a "b"', label: 'x "y"' }, { path: "D/Pièces/c", label: "" }]);
  assert.match(css, /\[data-path="D\/Pièces\/a \\"b\\""\] \.nav-folder-title-content::after \{ content: "x \\"y\\""; \}/);
  assert.doesNotMatch(css, /Pièces\/c/);
  assert.equal(pieceLabelsCss([]), "");
});

test("dossier d'affaire : Pièces, Notes, Correspondance, Agenda en ordre inversé (pas les autres, ni plus profond)", () => {
  const root = "10 Dossiers";
  for (const sub of ["Pièces", "Notes", "Correspondance", "Agenda"]) assert.ok(isDescendingSubfolder(`${root}/2026-014 A c. B/${sub}`, root), sub);
  assert.ok(!isDescendingSubfolder(`${root}/2026-014 A c. B/Actes`, root));
  assert.ok(!isDescendingSubfolder(`${root}/2026-014 A c. B/Pièces/2018-01-25 Livret`, root));
  assert.ok(!isDescendingSubfolder(`${root}/2026-014 A c. B`, root));
  assert.ok(!isDescendingSubfolder("70 Archives/Dossiers/2026/2026-014 A c. B/Pièces", root));
});

import { doneEcheancesCss } from "../src/ui/echeance-icons";

test("échéances faites : une règle de coche par chemin (guillemets échappés) ; aucune → pas de feuille", () => {
  assert.equal(doneEcheancesCss([]), "");
  const css = doneEcheancesCss(["10 Dossiers/X/Agenda/Échéance - A faire.md", 'a/"b".md']);
  assert.match(css, /\[data-path="10 Dossiers\/X\/Agenda\/Échéance - A faire\.md"\]/);
  assert.match(css, /\[data-path="a\/\\"b\\"\.md"\]/);
  assert.match(css, /mask-image/);
  assert.match(css, /--color-green\) !important/);
});

import { echeanceTooltip } from "../src/ui/echeance-icons";
test("infobulle d'une échéance : sa date, et « faite le » ; rien pour une autre note", () => {
  assert.equal(echeanceTooltip({ type: "echeance", date: "2027-01-12", statut: "à faire" }, "fr-FR"), "Échéance du 12/01/2027");
  assert.equal(echeanceTooltip({ type: "echeance", date: "2027-01-12", statut: "fait", fait_le: "2027-01-05" }, "fr-FR"), "Échéance du 12/01/2027 — faite le 05/01/2027");
  assert.equal(echeanceTooltip({ type: "echeance", date: "2027-01-12", statut: "fait" }, "fr-FR"), "Échéance du 12/01/2027 — faite");
  assert.equal(echeanceTooltip({ type: "echeance", date: "" }), null);
  assert.equal(echeanceTooltip({ type: "audience", date: "2027-01-12" }), null);
  assert.equal(echeanceTooltip(undefined), null);
});

test("clic droit : « Supprimer » natif sur toute note ou fichier, partout ; pas sur le dictionnaire d'une copie", () => {
  const f = { casesFolder: "10 Dossiers", inboxFolder: "00 A classer", officeFolder: "30 Agenda Cabinet", agendaSubfolder: "Agenda", sandboxFolder: "15 Bac à sable" };
  assert.ok(keepsNativeDelete("Note libre.md", f, true), "note à la racine");
  assert.ok(keepsNativeDelete("60 Documentation/Modèles/Lettre.md", f, true), "note de la documentation");
  assert.ok(keepsNativeDelete("20 Contacts/Personnes/Dupont.md", f, true));
  assert.ok(!keepsNativeDelete("15 Bac à sable/2026-001 Dupont/_Anonymisation.md", f, true), "dictionnaire d'une copie");
  assert.ok(!keepsNativeDelete("60 Documentation", f), "dossier hors des dossiers d'affaires : inchangé");
});

import { echeanceIconCss } from "../src/ui/explorer-css";
test("explorateur : horloge sur les notes d'agenda (dossiers, cabinet), pas sur les audiences ; anciennes « Échéance - »", () => {
  const css = echeanceIconCss({ casesFolder: "10 Dossiers", agendaSubfolder: "Agenda", officeFolder: "30 Agenda Cabinet" });
  assert.ok(css.includes('[data-path^="10 Dossiers/"][data-path*="/Agenda/"]'));
  assert.ok(css.includes('[data-path^="30 Agenda Cabinet/"]'));
  assert.ok(css.includes(':not([data-path*="Audience - "])'));
  assert.ok(css.includes('[data-path*="Échéance - "]'));
});

test("isReadonlyDashboard : bases posées directement dans 20 Tableaux de bord ; sous-dossiers et autres fichiers exclus", () => {
  const dash = "20 Tableaux de bord/Agenda.base";
  for (const p of ["Agenda.base", "Rôle.base", "Échéances.base", "Audiences.base", "Correspondance.base"]) assert.ok(isReadonlyDashboard(`20 Tableaux de bord/${p}`, dash), p);
  assert.ok(!isReadonlyDashboard("20 Tableaux de bord/Facturation/Factures.base", dash), "sous-dossier");
  assert.ok(!isReadonlyDashboard("20 Tableaux de bord/Notes.md", dash));
  assert.ok(!isReadonlyDashboard("60 Documentation/Actions.base", dash));
  assert.ok(!isReadonlyDashboard("20 Tableaux de bord bis/Agenda.base", dash));
  assert.ok(!isReadonlyDashboard("Agenda.base", "Agenda.base"), "tableau de bord à la racine : rien");
});

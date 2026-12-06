import { test } from "node:test";
import * as assert from "node:assert/strict";
import { actesFolderOf } from "../src/bordereau";
import { acteName } from "../src/pieces";
import { expectedTypes } from "../src/checks";
import { caseZoneOf } from "../src/actions/case-menu";
import { PROCEDURE_BODY, updateProcedureViews } from "../src/procedure";
import { ACTES_DE_LA_PROCEDURE, withLinkedView } from "../src/vues-liees";
import { DOSSIER_SUBFOLDERS, PROCEDURE_SUBFOLDERS, validate } from "../src/schema";
import { DEFAULT_SETTINGS } from "../src/settings";

const s = { ...DEFAULT_SETTINGS };
const D = "10 Dossiers/2026-014 Dupont c. Dupont";

test("actes dans le dossier : <dossier>/Actes/<acte>/, ancien emplacement encore reconnu", () => {
  assert.deepEqual(actesFolderOf(`${D}/Actes/2026-03-12 Conclusions n°1 (nous)/x.pdf`, s), { caseFolder: "2026-014 Dupont c. Dupont", root: `${D}/Actes`, legacyProc: null });
  assert.equal(actesFolderOf(`${D}/Procédures/2026-02-20 Divorce - JAF Lyon/Actes/a/a.md`, s)?.legacyProc, "2026-02-20 Divorce - JAF Lyon");
  assert.equal(actesFolderOf(`${D}/Pièces/x/_Piece.md`, s), null);
  assert.ok(DOSSIER_SUBFOLDERS.includes("Actes"));
  assert.deepEqual(PROCEDURE_SUBFOLDERS, []);
});

test("type attendu selon l'emplacement : acte et bordereau dans <dossier>/Actes/<acte>/", () => {
  assert.deepEqual(expectedTypes(`${D}/Actes/2026-03-12 Conclusions n°1 (nous)/2026-03-12 Conclusions n°1 (nous).md`, s), ["acte"]);
  assert.deepEqual(expectedTypes(`${D}/Actes/2026-03-12 Conclusions n°1 (nous)/Bordereau - 2026-03-12 Conclusions n°1 (nous).md`, s), ["bordereau"]);
  assert.equal(expectedTypes(`${D}/Actes/2026-03-12 Conclusions n°1 (nous)/notes OCR.md`, s), null);
});

test("un acte peut être hors procédure ; une audience non", () => {
  const acte = { dossier: "x", nature: "conclusions", partie: "nous", date: "2026-03-12" };
  assert.ok(!validate("acte", acte, false).some((e) => e.includes("procedure")));
  assert.ok(validate("audience", { dossier: "x", date: "2026-03-12" }, false).some((e) => e.includes("procedure")));
});

test("nom d'un acte et clic droit sur Actes/", () => {
  assert.equal(acteName("2026-03-12", "conclusions", "nous", 2), "2026-03-12 Conclusions n°2 (nous)");
  assert.equal(acteName("2026-05-07", "ordonnance", "juridiction"), "2026-05-07 Ordonnance (juridiction)");
  assert.equal(caseZoneOf(`${D}/Actes`, s, true)?.zone, "actes");
  assert.equal(caseZoneOf(`${D}/Actes/a/a.md`, s, false)?.zone, "actes");
});

test("procédure : section « Actes » = vue liée (actes du dossier qui citent la procédure) ; ancienne base remplacée", () => {
  assert.ok(PROCEDURE_BODY.includes(ACTES_DE_LA_PROCEDURE.block));
  assert.ok(ACTES_DE_LA_PROCEDURE.block.includes(`'type == "acte" || type == "bordereau"'`) && ACTES_DE_LA_PROCEDURE.block.includes("file.hasLink(this.file)"));
  const old = "# Divorce\n\n**Objet :** x\n\n## Actes\n```base\nfilters:\n  and:\n    - 'type == \"acte\" || type == \"bordereau\"'\n    - 'file.inFolder(this.file.folder + \"/Actes\")'\n```\n\n## Calendrier\n- audience\n";
  const out = withLinkedView(old, ACTES_DE_LA_PROCEDURE);
  assert.ok(!out.includes("file.inFolder(this.file.folder") && out.includes("file.hasLink(this.file)"));
  assert.ok(out.includes("**Objet :** x") && out.includes("## Calendrier\n- audience"));
});

test("updateProcedureViews : ancienne base locale remplacée, annotations gardées, archives et autres notes ignorées, idempotent", async () => {
  const oldBlock = '## Actes\n```base\nfilters:\n  and:\n    - \'type == "acte" || type == "bordereau"\'\n    - \'file.inFolder(this.file.folder + "/Actes")\'\n```\n';
  const mk = (path: string, type: string, text: string) => ({ name: path.split("/").pop()!, path, type, text });
  const proc = mk(`${D}/Procédures/p/_Procédure.md`, "procedure", `# P\n\n**Objet :** x\n\n${oldBlock}\n- audience du 12\n`);
  const archived = mk(`70 Archives/Dossiers/2026/2026-001 Y/Procédures/p/_Procédure.md`, "procedure", oldBlock);
  const acte = mk(`${D}/Actes/a/a.md`, "acte", oldBlock);
  const untyped = mk(`${D}/Procédures/q/_Procédure.md`, "", oldBlock);
  const files = [proc, archived, acte, untyped];
  const plugin = {
    app: {
      vault: {
        getMarkdownFiles: () => files,
        process: async (f: (typeof files)[number], fn: (t: string) => string) => {
          f.text = fn(f.text);
        },
      },
      metadataCache: { getFileCache: (f: (typeof files)[number]) => ({ frontmatter: { type: f.type } }) },
    },
    settings: s,
    log: async () => {},
  } as unknown as Parameters<typeof updateProcedureViews>[0];

  assert.deepEqual(await updateProcedureViews(plugin), { changed: 1, total: 1 });
  assert.ok(proc.text.includes("file.hasLink(this.file)") && !proc.text.includes("file.inFolder(this.file.folder"));
  assert.ok(proc.text.includes("**Objet :** x") && proc.text.includes("- audience du 12"));
  assert.equal(archived.text, oldBlock); // règle 2 : archives non touchées
  assert.equal(acte.text, oldBlock);
  assert.equal(untyped.text, oldBlock);
  assert.deepEqual(await updateProcedureViews(plugin), { changed: 0, total: 1 }); // idempotent
});

test("acte = note plate : Actes/<acte>.md attendu « acte » ; ancien sous-dossier encore reconnu", () => {
  assert.deepEqual(expectedTypes(`${D}/Actes/2026-03-12 Conclusions n°1 (nous).md`, s), ["acte"]);
  assert.deepEqual(expectedTypes(`${D}/Actes/2026-03-12 Conclusions n°1 (nous)/2026-03-12 Conclusions n°1 (nous).md`, s), ["acte"]);
  assert.deepEqual(expectedTypes(`${D}/Actes/2026-03-12 Conclusions n°1 (nous)/Bordereau - 2026-03-12 Conclusions n°1 (nous).md`, s), ["bordereau"]);
});

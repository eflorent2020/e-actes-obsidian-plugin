import { test } from "node:test";
import * as assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import { acteOfPath, actesFolderOf } from "../src/bordereau";
import { acteName, createActe } from "../src/pieces";
import { expectedTypes } from "../src/checks";
import { caseZoneOf } from "../src/actions/case-menu";
import { PROCEDURE_BODY, updateProcedureViews } from "../src/procedure";
import { ACTES_DE_LA_PROCEDURE, withLinkedView } from "../src/vues-liees";
import { DOSSIER_SUBFOLDERS, PROCEDURE_SUBFOLDERS, validate } from "../src/schema";
import { DEFAULT_SETTINGS } from "../src/settings";

const s = { ...DEFAULT_SETTINGS };
const D = "10 Dossiers/2026-014 Dupont c. Dupont";

test("actes : dossier Actes du dossier ou d'une procédure", () => {
  assert.deepEqual(actesFolderOf(`${D}/Actes/2026-03-12 Conclusions n°1 (nous)/x.pdf`, s), { caseFolder: "2026-014 Dupont c. Dupont", root: `${D}/Actes`, procFolder: null });
  assert.deepEqual(actesFolderOf(`${D}/Procédures/2026-02-20 Divorce - JAF Lyon/Actes/a/a.md`, s), {
    caseFolder: "2026-014 Dupont c. Dupont",
    root: `${D}/Procédures/2026-02-20 Divorce - JAF Lyon/Actes`,
    procFolder: "2026-02-20 Divorce - JAF Lyon",
  });
  assert.equal(actesFolderOf(`${D}/Procédures/2026-02-20 Divorce - JAF Lyon/_Procédure.md`, s), null);
  assert.equal(actesFolderOf(`${D}/Pièces/x/_Piece.md`, s), null);
  assert.ok(DOSSIER_SUBFOLDERS.includes("Actes"));
  assert.deepEqual(PROCEDURE_SUBFOLDERS, ["Actes"], "une procédure a son dossier Actes");
});

test("type attendu : ancien format (note plate, sous-dossier <acte>.md) plus reconnu", () => {
  assert.equal(expectedTypes(`${D}/Actes/2026-03-12 Conclusions n°1 (nous).md`, s), null);
  assert.equal(expectedTypes(`${D}/Actes/2026-03-12 Conclusions n°1 (nous)/2026-03-12 Conclusions n°1 (nous).md`, s), null);
  assert.equal(expectedTypes(`${D}/Actes/2026-03-12 Conclusions n°1 (nous)/notes OCR.md`, s), null);
});

test("un acte peut être hors procédure ; une audience non", () => {
  const acte = { dossier: "x", nature: "conclusions", partie: "nous", date: "2026-03-12" };
  assert.ok(!validate("acte", acte).some((e) => e.includes("procedure")));
  assert.ok(validate("audience", { dossier: "x", date: "2026-03-12" }).some((e) => e.includes("procedure")));
});

test("nom d'un acte et clic droit sur Actes/", () => {
  assert.equal(acteName("2026-03-12", "conclusions", "nous", 2), "2026-03-12 Conclusions n°2 (nous)");
  assert.equal(acteName("2026-05-07", "ordonnance", "juridiction"), "2026-05-07 Ordonnance (juridiction)");
  assert.equal(caseZoneOf(`${D}/Actes`, s, true)?.zone, "actes");
  assert.equal(caseZoneOf(`${D}/Actes/a/a.md`, s, false)?.zone, "actes");
});

test("procédure : section « Actes » = vue liée (actes du dossier qui citent la procédure) ; ancienne base remplacée", () => {
  assert.ok(PROCEDURE_BODY.includes(ACTES_DE_LA_PROCEDURE.block));
  assert.ok(ACTES_DE_LA_PROCEDURE.block.includes(`'type == "acte"'`) && ACTES_DE_LA_PROCEDURE.block.includes("file.hasLink(this.file)"));
  const old = "# Divorce\n\n**Objet :** x\n\n## Actes\n```base\nfilters:\n  and:\n    - 'type == \"acte\"'\n    - 'file.inFolder(this.file.folder + \"/Actes\")'\n```\n\n## Calendrier\n- audience\n";
  const out = withLinkedView(old, ACTES_DE_LA_PROCEDURE);
  assert.ok(!out.includes("file.inFolder(this.file.folder") && out.includes("file.hasLink(this.file)"));
  assert.ok(out.includes("**Objet :** x") && out.includes("## Calendrier\n- audience"));
});

test("updateProcedureViews : ancienne base locale remplacée, annotations gardées, archives et autres notes ignorées, idempotent", async () => {
  const oldBlock = '## Actes\n```base\nfilters:\n  and:\n    - \'type == "acte"\'\n    - \'file.inFolder(this.file.folder + "/Actes")\'\n```\n';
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

test("dossier d'acte : _Acte.md → acte, Bordereau des pièces.md → bordereau, Correspondances.md → libre", () => {
  const f = `${D}/Actes/2026-12-06 Assignation n°1 (nous)`;
  assert.deepEqual(expectedTypes(`${f}/_Acte.md`, s), ["acte"]);
  assert.deepEqual(expectedTypes(`${f}/Bordereau des pièces.md`, s), ["bordereau"]);
  assert.equal(expectedTypes(`${f}/Correspondances.md`, s), null);
  assert.equal(expectedTypes(`${f}/autre.md`, s), null);
});

/** Fichier de test : instance du TFile bouchonné, avec les champs lus par le code. */
const mkFile = (p: string, text = ""): TFile & { text: string } => {
  const name = p.split("/").pop() as string;
  const dot = name.lastIndexOf(".");
  return Object.assign(new TFile(), {
    path: p,
    name,
    basename: dot > 0 ? name.slice(0, dot) : name,
    extension: dot > 0 ? name.slice(dot + 1) : "",
    parent: { path: p.slice(0, p.lastIndexOf("/")) },
    text,
  }) as TFile & { text: string };
};

test("acteOfPath : dossier d'acte (_Acte.md + Bordereau des pièces.md), lui-même et sous-éléments ; plus de repli", () => {
  const folder = `${D}/Actes/2026-12-06 Assignation n°1 (nous)`;
  const acteNote = mkFile(`${folder}/_Acte.md`);
  const bordNote = mkFile(`${folder}/Bordereau des pièces.md`);
  const corrNote = mkFile(`${folder}/Correspondances.md`);
  const pdf = mkFile(`${folder}/2026-12-06 Assignation n°1 (nous).pdf`);
  const byPath = new Map([acteNote, bordNote, corrNote, pdf].map((f) => [f.path, f]));
  const app = {
    vault: { getAbstractFileByPath: (p: string) => byPath.get(p) ?? null },
    metadataCache: { getFileCache: () => ({ frontmatter: { type: "acte", partie: "nous", procedure: "" } }) },
  } as unknown as Parameters<typeof acteOfPath>[0];

  // le dossier d'acte lui-même, _Acte.md, le bordereau, la correspondance ou le fichier propre
  for (const p of [folder, acteNote.path, bordNote.path, corrNote.path, pdf.path]) {
    const ref = acteOfPath(app, s, p);
    assert.equal(ref?.acteNote.path, acteNote.path, p);
    assert.equal(ref?.folder, folder);
    assert.equal(ref?.bordereauNote?.path, bordNote.path);
  }
  // plus de repli : note plate et fichier plat non reconnus
  assert.equal(acteOfPath(app, s, `${D}/Actes/2026-03-12 Conclusions n°1 (nous).md`), null);
  assert.equal(acteOfPath(app, s, `${D}/Actes/inconnu.pdf`), null);
  assert.equal(acteOfPath(app, s, `${D}/Pièces/x/_Piece.md`), null);
});

test("createActe : dossier d'acte avec _Acte.md (sans pieces), Bordereau des pièces.md vide, Correspondances.md, fichier propre", async () => {
  const files = new Map<string, TFile & { text: string }>();
  const folders = new Set<string>();
  const app = {
    vault: {
      getAbstractFileByPath: (p: string) => files.get(p) ?? (folders.has(p) ? Object.assign(new TFolder(), { path: p }) : null),
      createFolder: async (p: string) => void folders.add(p),
      create: async (p: string, text: string) => {
        const f = mkFile(p, text);
        files.set(p, f);
        return f;
      },
      process: async (f: TFile & { text: string }, fn: (t: string) => string) => void (f.text = fn(f.text)),
    },
    fileManager: {
      renameFile: async (f: TFile & { text: string }, p: string) => {
        files.delete(f.path);
        const g = mkFile(p, f.text);
        Object.assign(f, g, { text: f.text });
        files.set(p, f);
      },
      processFrontMatter: async () => assert.fail("pas de pièce créée pour le fichier de l'acte"),
    },
  } as unknown as Parameters<typeof createActe>[0]["app"];
  const plugin = { app, settings: s } as unknown as Parameters<typeof createActe>[0];

  const pdf = mkFile("00 A classer/Conclusions.pdf");
  files.set(pdf.path, pdf);
  const name = "2026-03-12 Conclusions n°1 (nous)";
  const folder = `${D}/Actes/${name}`;
  const note = (await createActe(plugin, "2026-014 Dupont c. Dupont", null, { name, nature: "conclusions", partie: "nous", date: "2026-03-12" }, pdf)) as TFile & { text: string };

  assert.equal(note.path, `${folder}/_Acte.md`);
  assert.ok(!note.text.includes("pieces:"), "_Acte.md ne porte plus pieces");
  assert.ok(!note.text.includes("## Pièces") && !note.text.includes("## Correspondance"), "pas de sections Pièces/Correspondance dans _Acte.md");
  assert.ok(note.text.includes(`Fichier de l'acte : [[${folder}/${name}.pdf|`), "lien vers le fichier propre");
  assert.equal(pdf.path, `${folder}/${name}.pdf`);

  const bord = files.get(`${folder}/Bordereau des pièces.md`);
  assert.ok(bord, "Bordereau des pièces.md créé automatiquement");
  assert.ok(bord!.text.includes("type: bordereau") && bord!.text.includes("pieces: []"), "bordereau vide");
  assert.ok(bord!.text.includes(`acte: "[[2026-014 Dupont c. Dupont/Actes/${name}/_Acte|`), "lien vers _Acte.md");

  const corr = files.get(`${folder}/Correspondances.md`);
  assert.ok(corr, "Correspondances.md créé");
  assert.ok(corr!.text.includes(`file.hasLink("[[10 Dossiers/2026-014 Dupont c. Dupont/Actes/${name}/_Acte]]")`), "base ciblant _Acte.md");

  assert.ok(!folders.has(`${D}/Pièces`), "aucune pièce ne doit être créée");
});

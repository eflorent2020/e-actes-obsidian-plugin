import { test } from "node:test";
import * as assert from "node:assert/strict";
import { parseBordereauRows, proposeNumbers } from "../src/bordereau";

// Règle 3 d'AGENTS.md : une pièce déjà communiquée garde son numéro, une nouvelle prend le suivant.

test("pièce déjà numérotée : numéro repris et verrouillé ; nouvelle : numéro suivant", () => {
  const existing = new Map([["a", 1], ["b", 2]]);
  const r = proposeNumbers(existing, ["b", "c", "a", "d"]);
  assert.deepEqual(r.get("b"), { num: 2, locked: true });
  assert.deepEqual(r.get("a"), { num: 1, locked: true });
  assert.deepEqual(r.get("c"), { num: 3, locked: false });
  assert.deepEqual(r.get("d"), { num: 4, locked: false });
});

test("numéro jamais réutilisé : on repart après le plus grand, même avec des trous", () => {
  const r = proposeNumbers(new Map([["a", 1], ["z", 7]]), ["n"]);
  assert.deepEqual(r.get("n"), { num: 8, locked: false });
});

test("premier bordereau : numérotation à partir de 1", () => {
  const r = proposeNumbers(new Map(), ["x", "y"]);
  assert.equal(r.get("x")!.num, 1);
  assert.equal(r.get("y")!.num, 2);
});

test("lecture du tableau d'un bordereau (barre du lien échappée)", () => {
  const md = [
    "| N° | Pièce | Description |",
    "|----|-------|-------------|",
    "| 01 | [[2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret de famille/_Piece\\|2018-01-25 Livret de famille]] | Livret |",
    "| 02 | [[Autre/_Piece]] | |",
    "texte libre",
  ].join("\n");
  assert.deepEqual(parseBordereauRows(md), [
    { num: 1, target: "2026-014 Dupont c. Dupont/Pièces/2018-01-25 Livret de famille/_Piece" },
    { num: 2, target: "Autre/_Piece" },
  ]);
});

// Nouveau format : le bordereau est porté par la note d'acte (liste `pieces` + tableau du corps).
import { actePiecesTable, withActePieces } from "../src/bordereau";
import { correspondanceDeLActe } from "../src/vues-liees";

type Rows = Parameters<typeof actePiecesTable>[1];
const rows: Rows = [{ num: 1, piece: { folder: "2018-01-25 Livret", nom: "Livret | de [famille]" } }, { num: 100, piece: { folder: "Autre", nom: "" } }];
const oldBase = '```base\nfilters:\n  and:\n    - \'type == "piece"\'\n    - file.hasLink(this.file)\n```';
const corrBlock = correspondanceDeLActe("x").block;

test("tableau du bordereau de l'acte : 2 colonnes (N°, nom de la pièce en lien), 2 ou 3 chiffres, barre du lien échappée", () => {
  const t = actePiecesTable("2026-014 X", rows);
  assert.ok(t.startsWith("| N° | Pièce |\n|----|-------|\n"), t);
  assert.ok(t.includes("| 001 | [[2026-014 X/Pièces/2018-01-25 Livret/_Piece\\|Livret de famille ]] |".replace("famille ]]", "famille]]")), t); // nom nettoyé ([ ] | retirés)
  assert.ok(t.includes("| 100 | [[2026-014 X/Pièces/Autre/_Piece\\|Autre]] |"), t); // sans nom : nom du dossier
  assert.ok(t.split("\n").every((l) => l.split("|").length === 4 || l.includes("\\|")), t);
  assert.equal(actePiecesTable("c", []), "");
  assert.ok(actePiecesTable("c", [{ num: 2, piece: { folder: "P", nom: "N" } }]).includes("| 02 | [[c/Pièces/P/_Piece\\|N]] |"));
});

test("withActePieces : tableau seul dans « ## Pièces » (pas de base), ancienne base retirée, annotations gardées, idempotent", () => {
  const md = `# Acte\n\n**Résumé :** x\n\n## Pièces\n${oldBase}\n\n## Correspondance\n${corrBlock}\n`;
  const out = withActePieces(md, "2026-014 X", rows);
  assert.ok(out.includes("| 001 |"), out);
  assert.ok(!out.includes("```base\nfilters:\n  and:\n    - 'type == \"piece\"'"), out); // base des pièces retirée
  assert.ok(out.includes("**Résumé :** x") && out.includes("## Correspondance") && out.includes(corrBlock), out);
  assert.equal(withActePieces(out, "2026-014 X", rows), out); // idempotent
  const annotated = withActePieces(`## Pièces\n${oldBase}\n\nnote manuelle\n`, "c", rows);
  assert.ok(annotated.includes("note manuelle") && !annotated.includes("```base"), annotated);
  const absent = withActePieces("# Acte\n", "c", rows);
  assert.ok(absent.includes("## Pièces") && absent.includes("| 001 |") && !absent.includes("```base"), absent);
});

import { aggregatePieceLinks, existingNumbers } from "../src/bordereau";
import { TFile, TFolder } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/settings";

test("existingNumbers : les notes plates (ancien format) sont ignorées ; seuls les dossiers d'acte comptent", async () => {
  const s = { ...DEFAULT_SETTINGS };
  const D = "10 Dossiers/2026-014 Dupont c. Dupont";
  const folder = `${D}/Actes/2026-12-06 Assignation n°1 (nous)`;
  const pieceA = `${D}/Pièces/Piece A/_Piece.md`;
  const mkFile = (path: string, text: string, fm: Record<string, unknown>) => {
    const name = path.split("/").pop() as string;
    return Object.assign(new TFile(), { path, name, basename: name.replace(/\.md$/, ""), extension: "md", text, fm });
  };
  const table = (n: string) => `## Pièces\n| N° | Pièce | Description |\n|----|-------|-------------|\n| ${n} | [[PieceA]] | A |\n`;
  // dossier d'acte valide : bordereau A = 01 ; note plate (ancien format) A = 99 : ignorée
  const acteNote = mkFile(`${folder}/_Acte.md`, "contenu", { type: "acte", partie: "nous", procedure: "" });
  const bordNote = mkFile(`${folder}/Bordereau des pièces.md`, table("01"), { type: "bordereau", pieces: ["[[PieceA]]"] });
  const flatNote = mkFile(`${D}/Actes/2026-03-12 Conclusions n°1 (nous).md`, table("99"), { type: "acte", partie: "nous", procedure: "" });
  const aNote = mkFile(pieceA, "", { type: "piece" });
  const acteFolder = Object.assign(new TFolder(), { path: folder, name: folder.split("/").pop(), children: [acteNote, bordNote] });
  const actesRoot = Object.assign(new TFolder(), { path: `${D}/Actes`, name: "Actes", children: [acteFolder, flatNote] });
  const byPath = new Map<string, unknown>([[acteNote.path, acteNote], [bordNote.path, bordNote], [flatNote.path, flatNote], [pieceA, aNote], [folder, acteFolder], [`${D}/Actes`, actesRoot]]);
  const app = {
    vault: { getAbstractFileByPath: (p: string) => byPath.get(p) ?? null, cachedRead: async (f: TFile & { text: string }) => f.text },
    metadataCache: { getFileCache: (f: TFile & { fm: Record<string, unknown> }) => ({ frontmatter: f.fm }), getFirstLinkpathDest: (t: string) => (t === "PieceA" ? aNote : null) },
  } as unknown as Parameters<typeof existingNumbers>[0];
  const acte = { caseFolder: "2026-014 Dupont c. Dupont", procFolder: null, acteName: "2026-12-06 Assignation n°1 (nous)", acteNote, partie: "nous", folder, bordereauNote: bordNote } as unknown as Parameters<typeof existingNumbers>[2];
  const nums = await existingNumbers(app, s, acte);
  assert.equal(nums.get(pieceA), 1, "le numéro du dossier d'acte (01), pas celui de la note plate (99)");
  assert.equal(nums.size, 1, "la note plate n'apporte aucun numéro");
});

test("existingNumbers (nouveau format) : lit le tableau de Bordereau des pièces.md du dossier d'acte", async () => {
  const s = { ...DEFAULT_SETTINGS };
  const D = "10 Dossiers/2026-014 Dupont c. Dupont";
  const folder = `${D}/Actes/2026-12-06 Assignation n°1 (nous)`;
  const pieceA = `${D}/Pièces/Piece A/_Piece.md`;
  const mkFile = (path: string, text: string, fm: Record<string, unknown>) => {
    const name = path.split("/").pop() as string;
    return Object.assign(new TFile(), { path, name, basename: name.replace(/\.md$/, ""), extension: "md", text, fm });
  };
  // _Acte.md sans tableau ; le bordereau (note séparée) porte A = 01
  const acteNote = mkFile(`${folder}/_Acte.md`, "contenu de l'acte", { type: "acte", partie: "nous", procedure: "" });
  const bordNote = mkFile(`${folder}/Bordereau des pièces.md`, "## Pièces\n| N° | Pièce | Description |\n|----|-------|-------------|\n| 01 | [[PieceA]] | A |\n", { type: "bordereau", pieces: ["[[PieceA]]"] });
  const aNote = mkFile(pieceA, "", { type: "piece" });
  const acteFolder = Object.assign(new TFolder(), { path: folder, name: folder.split("/").pop(), children: [acteNote, bordNote] });
  const actesRoot = Object.assign(new TFolder(), { path: `${D}/Actes`, name: "Actes", children: [acteFolder] });
  const byPath = new Map<string, unknown>([[acteNote.path, acteNote], [bordNote.path, bordNote], [pieceA, aNote], [folder, acteFolder], [`${D}/Actes`, actesRoot]]);
  const app = {
    vault: { getAbstractFileByPath: (p: string) => byPath.get(p) ?? null, cachedRead: async (f: TFile & { text: string }) => f.text },
    metadataCache: { getFileCache: (f: TFile & { fm: Record<string, unknown> }) => ({ frontmatter: f.fm }), getFirstLinkpathDest: (t: string) => (t === "PieceA" ? aNote : null) },
  } as unknown as Parameters<typeof existingNumbers>[0];
  const acte = { caseFolder: "2026-014 Dupont c. Dupont", procFolder: null, acteName: "2026-12-06 Assignation n°1 (nous)", acteNote, partie: "nous", folder, bordereauNote: bordNote } as unknown as Parameters<typeof existingNumbers>[2];
  const nums = await existingNumbers(app, s, acte);
  assert.equal(nums.get(pieceA), 1, "le numéro vient de Bordereau des pièces.md");
  assert.equal(nums.size, 1);
});

test("aggregatePieceLinks : une pièce sert plusieurs actes / procédures ; liens dédoublonnés et triés", () => {
  const m = aggregatePieceLinks([
    { acte: "[[A1]]", procedure: "[[P1]]", pieces: ["piece1", "piece2"] },
    { acte: "[[A2]]", procedure: "[[P1]]", pieces: ["piece1"] },
    { acte: "[[A3]]", procedure: null, pieces: ["piece1"] },
  ]);
  assert.deepEqual(m.get("piece1"), { actes: ["[[A1]]", "[[A2]]", "[[A3]]"], procedures: ["[[P1]]"] });
  assert.deepEqual(m.get("piece2"), { actes: ["[[A1]]"], procedures: ["[[P1]]"] });
  assert.equal(m.get("absente"), undefined);
  assert.deepEqual(aggregatePieceLinks([]).size, 0);
});

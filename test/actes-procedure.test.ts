import { test } from "node:test";
import * as assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import { acteOfPath, acteSources } from "../src/bordereau";
import { expectedTypes } from "../src/checks";
import { actesRoot, createActe } from "../src/pieces";
import { acteLink } from "../src/schema";
import { acteNoteOfFolder } from "../src/ui/acte-folder-click";
import { DEFAULT_SETTINGS } from "../src/settings";
import { fakeVault } from "./helpers";

// Un acte relève du dossier (<dossier>/Actes/) ou d'une procédure (<dossier>/Procédures/<procédure>/Actes/).

const s = { ...DEFAULT_SETTINGS };
const C = "2026-014 Dupont c. Dupont";
const D = `10 Dossiers/${C}`;
const PF = "2026-02-20 Divorce - JAF Lyon";
const P = `${D}/Procédures/${PF}`;

test("emplacements : dossier Actes du dossier ou de la procédure ; lien vers _Acte.md", () => {
  assert.equal(actesRoot(s, C), `${D}/Actes`);
  assert.equal(actesRoot(s, C, PF), `${P}/Actes`);
  assert.equal(acteLink(C, "A"), `[[${C}/Actes/A/_Acte|A]]`);
  assert.equal(acteLink(C, "A", PF), `[[${C}/Procédures/${PF}/Actes/A/_Acte|A]]`);
});

test("types attendus et clic sur un dossier d'acte : aussi dans une procédure", () => {
  assert.deepEqual(expectedTypes(`${P}/Actes/A/_Acte.md`, s), ["acte"]);
  assert.deepEqual(expectedTypes(`${P}/Actes/A/Bordereau des pièces.md`, s), ["bordereau"]);
  assert.equal(expectedTypes(`${P}/Actes/A/Correspondances.md`, s), null);
  assert.equal(expectedTypes(`${P}/Actes/A/sous/x.md`, s), null);
  assert.equal(acteNoteOfFolder(`${P}/Actes/A`, s), `${P}/Actes/A/_Acte.md`);
  assert.equal(acteNoteOfFolder(`${P}/Actes`, s), null);
  assert.equal(acteNoteOfFolder(P, s), null);
});

test("acteOfPath / acteSources : actes du dossier et des procédures ; procédure déduite de l'emplacement si la propriété est vide", () => {
  const { app } = fakeVault({
    [`${D}/Actes/Hors/_Acte.md`]: { fm: { type: "acte", partie: "nous" } },
    [`${P}/_Procédure.md`]: { fm: { type: "procedure" } },
    [`${P}/Actes/Dans/_Acte.md`]: { fm: { type: "acte", partie: "adverse", procedure: "" } },
    [`${P}/Actes/Dans/Bordereau des pièces.md`]: { fm: { type: "bordereau" } },
  });
  const inProc = acteOfPath(app, s, `${P}/Actes/Dans/Bordereau des pièces.md`);
  assert.ok(inProc);
  assert.deepEqual([inProc!.folder, inProc!.procFolder, inProc!.partie], [`${P}/Actes/Dans`, PF, "adverse"]);
  assert.equal(inProc!.bordereauNote?.path, `${P}/Actes/Dans/Bordereau des pièces.md`);
  const all = acteSources(app, s, C).map((a) => [a.acteName, a.procFolder]);
  assert.deepEqual(all, [["Hors", null], ["Dans", PF]]);
});

test("createActe avec procédure : rangé dans Procédures/<procédure>/Actes/, liens et base vers ce dossier", async () => {
  const files = new Map<string, TFile & { text: string }>();
  const folders = new Set<string>();
  const mk = (path: string, text = "") => Object.assign(new TFile(), { path, name: path.split("/").pop(), basename: (path.split("/").pop() ?? "").replace(/\.md$/, ""), extension: "md", text });
  const app = {
    vault: {
      getAbstractFileByPath: (p: string) => files.get(p) ?? (folders.has(p) ? Object.assign(new TFolder(), { path: p }) : null),
      createFolder: async (p: string) => void folders.add(p),
      create: async (p: string, text: string) => {
        const f = mk(p, text);
        files.set(p, f);
        return f;
      },
    },
  } as unknown as Parameters<typeof createActe>[0]["app"];
  const plugin = { app, settings: s } as unknown as Parameters<typeof createActe>[0];
  const name = "2026-03-12 Conclusions n°1 (nous)";
  const note = await createActe(plugin, C, PF, { name, nature: "conclusions", partie: "nous", date: "2026-03-12" });
  const folder = `${P}/Actes/${name}`;
  assert.equal(note.path, `${folder}/_Acte.md`);
  assert.match((note as TFile & { text: string }).text, /procedure: "\[\[2026-014 Dupont c\. Dupont\/Procédures\/2026-02-20 Divorce - JAF Lyon\/_Procédure\|/);
  assert.ok(files.get(`${folder}/Bordereau des pièces.md`)!.text.includes(`acte: "[[${C}/Procédures/${PF}/Actes/${name}/_Acte|`));
  assert.ok(files.get(`${folder}/Correspondances.md`)!.text.includes(`file.hasLink("[[${folder}/_Acte]]")`));
  assert.ok(!folders.has(`${D}/Actes/${name}`), "rien dans le dossier Actes du dossier");
});

import { checkLinks } from "../src/checks";

test("contrôle : acte d'une procédure — procédure vide ou autre corrigée vers celle où il est rangé ; acte du dossier avec procédure signalé", () => {
  const P2 = `${D}/Procédures/2026-05-01 Appel - CA Lyon`;
  const dl = `[[${C}/_Dossier|2026-014]]`;
  const pl = (p: string) => `[[${p.slice("10 Dossiers/".length)}/_Procédure|x]]`;
  const { app } = fakeVault({
    [`${D}/_Dossier.md`]: { fm: { type: "dossier", numero_dossier: "2026-014" } },
    [`${P}/_Procédure.md`]: { fm: { type: "procedure", dossier: dl } },
    [`${P2}/_Procédure.md`]: { fm: { type: "procedure", dossier: dl } },
    [`${P}/Actes/Vide/_Acte.md`]: { fm: { type: "acte", dossier: dl, procedure: "" } },
    [`${P}/Actes/Autre/_Acte.md`]: { fm: { type: "acte", dossier: dl, procedure: pl(P2) } },
    [`${P}/Actes/Bon/_Acte.md`]: { fm: { type: "acte", dossier: dl, procedure: pl(P) } },
    [`${D}/Actes/Mal range/_Acte.md`]: { fm: { type: "acte", dossier: dl, procedure: pl(P) } },
    [`${D}/Actes/Hors procedure/_Acte.md`]: { fm: { type: "acte", dossier: dl, procedure: "" } },
  });
  const loc = checkLinks(app, { ...DEFAULT_SETTINGS }).filter((a) => a.key === "procedure" || a.key === "emplacement" || a.key === "type");
  const by = (name: string) => loc.filter((a) => a.file.path.includes(`/${name}/`)).map((a) => a.key + (a.fix ? "+fix" : ""));
  assert.deepEqual(by("Vide"), ["procedure+fix"]);
  assert.deepEqual(by("Autre"), ["procedure+fix"]);
  assert.deepEqual(by("Bon"), []);
  assert.deepEqual(by("Mal range"), ["emplacement"], "signalé, sans correction automatique (règle 1)");
  assert.deepEqual(by("Hors procedure"), []);
});

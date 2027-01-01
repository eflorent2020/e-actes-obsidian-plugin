import { test } from "node:test";
import * as assert from "node:assert/strict";
import JSZip from "jszip";
import { expandOutlookZips, type ImportContext, type ImportedMail } from "../src/import";
import type AlexPlugin from "../src/main";

test("import Outlook : archive .zip jointe remplacée par ses fichiers, archive abîmée gardée", async () => {
  const z = new JSZip();
  z.file("Bulletins/sept.pdf", "SEPT");
  z.file("Lettre.pdf", "DOUBLON");
  const files = new Map<string, Uint8Array>([
    ["00 A classer/M/Bulletins.zip", await z.generateAsync({ type: "uint8array" })],
    ["00 A classer/M/abime.zip", new TextEncoder().encode("pas un zip")],
    ["00 A classer/M/Lettre.pdf", new TextEncoder().encode("L")],
  ]);
  const adapter = {
    readBinary: async (p: string) => files.get(p)!.slice().buffer,
    writeBinary: async (p: string, d: ArrayBuffer) => void files.set(p, new Uint8Array(d)),
    remove: async (p: string) => void files.delete(p),
  };
  const plugin = { app: { vault: { adapter } } } as unknown as AlexPlugin;
  const mail = { folder: "M", msg: "original.msg", attachments: ["Lettre.pdf", "Bulletins.zip", "abime.zip"], missing: [] } as unknown as ImportedMail;
  const out = await expandOutlookZips(plugin, { inbox: "00 A classer" } as ImportContext, mail);
  assert.deepEqual(out.attachments, ["Lettre.pdf", "sept.pdf", "Lettre (2).pdf", "abime.zip"]);
  assert.equal(out.missing?.length, 1);
  assert.ok(!files.has("00 A classer/M/Bulletins.zip"));
  assert.equal(new TextDecoder().decode(files.get("00 A classer/M/Lettre (2).pdf")), "DOUBLON");
});

import esbuild from "esbuild";
import process from "process";
import builtins from "builtin-modules";
import { stellaWasm } from "./scripts/esbuild-stella-wasm.mjs";

const prod = process.argv[2] === "production";

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", "node:sqlite", ...builtins, ...builtins.map((m) => `node:${m}`)], // node:* : imapflow, mailparser
  format: "cjs",
  target: "es2018",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
  loader: { ".base": "text", ".md": "text", ".wasm": "binary" }, // modèles de src/vault-init/templates/ ; moteur d'anonymisation
  plugins: [stellaWasm], // @stll/anonymize-wasm intégré à main.js (scripts/esbuild-stella-wasm.mjs)
});

if (prod) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
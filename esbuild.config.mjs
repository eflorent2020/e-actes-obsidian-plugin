import esbuild from "esbuild";
import process from "process";
import builtins from "builtin-modules";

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
  loader: { ".base": "text", ".md": "text" }, // modèles de src/vault-init/templates/
});

if (prod) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}
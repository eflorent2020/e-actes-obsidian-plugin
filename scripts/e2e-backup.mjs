#!/usr/bin/env node
/**
 * Essai de bout en bout de la sauvegarde (BACKUP-PLAN.md, phase 4) contre la vraie API (image publiée de develop),
 * son Postgres et un Garage : deux coffres simulés avec le code du plugin (src/backup/), un poste neuf reconstitué.
 *
 *   npm run e2e:backup          (Docker requis ; la pile est arrêtée et effacée à la fin)
 *   E2E_KEEP=1 npm run e2e:backup   garde la pile pour l'examiner
 *   E2E_ENTRY=load npm run e2e:backup   mesure de charge (test/e2e/load.e2e.ts)
 *   E2E_NO_PULL=1 …                 essaie l'image de l'API construite localement (docker build -t …:develop)
 */
import esbuild from "esbuild";
import { execFileSync, spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

/** Scénario lancé : `backup` (fonctionnel, par défaut) ou `load` (mesure de charge, E2E_ENTRY=load). */
const entry = process.env.E2E_ENTRY ?? "backup";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "scripts/e2e-backup");
const compose = (...args) => execFileSync("docker", ["compose", "-f", path.join(dir, "compose.yml"), ...args], { stdio: ["ignore", "pipe", "inherit"] }).toString();
const garage = (...args) => execFileSync("docker", ["compose", "-f", path.join(dir, "compose.yml"), "exec", "-T", "garage", "/garage", ...args], { stdio: ["ignore", "pipe", "ignore"] }).toString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(what, test, tries = 120) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await test()) return;
    } catch {
      // pas encore prêt
    }
    await sleep(1000);
  }
  throw new Error(`${what} : pas prêt à temps`);
}

let code = 1;
try {
  if (!process.env.E2E_NO_PULL) compose("pull", "-q", "api"); // E2E_NO_PULL=1 : image construite localement
  compose("up", "-d");
  await waitFor("Garage", () => /HEALTHY NODES/.test(garage("status")));
  const node = garage("status").split("\n").find((l) => l.includes("NO ROLE ASSIGNED"))?.trim().split(/\s+/)[0];
  if (node) {
    garage("layout", "assign", "-z", "dc1", "-c", "1G", node);
    garage("layout", "apply", "--version", "1");
  }
  garage("key", "import", "--yes", "-n", "api", "GK000000000000000000000e21", "e2".repeat(32));
  garage("key", "import", "--yes", "-n", "gc", "GK000000000000000000000e22", "e3".repeat(32));
  garage("bucket", "create", "eactes-backup-e2e");
  for (const k of ["GK000000000000000000000e21", "GK000000000000000000000e22"]) garage("bucket", "allow", "--read", "--write", "eactes-backup-e2e", "--key", k);
  await waitFor("API", async () => (await fetch("http://localhost:39095/api/healthz/readiness")).ok, 180);

  const out = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-backup-"));
  await esbuild.build({
    entryPoints: [path.join(root, `test/e2e/${entry}.e2e.ts`)],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    outfile: path.join(out, `${entry}.e2e.js`),
    alias: { obsidian: path.join(root, "test/obsidian-stub.ts") },
    loader: { ".base": "text", ".md": "text" },
    logLevel: "error",
  });
  const r = spawnSync(process.execPath, [path.join(out, `${entry}.e2e.js`)], { stdio: "inherit", env: { ...process.env, E2E_COMPOSE: path.join(dir, "compose.yml") } });
  code = r.status ?? 1;
} catch (e) {
  console.error(`essai de bout en bout : ${e.message}`);
  try {
    console.error(compose("logs", "--tail", "80", "api"));
  } catch {
    // pile absente
  }
} finally {
  if (!process.env.E2E_KEEP) compose("down", "-v");
}
process.exit(code);

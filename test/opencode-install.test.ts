import { test } from "node:test";
import * as assert from "node:assert/strict";
import { compareVersions, downloadVerified, managedOpencodePaths, npmDist, opencodeBinaryOf, opencodePackages, opencodeTarget, tarEntry } from "../src/opencode-install";
import { createHash } from "node:crypto";
import { deviceOpencodePath, withOpencodeBinary } from "../src/copilot";

// OpenCode téléchargé par le plugin (paquets npm officiels), copies de Copilot reconnues, chemin indiqué à Copilot.

test("opencodePackages : paquet précis d'abord (musl, baseline), comme Copilot", () => {
  assert.deepEqual(opencodePackages({ platform: "linux", arch: "x64", musl: false, avx2: true }), ["@opencode/cli-linux-x64"]);
  assert.deepEqual(opencodePackages({ platform: "linux", arch: "x64", musl: true, avx2: false }), [
    "@opencode/cli-linux-x64-baseline-musl",
    "@opencode/cli-linux-x64-musl",
    "@opencode/cli-linux-x64-baseline",
    "@opencode/cli-linux-x64",
  ]);
  assert.deepEqual(opencodePackages({ platform: "windows", arch: "x64" }), ["@opencode/cli-windows-x64"], "AVX2 inconnu : version courante");
  assert.deepEqual(opencodePackages({ platform: "darwin", arch: "arm64" }), ["@opencode/cli-darwin-arm64"]);
});

test("compareVersions / managedOpencodePaths : copie de Copilot la plus récente d'abord", () => {
  assert.ok(compareVersions("2.10.0", "2.9.9") > 0);
  assert.equal(compareVersions("2.2.7", "2.2.7"), 0);
  assert.deepEqual(managedOpencodePaths("/home/u", ["2.2.7", ".tmp-2.3.0-1", "2.10.1"], false), [
    "/home/u/.obsidian-copilot/opencode/2.10.1/bin/opencode",
    "/home/u/.obsidian-copilot/opencode/2.2.7/bin/opencode",
  ]);
  assert.deepEqual(managedOpencodePaths("C:\\Users\\a", ["2.2.7"], true), ["C:\\Users\\a\\.obsidian-copilot\\opencode\\2.2.7\\bin\\opencode.exe"]);
});

/** Archive tar minimale (ustar) : un en-tête par fichier, contenu complété à 512 octets, deux blocs de fin. */
function tar(files: [name: string, data: string, prefix?: string][]): Uint8Array {
  const blocks: Uint8Array[] = [];
  const enc = new TextEncoder();
  for (const [name, data, prefix] of files) {
    const h = new Uint8Array(512);
    h.set(enc.encode(name), 0);
    h.set(enc.encode(data.length.toString(8).padStart(11, "0")), 124);
    h[156] = 48; // « 0 » : fichier
    h.set(enc.encode("ustar"), 257);
    if (prefix) h.set(enc.encode(prefix), 345);
    blocks.push(h);
    const body = new Uint8Array(Math.ceil(data.length / 512) * 512);
    body.set(enc.encode(data));
    blocks.push(body);
  }
  blocks.push(new Uint8Array(1024));
  const out = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
  let off = 0;
  for (const b of blocks) (out.set(b, off), (off += b.length));
  return out;
}

test("tarEntry : fichier trouvé après d'autres (taille non multiple de 512, préfixe ustar), null sinon", () => {
  const t = tar([["package/package.json", "x".repeat(700)], ["package/bin/opencode", "#!bin"], ["opencode.exe", "EXE", "package/bin"]]);
  assert.equal(new TextDecoder().decode(tarEntry(t, "package/bin/opencode")!), "#!bin");
  assert.equal(new TextDecoder().decode(tarEntry(t, "package/bin/opencode.exe")!), "EXE");
  assert.equal(tarEntry(t, "package/bin/absent"), null);
});

test("withOpencodeBinary : chemin dans le profil du poste (seul lu par Copilot), le reste intact ; null si déjà fait", () => {
  const dev = "58e3c4da-366c-41b7-a8e6-100b0d4b7045";
  const data = { other: 1, agentMode: { activeBackend: "opencode", backends: { opencode: { defaultMode: "auto" } }, deviceProfiles: { autre: { opencode: { binaryPath: "/x" } }, [dev]: { claudeCliPath: "/c", opencode: { binaryPath: "/old", binarySource: "managed", binaryVersion: "2.2.7", probeSessionId: "s" } } } } };
  const bin = { path: "/home/u/.opencode/bin/opencode", version: "2.7.0", source: "custom" as const };
  const next = withOpencodeBinary(data, dev, bin)!;
  assert.equal(deviceOpencodePath(next, dev), bin.path);
  const am = (next as typeof data).agentMode;
  assert.deepEqual(am.deviceProfiles[dev], { claudeCliPath: "/c", opencode: { binaryPath: bin.path, binarySource: "custom", binaryVersion: "2.7.0", probeSessionId: "s" } });
  assert.deepEqual(am.deviceProfiles.autre, { opencode: { binaryPath: "/x" } }, "autres postes intacts");
  assert.deepEqual(am.backends, data.agentMode.backends);
  assert.equal((next as typeof data).other, 1);
  assert.equal(withOpencodeBinary(next, dev, bin), null);
  assert.equal(deviceOpencodePath(withOpencodeBinary({}, dev, bin), dev), bin.path, "Copilot jamais ouvert : réglages créés");
  assert.equal(deviceOpencodePath(null, dev), "");
});

test("opencodeBinaryOf : copie de Copilot (managed, version du dossier) ou autre (custom, version de --version)", () => {
  assert.deepEqual(opencodeBinaryOf("/home/u/.obsidian-copilot/opencode/2.2.7/bin/opencode", ""), { version: "2.2.7", source: "managed" });
  assert.deepEqual(opencodeBinaryOf("C:\\Users\\a\\.obsidian-copilot\\opencode\\2.2.7\\bin\\opencode.exe", ""), { version: "2.2.7", source: "managed" });
  assert.deepEqual(opencodeBinaryOf("/home/u/.opencode/bin/opencode", "opencode v2.7.0\n"), { version: "2.7.0", source: "custom" });
  assert.deepEqual(opencodeBinaryOf("/usr/bin/opencode", ""), { version: "", source: "custom" });
});

test("opencodeTarget : système, processeur, musl et AVX2 (Linux x64), null si non pris en charge", () => {
  assert.deepEqual(opencodeTarget("win32", "x64", false, null), { platform: "windows", arch: "x64" });
  assert.deepEqual(opencodeTarget("darwin", "arm64", false, null), { platform: "darwin", arch: "arm64" });
  assert.deepEqual(opencodeTarget("linux", "x64", true, "flags : sse4_2 avx avx2 bmi2"), { platform: "linux", arch: "x64", musl: false, avx2: true });
  assert.deepEqual(opencodeTarget("linux", "x64", false, "flags : sse4_2 avx"), { platform: "linux", arch: "x64", musl: true, avx2: false });
  assert.deepEqual(opencodeTarget("linux", "x64", true, null), { platform: "linux", arch: "x64", musl: false }, "cpuinfo illisible : AVX2 inconnu");
  assert.deepEqual(opencodeTarget("linux", "arm64", true, "flags"), { platform: "linux", arch: "arm64", musl: false });
  assert.equal(opencodeTarget("freebsd", "x64", true, null), null);
  assert.equal(opencodeTarget("linux", "ia32", true, null), null);
});

/** fetch factice : réponse par adresse (absente : 404). */
function withFetch(routes: Record<string, () => Response>, run: () => Promise<void>): Promise<void> {
  const real = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (url: string) => (seen.push(url), routes[url]?.() ?? new Response("", { status: 404 }))) as typeof fetch;
  return run().finally(() => (globalThis.fetch = real));
}

test("npmDist : premier paquet publié de la cible (404 : suivant), sinon erreur", async () => {
  const dist = { version: "2.7.0", dist: { tarball: "https://r/t.tgz", integrity: "sha512-abc" } };
  const base = "https://registry.npmjs.org/@opencode%2Fcli-linux-x64";
  await withFetch({ [`${base}/latest`]: () => Response.json(dist) }, async () => {
    const t = { platform: "linux" as const, arch: "x64" as const, musl: true, avx2: true };
    assert.deepEqual(await npmDist(t), { version: "2.7.0", tarball: "https://r/t.tgz", integrity: "sha512-abc" }, "-musl absent : paquet courant");
    await assert.rejects(npmDist({ platform: "windows", arch: "arm64" }), /introuvable/);
  });
  await withFetch({ [`${base}/latest`]: () => new Response("", { status: 503 }) }, () =>
    assert.rejects(npmDist({ platform: "linux", arch: "x64" }), /registre npm : 503/)
  );
});

test("downloadVerified : archive reçue par morceaux, progression, empreinte sha512 vérifiée", async () => {
  const body = Buffer.from("x".repeat(3000));
  const integrity = `sha512-${createHash("sha512").update(body).digest("base64")}`;
  const ok = () => new Response(body, { headers: { "content-length": String(body.length) } });
  await withFetch({ "https://r/t.tgz": ok }, async () => {
    const seen: number[] = [];
    const got = await downloadVerified("https://r/t.tgz", integrity, (f) => seen.push(f));
    assert.ok(got.equals(body));
    assert.equal(seen.at(-1), 1);
    await assert.rejects(downloadVerified("https://r/t.tgz", "sha512-autre"), /altérée/);
    await assert.rejects(downloadVerified("https://r/absent.tgz", integrity), /téléchargement : 404/);
  });
});

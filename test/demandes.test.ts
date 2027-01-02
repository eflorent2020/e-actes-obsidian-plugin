import { test } from "node:test";
import * as assert from "node:assert/strict";
import { demandeUri, etatNote, etatPath, launchCommand, motifRefus, parseDemande, sansNom } from "../src/anonymisation/demandes-core";
import { DEMANDES_INACTIVES, demandesConsigne, editorContent } from "../src/vault-init/agents";

test("demande de l'assistant : numéro de dossier seulement, opération connue", () => {
  assert.deepEqual(parseDemande({ op: "anonymiser", dossier: "2025-022" }), { op: "anonymiser", numero: "2025-022" });
  assert.deepEqual(parseDemande({ op: "deanonymiser", dossier: " 2026-1047 " }), { op: "deanonymiser", numero: "2026-1047" });
  for (const dossier of ["Dupont", "2025-022 Dupont c. Martin", "../10 Dossiers", "", "25-022", undefined])
    assert.ok("erreur" in parseDemande({ op: "anonymiser", dossier }), String(dossier));
  assert.ok("erreur" in parseDemande({ op: "supprimer", dossier: "2025-022" }));
  assert.ok("erreur" in parseDemande({ dossier: "2025-022" }));
});

test("adresse et commande : coffre encodé ; PowerShell sous Windows (Git Bash, PowerShell, cmd), open, xdg-open", () => {
  const uri = demandeUri("Coffre d'Alex", "anonymiser", "2025-022");
  assert.equal(uri, "obsidian://alex?vault=Coffre%20d'Alex&op=anonymiser&dossier=2025-022");
  assert.equal(launchCommand("win32", uri), `powershell -NoProfile -Command "Start-Process 'obsidian://alex?vault=Coffre%20d''Alex&op=anonymiser&dossier=2025-022'"`);
  assert.equal(launchCommand("darwin", uri), `open 'obsidian://alex?vault=Coffre%20d'\\''Alex&op=anonymiser&dossier=2025-022'`);
  assert.match(launchCommand("linux", demandeUri("alex-coffre", "deanonymiser", "AAAA-NNN")), /^xdg-open 'obsidian:\/\/alex\?vault=alex-coffre&op=deanonymiser&dossier=AAAA-NNN'$/);
});

test("note d'état : dans _Demandes du bac à sable, propriétés lisibles, sans nom", () => {
  const p = etatPath("15 Bac à sable", new Date(2027, 0, 2, 9, 5), "anonymiser", "2025-022");
  assert.equal(p, "15 Bac à sable/_Demandes/2027-01-02 0905 anonymiser 2025-022.md");
  const n = etatNote({ op: "anonymiser", numero: "2025-022", date: "2027-01-02T08:05:00Z", etat: "terminé", message: "ok", copie: "15 Bac à sable/2025-022 DUP_1 - anonymisé" });
  assert.match(n, /^---\ndemande: anonymiser\nnumero_dossier: "2025-022"\netat: terminé\ncopie: "15 Bac à sable\/2025-022 DUP_1 - anonymisé"\n/);
  assert.match(etatNote({ op: "deanonymiser", numero: "2025-022", date: "d", etat: "refusé", message: "non" }), /\ncopie: \n/);
  assert.equal(
    sansNom("Anonymisation impossible : « 10 Dossiers/2025-022 Dupont c. Martin/Notes/x.md » puis « 2025-022 Dupont c. Martin »", "2025-022 Dupont c. Martin", "10 Dossiers/2025-022 Dupont c. Martin", "2025-022"),
    "Anonymisation impossible : « 2025-022/Notes/x.md » puis « 2025-022 »"
  );
});

test("AGENTS bac à sable : consigne des demandes (commandes exactes, pas de contournement, dé-anonymisation à la demande de l'utilisateur)", () => {
  const cmd = { anonymiser: "xdg-open 'obsidian://alex?vault=v&op=anonymiser&dossier=AAAA-NNN'", deanonymiser: "xdg-open 'obsidian://alex?vault=v&op=deanonymiser&dossier=AAAA-NNN'" };
  const on = editorContent(true, false, true, cmd);
  assert.ok(on.includes(demandesConsigne(cmd)));
  for (const c of Object.values(cmd)) assert.ok(on.includes("`" + c + "`"), c);
  assert.match(on, /ne contourne jamais le\n  refus/);
  assert.match(on, /seulement si l'utilisateur la demande dans la conversation/);
  assert.match(on, /jamais un\n  nom/);
  assert.doesNotMatch(on, /\{\{/);
  const off = editorContent(true, false, true);
  assert.ok(off.includes(DEMANDES_INACTIVES));
  assert.doesNotMatch(off, /obsidian:\/\/alex|\{\{/);
});

test("Linux (AppImage) : entrée .desktop des adresses obsidian://, jamais à la place d'une autre application", async () => {
  const { desktopEntry, handlerAction, DESKTOP_NAME } = await import("../src/anonymisation/linux-handler");
  const e = desktopEntry("/home/u/bin/Obsidian-1.16.2.AppImage");
  assert.match(e, /^\[Desktop Entry\]\n/);
  assert.match(e, /\nExec="\/home\/u\/bin\/Obsidian-1\.16\.2\.AppImage" %u\n/);
  assert.match(e, /\nMimeType=x-scheme-handler\/obsidian;\n/);
  assert.match(desktopEntry('/a "b"/$c.AppImage'), /Exec="\/a \\"b\\"\/\\\$c\.AppImage" %u/);
  assert.equal(handlerAction("", null, e), "ecrire", "rien d'associé");
  assert.equal(handlerAction("obsidian.desktop\n", null, e), "rien", "autre application : jamais remplacée");
  assert.equal(handlerAction(DESKTOP_NAME, e, e), "rien", "déjà à jour");
  assert.equal(handlerAction(DESKTOP_NAME, desktopEntry("/old/Obsidian-1.15.AppImage"), e), "ecrire", "AppImage mise à jour");
});

test("Linux (AppImage) : nom du fichier AppImage d'après le montage d'Obsidian", async () => {
  const { mountedAppImage } = await import("../src/anonymisation/linux-handler");
  const info = [
    "46 1 8:2 / / rw,relatime shared:1 - ext4 /dev/sda2 rw",
    "120 46 0:57 / /tmp/.mount_Obsidie0Elcu ro,nosuid,nodev,relatime shared:425 - fuse.Obsidian-1.16.2.AppImage Obsidian-1.16.2.AppImage ro,user_id=1000",
    "121 46 0:58 / /tmp/.mount_Autre ro shared:426 - fuse.Autre.AppImage Autre.AppImage ro",
  ].join("\n");
  assert.equal(mountedAppImage(info, "/tmp/.mount_Obsidie0Elcu"), "Obsidian-1.16.2.AppImage");
  assert.equal(mountedAppImage(info, "/usr/share/obsidian"), null, ".deb : pas de montage");
  assert.equal(mountedAppImage(info, "/"), null, "pas une AppImage");
});

test("demande de l'assistant : refusée si désactivée, invalide, ou si une autre attend", () => {
  const ok = parseDemande({ op: "anonymiser", dossier: "2025-022" });
  assert.equal(motifRefus(true, ok, false), null);
  assert.match(motifRefus(false, ok, false) ?? "", /désactivée/);
  assert.match(motifRefus(true, parseDemande({ op: "x", dossier: "2025-022" }), false) ?? "", /opération inconnue/);
  assert.match(motifRefus(true, ok, true) ?? "", /attend déjà/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, settingSecretId } from "../src/core/store";

/** Faux plugin : data.json en mémoire, trousseau d'Obsidian en mémoire. */
function fakePlugin(data: unknown, withSecrets = true) {
  const secrets = new Map<string, string>();
  const plugin = {
    saved: data as Record<string, unknown> | null,
    app: { appId: "e54bb9ddd40b3d02", ...(withSecrets ? { secretStorage: { getSecret: (id: string) => secrets.get(id) ?? null, setSecret: (id: string, v: string) => secrets.set(id, v) } } : {}) },
    loadData: async () => plugin.saved,
    saveData: async (d: Record<string, unknown>) => void (plugin.saved = JSON.parse(JSON.stringify(d))),
  };
  return { plugin, secrets };
}
const journal = { log: async () => undefined } as never;

test("mots de passe : repris de data.json, rangés dans le trousseau, retirés du fichier ; relus du trousseau", async () => {
  const { plugin, secrets } = fakePlugin({ settings: { mailPassword: "secret imap ", anonymisationPassword: "anon", mailUser: "me@x.fr" }, state: { onboardingDone: true } });
  const store = new Store(plugin as never, journal);
  await store.load();
  assert.equal(store.settings.mailPassword, "secret imap ");
  assert.equal(secrets.get("alex-mail-e54bb9ddd40b3d02"), "secret imap ");
  assert.equal(secrets.get("alex-anon-e54bb9ddd40b3d02"), "anon");
  const saved = (plugin.saved as { settings: Record<string, unknown> }).settings;
  assert.equal(saved.mailPassword, undefined, "plus en clair dans data.json");
  assert.equal(saved.anonymisationPassword, undefined);
  assert.equal(saved.mailUser, "me@x.fr");

  const again = new Store(plugin as never, journal);
  await again.load();
  assert.equal(again.settings.mailPassword, "secret imap ", "relu du trousseau");
  again.settings.mailPassword = "nouveau";
  await again.save();
  assert.equal(secrets.get("alex-mail-e54bb9ddd40b3d02"), "nouveau");
});

test("mots de passe : Obsidian sans trousseau → gardés dans data.json", async () => {
  const { plugin } = fakePlugin({ settings: { mailPassword: "pw" }, state: { onboardingDone: true } }, false);
  const store = new Store(plugin as never, journal);
  await store.load();
  await store.save();
  assert.equal((plugin.saved as { settings: Record<string, unknown> }).settings.mailPassword, "pw");
});

test("identifiant du secret : propre au coffre, caractères permis seulement", () => {
  assert.equal(settingSecretId("mailPassword", "E54B_bd"), "alex-mail-e54bbd");
  assert.equal(settingSecretId("anonymisationPassword", "abc"), "alex-anon-abc");
});

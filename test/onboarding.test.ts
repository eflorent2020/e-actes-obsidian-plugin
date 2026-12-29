import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "../src/settings";
import { loadState } from "../src/core/store";
import { ONBOARDING_ITEMS, onboardingMissing } from "../src/onboarding-checklist";
import { mergeClaudeRules } from "../src/vault-init/claude-permissions";
import { editorContent } from "../src/vault-init/agents";

const complete = {
  ...DEFAULT_SETTINGS,
  avocatParDefaut: "Me Dupont",
  anonymisationPassword: "un vrai mot de passe",
};

test("configuration initiale : coffre neuf, tout manque ; coffre complet, rien ne manque", () => {
  assert.equal(onboardingMissing(DEFAULT_SETTINGS).length, ONBOARDING_ITEMS.length - 1, "Outlook par défaut : messagerie faite");
  assert.deepEqual(onboardingMissing(complete), []);
});

test("configuration initiale : messagerie IMAP incomplète, champ blanc", () => {
  const imap = { ...complete, mailBackend: "imap" as const, imapHost: "imap.x.fr", smtpHost: "smtp.x.fr", mailUser: "me" };
  assert.deepEqual(onboardingMissing(imap), ["Messagerie (Outlook local, ou serveurs IMAP / SMTP)"]);
  assert.deepEqual(onboardingMissing({ ...imap, mailPassword: "p" }), []);
  assert.equal(onboardingMissing({ ...complete, avocatParDefaut: "  " }).length, 1, "espaces seuls : non renseigné");
});

test("configuration initiale : drapeau lu dans state ; anciennes demandes de l'assistant ignorées", () => {
  assert.equal(loadState({ onboardingDone: true }, {}).onboardingDone, true);
  assert.equal(loadState({ onboardingDone: "oui" }, {}).onboardingDone, false, "seulement le booléen true");
  assert.ok(!("connecterAssistant" in loadState({ connecterAssistant: true }, {})), "plus de demande écrite par l'assistant");
});

test("règles de Claude Code : refus et autorisations fusionnés ensemble, rien à écrire si déjà en place", () => {
  const rules = { deny: ["Read(./10 Dossiers/**)"], allow: ["Edit(./x/data.json)"] };
  const none = { deny: [], allow: [] };
  const on = mergeClaudeRules(null, rules, none)!;
  assert.deepEqual(JSON.parse(on), { permissions: { deny: rules.deny, allow: rules.allow } });
  assert.equal(mergeClaudeRules(on, rules, rules), null);
  const onlyAllow = JSON.parse(mergeClaudeRules(on, { deny: [], allow: rules.allow }, rules)!);
  assert.deepEqual(onlyAllow, { permissions: { allow: rules.allow } }, "fin de restriction seule");
  assert.equal(mergeClaudeRules(null, none, none), null, "rien sans fichier : rien créé");
});


test("AGENTS.md : version bac à sable seule ou instructions complètes, jamais de version de configuration", () => {
  assert.doesNotMatch(editorContent(true, true), /Configuration initiale du cabinet|\{\{/);
  assert.doesNotMatch(editorContent(false), /Configuration initiale du cabinet/);
});

import { offerOf } from "../src/auth";
test("offre du compte d'après les rôles : abonnement, assistant IA, sauvegarde", () => {
  assert.deepEqual(offerOf(["USER", "CUSTOMER", "LLM_ROUTER"]), { subscribed: true, ia: true, backup: false });
  assert.deepEqual(offerOf(["USER", "FREEBIE", "BACKUP_BETA"]), { subscribed: true, ia: false, backup: true });
  assert.deepEqual(offerOf(["USER"]), { subscribed: false, ia: false, backup: false });
  assert.deepEqual(offerOf(null), { subscribed: false, ia: false, backup: false });
});

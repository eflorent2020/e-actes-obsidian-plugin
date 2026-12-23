import { test } from "node:test";
import * as assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "../src/settings";
import { loadState } from "../src/core/store";
import { ONBOARDING_ITEMS, ONBOARDING_PATH, claudianReglagesValides, onboardingMissing } from "../src/onboarding-checklist";
import { mergeClaudeRules, mergeDenyRules, onboardingAllowRules } from "../src/vault-init/claude-permissions";
import { editorContent } from "../src/vault-init/agents";
import { endsOnboarding, onboardingInstructions } from "../src/onboarding";

const complete = {
  ...DEFAULT_SETTINGS,
  avocatParDefaut: "Me Dupont",
  anonymisationPassword: "un vrai mot de passe",
};

test("configuration initiale : coffre neuf, tout manque ; coffre complet, rien ne manque", () => {
  assert.equal(onboardingMissing(DEFAULT_SETTINGS).length, ONBOARDING_ITEMS.length - 1, "Outlook par défaut : messagerie faite");
  assert.deepEqual(onboardingMissing(complete), []);
});

test("configuration initiale : messagerie IMAP incomplète, mot de passe d'anonymisation par défaut, champ blanc", () => {
  const imap = { ...complete, mailBackend: "imap" as const, imapHost: "imap.x.fr", smtpHost: "smtp.x.fr", mailUser: "me" };
  assert.deepEqual(onboardingMissing(imap), ["Messagerie (Outlook local, ou serveurs IMAP / SMTP)"]);
  assert.deepEqual(onboardingMissing({ ...imap, mailPassword: "p" }), []);
  assert.equal(onboardingMissing({ ...complete, anonymisationPassword: "1234" }).length, 1);
  assert.equal(onboardingMissing({ ...complete, avocatParDefaut: "  " }).length, 1, "espaces seuls : non renseigné");
});

test("configuration initiale : drapeau lu dans state, réglages de Claudian demandés", () => {
  assert.equal(loadState({ onboardingDone: true }, {}).onboardingDone, true);
  assert.equal(loadState({ onboardingDone: "oui" }, {}).onboardingDone, false, "seulement le booléen true");
  assert.deepEqual(loadState({ claudianReglages: { userName: "Me Dupont" } }, {}).claudianReglages, { userName: "Me Dupont" });
  assert.deepEqual(loadState({ claudianReglages: ["x"] }, {}).claudianReglages, {});
  assert.deepEqual(
    claudianReglagesValides({ userName: "Me Dupont", locale: "fr", chatFontScale: "110", permissionMode: "bypassPermissions", enableAutoTitleGeneration: false }),
    { userName: "Me Dupont", locale: "fr", enableAutoTitleGeneration: false },
    "clés hors liste et types faux ignorés"
  );
});

test("configuration initiale : autorisations allow posées puis retirées, refus et règles du cabinet intacts", () => {
  const allow = onboardingAllowRules(".obsidian/plugins/e-actes", ONBOARDING_PATH, "40 Personnes");
  assert.deepEqual(allow, [
    "Read(./.claude/AGENT-onboarding.md)",
    "Read(./.obsidian/plugins/e-actes/data.json)",
    "Edit(./.obsidian/plugins/e-actes/data.json)",
    "Read(./40 Personnes/Avocats/**)",
    "Write(./40 Personnes/Avocats/**)",
    "Edit(./40 Personnes/Avocats/**)",
  ]);
  const mine = JSON.stringify({ permissions: { allow: ["Bash(npm:*)"], deny: ["Read(./secret)"] } });
  const on = JSON.parse(mergeDenyRules(mine, allow, [], "allow")!);
  assert.deepEqual(on.permissions.allow, ["Bash(npm:*)", ...allow]);
  assert.deepEqual(on.permissions.deny, ["Read(./secret)"]);
  const off = JSON.parse(mergeDenyRules(JSON.stringify(on), [], allow, "allow")!);
  assert.deepEqual(off.permissions, { allow: ["Bash(npm:*)"], deny: ["Read(./secret)"] });
});

test("configuration initiale : AGENTS.md renvoie aux instructions cachées, sans section bac à sable", () => {
  const c = editorContent(false, true, true);
  assert.match(c, /Configuration initiale du cabinet \(en cours\)/);
  assert.ok(c.includes(ONBOARDING_PATH));
  assert.doesNotMatch(c, /Mode bac à sable \(restriction active\)|\{\{/);
  assert.doesNotMatch(editorContent(true, true, false), /Configuration initiale/);
});

test("configuration initiale : refus et autorisations fusionnés ensemble, rien à écrire si déjà en place", () => {
  const rules = { deny: ["Read(./10 Dossiers/**)"], allow: ["Edit(./x/data.json)"] };
  const none = { deny: [], allow: [] };
  const on = mergeClaudeRules(null, rules, none)!;
  assert.deepEqual(JSON.parse(on), { permissions: { deny: rules.deny, allow: rules.allow } });
  assert.equal(mergeClaudeRules(on, rules, rules), null);
  const onlyAllow = JSON.parse(mergeClaudeRules(on, { deny: [], allow: rules.allow }, rules)!);
  assert.deepEqual(onlyAllow, { permissions: { allow: rules.allow } }, "fin de restriction seule");
  assert.equal(mergeClaudeRules(null, none, none), null, "rien sans fichier : rien créé");
});

test("configuration initiale : instructions avec le chemin de data.json, sans variable restante", () => {
  const t = onboardingInstructions(".obsidian/plugins/e-actes");
  assert.ok(t.includes("`.obsidian/plugins/e-actes/data.json`"));
  assert.doesNotMatch(t, /\{\{/);
  for (const k of ["siret", "code_postal", "tva_intracommunautaire", "mailBackend", "anonymisationPassword", "avocatParDefaut", "onboardingDone", "Compte e-actes.app", "Connecter Claudian"]) assert.ok(t.includes(k), k);
  assert.doesNotMatch(t, /piste|ocrApiKey/i, "plus de PISTE ni de clé d'API OCR");
});

test("configuration initiale : terminée quand le panneau de l'assistant ouvert pour elle est fermé", () => {
  assert.equal(endsOnboarding(true, true, false), true, "panneau fermé pendant la configuration");
  assert.equal(endsOnboarding(true, true, true), false, "panneau toujours là");
  assert.equal(endsOnboarding(false, true, false), false, "surveillance non armée (déplacement du panneau, démarrage)");
  assert.equal(endsOnboarding(true, false, false), false, "configuration déjà terminée");
});

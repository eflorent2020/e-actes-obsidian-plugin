import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  applyReplacements,
  toDisplay,
  fromDisplay,
  buildManifestNote,
  countPlaceholders,
  trigram,
  expectedTrigram,
  isContextPath,
  hasDisplayToken,
  deriveKeys,
  findNameDetections,
  folderStamp,
  intituleNames,
  isoLocal,
  nameTokens,
  newSessionId,
  parseManifestNote,
  safeSegment,
  seal,
  uniqueTokens,
  unseal,
  AnonManifest,
  returnStatus,
  sha256,
  unreturnedNotes,
  caseNumberForms,
  caseNumberOf,
  casesWithNumber,
  clampSegment,
  copyReuse,
  notesToAnonymize,
  keepSpans,
  subtractSpans,
  confirmedNames,
  intituleMaybeNames,
  withCaseVariants,
  restoreVariants,
} from "../src/anonymisation/core";

test("anonymisation : mots d'un nom (civilités, particules, politesse, initiales retirées ; parties d'un nom composé)", () => {
  assert.deepEqual(nameTokens("Me Jean-Pierre de La Tour"), ["Jean-Pierre", "Jean", "Pierre", "Tour"]);
  assert.deepEqual(nameTokens("Madame Claire Dupont épouse Martin"), ["Claire", "Dupont", "Martin"]);
  assert.deepEqual(nameTokens("M. J. Durand"), ["Durand"]);
  assert.deepEqual(nameTokens("Jean Dupont <jean.dupont@gmail.com>"), ["Jean", "Dupont"]);
  assert.deepEqual(nameTokens("Bien Cordialement"), []);
  assert.deepEqual(nameTokens("Votre dévouée Sabine"), ["Sabine"]);
});

test("anonymisation : noms déclarés écrits en minuscules gardés (dossier « dupont c. durand »), pas les mots de liaison", () => {
  assert.deepEqual(nameTokens("dupont"), [], "deviné : majuscule exigée");
  assert.deepEqual(nameTokens("dupont", true), ["dupont"], "déclaré : gardé");
  assert.deepEqual(nameTokens("jean-pierre dupont épouse martin", true), ["jean-pierre", "jean", "pierre", "dupont", "martin"]);
  assert.deepEqual(nameTokens("Claire Dupont épouse Martin", true), ["Claire", "Dupont", "Martin"], "avec majuscules : règle inchangée");
  assert.deepEqual(nameTokens("Durand et fils", true), ["Durand"]);
  assert.deepEqual(nameTokens("sci les tilleuls", true), ["tilleuls"], "formes de société et particules retirées");
  assert.deepEqual(intituleNames("2026-001 dupont c. durand"), ["dupont", "durand"]);
  assert.deepEqual(uniqueTokens(["dupont", "lunettes"]).map((t) => t.t), ["lunettes", "dupont"]);
});

test("anonymisation : noms tirés du nom du dossier d'affaire", () => {
  assert.deepEqual(intituleNames("2026-014 Dupont c. Dupont"), ["Dupont", "Dupont"]);
  assert.deepEqual(intituleNames("2015-046 Monges c. Gillet Cour d'Appel"), ["Monges", "Gillet"]);
  assert.deepEqual(intituleNames("2018-139 Chadet - Dettes"), ["Chadet"]);
  assert.deepEqual(intituleNames("2000-031 Accueil"), []);
  assert.deepEqual(intituleMaybeNames("2015-163 Dardaine - Bellaton - Succession"), ["Bellaton"]);
  assert.deepEqual(intituleMaybeNames("2023-057 Longy - Ventes 23 24"), [], "segment de plusieurs mots : pas un nom");
  assert.deepEqual(intituleMaybeNames("2026-014 Dupont c. Dupont"), []);
  assert.deepEqual(confirmedNames(["Bellaton", "Vente"], ["Jean-Marc Bellaton", "Me Durand"]), ["Bellaton"]);
});

test("anonymisation : mots uniques (un nom connu l'emporte sur le même nom deviné), les plus longs d'abord", () => {
  const t = uniqueTokens(["Jean Dupont", "Me Dupont"], ["DUPONT", "Sabine Leroy"]);
  assert.deepEqual(t, [
    { t: "Dupont", sur: true },
    { t: "Sabine", sur: false },
    { t: "Leroy", sur: false },
    { t: "Jean", sur: true },
  ]);
});

test("anonymisation : détections d'un nom connu (toute casse, « _ » et « - » séparent, sans chevauchement)", () => {
  const text = "Dupont c. Dupont-Martin ; DUPONT__1.eml ; monsieur dupont ; Dupontel";
  const d = findNameDetections(text, [{ t: "Dupont-Martin", sur: true }, { t: "Dupont", sur: true }]);
  assert.deepEqual(
    d.map((x) => text.slice(x.start, x.end)),
    ["Dupont", "Dupont-Martin", "DUPONT", "dupont"]
  );
  assert.ok(d.every((x) => x.label === "person" && x.providerId === "alex"));
  assert.equal(new Set(d.map((x) => x.detectionId)).size, d.length, "identifiants uniques");
});

test("anonymisation : détections d'un nom deviné (casse exacte, capitales ; minuscules seulement dans une adresse)", () => {
  const text = "Rose Blanc ; BLANC ; un mur blanc ; rose.blanc@x.fr ; blanc_1.pdf";
  const d = findNameDetections(text, [{ t: "Blanc", sur: false }, { t: "Rose", sur: false }]);
  assert.deepEqual(
    d.map((x) => text.slice(x.start, x.end)),
    ["Rose", "Blanc", "BLANC", "rose", "blanc", "blanc"]
  );
  assert.ok(!d.some((x) => x.start === text.indexOf("blanc ;")), "« un mur blanc » non touché");
});

test("anonymisation : remplacements appliqués", () => {
  assert.equal(applyReplacements("Jean Dupont à Lyon", [{ start: 0, end: 11, replacement: "[P_1]" }, { start: 14, end: 18, replacement: "[A_1]" }]), "[P_1] à [A_1]");
});

test("copyReuse : anonymiser à nouveau vers la même copie — remplacer si rien ne serait perdu, bloquer sinon", () => {
  assert.equal(copyReuse(true, []), "mettre-a-jour", "copie entièrement restituée (ou intacte) : mise à jour");
  assert.equal(copyReuse(true, ["Notes/x.md"]), "notes-en-attente");
  assert.equal(copyReuse(true, null), "dictionnaire-illisible");
  assert.equal(copyReuse(false, null), "sans-dictionnaire");
});

test("clampSegment : noms longs ramenés à la limite du système de fichiers (eCryptfs 143 octets), extension et unicité gardées", () => {
  const bytes = (t: string) => new TextEncoder().encode(t).length;
  const long = "2025-05-23 Courriel à f.BRI_1c - Annexes proposées pour accompagner la dépose du dossier de Curatelle pour notre fils MAR_11 + évaluation.md";
  assert.ok(bytes(long) > 143, "nom de l'erreur ENAMETOOLONG du coffre chiffré");
  const court = clampSegment(long, 135);
  assert.ok(bytes(court) <= 135, `${bytes(court)} octets`);
  assert.ok(court.endsWith(".md"), "extension conservée");
  assert.match(court, / ~[0-9a-f]{8}\.md$/, "empreinte de départage");
  assert.equal(clampSegment(long, 135), court, "déterministe");
  assert.equal(clampSegment("nom court.md", 135), "nom court.md", "nom court intact");
  // deux noms longs qui ne diffèrent que par la fin : départagés par l'empreinte
  const a = clampSegment(`${"x".repeat(140)} alpha.md`, 135);
  const b = clampSegment(`${"x".repeat(140)} beta.md`, 135);
  assert.notEqual(a, b);
  assert.ok(bytes(a) <= 135 && bytes(b) <= 135);
  // accents : jamais de demi-caractère UTF-8
  const accents = clampSegment(`${"é".repeat(100)}.md`, 135);
  assert.ok(bytes(accents) <= 135);
  assert.ok(!accents.includes("\uFFFD"));
  // dossier (pas d'extension) : pas de .md ajouté
  const dossier = clampSegment("y".repeat(200), 135);
  assert.ok(bytes(dossier) <= 135 && !dossier.endsWith(".md"));
});

test("anonymisation : identifiant de session, jetons dans les noms de fichiers", () => {
  const sid = newSessionId();
  assert.match(sid, /^[a-z][a-z0-9]{3}$/);
  assert.equal(safeSegment("2026-014 EFL_1 c. DUP_2b"), "2026-014 EFL_1 c. DUP_2b");
  assert.equal(safeSegment("a: b/c?. [x]"), "a- b-c-. (x)");
  assert.equal(safeSegment("   "), "_");
  // jetons du bac à sable : trigramme + numéro, EFL_7 ; variante de casse EFL_7b
  assert.equal(trigram("Emmanuel FLORENT"), "EFL");
  assert.equal(trigram("Me Jean-Pierre de La Tour"), "JTO");
  assert.equal(trigram("Dupont"), "DUP");
  assert.equal(trigram("Émilie Ôzil"), "EOZ");
  assert.equal(trigram("Li"), "LXX", "nom court : jamais en entier");
  assert.equal(trigram("Bnp"), "BNX");
  assert.equal(trigram("Jean Li"), "JLX");
  assert.equal(trigram("J Dupont"), "JDU");
  assert.equal(trigram(""), "XXX");
  const originals = new Map([["[PERSON_ab12_1]", "Emmanuel FLORENT"], ["[PERSON_ab12_2]", "Dupont"], ["[PERSON_ab12_3]", "Carole Martin"], ["[PERSON_ab12_4]", "Xavier"], ["[PERSON_ab12_5]", "Paul Bert"], ["[PERSON_ab12_6]", "Anne Roux"], ["[PERSON_ab12_7]", "Jean Valjean"], ["[PERSON_ab12_9]", "Hugo"]]);
  const vars = new Set(["[PERSON_ab12_1_2]", "[PERSON_ab12_1_27]", "[PERSON_ab12_4_2]"]);
  const expect = expectedTrigram(originals, vars);
  const tri = (n: string) => trigram(originals.get(`[PERSON_ab12_${n}]`) ?? "");
  assert.equal(toDisplay("[PERSON_ab12_7] et [PERSON_ab12_1_2], [PERSON_ab12_1_27] ; [PERSON_zz99_1]", "ab12", tri), "JVA_7 et EFL_1b, EFL_1aa ; [PERSON_zz99_1]");
  assert.equal(fromDisplay("JVA_7 et EFL_1b, EFL_1aa", "ab12", expect), "[PERSON_ab12_7] et [PERSON_ab12_1_2], [PERSON_ab12_1_27]");
  // séparateur devant une lettre, un chiffre, un souligné ; rien devant une ponctuation ou un autre jeton
  const glued = "de [PERSON_ab12_7]3sau ; carole_[PERSON_ab12_3] ; SAUV_[PERSON_ab12_1]__1.eml ; [PERSON_ab12_2]bertrand ; [PERSON_ab12_4_2]x ; [PERSON_ab12_5][PERSON_ab12_6]. X[PERSON_ab12_2]";
  assert.equal(toDisplay(glued, "ab12", tri), "de JVA_7_3sau ; carole_CMA_3 ; SAUV_EFL_1___1.eml ; DUP_2_bertrand ; XAV_4b_x ; PBE_5ARO_6. XDUP_2");
  for (const t of [glued, "Le client [PERSON_ab12_7] écrit à [PERSON_ab12_1_2].", "[EMAIL_ADDRESS_ab12_1]", "[PERSON_ab12_9]é [PERSON_ab12_9]2024"])
    assert.equal(fromDisplay(toDisplay(t, "ab12", tri), "ab12", expect), t);
  // laissés tels quels : numéro inconnu, trigramme qui ne correspond pas, variante inconnue ou invalide
  assert.equal(fromDisplay("JVA_7 ; XYZ_99 ; IMG_1 ; DUP_7 ; EFL_1c ; JVA_7a", "ab12", expect), "[PERSON_ab12_7] ; XYZ_99 ; IMG_1 ; DUP_7 ; EFL_1c ; JVA_7a");
  // copies du format 4 (PERSONNE_7) et antérieures (format 3, parenthèses, crochets)
  assert.equal(fromDisplay("PERSONNE_7 et PERSONNE_1b ; PERSONNE_99", "ab12", expect), "[PERSON_ab12_7] et [PERSON_ab12_1_2] ; PERSONNE_99");
  assert.equal(fromDisplay("PERSON_7_ab12 et PERSON_1_2_ab12 ; PERSON_7_zz99", "ab12", expect), "[PERSON_ab12_7] et [PERSON_ab12_1_2] ; PERSON_7_zz99");
  assert.equal(fromDisplay("(PERSON_ab12_7) [PERSON_ab12_8]", "ab12", expect), "[PERSON_ab12_7] [PERSON_ab12_8]");
  assert.equal(countPlaceholders("[PERSON_ab12_1] et PERSONNE_3b, ADDRESS_3_ab12, [PERSON_x_1]", "ab12"), 3);
  assert.equal(hasDisplayToken("voir EFL_1 et IMG_1234", "ab12", expect), true);
  assert.equal(hasDisplayToken("IMG_1234, ABC_1", "ab12", expect), false);
});

test("anonymisation : horodatages", () => {
  const d = new Date(2026, 11, 14, 8, 5, 9);
  assert.equal(folderStamp(d), "2026-12-14 08h05");
  assert.match(isoLocal(d), /^2026-12-14T08:05:09[+-]\d{2}:\d{2}$/);
});

test("anonymisation : chiffrement (mot de passe), mauvais mot de passe refusé", async () => {
  const kdf = { algo: "scrypt" as const, N: 1024, r: 8, p: 1, salt: Buffer.from("0123456789abcdef").toString("base64") };
  const k = await deriveKeys("1234", kdf);
  assert.equal(k.session.length, 32);
  assert.notDeepEqual(k.session, k.carte);
  const sealed = seal({ source: "10 Dossiers/2026-014 Dupont c. Dupont" }, k.carte);
  assert.deepEqual(unseal(sealed, k.carte), { source: "10 Dossiers/2026-014 Dupont c. Dupont" });
  const bad = await deriveKeys("0000", kdf);
  assert.throws(() => unseal(sealed, bad.carte));
});

test("anonymisation : note _Anonymisation.md écrite puis relue", () => {
  const m: AnonManifest = {
    format: 1,
    dateAnonymisation: "2026-12-14T08:30:12+01:00",
    session: "ab12",
    numeroDossier: "2026-047",
    langue: "fr",
    moteur: "@stll/anonymize 4.0.0",
    nombreFichiers: 3,
    nombreRemplacements: 12,
    kdf: { algo: "scrypt", N: 32768, r: 8, p: 1, salt: "c2Vs" },
    archive: "YXJjaGl2ZQ==",
    carte: { iv: "aXY=", tag: "dGFn", data: "ZGF0YQ==" },
  };
  const note = buildManifestNote(m);
  assert.match(note, /^---\ntype: anonymisation\nnumero_dossier: 2026-047\ndate_anonymisation: 2026-12-14T08:30:12\+01:00\n/);
  assert.deepEqual(parseManifestNote(note), m);
  assert.deepEqual(parseManifestNote(note.replace(/\n/g, "\r\n")), m, "fins de ligne Windows");
  assert.equal(parseManifestNote("# rien"), null);
  assert.equal(parseManifestNote("```json\n{ cassé\n```"), null);
});

test("anonymisation : variantes de casse (même jeton stella, textes différents) restaurées exactement", () => {
  const canon = new Map<string, string>();
  const variantes = new Map<string, string>();
  const t1 = "Dupont et DUPONT et Dupont";
  const reps1 = withCaseVariants(t1, [0, 10, 20].map((s, i) => ({ start: s, end: s + 6, replacement: "[PERSON_ab12_1]" })), canon, variantes);
  assert.deepEqual(reps1.map((r) => r.replacement), ["[PERSON_ab12_1]", "[PERSON_ab12_1_2]", "[PERSON_ab12_1]"]);
  const t2 = "dupont puis DUPONT";
  const reps2 = withCaseVariants(t2, [{ start: 0, end: 6, replacement: "[PERSON_ab12_1]" }, { start: 12, end: 18, replacement: "[PERSON_ab12_1]" }], canon, variantes);
  assert.deepEqual(reps2.map((r) => r.replacement), ["[PERSON_ab12_1_3]", "[PERSON_ab12_1_2]"], "variante déjà vue : même jeton");
  const v = Object.fromEntries(variantes);
  assert.deepEqual(v, { "[PERSON_ab12_1_2]": "DUPONT", "[PERSON_ab12_1_3]": "dupont" });
  assert.equal(restoreVariants("[PERSON_ab12_1_3] puis [PERSON_ab12_1_2] et [PERSON_ab12_1]", v), "dupont puis DUPONT et [PERSON_ab12_1]");
  assert.equal(countPlaceholders("[PERSON_ab12_1_2] [PERSON_ab12_1]", "ab12"), 2);
});

test("anonymisation : numéro de dossier conservé (écritures, positions, morceaux autour)", () => {
  assert.equal(caseNumberOf("2026-047 Dupont c. Dupont"), "2026-047");
  assert.equal(caseNumberOf("Accueil"), null);
  assert.deepEqual(caseNumberForms("2026-047").sort(), ["2026-0047", "2026-047", "2026-47", "20260047"]);
  assert.deepEqual(caseNumberForms(null), []);
  const text = "DOSSIER 20260047 DUPONT ; réf. 2026-47 ; 2026-0475 ; 120260047";
  assert.deepEqual(
    keepSpans(text, caseNumberForms("2026-047")).map(([a, b]) => text.slice(a, b)),
    ["20260047", "2026-47"],
    "pas au milieu d'un autre nombre"
  );
  assert.deepEqual(subtractSpans(0, 20, [[8, 16]]), [[0, 8], [16, 20]]);
  assert.deepEqual(subtractSpans(8, 16, [[8, 16]]), []);
  assert.deepEqual(subtractSpans(5, 30, [[0, 6], [10, 12], [40, 50]]), [[6, 10], [12, 30]]);
});

test("anonymisation : restitution dans le dossier seulement si la copie a changé et pas l'original", () => {
  assert.equal(sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const entry = { source: "Notes/a.md", copie: "Notes/a.md", hashSource: "S0", hashCopie: "C0" };
  const st = (o: Partial<Parameters<typeof returnStatus>[0]>) => returnStatus({ entry, copie: "C1", cible: "S0", restaure: "S1", ...o });
  assert.equal(st({}), "restituer", "copie modifiée, original inchangé");
  assert.equal(st({ copie: "C0" }), "non-modifie", "copie inchangée : rien à faire");
  assert.equal(st({ cible: "S2" }), "cible-modifiee", "original modifié depuis la copie : bloqué");
  assert.equal(st({ cible: null }), "cible-absente");
  assert.equal(st({ restaure: "S0" }), "identique", "modification sans effet une fois dé-anonymisée");
  assert.equal(st({ entry: { source: "x", copie: "x" } }), "sans-empreinte", "copie d'une version antérieure");
  assert.equal(st({ entry: null, cible: null }), "nouveau", "note créée dans le bac à sable");
  assert.equal(st({ entry: null, cible: "S9" }), "cible-existe", "jamais d'écrasement d'une note existante");
});

test("anonymisation : dossier cible retrouvé par son numéro (même renommé)", () => {
  const names = ["2025-022 Dupont c. Durand", "2025-0220 Autre", "2025-023 Martin", "Accueil"];
  assert.deepEqual(casesWithNumber(names, "2025-022"), ["2025-022 Dupont c. Durand"]);
  assert.deepEqual(casesWithNumber(names, "2025-099"), []);
  assert.deepEqual(casesWithNumber(names, ""), []);
});

test("anonymisation : notes perdues à la suppression d'une copie (modifiées ou ajoutées)", () => {
  const fichiers = [
    { source: "a.md", copie: "a.md", hashSource: "S", hashCopie: "A" },
    { source: "b.md", copie: "b.md", hashSource: "S", hashCopie: "B" },
    { source: "c.md", copie: "c.md" },
  ];
  const current = new Map([["a.md", "A"], ["b.md", "B2"], ["c.md", "x"], ["Notes/ia.md", "N"]]);
  assert.deepEqual(unreturnedNotes(fichiers, current), ["Notes/ia.md", "b.md"]);
});

test("anonymisation : fiches de personnes liées (contexte), jamais restituées", () => {
  assert.equal(isContextPath("_Personnes liées/Clients/PERSONNE_1.md"), true);
  assert.equal(isContextPath("_Personnes liées"), true);
  assert.equal(isContextPath("_Personnes liées bis/x.md"), false);
  assert.equal(isContextPath("Notes/_Personnes liées/x.md"), false);
  assert.equal(isContextPath("_Dossier.md"), false);
});

test("notesToAnonymize : seules les notes nouvelles, ou modifiées depuis l'anonymisation, sont refaites", () => {
  const since = Date.parse("2026-12-29T10:00:00+01:00");
  const before = since - 60_000;
  const after = since + 60_000;
  const carte = [
    { source: "a.md", copie: "a.md", hashSource: "h-a" },
    { source: "b.md", copie: "b.md", hashSource: "h-b" },
    { source: "c.md", copie: "c.md", hashSource: "h-c" },
    { source: "ancienne.md", copie: "ancienne.md" },
  ];
  const notes = [
    { rel: "a.md", mtime: before, hash: "h-a2" }, // pas touchée depuis : gardée (la date fait foi)
    { rel: "b.md", mtime: after, hash: "h-b" }, // ouverte, contenu identique : gardée
    { rel: "c.md", mtime: after, hash: "h-c2" }, // modifiée : refaite
    { rel: "ancienne.md", mtime: after, hash: "x" }, // carte sans empreinte, modifiée : refaite
    { rel: "nouvelle.md", mtime: before, hash: "n" }, // jamais copiée : faite
  ];
  assert.deepEqual(notesToAnonymize(notes, carte, since), ["c.md", "ancienne.md", "nouvelle.md"]);
  assert.deepEqual(notesToAnonymize(notes, carte, Number.NaN), ["a.md", "c.md", "ancienne.md", "nouvelle.md"], "date illisible : l'empreinte seule");
});

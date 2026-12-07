import { test } from "node:test";
import * as assert from "node:assert/strict";
import { formatCaseNumber, nextNumber, takenNumbers } from "../src/dossier";
import { DEFAULT_SETTINGS } from "../src/settings";
import { fakeVault } from "./helpers";

// Numérotation des nouveaux dossiers (src/dossier.ts) : plus grand numéro pris de l'année + 1, sans doublon.
// Numéros pris : dossiers de 10 Dossiers, dossiers archivés (toute profondeur jusqu'à 3 niveaux), numero_dossier des
// _Dossier.md. Aucune réservation ; l'ancien numéro REDACTES (numdos_legacy) n'est plus lu.

const s = { ...DEFAULT_SETTINGS };

const { app } = fakeVault({
  "10 Dossiers/2026-001 Alpha c. Beta/_Dossier.md": { fm: { type: "dossier", numero_dossier: "2026-001" } },
  "10 Dossiers/2026-014 Dupont c. Dupont/_Dossier.md": { fm: { type: "dossier", numero_dossier: "2026-014" } },
  "10 Dossiers/2025-099 Ancien c. Ancien/_Dossier.md": { fm: { type: "dossier", numero_dossier: "2025-099" } },
  // dossier mal nommé mais dont la propriété porte un numéro : pris quand même
  "10 Dossiers/Sans numéro/_Dossier.md": { fm: { type: "dossier", numero_dossier: "2026-020" } },
  // archives : 70 Archives/Dossiers/<année>/<dossier> et l'ancien 70 Archives/<année>/<dossier>
  "70 Archives/Dossiers/2027/2026-031 Clos c. Clos/_Dossier.md": { fm: { type: "dossier", numero_dossier: "2026-031" } },
  "70 Archives/2026/2026-007 Vieux c. Vieux/_Dossier.md": { fm: { type: "dossier" } },
  // ancien numéro REDACTES (AAAA + NNNN) : plus lu (dans le coffre, il est toujours égal à numero_dossier)
  "10 Dossiers/2026-002 Repris c. Repris/_Dossier.md": { fm: { type: "dossier", numero_dossier: "2026-002", numdos_legacy: "20260045" } },
  // note qui n'est pas un dossier : ignorée
  "10 Dossiers/2026-014 Dupont c. Dupont/Notes/2026-01-20 RDV.md": { fm: { type: "note", numero_dossier: "2026-900" } },
});

test("takenNumbers : dossiers, archives et numero_dossier de l'année ; rien d'autre (numdos_legacy ignoré)", () => {
  assert.deepEqual([...takenNumbers(app, s, "2026")].sort((a, b) => a - b), [1, 2, 7, 14, 20, 31]);
  assert.deepEqual([...takenNumbers(app, s, "2025")], [99]);
  assert.deepEqual([...takenNumbers(app, s, "2030")], []);
});

test("nextNumber : plus grand + 1 (pas de comblement des trous), 1 pour une année vide, jamais un numéro pris", () => {
  const taken = takenNumbers(app, s, "2026");
  assert.equal(nextNumber(taken), 32);
  assert.ok(!taken.has(nextNumber(taken)));
  assert.equal(nextNumber(new Set()), 1);
  assert.equal(formatCaseNumber("2026", nextNumber(taken)), "2026-032");
  assert.equal(formatCaseNumber("2026", 1000), "2026-1000");
});

test("création successive : chaque nouveau dossier prend le numéro suivant, sans doublon", () => {
  const taken = new Set<number>();
  const made: string[] = [];
  for (let i = 0; i < 5; i++) {
    const n = nextNumber(taken);
    taken.add(n);
    made.push(formatCaseNumber("2026", n));
  }
  assert.deepEqual(made, ["2026-001", "2026-002", "2026-003", "2026-004", "2026-005"]);
  assert.equal(new Set(made).size, made.length);
});

import { defaultAvocatCharge } from "../src/dossier";

test("avocat_charge d'un nouveau dossier : valeur saisie, sinon avocat par défaut (fiche existante), sinon vide", () => {
  const exists = (n: string) => n === "Me Rostaing-Tayard";
  assert.equal(defaultAvocatCharge("", "Me Rostaing-Tayard", exists), "[[Me Rostaing-Tayard]]");
  assert.equal(defaultAvocatCharge("[[Me Autre]]", "Me Rostaing-Tayard", exists), "[[Me Autre]]", "valeur déjà saisie gardée");
  assert.equal(defaultAvocatCharge(undefined, "Me Supprimée", exists), "", "fiche introuvable : rien");
  assert.equal(defaultAvocatCharge(undefined, "", exists), "");
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { stripDossierTemplate } from "../src/gabarits";
import { DOSSIER_BODY } from "../src/dossier";

const BASE = "```base\nfilters:\n  and:\n    - 'type == \"piece\"'\nviews:\n  - type: table\n    name: X\n```";
const IMPORTED = `---
type: dossier
---

# Synthèse

**Résumé :** ALTMANN / VENTE

**Objectifs du client :**

**Points clés :**

> [!info] Repris de REDACTES (dossier 20180093). Matière déduite : **divorce**, à vérifier.

## Prochaines étapes
- [ ]

## Agenda
${BASE}

## Procédures
Chaque procédure a son n° RG et ses actes (un sous-dossier chacun, avec leur bordereau de pièces le cas échéant).
${BASE}

## Pièces
Un sous-dossier par pièce dans \`Pièces/\` : la note \`_Piece.md\` et les fichiers (PDF, images, tableurs…, conversions OCR). Une pièce n'a pas de numéro : il est donné par le bordereau de chaque acte qui la communique.
${BASE}

## Chronologie
Voir [[Chronologie]].

## Intervenants
| Rôle | Code |
|---|---|
| Tiers | X |

## Documents
Voir [[a|b]].
`;

test("ancien _Dossier.md importé : tableau de bord et étiquettes vides retirés, données gardées", () => {
  const out = stripDossierTemplate(IMPORTED);
  assert.equal(
    out,
    `---
type: dossier
---

# Synthèse

**Résumé :** ALTMANN / VENTE

> [!info] Repris de REDACTES (dossier 20180093). Matière déduite : **divorce**, à vérifier.

## Intervenants
| Rôle | Code |
|---|---|
| Tiers | X |

## Documents
Voir [[a|b]].
`
  );
  assert.equal(stripDossierTemplate(out), out); // idempotent
});

test("ce qui a été écrit à la main est gardé (tâches, texte sous une étiquette, autre texte dans une section)", () => {
  const md = `# Synthèse

**Résumé :** Divorce

**Objectifs du client :**
- Maintenir la résidence alternée.

**Points clés :**

## Prochaines étapes
- [ ] Conclusions n°2 avant le **2026-12-01**
- [x] Communiquer les pièces

## Agenda
Attention : audience déplacée.
${BASE}

## Chronologie
Voir [[Chronologie]].
`;
  const out = stripDossierTemplate(md);
  assert.ok(out.includes("**Objectifs du client :**\n- Maintenir la résidence alternée."));
  assert.ok(!out.includes("**Points clés :**"));
  assert.ok(out.includes("## Prochaines étapes\n- [ ] Conclusions n°2"));
  assert.ok(out.includes("## Agenda\nAttention : audience déplacée.\n```base")); // section gardée entière
  assert.ok(!out.includes("## Chronologie"));
});

test("nouveau dossier : corps sans tableau de bord ni gabarit (déjà propre)", () => {
  assert.ok(!/## (Agenda|Pièces|Procédures|Prochaines étapes)|Points clés/.test(DOSSIER_BODY));
  assert.equal(stripDossierTemplate(DOSSIER_BODY).trim(), DOSSIER_BODY.trim());
});

import { ArticleRef, extractReferences } from "./parse";
import type { Status, Verdict } from "./verify";

/**
 * Contrôle des fondements du catalogue des délais (60 Documentation/Délais) : pour chaque délai, les articles cités
 * dans sa propriété `fondement`, vérifiés dans leur version actuelle (Légifrance). Rapport Markdown ; les notes de
 * délais ne sont jamais modifiées. Fonctions pures, testées (test/references-verify.test.ts).
 */

export interface DelaiInfo {
  /** Chemin de la note du délai. */
  path: string;
  code: string;
  libelle: string;
  fondement: string;
}

export interface DelaiRow {
  delai: DelaiInfo;
  status: Status;
  refs: ArticleRef[];
  verdicts: Verdict[];
  notes: string[];
}

const A_VERIFIER = /[àa] v[ée]rifier/i;
const ICON: Record<Status, string> = { ok: "✅", warn: "⚠️", error: "❌", skipped: "⏸️" };
const RANK: Status[] = ["ok", "skipped", "warn", "error"];
const worst = (a: Status, b: Status) => (RANK.indexOf(a) >= RANK.indexOf(b) ? a : b);
const keyOf = (r: ArticleRef) => `${r.code}|${r.num}`;

/** Articles (de codes identifiés) cités dans un fondement. */
export function fondementRefs(fondement: string): ArticleRef[] {
  return extractReferences(fondement).filter((r): r is ArticleRef => r.kind === "article" && !!r.code);
}

/** Articles distincts de tout le catalogue (une seule vérification par article). */
export function uniqueRefs(delais: DelaiInfo[]): ArticleRef[] {
  const m = new Map<string, ArticleRef>();
  for (const d of delais) for (const r of fondementRefs(d.fondement)) if (!m.has(keyOf(r))) m.set(keyOf(r), r);
  return [...m.values()];
}

/** Ligne de rapport d'un délai, d'après les verdicts des articles. (fonction pure, testée) */
export function delaiRow(d: DelaiInfo, verdicts: Verdict[]): DelaiRow {
  const notes: string[] = [];
  if (!d.fondement.trim()) return { delai: d, status: "error", refs: [], verdicts: [], notes: ["Fondement absent : à renseigner."] };
  const refs = fondementRefs(d.fondement);
  const mine = refs.map((r) => verdicts.find((v) => v.ref.kind === "article" && keyOf(v.ref) === keyOf(r))).filter((v): v is Verdict => !!v);
  let status: Status = refs.length ? "ok" : "warn";
  if (!refs.length) notes.push("Aucun article de code reconnu dans le fondement : à vérifier à la main.");
  for (const v of mine) status = worst(status, v.status);
  if (A_VERIFIER.test(d.fondement)) {
    notes.push(status === "ok" ? "Marqué « À VÉRIFIER » : articles trouvés en vigueur ; après contrôle de la durée et du point de départ, retirer la mention." : "Marqué « À VÉRIFIER » dans le catalogue.");
    status = worst(status, "warn");
  }
  return { delai: d, status, refs, verdicts: mine, notes };
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();

function row(r: DelaiRow): string {
  const link = `[[${r.delai.path.replace(/\.md$/, "")}\\|${cell(r.delai.code)}]]${r.delai.libelle ? ` — ${cell(r.delai.libelle)}` : ""}`;
  const results = [
    ...r.verdicts.map((v) => `${ICON[v.status]} art. ${v.ref.kind === "article" ? v.ref.num : ""} : ${cell([v.found ?? "", ...v.notes].filter(Boolean).join(" "))}`),
    ...r.notes.map(cell),
  ].join("<br>");
  const sources = r.verdicts.filter((v) => v.url).map((v) => `[art. ${v.ref.kind === "article" ? v.ref.num : ""}](${v.url})`).join("<br>");
  return `| ${ICON[r.status]} | ${link} | ${cell(r.delai.fondement) || "—"} | ${results || "—"} | ${sources} |`;
}

/** Rapport Markdown (sans propriétés) : synthèse puis un tableau, problèmes d'abord. (fonction pure, testée) */
export function renderDelaisReport(rows: DelaiRow[], ctx: { date: string; checkedAt: string; articles: number }): string {
  const sorted = [...rows].sort((a, b) => RANK.indexOf(b.status) - RANK.indexOf(a.status) || a.delai.code.localeCompare(b.delai.code));
  const n = (s: Status) => rows.filter((r) => r.status === s).length;
  const parts = (["ok", "warn", "error", "skipped"] as Status[]).filter((s) => n(s)).map((s) => `${ICON[s]} ${n(s)}`);
  return [
    `Contrôle des fondements du catalogue des délais : ${rows.length} délai(s), ${ctx.articles} article(s) distinct(s), version en vigueur au ${ctx.date} (Légifrance). Vérifié le ${ctx.checkedAt}.`,
    "",
    `**${parts.join(" · ") || "aucun délai"}**`,
    "",
    "|  | Délai | Fondement | Résultat | Source |",
    "|---|---|---|---|---|",
    ...sorted.map(row),
    "",
    "> [!note] Limites",
    "> Le contrôle dit si les articles cités existent et sont en vigueur ; il ne vérifie ni la durée ni le point de départ du délai. Une réforme peut modifier un délai sans changer le numéro de l'article : relire le texte (lien) en cas de doute. Les notes de délais ne sont pas modifiées.",
  ].join("\n");
}

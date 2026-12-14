import type { Reference } from "./parse";
import type { Status, Verdict } from "./verify";

/**
 * Rapport de vérification des références, en Markdown : corps de la note « AAAA-MM-JJ Vérification des références -
 * <acte> » (Notes/ du dossier) et réponse de l'outil MCP verifier_references. Fonctions pures, testées.
 */

const ICON: Record<Status, string> = { ok: "✅", warn: "⚠️", error: "❌", skipped: "⏸️" };

/** Cellule de tableau Markdown : barres échappées, sur une ligne. */
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();

/** Référence citée : article normalisé (« art. L1132-1, Code du travail »), décision telle qu'écrite ; occurrences. */
export function cited(r: Reference): string {
  const times = r.count > 1 ? ` (×${r.count})` : "";
  if (r.kind === "article") return `art. ${r.num}, ${r.code ?? `texte non identifié (« ${r.raw} »)`}${times}`;
  return `${r.raw}${times}`;
}

function row(v: Verdict, ctx: ReportContext): string {
  // remarques à la ligne dans la cellule (<br> : rendu par Obsidian dans les tableaux)
  const result = [v.found ? cell(v.found) : "", ...v.notes.map((n) => `${v.found ? "⚠ " : ""}${cell(n)}`)].filter(Boolean).join("<br>");
  const fiche = v.decisionId ? ctx.ficheLink?.(v.decisionId) : null;
  const links = [v.url ? `[ouvrir](${v.url})` : "", fiche ?? ""].filter(Boolean).join("<br>");
  return `| ${ICON[v.status]} | ${cell(cited(v.ref))} | ${result || "—"} | ${links} |`;
}

function table(title: string, verdicts: Verdict[], ctx: ReportContext): string[] {
  if (!verdicts.length) return [];
  return [`## ${title}`, "", "|  | Référence citée | Résultat | Source |", "|---|---|---|---|", ...verdicts.map((v) => row(v, ctx)), ""];
}

export interface ReportContext {
  /** Lien vers la note vérifiée (wikilink) ou son nom. */
  source: string;
  /** Date de référence des articles et sa provenance (« date de l'acte »…). */
  date: string;
  dateOrigin: string;
  /** Date et heure de la vérification. */
  checkedAt: string;
  /**
   * Lien Markdown de la colonne Source vers la fiche de jurisprudence d'une décision trouvée (identifiant Judilibre) :
   * la fiche si elle existe, sinon un lien qui la crée ; null ou absent : pas de lien.
   */
  ficheLink?: (decisionId: string) => string | null;
}

/** Synthèse : « 12 références : ✅ 8 · ⚠️ 2 · ❌ 1 · ⏸️ 1 ». */
export function summary(verdicts: Verdict[]): string {
  const n = (s: Status) => verdicts.filter((v) => v.status === s).length;
  const parts = (["ok", "warn", "error", "skipped"] as Status[]).filter((s) => n(s)).map((s) => `${ICON[s]} ${n(s)}`);
  return `${verdicts.length} référence(s) : ${parts.join(" · ") || "aucune"}`;
}

/** Corps Markdown du rapport (sans propriétés). */
export function renderReport(verdicts: Verdict[], ctx: ReportContext): string {
  const order: Status[] = ["error", "warn", "skipped", "ok"];
  const sorted = (list: Verdict[]) => [...list].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const textes = sorted(verdicts.filter((v) => v.ref.kind === "article"));
  const decisions = sorted(verdicts.filter((v) => v.ref.kind === "decision"));
  const lines = [
    `Note vérifiée : ${ctx.source}`,
    `Date de référence des textes : ${ctx.date} (${ctx.dateOrigin}). Vérifié le ${ctx.checkedAt}, auprès de Légifrance et Judilibre (PISTE).`,
    "",
    `**${summary(verdicts)}**`,
    "",
    ...table("Textes", textes, ctx),
    ...table("Jurisprudence", decisions, ctx),
  ];
  if (!verdicts.length) lines.push("Aucune référence reconnue (articles de codes, décisions avec leur numéro).", "");
  lines.push(
    "> [!note] Limites",
    "> Contrôle automatique de l'existence et de la concordance des références (numéro, code, chambre, date) : il ne dit rien de leur pertinence. Les citations sans numéro (« Cass. soc., 8 oct. 2014 ») et les lois citées sans code ne sont pas vérifiées. ✅ vérifié · ⚠️ écart à regarder · ❌ introuvable · ⏸️ non vérifié."
  );
  return lines.join("\n");
}

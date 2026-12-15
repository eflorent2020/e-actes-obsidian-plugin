import { test } from "node:test";
import * as assert from "node:assert/strict";
import { HttpFn, HttpRequest, PisteClient } from "../src/mcp/piste";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { MemoryCache, PisteCache, SqliteCache } from "../src/mcp/cache";
import { articleSearchBody } from "../src/mcp/legifrance";
import { extractReferences } from "../src/references/parse";
import { decisionGaps, estimatedCalls, verifyReferences } from "../src/references/verify";
import { renderReport, summary } from "../src/references/report";
// réponse RÉELLE de Judilibre (scripts/smoke-piste.mjs --record) : 2e chambre civile, faute inexcusable
import jlSearch from "./fixtures/piste/judilibre-search.json";

type Route = { status?: number; body?: unknown; headers?: Record<string, string> };

/** Faux PISTE : jeton, puis première route dont le test accepte la requête. */
function fakePiste(routes: [(r: HttpRequest) => boolean, Route][]) {
  const seen: HttpRequest[] = [];
  const http: HttpFn = async (req) => {
    if (req.url.includes("/oauth/token")) return { status: 200, text: JSON.stringify({ access_token: "t", expires_in: 3600 }), header: () => null };
    seen.push(req);
    const r = routes.find(([ok]) => ok(req))?.[1] ?? { status: 404 };
    return { status: r.status ?? 200, text: r.body === undefined ? "" : JSON.stringify(r.body), header: (n) => r.headers?.[n] ?? null };
  };
  return { http, seen };
}

const client = (http: HttpFn, cache: PisteCache | null = null) => new PisteClient(() => ({ clientId: "id", clientSecret: "s" }), http, Date.now, cache);
const noPause = async () => undefined;
const isLf = (r: HttpRequest) => r.url.includes("/lf-engine-app/search");
const lfArticle = (num: string, id: string, legalStatus = "VIGUEUR") => ({ results: [{ titles: [{ title: "Code civil" }], sections: [{ extracts: [{ id, num, legalStatus }] }] }] });

test("vérification : corps Légifrance d'un article à une date (CODE_DATE + DATE_VERSION) ou actuel (CODE_ETAT)", () => {
  const b = articleSearchBody("Code civil", "1240", "2020-01-23") as any;
  assert.equal(b.fond, "CODE_DATE");
  assert.deepEqual(b.recherche.filtres, [{ facette: "TEXT_NOM_CODE", valeurs: ["Code civil"] }, { facette: "DATE_VERSION", singleDate: Date.parse("2020-01-23T12:00:00Z") }]);
  assert.deepEqual(b.recherche.champs[0].criteres[0], { valeur: "1240", typeRecherche: "EXACTE", operateur: "ET" });
  assert.equal((articleSearchBody("Code civil", "1240", null) as any).fond, "CODE_ETAT");
});

test("vérification : articles — trouvé, abrogé, introuvable, texte non identifié (sans appel)", async () => {
  const f = fakePiste([
    [(r) => isLf(r) && r.body!.includes('"1240"'), { body: lfArticle("1240", "LEGIARTI000032041571") }],
    [(r) => isLf(r) && r.body!.includes('"1382"'), { body: lfArticle("1382", "LEGIARTI000006438819", "ABROGE") }],
    [(r) => isLf(r), { body: { results: [] } }],
  ]);
  const refs = extractReferences("art. 1240 C. civ. ; art. 1382 C. civ. ; art. 9999 C. civ. ; art. 3 de la loi du 6 juillet 1989");
  assert.equal(estimatedCalls(refs), 3, "le texte non identifié ne coûte rien");
  const v = await verifyReferences(client(f.http), refs, { date: "2020-01-23", pause: noPause });
  assert.deepEqual(v.map((x) => x.status), ["ok", "warn", "error", "skipped"]);
  assert.equal(v[0].url, "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032041571");
  assert.match(v[1].notes[0], /abroge/);
  assert.match(v[2].notes[0], /introuvable dans le Code civil \(version au 2020-01-23\)/);
  assert.equal(f.seen.length, 3);
});

test("vérification : recherche datée refusée (400) → version actuelle, signalé", async () => {
  const f = fakePiste([
    [(r) => isLf(r) && r.body!.includes("CODE_DATE"), { status: 400, body: { message: "facette inconnue" } }],
    [(r) => isLf(r) && r.body!.includes("CODE_ETAT"), { body: lfArticle("1240", "LEGIARTI1") }],
  ]);
  const [v] = await verifyReferences(client(f.http), extractReferences("art. 1240 C. civ."), { date: "2020-01-23", pause: noPause });
  assert.equal(v.status, "warn");
  assert.match(v.notes[0], /Version au 2020-01-23 indisponible/);
});

test("vérification : Cour de cassation sur réponse réelle — concordance, écart de chambre, introuvable", async () => {
  const f = fakePiste([[(r) => r.url.includes("/judilibre/v1.0/search"), { body: jlSearch }]]);
  const text = "Cass. 2e civ., 22 janv. 2015, n° 14-10.584 ; Soc., 22 janv. 2015, n° 14-10.584 ; Cass. 2e civ., 1er mars 2010, n° 99-99.999";
  const refs = extractReferences(text);
  assert.equal(refs.length, 2, "même pourvoi cité deux fois : une référence");
  const all = extractReferences("Cass. 2e civ., 22 janv. 2015, n° 14-10.584 ; Cass. 2e civ., 1er mars 2010, n° 99-99.999");
  const v = await verifyReferences(client(f.http), all, { date: "2026-12-14", pause: noPause });
  assert.equal(v[0].status, "ok");
  assert.match(v[0].found!, /Cass\. 2e civ\., 2015-01-22, n° 14-10\.584 — cassation — publié au Bulletin/);
  assert.match(v[0].url!, /^https:\/\/www\.courdecassation\.fr\/decision\/[0-9a-f]{24}$/);
  assert.equal(v[1].status, "error");
  assert.match(f.seen[0].url, /query=14-10\.584.*jurisdiction=cc/);
  assert.deepEqual(decisionGaps({ kind: "decision", raw: "", court: "cc", chamber: "soc", date: "2015-01-23", count: 1 }, { chamber: "civ2", decision_date: "2015-01-22" }), [
    "Chambre citée : soc. ; Judilibre : 2e civ.",
    "Date citée : 2015-01-23 ; Judilibre : 2015-01-22.",
  ]);
});

test("vérification : cour d'appel filtrée par cour et date ; Conseil d'État via Légifrance", async () => {
  const f = fakePiste([
    [(r) => r.url.includes("/judilibre/"), { body: { results: [{ id: "65336b71bb40ec8318f31e55", jurisdiction: "ca", location: "ca_toulouse", numbers: ["22/01234"], decision_date: "2023-10-20" }, { id: "x", numbers: ["22/02391"] }] } }],
    [(r) => isLf(r) && r.body!.includes("CETAT"), { body: { results: [{ titles: [{ id: "CETATEXT000041574412", title: "Conseil d'État, 10/02/2020, 423456" }] }] } }],
  ]);
  const v = await verifyReferences(client(f.http), extractReferences("CA Toulouse, 20 oct. 2023, n° 22/01234 ; CE, 10 févr. 2020, n° 423456"), { date: "2026-12-14", pause: noPause });
  assert.deepEqual(v.map((x) => x.status), ["ok", "ok"]);
  for (const param of ["jurisdiction=ca", "location=ca_toulouse", "date_start=2023-10-20", "date_end=2023-10-20"]) assert.ok(f.seen[0].url.includes(param), param);
  assert.equal(v[1].url, "https://www.legifrance.gouv.fr/ceta/id/CETATEXT000041574412");
  assert.equal(v[1].decisionId, "CETATEXT000041574412", "lien « créer la fiche » possible pour le Conseil d'État");
});

test("vérification : quota Légifrance dépassé (429) → articles suivants non vérifiés, Judilibre continue", async () => {
  const f = fakePiste([
    [isLf, { status: 429, headers: { "retry-after": "3600" } }],
    [(r) => r.url.includes("/judilibre/"), { body: jlSearch }],
  ]);
  const v = await verifyReferences(client(f.http), extractReferences("art. 1240 C. civ. ; art. 1241 C. civ. ; Cass. 2e civ., 22 janv. 2015, n° 14-10.584"), { date: "2026-12-14", pause: noPause });
  assert.deepEqual(v.map((x) => x.status), ["skipped", "skipped", "ok"]);
  assert.match(v[1].notes[0], /quota.*1 h/);
  assert.equal(f.seen.filter(isLf).length, 1, "un seul appel Légifrance");
});

/** Même contrat pour les deux caches : servi sans requête, expiration, taille bornée. */
/** Rend le cache créé, pour que l'appelant le ferme (SQLite : fichier verrouillé sous Windows tant qu'il est ouvert). */
async function cacheContract<C extends PisteCache>(make: (now: () => number) => C): Promise<C> {
  let now = 0;
  const cache = make(() => now);
  const f = fakePiste([[() => true, { body: { a: 1, texte: "é « » ’" } }]]);
  const c = client(f.http, cache);
  assert.deepEqual(await c.call("X", "GET", "/a"), { a: 1, texte: "é « » ’" });
  assert.deepEqual(await c.call("X", "GET", "/a"), { a: 1, texte: "é « » ’" }, "servi par le cache, à l'identique");
  assert.equal(f.seen.length, 1);
  assert.equal(c.apiCalls, 1);
  now = 2000;
  await c.call("X", "GET", "/a");
  assert.equal(f.seen.length, 2, "expiré : nouvel appel");
  now = 2001;
  cache.set("b", 1);
  now = 2002;
  cache.set("c", 2);
  if (cache instanceof SqliteCache) cache.prune();
  assert.equal(cache.size, 2, "les plus anciennes sortent");
  assert.equal(cache.get("c"), 2);
  assert.equal(cache.get("/a"), undefined);
  return cache;
}

test("cache PISTE en mémoire : servi sans requête, expiration, taille bornée", async () => {
  await cacheContract((now) => new MemoryCache(now, 1000, 2));
});

test("cache PISTE SQLite (node:sqlite) : même contrat, conservé après fermeture et réouverture", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "piste-cache-"));
  const file = path.join(dir, "piste-cache.sqlite");
  try {
    (await cacheContract((now) => new SqliteCache(file, now, 1000, 2))).close();
    const db = new SqliteCache(file, () => 2002, 1000, 2);
    db.set("k", { x: [1, 2] });
    db.close();
    const again = new SqliteCache(file, () => 2500, 1000, 2);
    assert.deepEqual(again.get("k"), { x: [1, 2] }, "persisté sur disque");
    again.close();
    const later = new SqliteCache(file, () => 999999, 1000, 2);
    assert.equal(later.size, 0, "entrées expirées retirées à l'ouverture");
    later.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rapport : synthèse, tableaux par type (problèmes d'abord), barres échappées, limites", () => {
  const refs = extractReferences("art. 1240 C. civ. ; n° 18-19.080 ; art. 3 de la loi");
  const verdicts = [
    { ref: refs[0], status: "ok" as const, found: "Code civil, art. 1240 — vigueur", notes: [], url: "https://l/1" },
    { ref: refs[1], status: "skipped" as const, notes: ["Texte | non identifié"] },
    { ref: refs[2], status: "error" as const, notes: ["Aucune décision"] },
  ];
  assert.equal(summary(verdicts), "3 référence(s) : ✅ 1 · ❌ 1 · ⏸️ 1");
  const md = renderReport(verdicts, { source: "[[x|Conclusions n°1]]", date: "2026-03-12", dateOrigin: "date de l'acte", checkedAt: "2026-12-14 à 21h00" });
  assert.match(md, /Date de référence des textes : 2026-03-12 \(date de l'acte\)/);
  assert.match(md, /## Textes\n\n\|  \| Référence citée \| Résultat \| Source \|\n\|---\|---\|---\|---\|\n\| ⏸️ \| art\. 3, texte non identifié/, "problèmes d'abord");
  assert.match(md, /\| ✅ \| art\. 1240, Code civil \| Code civil, art\. 1240 — vigueur \| \[ouvrir\]\(https:\/\/l\/1\) \|/);
  assert.match(md, /Texte \\\| non identifié/);
  assert.match(md, /## Jurisprudence\n[\s\S]*\| ❌ \| 18-19\.080 \| Aucune décision \|  \|/);
  assert.match(md, /\[!note\] Limites/);
  assert.match(renderReport([], { source: "s", date: "d", dateOrigin: "o", checkedAt: "c" }), /Aucune référence reconnue/);
});

import { delaiRow, renderDelaisReport, uniqueRefs } from "../src/references/delais-report";

test("contrôle des délais : fondements du catalogue (formats réels), articles distincts, statut par délai", () => {
  const D = (code: string, fondement: string) => ({ path: `60 Documentation/Délais/${code}.md`, code, libelle: `Délai ${code}`, fondement });
  const delais = [D("appel", "Art. 538 CPC"), D("appel-2", "Art. 538 CPC"), D("ccl-intime", "Art. 909 CPC (À VÉRIFIER)"), D("vide", ""), D("libre", "À VÉRIFIER"), D("pourvoi", "Art. 612 CPC")];
  const refs = uniqueRefs(delais);
  assert.deepEqual(refs.map((r) => r.num), ["538", "909", "612"], "538 vérifié une seule fois");
  const v = (num: string, status: "ok" | "error") => ({ ref: refs.find((r) => r.num === num)!, status, found: status === "ok" ? `Code de procédure civile, art. ${num} — vigueur` : undefined, notes: status === "error" ? ["Article introuvable."] : [], url: `https://l/${num}` });
  const verdicts = [v("538", "ok"), v("909", "ok"), v("612", "error")];
  const rows = delais.map((d) => delaiRow(d, verdicts));
  assert.deepEqual(rows.map((r) => r.status), ["ok", "ok", "warn", "error", "warn", "error"]);
  assert.match(rows[2].notes[0], /retirer la mention/);
  assert.match(rows[3].notes[0], /Fondement absent/);
  assert.match(rows[4].notes[0], /Aucun article de code reconnu/);
  const md = renderDelaisReport(rows, { date: "2026-12-15", checkedAt: "c", articles: refs.length });
  assert.match(md, /6 délai\(s\), 3 article\(s\) distinct\(s\)/);
  assert.match(md, /\*\*✅ 2 · ⚠️ 2 · ❌ 2\*\*/);
  const lines = md.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("|  |"));
  assert.ok(lines[0].startsWith("| ❌"), "problèmes d'abord");
  assert.match(md, /\| ✅ \| \[\[60 Documentation\/Délais\/appel\\\|appel\]\] — Délai appel \| Art\. 538 CPC \| ✅ art\. 538 : Code de procédure civile, art\. 538 — vigueur \| \[art\. 538\]\(https:\/\/l\/538\) \|/);
});

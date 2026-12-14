import { test } from "node:test";
import * as assert from "node:assert/strict";
import { clampInt, inputSchema, parseArgs } from "../src/mcp/args";
import { HttpFn, HttpRequest, PisteClient, apiUrl, httpErrorMessage, humanDelay } from "../src/mcp/piste";
import { chunk, highlight, stripHtml } from "../src/mcp/text";
import * as lf from "../src/mcp/legifrance";
import * as jl from "../src/mcp/judilibre";
import { handleMessage } from "../src/mcp/protocol";
import { droitTools } from "../src/mcp/tools";
import { McpHttpServer, checkRequest, sameToken } from "../src/mcp/http";
import { MCP_SERVER_NAME, mcpEntry, mergeMcpConfig, newToken } from "../src/mcp/config";
// réponses RÉELLES de Judilibre, enregistrées par `node scripts/smoke-piste.mjs --record` (textes raccourcis)
import jlSearch from "./fixtures/piste/judilibre-search.json";
import jlDecision from "./fixtures/piste/judilibre-decision.json";
import jlChamber from "./fixtures/piste/judilibre-taxonomy-chamber.json";

// ------------------------------------------------------------------ paramètres

const P = {
  q: { type: "string", required: true },
  n: { type: "integer", minimum: 1 },
  ok: { type: "boolean" },
  l: { type: "array", enum: ["cc", "ca"] },
  f: { type: "string", enum: ["ALL", "CODE_ETAT"] },
  d: { type: "string", date: true, description: "Date" },
} as const;

test("mcp args : schéma JSON généré (obligatoires, énumérations, tableaux, dates)", () => {
  const s = inputSchema(P) as { properties: Record<string, any>; required: string[] };
  assert.deepEqual(s.required, ["q"]);
  assert.deepEqual(s.properties.l.items, { type: "string", enum: ["cc", "ca"] });
  assert.deepEqual(s.properties.f.enum, ["ALL", "CODE_ETAT"]);
  assert.equal(s.properties.d.pattern, "^\\d{4}-\\d{2}-\\d{2}$");
  assert.equal(s.properties.d.description, "Date (AAAA-MM-JJ)");
  assert.equal(s.properties.n.minimum, 1);
});

test("mcp args : arguments convertis et contrôlés (types, casse des valeurs, vides, inconnus ignorés)", () => {
  assert.deepEqual(parseArgs(P, { q: " mot ", n: "3.7", ok: "false", l: "CC, ca", f: "code_etat", d: "2024-01-31", inconnu: 1, vide: "" }), {
    q: "mot",
    n: 3,
    ok: false,
    l: ["cc", "ca"],
    f: "CODE_ETAT",
    d: "2024-01-31",
  });
  assert.deepEqual(parseArgs(P, { q: "x", n: "", f: null }), { q: "x" }, "vide = absent");
  assert.throws(() => parseArgs(P, {}), /« q » obligatoire/);
  assert.throws(() => parseArgs(P, { q: "x", f: "AUTRE" }), /f invalide : « AUTRE ». Valeurs possibles : ALL, CODE_ETAT/);
  assert.throws(() => parseArgs(P, { q: "x", l: ["cc", "tj"] }), /l invalide : « tj »/);
  assert.throws(() => parseArgs(P, { q: "x", d: "31/01/2024" }), /AAAA-MM-JJ/);
  assert.throws(() => parseArgs(P, { q: "x", n: "dix" }), /nombre attendu/);
  assert.equal(clampInt(undefined, 1, 50, 10), 10);
  assert.equal(clampInt(500, 1, 50, 10), 50);
  assert.equal(clampInt(0, 1, 50, 10), 1);
});

// ------------------------------------------------------------------ PISTE

test("mcp piste : erreurs HTTP en français (403 abonnement, 429 délai lisible), URL des API", () => {
  assert.match(httpErrorMessage("Judilibre", 403, null, ""), /pas abonnée/);
  assert.match(httpErrorMessage("Légifrance", 429, "15000", ""), /4 h 10 min/);
  assert.doesNotMatch(httpErrorMessage("Légifrance", 429, "Wed, 21 Oct 2026", ""), /Nouvel essai/, "date HTTP : pas de délai inventé");
  assert.match(httpErrorMessage("X", 400, null, "champ inconnu"), /paramètres invalides\. Réponse : champ inconnu/);
  assert.equal(humanDelay(45), "45 s");
  assert.equal(humanDelay(3600), "1 h");
  assert.equal(humanDelay(600), "10 min");
  assert.equal(apiUrl("/a", { q: "x y", l: ["cc", "ca"], vide: "", absent: undefined, z: [] }), "https://api.piste.gouv.fr/a?q=x+y&l=cc&l=ca");
});

/** Faux PISTE : jeton OAuth, puis réponses selon l'URL (`routes` : morceau d'URL → statut, corps, en-têtes). */
function fakePiste(routes: Record<string, { status?: number; body?: unknown; headers?: Record<string, string> }>) {
  const seen: HttpRequest[] = [];
  let tokens = 0;
  const http: HttpFn = async (req) => {
    seen.push(req);
    if (req.url.includes("/oauth/token")) return { status: 200, text: JSON.stringify({ access_token: `tok${++tokens}`, expires_in: 3600 }), header: () => null };
    const key = Object.keys(routes).find((k) => req.url.includes(k));
    const r = key ? routes[key] : { status: 404 };
    const text = r.body === undefined ? "" : typeof r.body === "string" ? r.body : JSON.stringify(r.body);
    return { status: r.status ?? 200, text, header: (n) => r.headers?.[n] ?? null };
  };
  return { http, seen, tokens: () => tokens };
}

test("mcp piste : jeton mis en cache, renouvelé une fois sur 401, identifiants absents, serveur injoignable", async () => {
  const f = fakePiste({ "/ok": { body: { a: 1 } }, "/expire": { status: 401 } });
  const c = new PisteClient(() => ({ clientId: "id", clientSecret: "s" }), f.http);
  assert.deepEqual(await c.call("X", "GET", "/ok"), { a: 1 });
  assert.deepEqual(await c.call("X", "GET", "/ok"), { a: 1 });
  assert.equal(f.tokens(), 1, "un seul jeton pour deux appels");
  await Promise.all([c.call("X", "GET", "/ok"), c.call("X", "GET", "/ok")]);
  assert.equal(f.tokens(), 1, "appels simultanés : toujours le même jeton");
  assert.equal(f.seen[1].headers.Authorization, "Bearer tok1");
  await assert.rejects(c.call("X", "GET", "/expire"), /identifiants PISTE refusés \(401\)/);
  assert.equal(f.tokens(), 2, "nouveau jeton, un seul essai de plus");
  await assert.rejects(new PisteClient(() => ({ clientId: "", clientSecret: "" }), f.http).call("X", "GET", "/ok"), /Identifiants PISTE absents/);
  const down: HttpFn = async () => {
    throw new Error("ECONNREFUSED");
  };
  await assert.rejects(new PisteClient(() => ({ clientId: "id", clientSecret: "s" }), down).call("X", "GET", "/ok"), /injoignable : ECONNREFUSED/);
});

// ------------------------------------------------------------------ texte

test("mcp texte : HTML retiré, surlignage en gras, tranches avec suite", () => {
  assert.equal(stripHtml("<p>Tout fait&nbsp;quelconque</p><br/>de l&#39;homme"), "Tout fait quelconque\n\nde l'homme");
  assert.equal(highlight("indemnité de <em>licenciement</em>"), "indemnité de **licenciement**");
  const t = "a\n".repeat(30);
  assert.match(chunk(t, 0, 20), /debut=20/);
  assert.match(chunk(t, 20, 20), /^\[… suite, caractères 20/);
  assert.equal(chunk("court", 0, 20), "court");
});

// ------------------------------------------------------------------ Légifrance
// (réponses construites d'après la documentation de l'API : à remplacer par des réponses réelles, enregistrées avec
// `node scripts/smoke-piste.mjs --legifrance --record`, quand le quota le permet)

test("mcp Légifrance : filtres et corps de recherche (code, en vigueur, dates selon le fonds)", () => {
  const { body, warnings } = lf.searchBody({ recherche: "1240", fond: "CODE_ETAT", code: "Code civil", champ: "NUM_ARTICLE" });
  const r = body.recherche as Record<string, any>;
  assert.equal(body.fond, "CODE_ETAT");
  assert.deepEqual(r.filtres, [
    { facette: "TEXT_NOM_CODE", valeurs: ["Code civil"] },
    { facette: "ARTICLE_LEGAL_STATUS", valeurs: ["VIGUEUR"] },
  ]);
  assert.equal(r.champs[0].typeChamp, "NUM_ARTICLE");
  assert.deepEqual([r.pageNumber, r.pageSize], [1, 10]);
  assert.deepEqual(warnings, []);
  const juri = lf.searchFilters({ recherche: "x", date_debut: "2023-01-01", code: "Code civil" }, "JURI");
  assert.deepEqual(juri.filtres, [{ facette: "DATE_DECISION", dates: { start: "2023-01-01" } }]);
  assert.match(juri.warnings[0], /code » ignoré/);
  assert.match(lf.searchFilters({ recherche: "x", date_fin: "2020-01-01" }, "CNIL").warnings[0], /dates ignoré/);
  assert.deepEqual(lf.searchFilters({ recherche: "x", en_vigueur: false }, "CODE_ETAT").filtres, [], "toutes versions");
});

test("mcp Légifrance : route de consultation selon le préfixe de l'identifiant", () => {
  assert.deepEqual(lf.consultRoute("LEGIARTI000032041571", "2026-12-14"), { path: "/consult/getArticle", body: { id: "LEGIARTI000032041571" } });
  assert.deepEqual(lf.consultRoute("LEGITEXT000006070721_01-01-2020", "2026-12-14"), { path: "/consult/legiPart", body: { textId: "LEGITEXT000006070721", date: "2026-12-14" } });
  assert.equal(lf.consultRoute("CETATEXT000046214330", "d").path, "/consult/juri");
  assert.equal(lf.consultRoute("JORFTEXT000000886460", "d").path, "/consult/jorf");
  assert.throws(() => lf.consultRoute("n'importe quoi", "d"), /invalide/);
  assert.throws(() => lf.consultRoute("ABCDTEXT000001", "d"), /non pris en charge : ABCDTEXT/);
});

test("mcp Légifrance : résultats de recherche (titre, id, extraits surlignés, 5 au plus)", () => {
  const extract = (n: number) => ({ id: `LEGIARTI00000000${n}`, num: String(n), legalStatus: "VIGUEUR", values: ["Tout fait quelconque de l'<mark>homme</mark>"] });
  const res = { titles: [{ id: "LEGITEXT000006070721", cid: "LEGITEXT000006070721", title: "Code civil" }], nature: "CODE", date: 0, sections: [{ extracts: [1, 2, 3, 4].map(extract) }], extracts: [5, 6].map(extract) };
  const lines = lf.formatResult(res, 1);
  assert.equal(lines[0], "\n1. Code civil — CODE — 1970-01-01");
  assert.equal(lines[1], "   id : LEGITEXT000006070721", "cid identique : pas répété");
  assert.equal(lines.length, 2 + 5, "5 extraits au plus");
  assert.match(lines[2], /Art\. 1 · VIGUEUR · LEGIARTI000000001 : Tout fait quelconque de l'\*\*homme\*\*/);
  const txt = lf.formatSearch({ totalResultNumber: 1, results: [res] }, ["filtre ignoré"]);
  assert.match(txt, /^⚠ filtre ignoré\n1 résultat\(s\) Légifrance\./);
  assert.equal(lf.formatResult({}, 2)[0], "\n2. (sans titre)");
});

test("mcp Légifrance : article et arborescence (sections imbriquées, articles abrogés signalés)", () => {
  const art = lf.formatArticle({ id: "LEGIARTI000032041571", num: "1240", etat: "VIGUEUR", dateDebut: "2016-10-01", dateFin: "2999-01-01", textTitles: [{ titre: "Code civil" }], texteHtml: "<p>Tout fait quelconque de l'homme…</p>" });
  assert.equal(art, "Article 1240 — Code civil — VIGUEUR — en vigueur du 2016-10-01\nid : LEGIARTI000032041571\n\nTout fait quelconque de l'homme…");
  assert.match(lf.formatArticle({ num: "1382", dateDebut: "1804-02-09", dateFin: "2016-10-01" }), /en vigueur du 1804-02-09 au 2016-10-01/);
  const tree = lf.formatTree({
    title: "Code civil",
    id: "LEGITEXT000006070721",
    sections: [{ title: "Livre III", sections: [{ title: "Titre III", articles: [{ num: "1240", id: "LEGIARTI1", content: "<p>Texte 1240</p>" }, { num: "1382", id: "LEGIARTI2", etat: "ABROGE" }] }] }],
    articles: [{ num: "preliminaire", id: "LEGIARTI0" }],
  });
  assert.equal(tree, "Code civil\nid : LEGITEXT000006070721\n\n## Livre III\n\n### Titre III\n\nArticle 1240 — LEGIARTI1\nTexte 1240\n\nArticle 1382 (ABROGE) — LEGIARTI2\n\nArticle preliminaire — LEGIARTI0");
  assert.match(lf.formatConsult({ article: { num: "1" } }), /^Article 1/);
  assert.match(lf.formatConsult({ title: "Titre", text: { texte: "Corps" } }), /^Titre\n\nCorps$/, "titre repris de l'enveloppe");
});

// ------------------------------------------------------------------ Judilibre (réponses réelles)

test("mcp Judilibre : paramètres de recherche (Cour de cassation par défaut, bornes)", () => {
  const q = jl.searchQuery({ recherche: "licenciement", chambre: ["soc"], date_debut: "2020-01-01" });
  assert.deepEqual(q.jurisdiction, ["cc"]);
  assert.deepEqual(q.chamber, ["soc"]);
  assert.deepEqual([q.page, q.page_size, q.sort, q.order, q.operator], [0, 10, "scorepub", "desc", "and"]);
  assert.equal(jl.searchQuery({ recherche: "x", taille: 500 }).page_size, 50);
  assert.deepEqual(jl.searchQuery({ recherche: "x", juridiction: ["ca", "tj"] }).jurisdiction, ["ca", "tj"]);
});

test("mcp Judilibre : référence courte (codes de la recherche, libellés de /decision, cour d'appel)", () => {
  const d = { jurisdiction: "cc", chamber: "soc", number: "13-11.789", decision_date: "2014-10-08" };
  assert.equal(jl.reference(d), "Cass. soc., 2014-10-08, n° 13-11.789");
  assert.equal(jl.reference({ ...d, jurisdiction: "Cour de cassation", chamber: "Chambre sociale" }), "Cour de cassation, Chambre sociale, 2014-10-08, n° 13-11.789");
  assert.equal(jl.reference({ jurisdiction: "ca", chamber: "soc", location: "ca_lyon", decision_date: "2024-01-02" }), "CA Lyon, 2024-01-02", "chambre omise hors Cour de cassation");
});

test("mcp Judilibre : réponse réelle de /search mise en forme", () => {
  const txt = jl.formatSearch(jlSearch as jl.SearchResponse);
  const first = (jlSearch as jl.SearchResponse).results![0];
  assert.match(txt, new RegExp(`^${(jlSearch as jl.SearchResponse).total} décision\\(s\\) Judilibre \\(page 0\\)\\.`));
  assert.ok(txt.includes(`id : ${first.id} · ${first.ecli}`));
  assert.ok(txt.includes(jl.reference(first)));
  assert.match(txt, /Extraits : .*\*\*/, "surlignage");
  assert.match(txt, /Page suivante : page=1\./);
  assert.doesNotMatch(txt, /<\/?em>/);
});

test("mcp Judilibre : réponse réelle de /decision (libellés, visa sans HTML, texte)", () => {
  const txt = jl.formatDecision(jlDecision as jl.Decision);
  assert.match(txt, /^Cour de cassation, Deuxième chambre civile, 2020-01-23, n° 18-19\.080\nid : 5fca5db8be79ae407b0af0ae · ECLI:FR:CCASS:2020:C200085/);
  assert.match(txt, /publication : Publié au Bulletin/);
  assert.match(txt, /Visa : Article L\. 431-2 et L\. 441-2 du code de la sécurité sociale\./);
  assert.doesNotMatch(txt, /<a |href=/, "liens HTML du visa retirés");
  assert.match(txt, /COUR DE CASSATION/);
});

test("mcp Judilibre : réponse réelle de /taxonomy", () => {
  const txt = jl.formatTaxonomy("chamber", jlChamber as jl.TaxonomyResponse);
  assert.match(txt, /^Taxonomie « chamber » :\n/);
  assert.match(txt, /- soc : Chambre sociale/);
  assert.match(jl.formatTaxonomy("x", { result: ["a"] }), /\[\n "a"\n\]/);
});

// ------------------------------------------------------------------ protocole, configuration, HTTP

test("mcp protocole : initialize, tools/list, notification sans réponse, méthode inconnue", async () => {
  const tools = [{ name: "t", description: "d", inputSchema: { type: "object" }, run: async () => "ok" }];
  const info = { name: "s", version: "1" };
  const init = (await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, tools, info)) as any;
  assert.equal(init.result.protocolVersion, "2025-03-26");
  assert.ok(init.result.capabilities.tools);
  const old = (await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } }, tools, info)) as any;
  assert.equal(old.result.protocolVersion, "2025-06-18");
  assert.equal(await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, tools, info), null);
  const list = (await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, tools, info)) as any;
  assert.deepEqual(list.result.tools, [{ name: "t", description: "d", inputSchema: { type: "object" } }]);
  assert.equal(((await handleMessage({ jsonrpc: "2.0", id: 3, method: "x" }, tools, info)) as any).error.code, -32601);
  assert.equal(((await handleMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "absent" } }, tools, info)) as any).error.code, -32602);
  assert.equal(((await handleMessage([1], tools, info)) as any).error.code, -32600);
});

test("mcp protocole : erreur d'un outil (ou argument invalide) renvoyée en résultat isError", async () => {
  const calls: string[] = [];
  const tools = droitTools(new PisteClient(() => ({ clientId: "", clientSecret: "" })), () => "2026-12-14");
  const r = (await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "judilibre_rechercher", arguments: { recherche: "x", tri: "hasard" } } }, tools, { name: "s", version: "1" }, (n, _ms, e) => calls.push(`${n}:${e}`))) as any;
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /tri invalide : « hasard »/);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^judilibre_rechercher:tri invalide/);
});

test("mcp outils : schémas déclarés une seule fois (énumérations des modules d'API reprises)", () => {
  const tools = droitTools(new PisteClient(() => ({ clientId: "", clientSecret: "" })), () => "");
  const schema = (n: string) => tools.find((t) => t.name === n)!.inputSchema as { properties: Record<string, any>; required: string[] };
  assert.deepEqual(schema("legifrance_rechercher").properties.fond.enum, [...lf.FONDS]);
  assert.deepEqual(schema("judilibre_rechercher").properties.tri.enum, [...jl.TRIS]);
  assert.deepEqual(schema("judilibre_rechercher").required, ["recherche"]);
  assert.deepEqual(schema("judilibre_taxonomie").properties.id.enum, [...jl.TAXONOMIES]);
});

test("mcp .mcp.json : entrée posée sans toucher aux autres serveurs, retirée, fichier invalide jamais écrasé", () => {
  const entry = mcpEntry(31780, "abc");
  const created = mergeMcpConfig(null, entry)!;
  assert.deepEqual(JSON.parse(created).mcpServers[MCP_SERVER_NAME], { type: "http", url: "http://127.0.0.1:31780/mcp", headers: { Authorization: "Bearer abc" } });
  const other = JSON.stringify({ mcpServers: { autre: { command: "x" } } });
  const merged = JSON.parse(mergeMcpConfig(other, entry)!);
  assert.deepEqual(Object.keys(merged.mcpServers).sort(), ["autre", MCP_SERVER_NAME]);
  assert.equal(mergeMcpConfig(created, entry), null, "inchangé");
  assert.deepEqual(JSON.parse(mergeMcpConfig(JSON.stringify(merged), null)!).mcpServers, { autre: { command: "x" } });
  assert.equal(mergeMcpConfig(null, null), null, "rien à retirer : pas de fichier créé");
  assert.throws(() => mergeMcpConfig("{pas du json", entry));
  assert.throws(() => mergeMcpConfig("[]", entry), /pas un objet/);
  assert.match(newToken(), /^[0-9a-f]{48}$/);
});

test("mcp HTTP : jeton exigé, navigateur refusé, POST /mcp seulement", () => {
  assert.equal(checkRequest("POST", "/mcp", { authorization: "Bearer k" }, "k"), null);
  assert.equal(checkRequest("POST", "/mcp?x=1", { authorization: "Bearer k" }, "k"), null);
  assert.equal(checkRequest("POST", "/mcp", { authorization: "Bearer x" }, "k")![0], 401);
  assert.equal(checkRequest("POST", "/mcp", { authorization: "Bearer k", origin: "http://evil" }, "k")![0], 403);
  assert.equal(checkRequest("GET", "/mcp", { authorization: "Bearer k" }, "k")![0], 405);
  assert.equal(checkRequest("POST", "/autre", { authorization: "Bearer k" }, "k")![0], 404);
  assert.equal(sameToken("", ""), false);
});

test("mcp bout en bout : serveur HTTP réel, outils Judilibre et Légifrance, lot JSON-RPC, quota", async () => {
  const f = fakePiste({
    "/judilibre/v1.0/search": { body: jlSearch },
    "/lf-engine-app/consult/getArticle": { status: 429, headers: { "retry-after": "120" } },
  });
  const client = new PisteClient(() => ({ clientId: "id", clientSecret: "s" }), f.http);
  const server = new McpHttpServer(droitTools(client, () => "2026-12-14"), { name: "e-actes-droit", version: "test" });
  await server.start(0, "jeton");
  const post = async (body: unknown, auth = "Bearer jeton") => {
    const r = await fetch(`http://127.0.0.1:${server.port}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: auth }, body: JSON.stringify(body) });
    return { status: r.status, json: r.status === 200 ? await r.json() : null };
  };
  const call = (id: number, name: string, args: unknown) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
  try {
    assert.equal((await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "Bearer faux")).status, 401);
    const list = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    assert.deepEqual(list.json.result.tools.map((t: { name: string }) => t.name), ["legifrance_rechercher", "legifrance_consulter", "judilibre_rechercher", "judilibre_citant_article", "jurisprudence_question", "judilibre_decision", "judilibre_taxonomie"]);
    assert.equal((await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
    const batch = await post([call(2, "judilibre_rechercher", { recherche: "faute inexcusable", chambre: "civ2" }), call(3, "legifrance_consulter", { id: "LEGIARTI000032041571" })]);
    const [a, b] = batch.json;
    assert.match(a.result.content[0].text, /Cass\. 2e civ\., /);
    assert.equal(b.result.isError, true);
    assert.match(b.result.content[0].text, /quota.*2 min/);
    const search = f.seen.find((r) => r.url.includes("/search"))!;
    assert.equal(search.method, "GET");
    assert.match(search.url, /query=faute\+inexcusable.*jurisdiction=cc.*chamber=civ2/);
    assert.equal(f.tokens(), 1, "un seul jeton");
  } finally {
    await server.stop();
  }
  assert.equal(server.running, false);
});

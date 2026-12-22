import { test } from "node:test";
import * as assert from "node:assert/strict";
import { configToApply, delaiSeeds, renderTemplate, VAULT_CONFIG, vaultSpec } from "../src/vault-init";
import { delaiFromFrontmatter, parseDelais } from "../src/agenda";
import delaisMd from "../src/vault-init/templates/Délais.md";
import { DEFAULT_SETTINGS } from "../src/settings";
import { LEGACY_MCP_SERVER, MCP_SERVER, assistantMcpEntry, mergeMcpConfig } from "../src/vault-init/mcp-config";
import { LOCAL, PRODUCTION } from "../src/auth/config";

test("structure attendue : dossiers système, tableaux de bord, archives", () => {
  const paths = vaultSpec({ ...DEFAULT_SETTINGS }).map((i) => i.path);
  for (const p of [
    "00 A classer", "10 Dossiers", "20 Tableaux de bord/Agenda.base", "20 Tableaux de bord/Correspondance.base",
    "30 Agenda Cabinet", "40 Personnes/Avocats", "50 Juridictions", "60 Documentation/Modèles", "60 Documentation/Modèles/Présentations", "60 Documentation/Modèles/Actes", "60 Documentation/Actions", "60 Documentation/Actions.base", "60 Documentation/Délais", "60 Documentation/Délais.base", "60 Documentation/Délais/appel.md",
    "40 Personnes/Clients.base", "40 Personnes/Parties adverses.base", "40 Personnes/Avocats.base", "40 Personnes/Experts et intervenants.base", "50 Juridictions.base",
    "70 Archives/Dossiers", "70 Archives/Personnes/Clients", "70 Archives/Agenda Cabinet",
  ]) assert.ok(paths.includes(p), p);
  // parents avant enfants
  assert.ok(paths.indexOf("70 Archives") < paths.indexOf("70 Archives/Personnes/Clients"));
  assert.equal(new Set(paths).size, paths.length);
});

test("rien n'est créé DANS les archives à part des dossiers (règle 2)", () => {
  const files = vaultSpec({ ...DEFAULT_SETTINGS }).filter((i) => i.kind === "file" && i.path.startsWith("70 Archives"));
  assert.deepEqual(files, []);
});

test("modèles : dossiers renommés dans les réglages repris dans les tableaux de bord", () => {
  const s = { ...DEFAULT_SETTINGS, casesFolder: "10 Affaires", sidebarDashboard: "Bords/Agenda.base" };
  const spec = vaultSpec(s);
  const agenda = spec.find((i) => i.path === "Bords/Agenda.base")!;
  assert.match(agenda.content!, /file\.inFolder\("10 Affaires"\)/);
  assert.ok(!agenda.content!.includes("{{"));
  assert.ok(spec.some((i) => i.path === "Bords/Rôle.base"));
  assert.equal(renderTemplate("{{inconnu}} {{casesFolder}}", s), "{{inconnu}} 10 Affaires");
});

test("modèles : valeurs de statut reprises du vocabulaire (src/vocabulaire.ts)", () => {
  assert.equal(renderTemplate('statut == "{{STATUT_ECHEANCE.A_FAIRE}}"', DEFAULT_SETTINGS), 'statut == "à faire"');
  assert.equal(renderTemplate("{{STATUT_ECHEANCE.INCONNU}}", DEFAULT_SETTINGS), "{{STATUT_ECHEANCE.INCONNU}}");
  for (const i of vaultSpec({ ...DEFAULT_SETTINGS })) if (i.content) assert.ok(!i.content.includes("{{"), i.path);
});

test("catalogue des délais : notes de départ seulement dans un dossier neuf, lisibles par le plugin", () => {
  const spec = vaultSpec({ ...DEFAULT_SETTINGS });
  const seeds = spec.filter((i) => i.seedOf === "60 Documentation/Délais");
  assert.equal(seeds.length, parseDelais(delaisMd).length);
  assert.ok(seeds.every((i) => i.path.startsWith("60 Documentation/Délais/")));
  assert.ok(spec.findIndex((i) => i.path === "60 Documentation/Délais") < spec.findIndex((i) => i.seedOf)); // dossier avant son contenu
  // relu comme le fait le plugin (frontmatter → DelaiType)
  const appel = delaiSeeds().find((d) => d.name === "appel")!;
  const fm = Object.fromEntries(
    appel.content.split("---")[1].trim().split("\n").filter((l) => /^\w+: /.test(l)).map((l) => {
      const [k, ...r] = l.split(": ");
      const v = r.join(": ").replace(/^"|"$/g, "");
      return [k, /^\d+$/.test(v) ? Number(v) : v];
    })
  );
  assert.deepEqual(delaiFromFrontmatter(fm, "appel"), { code: "appel", libelle: "Appel d'un jugement (droit commun)", duree: 1, unite: "mois", depart: "Signification du jugement", criticite: "fatale", fondement: "Art. 538 CPC" });
  // fondement « À VÉRIFIER » : avertissement dans la note
  assert.ok(delaiSeeds().find((d) => d.name === "appel-omp")!.content.includes("[!warning]"));
});

test("vues des catalogues : dossier du catalogue dans le filtre", () => {
  const spec = vaultSpec({ ...DEFAULT_SETTINGS, peopleFolder: "Annuaire" });
  const avocats = spec.find((i) => i.path === "Annuaire/Avocats.base")!;
  assert.ok(avocats.content!.includes('file.inFolder("Annuaire/Avocats")'));
  assert.ok(avocats.content!.includes('type == "personne"'));
  assert.ok(spec.find((i) => i.path === "60 Documentation/Actions.base")!.content!.includes('file.inFolder("60 Documentation/Actions")'));
  // les dossiers de personnes sont créés avant leur vue
  assert.ok(spec.findIndex((i) => i.path === "Annuaire/Avocats") < spec.findIndex((i) => i.path === "Annuaire/Avocats.base"));
});

test("réglages d'Obsidian : « Détecter tous les types de fichiers » attendu", () => {
  assert.deepEqual(VAULT_CONFIG.map((c) => [c.key, c.value]), [["showUnsupportedFiles", true]]);
});

test("configToApply : au démarrage une seule fois par coffre ; la commande réimpose ; déjà bon → rien", () => {
  const off = () => false;
  assert.deepEqual(configToApply(off, [], false).map((c) => c.key), ["showUnsupportedFiles"], "premier démarrage");
  assert.deepEqual(configToApply(off, ["showUnsupportedFiles"], false), [], "désactivé ensuite par l'utilisateur : pas réimposé");
  assert.deepEqual(configToApply(off, ["showUnsupportedFiles"], true).map((c) => c.key), ["showUnsupportedFiles"], "commande");
  assert.deepEqual(configToApply(() => true, [], true), [], "déjà activé");
  assert.deepEqual(configToApply(() => undefined, [], false).map((c) => c.key), ["showUnsupportedFiles"], "clé absente d'app.json");
});

test("mergeMcpConfig : serveur posé ou retiré, autres serveurs et clés conservés, fichier invalide jamais écrasé", () => {
  const entry = { type: "http", url: "https://mcp.e-actes.app/mcp" };
  const created = mergeMcpConfig(null, "e-actes", entry)!;
  assert.deepEqual(JSON.parse(created), { mcpServers: { "e-actes": entry } });
  assert.equal(mergeMcpConfig(created, "e-actes", entry), null, "inchangé");
  const old = JSON.stringify({ autre: 1, mcpServers: { [LEGACY_MCP_SERVER]: { type: "http", url: "http://127.0.0.1:31780/mcp" }, x: { command: "x" } } });
  assert.deepEqual(JSON.parse(mergeMcpConfig(old, LEGACY_MCP_SERVER, null)!), { autre: 1, mcpServers: { x: { command: "x" } } });
  assert.equal(mergeMcpConfig(JSON.stringify({ mcpServers: { x: {} } }), LEGACY_MCP_SERVER, null), null, "rien à retirer");
  assert.equal(mergeMcpConfig(null, LEGACY_MCP_SERVER, null), null, "pas de fichier : rien créé");
  assert.throws(() => mergeMcpConfig("{pas du json", "e-actes", entry));
  assert.throws(() => mergeMcpConfig("[]", "e-actes", entry), /pas un objet/);
});

test("assistantMcpEntry : serveur « e-actes » sans secret, client eactes-assistant ; métadonnées https seulement", () => {
  assert.deepEqual(assistantMcpEntry(PRODUCTION), {
    type: "http",
    url: "https://mcp.e-actes.app/mcp",
    oauth: { clientId: "eactes-assistant", scopes: "mcp:tools", authServerMetadataUrl: "https://api.e-actes.app/.well-known/oauth-authorization-server" },
  });
  assert.deepEqual(assistantMcpEntry(LOCAL), { type: "http", url: "http://localhost:8090/mcp", oauth: { clientId: "eactes-assistant", scopes: "mcp:tools" } });
  const merged = JSON.parse(mergeMcpConfig(JSON.stringify({ mcpServers: { [LEGACY_MCP_SERVER]: {}, autre: { command: "x" } } }), MCP_SERVER, assistantMcpEntry(PRODUCTION))!);
  assert.deepEqual(Object.keys(merged.mcpServers), [LEGACY_MCP_SERVER, "autre", "e-actes"], "ajouté sans toucher aux autres");
  assert.equal(JSON.stringify(merged).includes("Authorization"), false, "aucun en-tête ni secret");
});

import { test } from "node:test";
import * as assert from "node:assert/strict";
import { delaiSeeds } from "../src/catalogues";
import { folderViews } from "../src/ui/folder-views";
import { configToApply, renderTemplate, RIBBON_HIDDEN, ribbonToHide, VAULT_CONFIG, vaultSpec } from "../src/vault-init";
import { delaiFromFrontmatter, parseDelais } from "../src/agenda";
import delaisMd from "../src/vault-init/templates/Délais.md";
import { DEFAULT_SETTINGS } from "../src/settings";
import { MCP_SERVER, assistantMcpEntry, mergeMcpConfig } from "../src/vault-init/mcp-config";
import { LOCAL, PRODUCTION } from "../src/auth/config";

test("structure attendue : dossiers système, tableaux de bord, archives", () => {
  const paths = vaultSpec({ ...DEFAULT_SETTINGS }).map((i) => i.path);
  for (const p of [
    "00 A classer", "10 Dossiers", "20 Tableaux de bord/Agenda.base", "20 Tableaux de bord/Correspondance.base",
    "30 Agenda Cabinet", "40 Personnes/Avocats", "60 Documentation/Juridictions", "60 Documentation/Modèles", "60 Documentation/Modèles/Présentations", "60 Documentation/Modèles/Actes", "60 Documentation/Actions", "60 Documentation/Actions.base", "60 Documentation/Délais", "60 Documentation/Délais.base", "60 Documentation/Délais/appel.md",
    "40 Personnes/Clients.base", "40 Personnes/Parties adverses.base", "40 Personnes/Avocats.base", "40 Personnes/Experts et intervenants.base",
    "70 Archives/Dossiers",
  ]) assert.ok(paths.includes(p), p);
  // archives : seulement Dossiers/ (personnes dans les zip, src/archive.ts)
  assert.deepEqual(paths.filter((p) => p.startsWith("70 Archives/")), ["70 Archives/Dossiers"]);
  // parents avant enfants
  assert.ok(paths.indexOf("70 Archives") < paths.indexOf("70 Archives/Dossiers"));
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
  // sauf le modèle de facture, dont les variables {{…}} sont remplies à l'émission (src/facturation-modele.ts)
  for (const i of vaultSpec({ ...DEFAULT_SETTINGS })) if (i.content && i.path !== DEFAULT_SETTINGS.invoiceModel && !i.path.startsWith(DEFAULT_SETTINGS.modelesFolder + "/")) assert.ok(!i.content.includes("{{"), i.path);
});

test("catalogue des délais : notes de départ seulement dans un dossier neuf, lisibles par le plugin", () => {
  const spec = vaultSpec({ ...DEFAULT_SETTINGS });
  const seeds = spec.filter((i) => i.seedOf === "60 Documentation/Délais");
  assert.equal(seeds.length, parseDelais(delaisMd).length);
  assert.ok(seeds.every((i) => i.path.startsWith("60 Documentation/Délais/")));
  assert.ok(spec.findIndex((i) => i.path === "60 Documentation/Délais") < spec.findIndex((i) => i.seedOf === "60 Documentation/Délais")); // dossier avant son contenu
  // actions de départ : dans le dossier des actions, après lui
  const actions = spec.filter((i) => i.seedOf === "60 Documentation/Actions");
  assert.equal(actions.length, 32);
  assert.ok(spec.findIndex((i) => i.path === "60 Documentation/Actions") < spec.findIndex((i) => i.seedOf === "60 Documentation/Actions"));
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
  const entry = { type: "http", url: "https://mcp.alex-app.fr/mcp" };
  const created = mergeMcpConfig(null, "alex", entry)!;
  assert.deepEqual(JSON.parse(created), { mcpServers: { "alex": entry } });
  assert.equal(mergeMcpConfig(created, "alex", entry), null, "inchangé");
  const old = JSON.stringify({ autre: 1, mcpServers: { ancien: { type: "http", url: "http://127.0.0.1:31780/mcp" }, x: { command: "x" } } });
  assert.deepEqual(JSON.parse(mergeMcpConfig(old, "ancien", null)!), { autre: 1, mcpServers: { x: { command: "x" } } });
  assert.equal(mergeMcpConfig(JSON.stringify({ mcpServers: { x: {} } }), "ancien", null), null, "rien à retirer");
  assert.equal(mergeMcpConfig(null, "ancien", null), null, "pas de fichier : rien créé");
  assert.throws(() => mergeMcpConfig("{pas du json", "alex", entry));
  assert.throws(() => mergeMcpConfig("[]", "alex", entry), /pas un objet/);
});

test("assistantMcpEntry : serveur « Alex » sans secret, client alex-assistant ; métadonnées https seulement", () => {
  assert.deepEqual(assistantMcpEntry(PRODUCTION), {
    type: "http",
    url: "https://mcp.alex-app.fr/mcp",
    oauth: { clientId: "alex-assistant", scopes: "mcp:tools", authServerMetadataUrl: "https://api.alex-app.fr/.well-known/oauth-authorization-server" },
  });
  assert.deepEqual(assistantMcpEntry(LOCAL), { type: "http", url: "http://localhost:8090/mcp", oauth: { clientId: "alex-assistant", scopes: "mcp:tools" } });
  const merged = JSON.parse(mergeMcpConfig(JSON.stringify({ mcpServers: { ancien: {}, autre: { command: "x" } } }), MCP_SERVER, assistantMcpEntry(PRODUCTION))!);
  assert.deepEqual(Object.keys(merged.mcpServers), ["ancien", "autre", "alex"], "ajouté sans toucher aux autres");
  assert.equal(JSON.stringify(merged).includes("Authorization"), false, "aucun en-tête ni secret");
});

test("modèles de départ : signature, facture et présentation standard (Word, anonyme)", async () => {
  const spec = vaultSpec({ ...DEFAULT_SETTINGS });
  const sig = spec.find((i) => i.path === "60 Documentation/Modèles/Courriels/Signature.md");
  const fac = spec.find((i) => i.path === "60 Documentation/Modèles/Factures/Facture.md");
  const std = spec.find((i) => i.path === "60 Documentation/Modèles/Présentations/Standard.docx");
  assert.ok(sig?.content && fac?.content);
  assert.ok(std?.binary && std.binary.length > 1000);
  // contenu de départ : seulement avec un dossier Présentations neuf, créé avant lui
  assert.equal(std.seedOf, "60 Documentation/Modèles/Présentations");
  const paths = spec.map((i) => i.path);
  assert.ok(paths.indexOf(std.seedOf) < paths.indexOf(std.path));
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(std.binary);
  assert.ok(zip.file("word/document.xml") && zip.file("word/styles.xml"));
  let text = "";
  for (const f of Object.values(zip.files)) if (!f.dir && /\.(xml|rels)$/.test(f.name)) text += await f.async("string");
  assert.ok(text.includes("[Nom du cabinet]"));
  assert.doesNotMatch(text, /rostaing|tayard|garibaldi|irt-avocat|529 672/i);
});

test("modèle d'acte de départ : assignation en divorce, variables intactes, sans nom d'avocat", () => {
  const spec = vaultSpec({ ...DEFAULT_SETTINGS });
  const it = spec.find((i) => i.path === "60 Documentation/Modèles/Actes/ASSIGNATION EN DIVORCE DEVANT LE JUGE AUX AFFAIRES FAMILIALES DU TRIBUNAL JUDICIAIRE DE LYON.md");
  assert.ok(it?.content);
  assert.equal(it.seedOf, "60 Documentation/Modèles/Actes");
  const paths = spec.map((i) => i.path);
  assert.ok(paths.indexOf(it.seedOf) < paths.indexOf(it.path));
  assert.match(it.content, /^---\ntype: documentation\n/);
  assert.ok(it.content.includes("{{prenom}} {{nom}}") && it.content.includes("{{adverse_nom}}"), "variables des modèles d'actes conservées");
  assert.ok(it.content.includes("Maître {{avocat}}**, avocat au Barreau de {{avocat_barreau}}"));
  assert.doesNotMatch(it.content, /rostaing|tayard/i);
});

test("fichiers de départ : contenu par chemin ; identique (CRLF compris) ou non", async () => {
  const { starterFiles, isStarterContent } = await import("../src/vault-init");
  const files = starterFiles({ ...DEFAULT_SETTINGS });
  const sig = files.get("60 Documentation/Modèles/Courriels/Signature.md");
  assert.ok(sig && files.get("60 Documentation/Modèles/Présentations/Standard.docx"));
  const te = new TextEncoder();
  assert.ok(isStarterContent(sig, sig!));
  assert.ok(isStarterContent(sig, te.encode(new TextDecoder().decode(sig).replace(/\n/g, "\r\n"))), "fins de ligne Windows");
  assert.ok(!isStarterContent(sig, te.encode("Maître Jeanne Martin")));
  assert.ok(!isStarterContent(undefined, sig!));
});

test("contenu de départ (seedOf) : modèles et catalogues, pas les vues recréées à chaque démarrage", async () => {
  const { seedPaths } = await import("../src/vault-init");
  const seeds = seedPaths({ ...DEFAULT_SETTINGS });
  assert.ok(seeds.has("60 Documentation/Modèles/Présentations/Standard.docx"));
  assert.ok(seeds.has("60 Documentation/Modèles/Actes/ASSIGNATION EN DIVORCE DEVANT LE JUGE AUX AFFAIRES FAMILIALES DU TRIBUNAL JUDICIAIRE DE LYON.md"));
  assert.ok(![...seeds].some((p) => p.endsWith(".base")), "vues : pas du contenu de départ");
});

test("ribbonToHide : boutons de RIBBON_HIDDEN visibles, une fois par coffre (commande : tous) ; titre traduit sans effet", () => {
  const items = [
    { id: "graph:Ouvrir la vue graphique", hidden: false },
    { id: "canvas:Create new canvas", hidden: false },
    { id: "daily-notes:Ouvrir la note quotidienne", hidden: true },
    { id: "switcher:Ouvrir le sélecteur rapide", hidden: false },
    { id: "templater-obsidian:Templater", hidden: false },
  ];
  assert.deepEqual(ribbonToHide(items, [], false).map((i) => i.id), ["graph:Ouvrir la vue graphique", "canvas:Create new canvas", "templater-obsidian:Templater"]);
  // déjà masqué une fois puis réaffiché par l'utilisateur : laissé, sauf par la commande
  assert.deepEqual(ribbonToHide(items, ["ribbon:graph"], false).map((i) => i.id), ["canvas:Create new canvas", "templater-obsidian:Templater"]);
  assert.equal(ribbonToHide(items, ["ribbon:graph"], true).length, 3);
  assert.deepEqual(RIBBON_HIDDEN, ["graph", "canvas", "daily-notes", "templates", "bases", "templater-obsidian", "copilot"]);
});

test("juridictions : dossier ordinaire de 60 Documentation (une note par juridiction), sans vue .base ni dossier vue", () => {
  const paths = vaultSpec({ ...DEFAULT_SETTINGS }).map((i) => i.path);
  assert.ok(paths.includes("60 Documentation/Juridictions"));
  assert.ok(!paths.some((p) => /Juridictions\.base$/.test(p)));
  assert.ok(!folderViews({ ...DEFAULT_SETTINGS }).some(([dir]) => dir === "60 Documentation/Juridictions"));
});

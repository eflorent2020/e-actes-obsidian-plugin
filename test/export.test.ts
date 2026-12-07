import { test } from "node:test";
import * as assert from "node:assert/strict";
import JSZip from "jszip";
import { prepareActeMarkdown } from "../src/export/prepare";
import { WalkNode, alignOf, normalizeRuns, promoteTitle, walkActe } from "../src/export/walk";
import { fillTemplate, finalSectPr, readStyles, replaceBody, textWidth, withCoreProps, xmlEscape } from "../src/export/docx-fill";
import { defaultTemplate } from "../src/export/default-template";
import { exportPath, isDraftPath, MAX_PATH } from "../src/export/naming";
import { orderTemplates } from "../src/export/template-picker";
import { sofficeCandidates } from "../src/export/pdf";
import { placeholdersIn } from "../src/modeles";
import type { ActeDocument, Block } from "../src/export/model";

// Export des actes en Word / PDF (src/export/, DESIGN.md « Export des actes »).

// ---------------------------------------------------------------- arbre DOM minimal

function el(name: string, attrs: Record<string, string> | null, ...kids: (WalkNode | string)[]): WalkNode {
  const childNodes = kids.map((k) => (typeof k === "string" ? txt(k) : k));
  return {
    nodeType: 1,
    nodeName: name.toUpperCase(),
    get textContent() {
      return childNodes.map((c) => c.textContent ?? "").join("");
    },
    childNodes,
    getAttribute: (n: string) => (attrs && n in attrs ? attrs[n] : null),
  };
}
function txt(s: string): WalkNode {
  return { nodeType: 3, nodeName: "#text", textContent: s, childNodes: [] };
}
const root = (...kids: (WalkNode | string)[]) => el("div", null, ...kids);
const META = { title: "2026-12-06 Requête n°2 (nous)" };

// ---------------------------------------------------------------- préparation du texte

const ACTE = `---
type: acte
nature: requête
---

<center> <h2>ASSIGNATION EN DIVORCE</h2></center>

**A LA DEMANDE DE :**

Monsieur {{prenom}} {{nom}}, demeurant à LYON. %% note interne %%

**J'AI,**
${"  "}
**HUISSIER DE JUSTICE soussigné,**

\`\`\`
${"  "}
\`\`\`

Fichier de l'acte : [[10 Dossiers/x/Actes/y/y.pdf|y.pdf]]
`;

test("prepareActeMarkdown : frontmatter, lien interne et commentaires retirés ; variables relevées", () => {
  const r = prepareActeMarkdown(ACTE);
  assert.ok(!r.markdown.includes("type: acte"));
  assert.ok(!r.markdown.includes("Fichier de l'acte"));
  assert.ok(!r.markdown.includes("note interne"));
  assert.ok(r.markdown.startsWith("<center>"));
  assert.deepEqual(r.unresolved, ["prenom", "nom"]);
});

test("prepareActeMarkdown : ligne d'espaces = paragraphe vide isolé ; ligne vide et bloc de code inchangés", () => {
  const r = prepareActeMarkdown(ACTE);
  assert.ok(r.markdown.includes("**J'AI,**\n\n&nbsp;\n\n**HUISSIER"));
  assert.ok(r.markdown.includes("```\n  \n```"), "les espaces d'un bloc de code restent");
  assert.ok(!r.markdown.includes("&nbsp;\n\n**A LA"), "une ligne vraiment vide n'ajoute rien");
});

test("prepareActeMarkdown : emplacement « ajouter le contenu de l'acte ici » retiré", () => {
  assert.equal(prepareActeMarkdown("---\ntype: acte\n---\n\najouter le contenu de l'acte ici\n").markdown, "\n");
});

test("placeholdersIn : variables dédoublonnées, dans l'ordre", () => {
  assert.deepEqual(placeholdersIn("{{nom}} {{ prenom }} {{nom}} {x}"), ["nom", "prenom"]);
  assert.deepEqual(placeholdersIn("rien"), []);
});

// ---------------------------------------------------------------- DOM → représentation intermédiaire

test("walkActe : titre centré → Title ; gras + italique ; blanc voulu ; saut de ligne", () => {
  const doc = walkActe(
    root(
      el("center", null, " ", el("h2", null, "ASSIGNATION EN DIVORCE")),
      el("p", null, el("strong", null, "(Avec demande de mesures provisoires)")),
      el("p", null, "\u00a0"),
      el("p", null, el("strong", null, "Le "), el("em", null, el("strong", null, "[date] à [heures]"))),
      el("p", null, "ligne 1", el("br", null), "\nligne 2")
    ),
    META
  );
  assert.deepEqual(doc.blocks, [
    { kind: "title", runs: [{ text: "ASSIGNATION EN DIVORCE" }], align: "center" },
    { kind: "paragraph", runs: [{ text: "(Avec demande de mesures provisoires)", bold: true }] },
    { kind: "paragraph", runs: [] },
    { kind: "paragraph", runs: [{ text: "Le ", bold: true }, { text: "[date] à [heures]", bold: true, italic: true }] },
    { kind: "paragraph", runs: [{ text: "ligne 1" }, { text: "", br: true }, { text: "ligne 2" }] },
  ]);
});

test("walkActe : seul le PREMIER titre centré devient le titre ; les autres restent des titres", () => {
  const doc = walkActe(root(el("h1", null, "Préambule"), el("h2", { style: "text-align: center" }, "A"), el("h2", { align: "center" }, "B")), META);
  assert.deepEqual(doc.blocks.map((b) => b.kind), ["heading", "title", "heading"]);
});

test("walkActe : liens internes → texte, externes → hyperlien ; images signalées ; interface d'Obsidian ignorée", () => {
  const doc = walkActe(
    root(
      el("h2", null, el("div", { class: "heading-collapse-indicator collapse-indicator" }, "›"), "Faits"),
      el("p", null, "Voir ", el("a", { class: "internal-link", href: "Jean Dupont" }, "M. Dupont"), " et ", el("a", { class: "external-link", href: "https://www.legifrance.gouv.fr" }, "Légifrance"), "."),
      el("p", null, el("img", { alt: "logo.png", src: "app://x" }))
    ),
    META
  );
  assert.deepEqual(doc.blocks[0], { kind: "heading", level: 2, runs: [{ text: "Faits" }] });
  assert.deepEqual(doc.blocks[1], {
    kind: "paragraph",
    runs: [{ text: "Voir M. Dupont et " }, { text: "Légifrance", href: "https://www.legifrance.gouv.fr" }, { text: "." }],
  });
  assert.equal(doc.blocks.length, 2, "paragraphe d'image seul : vide en bout de document, retiré");
  assert.deepEqual(doc.ignored, ["image logo.png"]);
});

test("walkActe : listes imbriquées, liste numérotée qui commence à 3, tableau avec en-tête", () => {
  const doc = walkActe(
    root(
      el("ul", null, el("li", null, el("span", { class: "list-bullet" }), "un", el("ol", { start: "3" }, el("li", null, "trois"), el("li", null, "quatre")))),
      el("table", null, el("thead", null, el("tr", null, el("th", null, "N°"), el("th", null, "Pièce"))), el("tbody", null, el("tr", null, el("td", null, "01"), el("td", null, el("strong", null, "Livret")))))
    ),
    META
  );
  const list = doc.blocks[0] as Extract<Block, { kind: "list" }>;
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items[0][0], { kind: "paragraph", runs: [{ text: "un" }] });
  assert.deepEqual(list.items[0][1], {
    kind: "list",
    ordered: true,
    start: 3,
    items: [[{ kind: "paragraph", runs: [{ text: "trois" }] }], [{ kind: "paragraph", runs: [{ text: "quatre" }] }]],
  });
  assert.deepEqual(doc.blocks[1], { kind: "table", header: [[{ text: "N°" }], [{ text: "Pièce" }]], rows: [[[{ text: "01" }], [{ text: "Livret", bold: true }]]] });
});

test("walkActe : texte brut dans un conteneur HTML → paragraphe aligné ; saut de page", () => {
  const doc = walkActe(root(el("div", { align: "right" }, "Fait à Lyon"), el("div", { style: "page-break-after: always" })), META);
  assert.deepEqual(doc.blocks, [{ kind: "paragraph", runs: [{ text: "Fait à Lyon" }], align: "right" }, { kind: "pagebreak" }]);
});

test("normalizeRuns : blancs fusionnés, insécables gardés, extrémités nettoyées", () => {
  assert.deepEqual(normalizeRuns([{ text: "  a \n b " }, { text: " c", bold: true }, { text: "\u00a0d  " }]), [
    { text: "a b " },
    { text: "c", bold: true },
    { text: "\u00a0d" },
  ]);
  assert.deepEqual(normalizeRuns([{ text: " " }, { text: "", br: true }]), []);
});

test("alignOf : center, style text-align, attribut align, héritage", () => {
  assert.equal(alignOf(el("center", null)), "center");
  assert.equal(alignOf(el("p", { style: "color:red; text-align:justify" })), "justify");
  assert.equal(alignOf(el("p", { align: "RIGHT" })), "right");
  assert.equal(alignOf(el("p", null), "center"), "center");
  assert.equal(alignOf(el("p", { align: "middle" })), undefined);
});

test("promoteTitle : sans titre centré, rien ne change", () => {
  const blocks: Block[] = [{ kind: "heading", level: 1, runs: [{ text: "A" }] }];
  assert.equal(promoteTitle(blocks), blocks);
});

// ---------------------------------------------------------------- remplissage du modèle Word

const DOC: ActeDocument = {
  meta: { title: "2026-12-06 Requête n°2 (nous)", subject: "2025-022 Briche - Divorce – 2025-03-27 Divorce" },
  ignored: [],
  blocks: [
    { kind: "title", runs: [{ text: "ASSIGNATION EN DIVORCE" }], align: "center" },
    { kind: "paragraph", runs: [{ text: "Le ", bold: true }, { text: "[date] & <heure>", bold: true, italic: true }] },
    { kind: "paragraph", runs: [] },
    { kind: "list", ordered: true, start: 2, items: [[{ kind: "paragraph", runs: [{ text: "deux" }] }]] },
    { kind: "list", ordered: true, items: [[{ kind: "paragraph", runs: [{ text: "un" }] }]] },
    { kind: "paragraph", runs: [{ text: "Légifrance", href: "https://www.legifrance.gouv.fr/?a=1&b=2" }] },
    { kind: "table", header: [[{ text: "N°" }]], rows: [[[{ text: "01" }]]] },
  ],
};

async function unzip(bytes: Uint8Array, path: string): Promise<string> {
  return (await JSZip.loadAsync(bytes)).file(path)!.async("string");
}

test("fillTemplate (modèle intégré) : styles du modèle, mise en forme, mise en page conservée", async () => {
  const r = await fillTemplate(await defaultTemplate(), DOC, new Date("2026-12-07T10:00:00Z"));
  const xml = await unzip(r.bytes, "word/document.xml");
  assert.match(xml, /<w:pStyle w:val="Title"\/><w:jc w:val="center"\/><\/w:pPr><w:r><w:t xml:space="preserve">ASSIGNATION EN DIVORCE/);
  assert.match(xml, /<w:rPr><w:b\/><w:i\/><\/w:rPr><w:t xml:space="preserve">\[date\] &amp; &lt;heure&gt;<\/w:t>/);
  assert.match(xml, /<w:p><\/w:p>/, "paragraphe vide voulu");
  assert.match(xml, /<w:sectPr><w:footerReference w:type="default" r:id="rId3"\/>/, "sectPr du modèle conservée");
  assert.match(xml, /<w:tblHeader\/>/);
  assert.deepEqual(r.warnings, []);
});

test("fillTemplate : chaque liste numérotée repart (startOverride) ; hyperlien relié au paquet", async () => {
  const r = await fillTemplate(await defaultTemplate(), DOC);
  const numbering = await unzip(r.bytes, "word/numbering.xml");
  assert.match(numbering, /<w:num w:numId="3"><w:abstractNumId w:val="1"\/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="2"\/>/);
  assert.match(numbering, /<w:num w:numId="4"><w:abstractNumId w:val="1"\/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"\/>/);
  const xml = await unzip(r.bytes, "word/document.xml");
  assert.match(xml, /<w:pStyle w:val="ListNumber"\/><w:numPr><w:ilvl w:val="0"\/><w:numId w:val="3"\/>/);
  const rels = await unzip(r.bytes, "word/_rels/document.xml.rels");
  assert.match(rels, /Id="rIdFk1" Type="[^"]*\/hyperlink" Target="https:\/\/www.legifrance.gouv.fr\/\?a=1&amp;b=2" TargetMode="External"/);
  assert.match(xml, /<w:hyperlink r:id="rIdFk1"/);
});

test("fillTemplate : styles retrouvés par leur NOM (modèle Word français : « Titre1 »…) ; style absent → repli signalé", async () => {
  const zip = await JSZip.loadAsync(await defaultTemplate());
  const styles = (await zip.file("word/styles.xml")!.async("string"))
    .replace('w:styleId="Title"><w:name w:val="Title"/>', 'w:styleId="Titre"><w:name w:val="Title"/>')
    .replace(/<w:style w:type="paragraph" w:styleId="ListNumber"[\s\S]*?<\/w:style>/, "");
  zip.file("word/styles.xml", styles);
  const r = await fillTemplate(await zip.generateAsync({ type: "uint8array" }), DOC);
  const xml = await unzip(r.bytes, "word/document.xml");
  assert.match(xml, /<w:pStyle w:val="Titre"\/>/);
  assert.match(xml, /<w:t xml:space="preserve">2\. <\/w:t>/, "sans style de liste : numéro écrit dans le texte");
  assert.deepEqual(r.warnings, ["style « list number » absent du modèle"]);
});

test("fillTemplate : modèle .dotx → type de contenu .docx ; vignette du modèle retirée ; propriétés du fichier", async () => {
  const zip = await JSZip.loadAsync(await defaultTemplate());
  const types = (await zip.file("[Content_Types].xml")!.async("string")).replace("document.main+xml", "template.main+xml").replace("</Types>", '<Default Extension="jpeg" ContentType="image/jpeg"/></Types>');
  zip.file("[Content_Types].xml", types);
  zip.file("docProps/thumbnail.jpeg", "x");
  const rels = (await zip.file("_rels/.rels")!.async("string")).replace(
    "</Relationships>",
    '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/></Relationships>'
  );
  zip.file("_rels/.rels", rels);
  const r = await fillTemplate(await zip.generateAsync({ type: "uint8array" }), DOC, new Date("2026-12-07T10:00:00.123Z"));
  const out = await JSZip.loadAsync(r.bytes);
  assert.match(await out.file("[Content_Types].xml")!.async("string"), /wordprocessingml\.document\.main\+xml/);
  assert.equal(out.file("docProps/thumbnail.jpeg"), null);
  assert.ok(!(await out.file("_rels/.rels")!.async("string")).includes("thumbnail"));
  const core = await out.file("docProps/core.xml")!.async("string");
  assert.match(core, /<dc:title>2026-12-06 Requête n°2 \(nous\)<\/dc:title>/);
  assert.match(core, /<dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-07T10:00:00Z<\/dcterms:modified>/);
});

test("fillTemplate : fichier qui n'est pas un .docx → erreur explicite", async () => {
  const zip = new JSZip();
  zip.file("autre.txt", "x");
  await assert.rejects(fillTemplate(await zip.generateAsync({ type: "uint8array" }), DOC), /word\/document\.xml absent/);
});

test("readStyles : nom → identifiant, numérotation portée par le style", () => {
  const s = readStyles(
    `<w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/></w:style>` +
      `<w:style w:type="paragraph" w:styleId="Listepuces"><w:name w:val="List Bullet"/><w:pPr><w:numPr><w:numId w:val="7"/></w:numPr></w:pPr></w:style>`
  );
  assert.equal(s.byName.get("heading 1"), "Titre1");
  assert.equal(s.byName.get("list bullet"), "Listepuces");
  assert.deepEqual(s.numbering.get("Listepuces"), { numId: "7", ilvl: 0 });
});

test("finalSectPr / replaceBody : corps remplacé, dernière sectPr gardée (pas celle d'une section intermédiaire)", () => {
  const doc =
    `<w:document><w:body><w:p><w:pPr><w:sectPr><w:pgSz w:w="1"/></w:sectPr></w:pPr></w:p><w:p><w:r><w:t>exemple</w:t></w:r></w:p>` +
    `<w:sectPr><w:pgSz w:w="11906"/><w:pgMar w:left="1417" w:right="1000"/></w:sectPr></w:body></w:document>`;
  assert.equal(finalSectPr(doc), `<w:sectPr><w:pgSz w:w="11906"/><w:pgMar w:left="1417" w:right="1000"/></w:sectPr>`);
  assert.equal(replaceBody(doc, "<w:p/>"), `<w:document><w:body><w:p/><w:sectPr><w:pgSz w:w="11906"/><w:pgMar w:left="1417" w:right="1000"/></w:sectPr></w:body></w:document>`);
  assert.equal(textWidth(finalSectPr(doc)), 11906 - 1417 - 1000);
  assert.throws(() => replaceBody("<w:document/>", ""), /pas de <w:body>/);
});

test("xmlEscape : caractères spéciaux échappés, caractères de contrôle retirés", () => {
  assert.equal(xmlEscape(`a & b < c > "d"\u0001`), "a &amp; b &lt; c &gt; &quot;d&quot;");
});

test("withCoreProps : propriété absente ajoutée", () => {
  const xml = withCoreProps(`<cp:coreProperties></cp:coreProperties>`, { title: "T" }, new Date("2026-01-01T00:00:00Z"));
  assert.match(xml, /<dc:title>T<\/dc:title><dc:subject><\/dc:subject>/);
});

// ---------------------------------------------------------------- nom du fichier, modèles, LibreOffice

test("exportPath : « (projet) » dans le dossier de l'acte ; jamais le nom du fichier propre", () => {
  const p = exportPath("10 Dossiers/2025-022 Briche - Divorce/Actes/2026-12-06 Requête n°2 (nous)", "2026-12-06 Requête n°2 (nous)", "docx");
  assert.equal(p, "10 Dossiers/2025-022 Briche - Divorce/Actes/2026-12-06 Requête n°2 (nous)/2026-12-06 Requête n°2 (nous) (projet).docx");
  assert.ok(isDraftPath(p));
  assert.ok(!isDraftPath("10 Dossiers/x/Actes/a/a.pdf"));
});

test("exportPath : chemin trop long pour Windows → nom raccourci (date gardée)", () => {
  const folder = "10 Dossiers/2025-022 Briche - Divorce/Actes/" + "x".repeat(120);
  const name = "2026-12-06 " + "Conclusions récapitulatives ".repeat(5);
  const p = exportPath(folder, name, "pdf", 60);
  assert.ok(60 + p.length <= MAX_PATH, `longueur ${60 + p.length}`);
  assert.ok(p.endsWith(" (projet).pdf"));
  assert.ok(p.slice(folder.length + 1).startsWith("2026-12-06 Conclusio"));
});

test("orderTemplates : dernier utilisé en tête, puis par nom, « Sans modèle » (null) à la fin", () => {
  const f = (path: string) => ({ path, basename: path.replace(/^.*\/|\.docx$/g, "") });
  const files = [f("P/standard.docx"), f("P/huissier.docx"), f("P/cour.docx")];
  assert.deepEqual(orderTemplates(files, "P/standard.docx").map((x) => x?.basename ?? null), ["standard", "cour", "huissier", null]);
  assert.deepEqual(orderTemplates(files, "").map((x) => x?.basename ?? null), ["cour", "huissier", "standard", null]);
});

test("sofficeCandidates : réglage, puis PATH, puis emplacements usuels", () => {
  assert.deepEqual(sofficeCandidates("", "linux", "/usr/local/bin:/home/u/bin/", ":").slice(0, 3), ["/usr/local/bin/soffice", "/home/u/bin/soffice", "/usr/bin/soffice"]);
  assert.equal(sofficeCandidates(" /opt/lo/soffice ", "mac", "", ":")[0], "/opt/lo/soffice");
  assert.ok(sofficeCandidates("", "win", "", ";").includes("C:/Program Files/LibreOffice/program/soffice.exe"));
});

// ---------------------------------------------------------------- PDF : choix du convertisseur, rendu simplifié

import { converterChain, macWordCandidates, macWordContainer, macWordError, workBase } from "../src/export/pdf";
import { acteHtml, cssContent, defaultFont, DEFAULT_LAYOUT, fontStack, headerFooterTokens, htmlEscape, styleLook, templateLayout } from "../src/export/pdf-html";

test("converterChain : Word, puis LibreOffice, puis rendu simplifié — seulement ceux disponibles", () => {
  assert.deepEqual(converterChain({ word: true, libreoffice: true, electron: true }), ["word", "libreoffice", "electron"]);
  assert.deepEqual(converterChain({ word: false, libreoffice: true, electron: true }), ["libreoffice", "electron"]);
  assert.deepEqual(converterChain({ word: false, libreoffice: false, electron: true }), ["electron"]);
  assert.deepEqual(converterChain({ word: false, libreoffice: false, electron: false }), []);
});

test("headerFooterTokens : texte, champs complexes et simples ; résultat affiché du champ remplacé par le champ", () => {
  const xml =
    `<w:ftr><w:p><w:r><w:t>Cabinet &amp; associés</w:t></w:r></w:p>` +
    `<w:p><w:r><w:t xml:space="preserve">Page </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE \\* MERGEFORMAT </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>` +
    `<w:r><w:t xml:space="preserve"> sur </w:t></w:r><w:fldSimple w:instr=" NUMPAGES "><w:r><w:t>9</w:t></w:r></w:fldSimple></w:p><w:p/></w:ftr>`;
  assert.deepEqual(headerFooterTokens(xml), [
    [{ text: "Cabinet & associés" }],
    [{ text: "Page " }, { field: "PAGE" }, { text: " sur " }, { field: "NUMPAGES" }],
  ]);
});

test("cssContent : chaînes CSS échappées, compteurs de pages, retour à la ligne entre paragraphes", () => {
  assert.equal(cssContent([[{ text: 'A "b"' }], [{ text: "Page " }, { field: "PAGE" }, { text: "/" }, { field: "NUMPAGES" }]]), '"A \\"b\\"" "\\A" "Page " counter(page) "/" counter(pages)');
  assert.equal(cssContent([]), "none");
});

test("styleLook / defaultFont : apparence d'un style, police du thème si docDefaults y renvoie", () => {
  const styles = `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi"/></w:rPr></w:rPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:styleId="Titre"><w:name w:val="Title"/><w:rPr><w:b/><w:caps/><w:color w:val="1F3864"/><w:sz w:val="36"/></w:rPr></w:style>`;
  assert.deepEqual(styleLook(styles, "title"), { color: "#1F3864", sizePt: 18, bold: true, caps: true });
  assert.deepEqual(styleLook(styles, "heading 1"), {});
  assert.equal(defaultFont(styles, `<a:minorFont><a:latin typeface="Noto Serif"/></a:minorFont>`), "Noto Serif");
  assert.equal(defaultFont(`<w:docDefaults><w:rFonts w:ascii="Garamond"/></w:docDefaults>`, ""), "Garamond");
});

test("templateLayout (modèle intégré) : A4, marges, pied « Page X sur Y », police et justification", async () => {
  const l = await templateLayout(await defaultTemplate());
  assert.equal(l.page.width.toFixed(2), "8.27");
  assert.equal(l.margins.left.toFixed(3), (1417 / 1440).toFixed(3));
  assert.deepEqual(l.footer, [[{ text: "Page " }, { field: "PAGE" }, { text: " sur " }, { field: "NUMPAGES" }]]);
  assert.deepEqual(l.firstHeader, []);
  assert.equal(l.font, "Times New Roman");
  assert.equal(l.fontSizePt, 12);
  assert.equal(l.justify, true);
});

test("acteHtml : règle @page du modèle, titre, papier à en-tête en page 1, texte échappé", () => {
  const html = acteHtml(DOC, { ...DEFAULT_LAYOUT, firstHeader: [[{ text: "Cabinet X" }], [{ text: "Avocat" }]], header: [[{ text: "Cabinet X" }]] });
  assert.match(html, /@page \{ size: 8\.268in 11\.693in;/);
  assert.match(html, /@top-left \{ content: "Cabinet X";/);
  assert.match(html, /@bottom-left \{ content: "Page " counter\(page\) " sur " counter\(pages\);/);
  assert.match(html, /@page :first \{ margin-top: [\d.]+in; @top-left \{ content: none; \} \}/);
  assert.match(html, /<header class="letterhead"><div class="firm">Cabinet X<\/div><div>Avocat<\/div><\/header>/);
  assert.match(html, /<h1 class="title" style="text-align:center">ASSIGNATION EN DIVORCE<\/h1>/);
  assert.match(html, /<strong><em>\[date\] &amp; &lt;heure&gt;<\/em><\/strong>/);
  assert.match(html, /<ol start="2"><li><p>deux<\/p><\/li><\/ol>/);
  assert.equal(htmlEscape(`<a href="x">&</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
});

test("fontStack : police du modèle, jumelle libre aux mêmes métriques, repli", () => {
  assert.equal(fontStack("Cambria"), '"Cambria", "Caladea", "Times New Roman", serif');
  assert.equal(fontStack("Times New Roman"), '"Times New Roman", "Liberation Serif", serif');
  assert.equal(fontStack('Bad"Font'), '"BadFont", "Times New Roman", serif');
});

import { exportWarnings } from "../src/export";

test("exportWarnings : rendu simplifié, variables non remplies, export précédent remplacé ; rien sinon", () => {
  assert.deepEqual(exportWarnings(["word", "electron"], [], null), []);
  const w = exportWarnings(["electron"], ["nom"], "a (projet).pdf");
  assert.equal(w.length, 3);
  assert.match(w[0], /rendu simplifié/);
  assert.match(w[1], /\{\{nom\}\}/);
  assert.match(w[2], /« a \(projet\)\.pdf » existe déjà/);
});

test("Word pour Mac : emplacements de l'application, conteneur (bac à sable)", () => {
  assert.deepEqual(macWordCandidates("/Users/me"), ["/Applications/Microsoft Word.app", "/Users/me/Applications/Microsoft Word.app"]);
  assert.equal(macWordContainer("/Users/me"), "/Users/me/Library/Containers/com.microsoft.Word/Data");
});

test("workBase : conteneur de Word sous macOS s'il existe, sinon dossier temporaire du système", () => {
  const yes = () => true;
  const no = () => false;
  assert.equal(workBase("word", "mac", "/Users/me", "/tmp", yes), "/Users/me/Library/Containers/com.microsoft.Word/Data");
  assert.equal(workBase("word", "mac", "/Users/me", "/tmp", no), "/tmp", "Word jamais lancé : pas de conteneur");
  assert.equal(workBase("libreoffice", "mac", "/Users/me", "/tmp", yes), "/tmp");
  assert.equal(workBase("word", "win", "C:/Users/me", "C:/Temp", yes), "C:/Temp");
});

test("macWordError : autorisation refusée, Word absent, délai ; sinon message d'AppleScript nettoyé", () => {
  assert.match(macWordError("execution error: Not authorized to send Apple events to Microsoft Word. (-1743)"), /Automatisation/);
  assert.match(macWordError("execution error: Application isn't running. (-600)"), /introuvable/);
  assert.match(macWordError("execution error: Microsoft Word got an error: AppleEvent timed out. (-1712)"), /délai/);
  assert.equal(macWordError("/x/word-pdf.applescript:120:150: execution error: Microsoft Word got an error: bad thing (-2700)"), "Microsoft Word got an error: bad thing (-2700)");
  assert.equal(macWordError(""), "échec d'AppleScript.");
});

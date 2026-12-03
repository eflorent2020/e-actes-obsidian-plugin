import { Notice, TFile, normalizePath } from "obsidian";
import type FallkastenPlugin from "./main";
import { inFolder, listCases, q } from "./agenda";
import { todayISO } from "./dates";
import { absPath, asList, outlookAvailable, runScript } from "./mail";
import { caseRgs, listProcedures } from "./procedure";

export interface ImportedMail {
  messageId: string;
  folder: string;
  msg: string;
  attachments: string[];
  subject: string;
  senderName: string;
  senderEmail: string;
  to: { name: string; email: string; me?: boolean }[];
  cc: { name: string; email: string; me?: boolean }[];
  when: string; // yyyy-MM-ddTHH:mm:ss (local)
  outgoing: boolean;
  body: string;
}

interface ImportResult {
  status: "ok" | "error" | "outlook_closed";
  message?: string;
  folderPath?: string;
  imported?: ImportedMail[] | ImportedMail;
  duplicates?: number;
  ignored?: number;
  errors?: string[] | string;
}

export interface CaseCandidate {
  folder: string;
  number: string;
  /** Numéros RG de toutes les procédures de l'affaire. */
  rgs: string[];
  surnames: string[];
  personNames: string[]; // basenames of linked person notes (client, avocat adverse...)
}

export interface ImportContext {
  inbox: string;
  emailToPerson: Map<string, string>; // lowercase email -> person note basename
  cases: CaseCandidate[];
  today: string;
}

// ------------------------------------------------------------------ pure helpers (tested)

const norm = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function personRef(p: { name: string; email: string; me?: boolean }, ctx: ImportContext): string {
  if (p.me) return "nous";
  const person = ctx.emailToPerson.get((p.email ?? "").toLowerCase());
  if (person) return `[[${person}]]`;
  if (p.name && p.email && p.name !== p.email) return `${p.name} <${p.email}>`;
  return p.email || p.name || "";
}

/** Suggests the case an email belongs to, with the reason. */
export function suggestCase(mail: ImportedMail, ctx: ImportContext): { folder: string; reason: string } | null {
  const subject = norm(mail.subject);
  const body = norm(mail.body.slice(0, 20000));
  const people = new Set(
    [mail.senderEmail, ...mail.to.map((t) => t.email), ...mail.cc.map((c) => c.email)]
      .map((e) => ctx.emailToPerson.get((e ?? "").toLowerCase()))
      .filter((x): x is string => !!x)
  );

  let best: { folder: string; score: number; reasons: string[] } | null = null;
  let tie = false;
  for (const c of ctx.cases) {
    let score = 0;
    const reasons: string[] = [];
    for (const raw of c.rgs) {
      const rg = norm(raw);
      if (rg && (subject.includes(rg) || body.includes(rg))) {
        score += 6;
        reasons.push(`n° RG ${raw}`);
        break;
      }
    }
    if (c.number && (subject.includes(c.number) || body.includes(c.number))) {
      score += 6;
      reasons.push(`n° de dossier ${c.number}`);
    }
    const linked = c.personNames.filter((p) => people.has(p));
    if (linked.length) {
      score += 3 * linked.length;
      reasons.push(`correspondant ${linked.join(", ")}`);
    }
    for (const s of c.surnames) {
      const re = new RegExp(`\\b${norm(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
      if (re.test(subject)) {
        score += 3;
        reasons.push(`« ${s} » dans l'objet`);
      } else if (re.test(body)) {
        score += 1;
        reasons.push(`« ${s} » dans le message`);
      }
    }
    if (score < 3) continue;
    if (!best || score > best.score) {
      best = { folder: c.folder, score, reasons };
      tie = false;
    } else if (score === best.score) tie = true;
  }
  if (!best || tie) return null;
  return { folder: best.folder, reason: best.reasons.join(", ") };
}

function quoteBody(body: string): string {
  const text = body.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return "> (message vide)";
  return text
    .split("\n")
    .map((l) => (l.trim() ? `> ${l.replace(/^(\s*)(#|---|===|\*\*\*)/, "$1\\$2")}` : ">"))
    .join("\n");
}

export function buildImportNote(mail: ImportedMail, ctx: ImportContext): string {
  const date = mail.when.slice(0, 10);
  const time = mail.when.slice(11, 16);
  const dir = `${ctx.inbox}/${mail.folder}`;
  const link = (name: string) => q(`[[${dir}/${name}|${name}]]`);
  const list = (items: string[]) => (items.length ? "\n" + items.map((x) => `  - ${x}`).join("\n") : " []");
  const sugg = suggestCase(mail, ctx);
  const from = personRef({ name: mail.senderName, email: mail.senderEmail }, ctx);
  const to = mail.to.map((p) => q(personRef(p, ctx)));
  const cc = mail.cc.map((p) => q(personRef(p, ctx)));
  const d = `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;

  const fm = [
    "---",
    "type: correspondance",
    "dossier:",
    "support: email",
    `sens: ${mail.outgoing ? "sortant" : "entrant"}`,
    `date_reception: ${mail.outgoing ? "" : date}`,
    `date_envoi: ${mail.outgoing ? date : ""}`,
  ];
  if (mail.outgoing) fm.push("envoye: true");
  fm.push(
    `de: ${mail.outgoing ? "nous" : q(from)}`,
    `a:${list(to)}`,
    `cc:${list(cc)}`,
    `objet: ${q(mail.subject || "(sans objet)")}`,
    `pieces_jointes:${list(mail.attachments.map(link))}`,
    `copie_msg: ${link(mail.msg)}`,
    `dossier_suggere: ${sugg ? q(`[[${sugg.folder}/_Dossier|${sugg.folder.split(" ")[0]}]]`) : ""}`,
    `raison_suggestion: ${sugg ? q(sugg.reason) : ""}`,
    `outlook_message_id: ${q(mail.messageId)}`,
    `importe_le: ${ctx.today}`,
    "---",
    "",
    `# ${mail.subject || "(sans objet)"}`,
    "",
    mail.outgoing
      ? `**Envoyé le :** ${d} à ${time} · **À :** ${mail.to.map((p) => personRef(p, ctx)).join(", ")}`
      : `**Reçu le :** ${d} à ${time} · **De :** ${from}`,
    ""
  );
  if (sugg) fm.push(`> [!tip] Dossier suggéré : [[${sugg.folder}/_Dossier|${sugg.folder}]] (${sugg.reason})`, "");
  fm.push(
    "## Résumé",
    "",
    "## Actions à mener",
    "- [ ] ",
    "",
    "## Pièces jointes",
    mail.attachments.length ? mail.attachments.map((a) => `- [[${dir}/${a}|${a}]]`).join("\n") : "Aucune.",
    "",
    "## Message d'origine",
    "",
    quoteBody(mail.body),
    ""
  );
  return fm.join("\n");
}

// ------------------------------------------------------------------ Obsidian side

function buildContext(plugin: FallkastenPlugin): ImportContext {
  const { app, settings } = plugin;
  const emailToPerson = new Map<string, string>();
  for (const f of app.vault.getMarkdownFiles()) {
    if (!inFolder(f.path, settings.peopleFolder)) continue;
    const email = String(app.metadataCache.getFileCache(f)?.frontmatter?.email ?? "").trim().toLowerCase();
    if (email) emailToPerson.set(email, f.basename);
  }
  const cases: CaseCandidate[] = listCases(app, settings).map((c) => {
    const fm = (c.caseNote ? app.metadataCache.getFileCache(c.caseNote)?.frontmatter : undefined) ?? {};
    const title = c.folder.replace(/^\d{4}-\d{3}\s+/, "");
    const surnames = [...new Set(title.split(/\s+c\.\s+|\s+contre\s+|\s+v\.\s+/i).map((s) => s.trim()).filter((s) => s.length > 2))];
    const personNames = ["client", "partie_adverse", "avocat_adverse"]
      .flatMap((k) => asList(fm[k]))
      .map((v) => /^\[\[([^\]|]+)/.exec(v)?.[1]?.split("/").pop() ?? "")
      .filter(Boolean);
    // avocat adverse : celui du dossier et ceux des procédures (il peut changer en appel)
    for (const p of listProcedures(app, settings, c.folder)) {
      const m = /^\[\[([^\]|]+)/.exec(String(p.fm.avocat_adverse ?? ""));
      if (m) personNames.push(m[1].split("/").pop() ?? "");
    }
    return { folder: c.folder, number: c.folder.split(" ")[0], rgs: caseRgs(app, settings, c.folder, fm), surnames, personNames };
  });
  return { inbox: normalizePath(settings.inboxFolder), emailToPerson, cases, today: todayISO() };
}

function knownMessageIds(plugin: FallkastenPlugin): string[] {
  const ids: string[] = [];
  for (const f of plugin.app.vault.getMarkdownFiles()) {
    const id = plugin.app.metadataCache.getFileCache(f)?.frontmatter?.outlook_message_id;
    if (id) ids.push(String(id));
  }
  return ids;
}

let running = false;

export async function importFromOutlook(plugin: FallkastenPlugin): Promise<void> {
  if (!outlookAvailable()) return void new Notice("L'import Outlook n'est disponible que sur Windows (Outlook classique).");
  if (running) return void new Notice("Un import Outlook est déjà en cours.");
  running = true;
  const { app, settings } = plugin;
  const working = new Notice(`Import du dossier Outlook « ${settings.importFolder} » en cours…`, 0);
  try {
    const ctx = buildContext(plugin);
    const emailNames: Record<string, string> = {};
    ctx.emailToPerson.forEach((name, email) => (emailNames[email] = name));

    const res = await runScript<ImportResult>(plugin, "import", {
      folderName: settings.importFolder,
      doneSubfolder: settings.importDoneSubfolder,
      destRoot: absPath(app, ctx.inbox),
      knownIds: knownMessageIds(plugin),
      emailNames,
      labelFrom: "Courriel de",
      labelTo: "Courriel à",
    });
    working.hide();

    if (res.status === "outlook_closed") return void new Notice("Ouvre Outlook avant de lancer l'import.");
    if (res.status === "error") {
      await plugin.log("error", "import outlook", res.message ?? "erreur inconnue");
      return void new Notice(`Import Outlook : ${res.message ?? "erreur inconnue"}`, 12000);
    }

    const mails = res.imported ? (Array.isArray(res.imported) ? res.imported : [res.imported]) : [];
    const errors = res.errors ? (Array.isArray(res.errors) ? res.errors : [res.errors]) : [];
    let suggested = 0;
    const created: string[] = [];
    for (const m of mails) {
      m.attachments = m.attachments ? (Array.isArray(m.attachments) ? m.attachments : [m.attachments]) : [];
      m.to = m.to ? (Array.isArray(m.to) ? m.to : [m.to]) : [];
      m.cc = m.cc ? (Array.isArray(m.cc) ? m.cc : [m.cc]) : [];
      if (suggestCase(m, ctx)) suggested++;
      const path = normalizePath(`${ctx.inbox}/${m.folder}/${m.folder}.md`);
      try {
        await app.vault.adapter.write(path, buildImportNote(m, ctx));
        created.push(path);
      } catch (e) {
        errors.push(`${m.subject} : ${(e as Error).message}`);
      }
    }

    const parts = [`${created.length} courriel(s) importé(s) dans ${ctx.inbox}`];
    if (suggested) parts.push(`${suggested} avec un dossier suggéré`);
    if (res.duplicates) parts.push(`${res.duplicates} déjà importé(s), ignoré(s)`);
    if (res.ignored) parts.push(`${res.ignored} élément(s) qui ne sont pas des courriels, laissé(s) dans Outlook`);
    if (!created.length && !res.duplicates && !res.ignored && !errors.length) parts[0] = `Le dossier Outlook « ${settings.importFolder} » est vide`;
    const n = new Notice(`✉ Import Outlook : ${parts.join(" · ")}.${created.length ? " Clique pour ouvrir le premier courriel." : ""}`, 15000);
    if (created.length) {
      n.messageEl.addClass("lcm-notice");
      n.messageEl.onclick = () => {
        // ouvre le premier courriel importé (dans « À classer ») ; le classer depuis son clic droit
        const first = app.vault.getAbstractFileByPath(normalizePath(created[0]));
        if (first instanceof TFile) void app.workspace.getLeaf(false).openFile(first);
      };
    }
    await plugin.log(errors.length ? "warn" : "info", "import outlook", `${parts.join(" · ")}${errors.length ? ` | erreurs : ${errors.join(" ; ")}` : ""}`);
    if (errors.length) new Notice(`Import Outlook, ${errors.length} erreur(s) :\n• ${errors.join("\n• ")}`, 0);
  } finally {
    working.hide();
    running = false;
  }
}

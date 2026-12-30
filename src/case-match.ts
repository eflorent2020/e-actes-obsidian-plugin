import type AlexPlugin from "./main";
import { inFolder, listCases } from "./agenda";
import { asList } from "./mail";
import { listProcedures } from "./procedure";
import { fold } from "./suggest";

/**
 * Le dossier d'un courriel : un seul rapprochement (`matchCase`) pour l'import (dossier suggéré) et pour
 * « Classer dans un dossier… » (dossiers proposés). Indices, du plus sûr au plus vague :
 *   - une référence du dossier dans l'objet : son numéro (« 2026-047 ») ou un RG d'une de ses procédures ;
 *   - un correspondant (expéditeur, destinataires, copie, expéditeur d'un message transféré) reconnu par son adresse
 *     (propriété `email` des fiches) ou son nom, et lié au dossier (client, partie adverse, avocat adverse, tiers) ;
 *   - le nom d'une partie dans l'objet (titre du dossier, fiches du client et des parties adverses).
 * Les points s'additionnent ; à égalité, dossiers ouverts d'abord, puis les plus récents.
 */

export type CaseRole = "client" | "avocat adverse" | "partie adverse" | "tiers";

export interface CaseCandidate {
  folder: string;
  /** Statut du dossier différent de « clos ». */
  open: boolean;
  /** Personnes liées (nom de la fiche de 40 Personnes) → rôle. */
  contacts: Map<string, CaseRole>;
  /** Références cherchées dans l'objet : numéro du dossier, RG de ses procédures. */
  refs?: string[];
}

export interface CaseMatch {
  folder: string;
  /** Pourquoi, en clair : « n° 2026-047 dans l'objet ; Me Martin (avocat adverse), expéditeur (martin@…) ». */
  reason: string;
  /** Rôle du correspondant reconnu (partie des pièces), null si le dossier vient de l'objet seulement. */
  role: CaseRole | null;
  score: number;
}

/** Un correspondant du courriel : adresse et/ou nom, et où il figure. */
export interface Correspondent {
  email: string;
  name: string;
  where: "expéditeur" | "destinataire" | "en copie" | "message transféré";
}

/** Ce que le courriel dit de son dossier. */
export interface MailClues {
  correspondents: Correspondent[];
  subject: string;
}

/** Ce que le coffre sait des dossiers et des personnes. */
export interface CaseIndex {
  cases: CaseCandidate[];
  /** Adresse (minuscules) → nom de la fiche. */
  emailToPerson: Map<string, string>;
  /** Noms des fiches (rapprochement par le nom, sans adresse). */
  personNames: string[];
}

const POINTS = { ref: 100, "expéditeur": 60, destinataire: 60, "message transféré": 50, "en copie": 40, name: 30 } as const;
const MAX_NAME_POINTS = 60;
/** Mots trop courants pour désigner une partie. */
const STOP = new Set(["dossier", "contre", "societe", "madame", "monsieur", "maitre", "avocat", "avocats", "cabinet", "affaire", "procedure", "succession", "divorce"]);

// ------------------------------------------------------------------ pure helpers (tested)

/** Nom de fiche d'un lien `[[…/Nom|…]]`, sinon "". (fonction pure, testée) */
export function linkedName(v: unknown): string {
  return /^\[\[([^\]|]+)/.exec(String(v ?? "").trim())?.[1]?.split("/").pop() ?? "";
}

/** « Nom <adresse> », « adresse », « [[Fiche]] », séparés par , ou ; → noms et adresses. (fonction pure, testée) */
export function parseAddresses(s: string): { name: string; email: string }[] {
  const out: { name: string; email: string }[] = [];
  for (const part of s.split(/[;,](?![^<]*>)/)) {
    const t = part.trim();
    if (!t) continue;
    const v = linkedName(t) || t;
    const m = /^(.*?)\s*<([^>]+@[^>]+)>\s*$/.exec(v) ?? /^()([^\s@<>]+@[^\s@<>]+)$/.exec(v);
    out.push(m ? { name: m[1].replace(/^["'\s]+|["'\s]+$/g, ""), email: m[2].trim().toLowerCase() } : { name: v, email: "" });
  }
  return out;
}

/**
 * Correspondants d'un courriel (propriétés de sa note, texte) par ordre d'importance : expéditeur (reçu), destinataires,
 * copie, puis les lignes « De : / À : / Cc : » d'un message transféré ou cité. Le cabinet (`own`) écarté, sans
 * doublon. (fonction pure, testée)
 */
export function mailCorrespondents(fm: Record<string, unknown>, body: string, own: string[]): Correspondent[] {
  const out: Correspondent[] = [];
  const seen = new Set(own.map((e) => e.toLowerCase()).filter(Boolean));
  const add = (values: unknown, where: Correspondent["where"]) => {
    for (const v of asList(values))
      for (const a of parseAddresses(String(v ?? ""))) {
        const key = a.email || fold(a.name);
        if (!key || key === "nous" || seen.has(key)) continue;
        seen.add(key);
        out.push({ ...a, where });
      }
  };
  if (String(fm.sens ?? "entrant") !== "sortant") add(fm.de, "expéditeur");
  add(fm.a, "destinataire");
  add(fm.cc, "en copie");
  for (const line of body.split("\n")) {
    const h = /^[>\s]*(?:\*\*)?(De|From|Envoyé par|À|A|To|Cc)(?:\*\*)?\s*:\s*(.+)$/i.exec(line);
    if (h && /@|\[\[/.test(h[2])) add(h[2], "message transféré");
  }
  return out;
}

/** Mots significatifs d'un nom (« Dupont c. SCI Les Tilleuls » → dupont, tilleuls). (fonction pure, testée) */
export function nameWords(s: string): string[] {
  return fold(s)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !STOP.has(w));
}

/** Numéro du dossier (« 2026-047 ») et titre (« Dupont c. Durand ») d'après son dossier. (fonction pure, testée) */
export function splitFolder(folder: string): { numero: string; title: string } {
  const m = /^(\d{4}-\d+)\s+(.*)$/.exec(folder);
  return m ? { numero: m[1], title: m[2] } : { numero: "", title: folder };
}

/** La référence figure-t-elle dans l'objet (sans espaces ni casse ; « 2026-047 » ≈ « 2026/047 » ≈ « 2026047 ») ? (fonction pure, testée) */
export function refInSubject(ref: string, subject: string): boolean {
  const norm = (s: string) => fold(s).replace(/[\s/._-]+/g, "");
  const r = norm(ref);
  return r.length >= 5 && new RegExp(`(^|[^0-9])${r.replace(/[^a-z0-9]/g, "")}($|[^0-9])`).test(norm(subject));
}

/**
 * Dossiers d'un courriel, du plus probable au moins probable, chacun avec ses raisons. (fonction pure, testée)
 */
export function matchCase(mail: MailClues, index: CaseIndex): CaseMatch[] {
  const byName = new Map<string, string>();
  for (const n of index.personNames) {
    byName.set(fold(n), n);
    byName.set(fold(n.replace(/^(Me|Maître|M\.|Mme)\s+/i, "")), n);
  }
  // correspondants reconnus : fiche, et où ils figurent
  const people = mail.correspondents
    .map((c) => ({ c, person: (c.email && index.emailToPerson.get(c.email)) || byName.get(fold(c.name)) || "" }))
    .filter((x) => x.person);
  const subjectWords = new Set(nameWords(mail.subject));
  const out: (CaseMatch & { open: boolean })[] = [];
  for (const k of index.cases) {
    const reasons: string[] = [];
    let score = 0;
    let role: CaseRole | null = null;
    const { numero, title } = splitFolder(k.folder);
    const ref = [numero, ...(k.refs ?? [])].find((r) => r && refInSubject(r, mail.subject));
    if (ref) {
      score += POINTS.ref;
      reasons.push(`${ref === numero ? "n°" : "RG"} ${ref} dans l'objet`);
    }
    const who = people.find((p) => k.contacts.has(p.person));
    if (who) {
      role = k.contacts.get(who.person) ?? null;
      score += POINTS[who.c.where];
      reasons.push(`${who.person} (${role}), ${who.c.where}${who.c.email ? ` (${who.c.email})` : ""}`);
    }
    const partyNames = [title, ...[...k.contacts].filter(([, r]) => r === "client" || r === "partie adverse").map(([n]) => n)];
    const hits = [...new Set(partyNames.flatMap(nameWords))].filter((w) => subjectWords.has(w));
    if (hits.length) {
      score += Math.min(MAX_NAME_POINTS, hits.length * POINTS.name);
      reasons.push(`${hits.map((w) => `« ${w} »`).join(", ")} dans l'objet`);
    }
    if (score) out.push({ folder: k.folder, reason: reasons.join(" ; "), role, score, open: k.open });
  }
  out.sort((x, y) => y.score - x.score || Number(y.open) - Number(x.open) || y.folder.localeCompare(x.folder));
  return out.map(({ open: _open, ...m }) => m);
}

// ------------------------------------------------------------------ Obsidian side

/** Dossiers de « 10 Dossiers » : personnes liées (client(s), avocat adverse du dossier et des procédures, parties adverses, tiers) et RG. */
export function caseCandidates(plugin: AlexPlugin): CaseCandidate[] {
  const { app, settings } = plugin;
  return listCases(app, settings).map((c) => {
    const fm = (c.caseNote ? app.metadataCache.getFileCache(c.caseNote)?.frontmatter : undefined) ?? {};
    const contacts = new Map<string, CaseRole>();
    const add = (keys: string[], role: CaseRole, from: Record<string, unknown> = fm) => {
      for (const k of keys)
        for (const v of asList(from[k])) {
          const n = linkedName(v);
          if (n && !contacts.has(n)) contacts.set(n, role);
        }
    };
    const procedures = listProcedures(app, settings, c.folder);
    add(["client", "clients_associes"], "client");
    add(["avocat_adverse"], "avocat adverse");
    for (const p of procedures) add(["avocat_adverse"], "avocat adverse", p.fm); // il peut changer en appel
    add(["partie_adverse", "autres_adverses"], "partie adverse");
    add(["tiers"], "tiers");
    const refs = procedures.map((p) => String(p.fm.numero_rg ?? "").trim()).filter(Boolean);
    return { folder: c.folder, open: String(fm.statut ?? "") !== "clos", contacts, refs };
  });
}

/** Adresse (minuscules) → fiche de la personne (nom de la note), d'après la propriété `email` des fiches. */
export function emailIndex(plugin: AlexPlugin): Map<string, string> {
  const { app, settings } = plugin;
  const index = new Map<string, string>();
  for (const f of app.vault.getMarkdownFiles()) {
    if (!inFolder(f.path, settings.peopleFolder)) continue;
    const email = String(app.metadataCache.getFileCache(f)?.frontmatter?.email ?? "").trim().toLowerCase();
    if (email) index.set(email, f.basename);
  }
  return index;
}

/** Index complet du coffre (dossiers, adresses, noms des fiches). */
export function caseIndex(plugin: AlexPlugin): CaseIndex {
  const { app, settings } = plugin;
  const personNames = app.vault.getMarkdownFiles().filter((f) => inFolder(f.path, settings.peopleFolder)).map((f) => f.basename);
  return { cases: caseCandidates(plugin), emailToPerson: emailIndex(plugin), personNames };
}

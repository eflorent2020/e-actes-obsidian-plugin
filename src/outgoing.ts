import { TFile } from "obsidian";
import type FallkastenPlugin from "./main";
import type { Anomaly } from "./checks";
import { caseOfPath } from "./agenda";
import { extractMessage, extractSubject, hasMessageSection, isSent } from "./mail";

/**
 * Correspondance sortante (courriel ou courrier) : l'objet s'écrit dans la section `## Objet` de la note ; la propriété
 * `objet` n'en est que le reflet (tableaux de bord, vues liées), recopié ici à chaque synchronisation :
 *   - courriel non envoyé et courrier : reflet mis à jour quand la section change ;
 *   - courriel envoyé : figé (objet tel qu'envoyé, écrit à l'envoi).
 * Section introuvable : la propriété n'est pas touchée. Courriel non envoyé dont l'objet ou le message est introuvable
 * ou vide : anomalie (bandeau de la note, liste des corrections). Archives : jamais parcourues (dossiers d'affaire seulement).
 */

/** Problèmes d'un courriel non envoyé (sections Objet / Message). (fonction pure, testée) */
export function outgoingProblems(content: string): string[] {
  const out: string[] = [];
  const subj = extractSubject(content);
  if (!subj.found) out.push("section « ## Objet » introuvable");
  else if (!subj.subject) out.push("objet vide");
  if (!hasMessageSection(content)) out.push("section « ## Message » introuvable");
  else if (!extractMessage(content)) out.push("message vide");
  return out;
}

/** Recopie l'objet dans la propriété ; renvoie les anomalies des courriels non envoyés. */
export async function syncOutgoing(plugin: FallkastenPlugin): Promise<Anomaly[]> {
  const { app, settings } = plugin;
  const anomalies: Anomaly[] = [];
  for (const f of app.vault.getMarkdownFiles()) {
    const caseFolder = caseOfPath(f.path, settings);
    if (!caseFolder) continue;
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (!fm || fm.type !== "correspondance" || fm.sens !== "sortant") continue;
    const email = fm.support === "email";
    if (!email && fm.support !== "courrier postal") continue;
    if (email && isSent(app, f)) continue; // objet figé à l'envoi
    const content = await app.vault.cachedRead(f);
    const subj = extractSubject(content);
    if (subj.found && subj.subject && subj.subject !== String(fm.objet ?? "")) await mirror(plugin, f, subj.subject);
    if (!email) continue;
    const problems = outgoingProblems(content);
    if (problems.length)
      anomalies.push({
        file: f,
        key: "objet",
        caseFolder,
        message: `Courriel non envoyé : ${problems.join(", ")}. L'envoi sera refusé ; « Envoyer » / « Préparer l'envoi » propose de réparer la note.`,
      });
  }
  return anomalies;
}

async function mirror(plugin: FallkastenPlugin, f: TFile, subject: string): Promise<void> {
  try {
    await plugin.app.fileManager.processFrontMatter(f, (x: Record<string, unknown>) => {
      x.objet = subject;
    });
  } catch (e) {
    await plugin.log("warn", "objet", `${f.path} : reflet de l'objet non écrit`, e);
  }
}

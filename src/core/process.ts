/**
 * Lancement d'un programme externe (PowerShell pour Outlook, Word, LibreOffice, AppleScript, registre Windows).
 * Application de bureau seulement (Node). Jamais de shell : arguments passés tels quels, sans interprétation.
 */

export interface ProcessResult {
  /** Code de sortie (null si interrompu). */
  code: number | null;
  /** Fin de la sortie d'erreur (au plus STDERR_MAX caractères). */
  stderr: string;
  timedOut: boolean;
  /** Le programme n'a pas pu être lancé (introuvable…). */
  error?: Error;
}

const STDERR_MAX = 4000;

/** Lance le programme et attend sa fin. Ne lève jamais d'exception : tout est dans le résultat. */
export function runProcess(cmd: string, args: string[], opts: { timeoutMs?: number } = {}): Promise<ProcessResult> {
  const cp = require("child_process") as typeof import("child_process");
  return new Promise((resolve) => {
    let child: import("child_process").ChildProcess;
    try {
      child = cp.spawn(cmd, args, { windowsHide: true, shell: false });
    } catch (e) {
      resolve({ code: null, stderr: "", timedOut: false, error: e as Error });
      return;
    }
    let stderr = "";
    let timedOut = false;
    const timer = opts.timeoutMs ? setTimeout(() => ((timedOut = true), child.kill()), opts.timeoutMs) : null;
    const done = (r: Omit<ProcessResult, "stderr" | "timedOut">) => {
      if (timer) clearTimeout(timer);
      resolve({ ...r, stderr: stderr.trim(), timedOut });
    };
    child.stderr?.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-STDERR_MAX)));
    child.on("error", (e: Error) => done({ code: null, error: e }));
    child.on("close", (code: number | null) => done({ code }));
  });
}

/** Message d'échec d'un résultat, ou null si le programme a réussi. (fonction pure, testée) */
export function processFailure(cmd: string, r: ProcessResult): string | null {
  if (r.error) return r.error.message;
  if (r.timedOut) return `${cmd} : délai dépassé`;
  if (r.code === 0) return null;
  return r.stderr || `${cmd} : code ${r.code ?? "interrompu"}`;
}

/** Lance le programme ; lève une erreur (sortie d'erreur ou code) s'il échoue. */
export async function runOrThrow(cmd: string, args: string[], timeoutMs?: number): Promise<void> {
  const failure = processFailure(cmd, await runProcess(cmd, args, { timeoutMs }));
  if (failure) throw new Error(failure);
}

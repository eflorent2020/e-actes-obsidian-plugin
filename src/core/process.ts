/**
 * Lancement d'un programme externe (PowerShell pour Outlook, Word, LibreOffice, AppleScript, registre Windows).
 * Application de bureau seulement (Node). Jamais de shell : arguments passés tels quels, sans interprétation — sauf
 * un script Windows (.cmd / .bat), que Node ne lance qu'avec cmd.exe : arguments alors cités et contrôlés.
 */

export interface ProcessResult {
  /** Code de sortie (null si interrompu). */
  code: number | null;
  /** Fin de la sortie d'erreur (au plus STDERR_MAX caractères). */
  stderr: string;
  /** Fin de la sortie standard (au plus STDERR_MAX caractères) ; seulement si `stdout` est demandé. */
  stdout?: string;
  timedOut: boolean;
  /** Le programme n'a pas pu être lancé (introuvable…). */
  error?: Error;
}

const STDERR_MAX = 4000;

/**
 * Ligne de commande d'un script Windows `.cmd` / `.bat` (ex. `claude.cmd` installé par npm), que Node ne lance plus
 * sans cmd.exe : chaque argument entre guillemets, guillemets internes échappés (`\"`, relus par le programme
 * lancé), et refusé s'il contient un caractère que cmd.exe interpréterait. (fonction pure, testée)
 */
export function windowsScriptCommand(cmd: string, args: string[]): string {
  const quote = (a: string) => {
    if (/[%^&|<>!\r\n]/.test(a)) throw new Error(`argument refusé pour ${cmd} : caractère interprété par cmd.exe`);
    return `"${a.replace(/"/g, '\\"')}"`;
  };
  return [quote(cmd), ...args.map(quote)].join(" ");
}

/** Système de ce poste, réduit aux trois pris en charge (autre Unix : « linux »). */
export const hostPlatform = (): "win32" | "darwin" | "linux" => (process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux");

/** Script Windows (.cmd, .bat) : lancé par cmd.exe. (fonction pure, testée) */
export const isWindowsScript = (cmd: string): boolean => /\.(cmd|bat)$/i.test(cmd);

/**
 * Lance le programme et attend sa fin. Ne lève jamais d'exception : tout est dans le résultat.
 * `cwd` : dossier de travail ; `stdout` : garder la fin de la sortie standard ; `onStdout` : la lire au fil de l'eau.
 */
export function runProcess(
  cmd: string,
  args: string[],
  opts: { timeoutMs?: number; cwd?: string; stdout?: boolean; onStdout?: (chunk: string) => void } = {}
): Promise<ProcessResult> {
  const cp = require("child_process") as typeof import("child_process");
  return new Promise((resolve) => {
    let child: import("child_process").ChildProcess;
    try {
      child = isWindowsScript(cmd)
        ? cp.spawn(windowsScriptCommand(cmd, args), [], { windowsHide: true, shell: true, cwd: opts.cwd })
        : cp.spawn(cmd, args, { windowsHide: true, shell: false, cwd: opts.cwd });
    } catch (e) {
      resolve({ code: null, stderr: "", timedOut: false, error: e as Error });
      return;
    }
    let stderr = "";
    let stdout = "";
    let timedOut = false;
    const timer = opts.timeoutMs ? setTimeout(() => ((timedOut = true), child.kill()), opts.timeoutMs) : null;
    const done = (r: Omit<ProcessResult, "stderr" | "timedOut">) => {
      if (timer) clearTimeout(timer);
      resolve({ ...r, stderr: stderr.trim(), timedOut, ...(opts.stdout ? { stdout: stdout.trim() } : {}) });
    };
    child.stderr?.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-STDERR_MAX)));
    if (opts.stdout || opts.onStdout)
      child.stdout?.on("data", (d: Buffer) => {
        const text = d.toString();
        if (opts.stdout) stdout = (stdout + text).slice(-STDERR_MAX);
        opts.onStdout?.(text);
      });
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

import { DataAdapter, normalizePath } from "obsidian";

export type LogLevel = "info" | "warn" | "error";

/** Ligne du journal : « 2026-12-03T10:00:00.000Z [WARN] contexte : message | Erreur: détail ». (fonction pure, testée) */
export function formatLogLine(level: LogLevel, context: string, message: string, err: unknown, now: Date): string {
  const e = err instanceof Error ? ` | ${err.name}: ${err.message}${err.stack ? `\n${err.stack}` : ""}` : err ? ` | ${String(err)}` : "";
  return `${now.toISOString()} [${level.toUpperCase()}] ${context} : ${message}${e}\n`;
}

/**
 * Journal du plugin : `journal.log` dans le dossier du plugin, renommé en `journal.old.log` au-delà de ~1 Mo.
 * N'échoue jamais (un problème d'écriture ne doit pas casser le plugin).
 */
export class Journal {
  constructor(private adapter: DataAdapter, private dir: string) {}

  async log(level: LogLevel, context: string, message: string, err?: unknown): Promise<void> {
    const line = formatLogLine(level, context, message, err, new Date());
    if (level === "error") console.error("e-actes.app :", message, err);
    try {
      const path = normalizePath(`${this.dir}/journal.log`);
      if (await this.adapter.exists(path)) {
        const stat = await this.adapter.stat(path);
        if (stat && stat.size > 1_000_000) {
          const old = normalizePath(`${this.dir}/journal.old.log`);
          if (await this.adapter.exists(old)) await this.adapter.remove(old);
          await this.adapter.rename(path, old);
        }
      }
      await this.adapter.append(path, line);
    } catch {
      /* le journal ne doit jamais casser le plugin */
    }
  }
}

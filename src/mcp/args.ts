/**
 * Paramètres des outils MCP : déclaration unique (schéma JSON montré à l'assistant + conversion des arguments reçus)
 * et contrôles communs (dates, listes de valeurs, bornes). Erreurs en français, lisibles par l'assistant.
 * Fonctions pures, testées.
 */

export interface Param {
  type: "string" | "integer" | "boolean" | "array";
  description?: string;
  /** Valeurs permises (pour un tableau : de chaque élément). */
  enum?: readonly string[];
  minimum?: number;
  maximum?: number;
  /** Paramètre obligatoire. */
  required?: boolean;
  /** Date AAAA-MM-JJ (type string). */
  date?: boolean;
}

export type Params = Record<string, Param>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Description affichée : celle du paramètre, suivie du format pour une date. */
function describe(p: Param): string | undefined {
  if (!p.date) return p.description;
  return p.description ? `${p.description} (AAAA-MM-JJ)` : "(AAAA-MM-JJ)";
}

/** Schéma JSON d'un paramètre. */
function propertySchema(p: Param): Record<string, unknown> {
  const items = p.type === "array" ? { type: "string", ...(p.enum ? { enum: [...p.enum] } : {}) } : undefined;
  const entries: [string, unknown][] = [
    ["type", p.type],
    ["description", describe(p)],
    ["pattern", p.date ? "^\\d{4}-\\d{2}-\\d{2}$" : undefined],
    ["minimum", p.minimum],
    ["maximum", p.maximum],
    ["enum", p.enum && !items ? [...p.enum] : undefined],
    ["items", items],
  ];
  return Object.fromEntries(entries.filter(([, v]) => v !== undefined));
}

/** Schéma JSON (inputSchema MCP) à partir de la déclaration des paramètres. */
export function inputSchema(params: Params): Record<string, unknown> {
  const properties = Object.fromEntries(Object.entries(params).map(([name, p]) => [name, propertySchema(p)]));
  const required = Object.keys(params).filter((k) => params[k].required);
  return { type: "object", properties, ...(required.length ? { required } : {}) };
}

/** Un argument converti selon son type déclaré ; undefined si absent ou vide. */
function convert(name: string, p: Param, v: unknown): unknown {
  if (v === undefined || v === null || v === "") return undefined;
  switch (p.type) {
    case "string":
      return String(v).trim() || undefined;
    case "integer": {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new Error(`${name} invalide : « ${v} » (nombre attendu).`);
      return Math.floor(n);
    }
    case "boolean":
      return v !== false && v !== "false";
    case "array":
      return (Array.isArray(v) ? v : String(v).split(",")).map((x) => String(x).trim()).filter(Boolean);
  }
}

/**
 * Arguments reçus de l'assistant, convertis et contrôlés selon la déclaration : types, obligatoires, dates,
 * valeurs permises (casse ignorée, valeur de la liste renvoyée). Les arguments non déclarés sont ignorés.
 */
export function parseArgs<T>(params: Params, args: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [name, p] of Object.entries(params)) {
    let v = convert(name, p, args[name]);
    if (v === undefined) {
      if (p.required) throw new Error(`Paramètre « ${name} » obligatoire.`);
      continue;
    }
    if (p.date) isoDate(name, v as string);
    if (p.enum) v = Array.isArray(v) ? v.map((x) => oneOf(name, x, p.enum!)) : oneOf(name, v as string, p.enum);
    out[name] = v;
  }
  return out as T;
}

/** Valeur de `list` égale à `v` (casse ignorée), sinon erreur listant les valeurs possibles. */
export function oneOf<T extends string>(name: string, v: string, list: readonly T[]): T {
  const found = list.find((x) => x.toLowerCase() === v.toLowerCase());
  if (found === undefined) throw new Error(`${name} invalide : « ${v} ». Valeurs possibles : ${list.join(", ")}.`);
  return found;
}

/** Contrôle d'une date AAAA-MM-JJ (undefined accepté). */
export function isoDate(name: string, v: string | undefined): void {
  if (v !== undefined && !ISO_DATE.test(v)) throw new Error(`${name} invalide : « ${v} » (format AAAA-MM-JJ attendu).`);
}

/** Entier borné, `def` si absent. */
export function clampInt(v: number | undefined, min: number, max: number, def: number): number {
  return v === undefined || !Number.isFinite(v) ? def : Math.min(max, Math.max(min, Math.floor(v)));
}

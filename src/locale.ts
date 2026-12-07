/**
 * Langue de l'interface Obsidian (Paramètres → À propos → Langue) : le plugin s'appuie dessus pour le format
 * des dates et les tris, afin d'être localisable (les textes de l'interface, eux, restent français pour l'instant).
 *
 * Détection au démarrage (`setAppLocale(detectObsidianLocale())` dans main.ts) ; changer la langue d'Obsidian
 * redémarre l'application, le plugin est donc rechargé avec la nouvelle locale.
 *
 * Source : clé « language » du localStorage d'Obsidian (élément interne, vérifié par ui/diagnostic.ts et
 * scripts/obsidian-internals.json) ; à défaut navigator.language (locale d'Electron, alignée sur la langue
 * d'Obsidian) ; à défaut « fr » (cabinet français ; valeur aussi utilisée par les tests hors Obsidian).
 *
 * Indépendants de la langue : les jours fériés et les règles de délai (droit français), les textes de l'interface.
 */

let current = "fr";

/** Locale courante du plugin (« fr » tant que la détection n'a pas eu lieu : tests, tout début du démarrage). */
export function appLocale(): string {
  return current;
}

/** Fixe la locale courante (appelée au démarrage par main.ts avec detectObsidianLocale()). */
export function setAppLocale(locale: string): void {
  const l = locale.trim();
  if (l) current = l;
}

/** Langue d'Obsidian : localStorage « language », sinon navigator.language, sinon « fr ». (accès Obsidian) */
export function detectObsidianLocale(): string {
  try {
    const lang = window.localStorage.getItem("language");
    if (lang) return lang;
  } catch {
    // localStorage indisponible : repli ci-dessous
  }
  return (typeof navigator !== "undefined" && navigator.language) || "fr";
}

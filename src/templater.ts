import { App } from "obsidian";
import { TEMPLATER_DEP, isEnabled, isInstalled, storeUri } from "./dependencies";

/**
 * Dépendance au plugin Templater (modèles d'actes).
 *
 * La vérification de la dépendance au démarrage (installation / activation, fenêtre de confirmation,
 * surveillance) est dans src/dependencies.ts, avec Claudian ; le reste de e-actes.app fonctionne sans Templater.
 *
 * Usage prévu : génération automatique d'actes à partir des modèles du coffre
 * (`60 Documentation/Modèles/Actes/`).
 */

/** Identifiant de Templater dans la boutique d'Obsidian. */
export const TEMPLATER_ID = TEMPLATER_DEP.id;
/** Page du plugin dans la boutique d'Obsidian (URI officielle obsidian://show-plugin). */
export const TEMPLATER_STORE_URI = storeUri(TEMPLATER_ID);

export const isTemplaterInstalled = (app: App): boolean => isInstalled(app, TEMPLATER_ID);
export const isTemplaterEnabled = (app: App): boolean => isEnabled(app, TEMPLATER_ID);

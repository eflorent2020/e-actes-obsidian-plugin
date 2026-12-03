import type FallkastenPlugin from "../main";

/**
 * Contrat commun des fonctions d'interface (dossier src/ui/). UiControl (ui/index.ts) les crée, puis :
 *  - `register()` une fois au chargement (commandes, événements) ;
 *  - `apply()` au démarrage et à chaque changement de réglage ou de pause (doit être idempotent) ;
 *  - `dispose()` au déchargement (retirer tout ce qui a été ajouté au DOM ou enveloppé).
 * Chaque fonction lit `ctx.active` (interrupteur du code + pause) : inactive → elle se retire d'elle-même dans `apply()`.
 */
export interface UiContext {
  plugin: FallkastenPlugin;
  /** Interface active : interrupteur UI_CONTROL_ENABLED et plugin pas en pause. */
  readonly active: boolean;
}

export interface UiFeature {
  register?(): void;
  apply?(): void;
  dispose?(): void;
}

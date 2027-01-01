import type AlexPlugin from "../main";
import { registerPropertyWidget } from "../core/obsidian-internals";
import { isColor } from "../couleurs";

/**
 * Type de propriété « Couleur » du panneau Propriétés : sélecteur de couleur et valeur `#rrggbb` (propriété `couleur`
 * des actions, src/couleurs.ts ; type « color » du schéma, attribué par vault-init : ensurePropertyTypes).
 * API interne `metadataTypeManager.registeredTypeWidgets` ; retiré au déchargement du plugin. Plugin désactivé :
 * Obsidian affiche la valeur comme un texte.
 */

export const COLOR_PROPERTY_TYPE = "color";

export function registerColorProperty(plugin: AlexPlugin): void {
  const remove = registerPropertyWidget(plugin.app, {
    type: COLOR_PROPERTY_TYPE,
    name: () => "Couleur",
    icon: "palette",
    validate: (v) => v === null || v === undefined || isColor(v),
    render: (el, value, ctx) => {
      const wrap = el.createDiv({ cls: "lcm-color-property" });
      const picker = wrap.createEl("input", { type: "color", cls: "lcm-color-picker" });
      const text = wrap.createEl("input", { type: "text", cls: "metadata-input metadata-input-text", attr: { placeholder: "#rrggbb", spellcheck: "false" } });
      const show = (v: unknown) => {
        picker.value = isColor(v) ? v.trim() : "#868e96";
        text.value = typeof v === "string" ? v : "";
      };
      show(value);
      picker.addEventListener("change", () => {
        text.value = picker.value;
        ctx.onChange(picker.value);
      });
      const commitText = () => {
        const v = text.value.trim();
        if (v === "") ctx.onChange(null);
        else if (isColor(v)) {
          picker.value = v;
          ctx.onChange(v.toLowerCase());
        } else show(value); // saisie invalide : valeur d'avant
      };
      text.addEventListener("blur", commitText);
      text.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          commitText();
          ctx.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          show(value);
          ctx.blur();
        }
      });
      return { type: COLOR_PROPERTY_TYPE, focus: () => text.focus() };
    },
  });
  if (remove) plugin.register(remove);
}

import { App, MarkdownView, Menu, Modal, Notice, Platform, apiVersion } from "obsidian";
import type FallkastenPlugin from "../main";
import { isClaudianInstalled } from "../claudian";
import { getVaultConfig, hasElectronRemote, hasPropertyTypes, hasEnablePluginAndSave, hasEnabledPlugins, hasExecuteCommand, hasInstallPlugin, hasLocalStorage, hasMenuInternals, hasPluginManifests, hasSettingsModal, hasVaultConfig } from "../core/obsidian-internals";
import { isTemplaterInstalled } from "../templater";
import { BASES_TOOLBAR, HIDDEN_TOOLBAR_ITEMS } from "./agenda-filter-button";
import { EXPAND_ALL_LABEL, REVEAL_LABEL, canCollapse, canWrapSort, explorerToolbar, explorerView, toolbarButton } from "./explorer-api";
import { settingsButton, helpButton } from "./sidebar-buttons";

/**
 * Auto-diagnostic des éléments internes (non documentés) d'Obsidian dont dépend le plugin.
 * Les accès à l'explorateur passent par explorer-api.ts (mêmes fonctions que celles utilisées par l'interface).
 * Lancé au démarrage, puis à la demande (commande « Diagnostic de l'interface »). Tenir à jour avec
 * scripts/obsidian-internals.json (vérification hors Obsidian : `npm run check-obsidian`).
 *
 * Une notice n'est affichée que si le résultat change (nouvelle version d'Obsidian ou nouvel élément absent),
 * pour ne pas alerter à chaque démarrage ; chaque anomalie est aussi écrite dans journal.log.
 */

export type ProbeState = "ok" | "absent" | "non vérifiable";
export interface ProbeResult {
  id: string;
  feature: string;
  state: ProbeState;
  detail?: string;
}

type Probe = { id: string; feature: string; run: (app: App) => ProbeState | [ProbeState, string] };

type AnyObj = Record<string, unknown> | undefined;
const fn = (o: AnyObj, k: string) => typeof o?.[k] === "function";
/** Sonde de l'explorateur : « non vérifiable » s'il est fermé. */
const ifExplorer = (app: App, ok: () => ProbeState | [ProbeState, string]): ProbeState | [ProbeState, string] => (explorerView(app) ? ok() : "non vérifiable");

const PROBES: Probe[] = [
  {
    id: "explorer.getSortedFolderItems",
    feature: "Tri Z→A et filtre « œil » de 10 Dossiers",
    run: (app) => ifExplorer(app, () => (canWrapSort(explorerView(app)) ? "ok" : "absent")),
  },
  {
    id: "explorer.requestSort",
    feature: "Retri de l'explorateur",
    run: (app) => ifExplorer(app, () => (fn(explorerView(app) as AnyObj, "requestSort") || fn(explorerView(app) as AnyObj, "sort") ? "ok" : "absent")),
  },
  {
    id: "explorer.fileItems.setCollapsed",
    feature: "Repli de 10 Dossiers quand aucun dossier n'est ouvert",
    run: (app) => ifExplorer(app, () => (canCollapse(explorerView(app)) ? "ok" : "absent")),
  },
  {
    id: "explorer.nav-buttons-container",
    feature: "Barre de l'explorateur (+, recherche, œil)",
    run: (app) => ifExplorer(app, () => (explorerToolbar(app) ? "ok" : "absent")),
  },
  {
    id: "explorer.auto-reveal",
    feature: "Position de la recherche et de l'œil (avant « Révéler automatiquement le fichier actuel »)",
    run: (app) =>
      ifExplorer(app, () => {
        const bar = explorerToolbar(app);
        return bar && toolbarButton(bar, REVEAL_LABEL) ? "ok" : ["absent", "bouton introuvable par son libellé : recherche et œil placés plus loin"];
      }),
  },
  {
    id: "explorer.expand-all",
    feature: "Masquage du bouton « Tout développer / Tout réduire »",
    run: (app) =>
      ifExplorer(app, () => {
        const bar = explorerToolbar(app);
        const known = bar?.querySelector(".nav-action-button:has(svg.lucide-chevrons-up-down, svg.lucide-chevrons-down-up)") ?? (bar && toolbarButton(bar, EXPAND_ALL_LABEL));
        return known ? "ok" : ["absent", "bouton introuvable par son icône ou son libellé : il peut réapparaître"];
      }),
  },
  {
    id: "explorer.nav-files-container",
    feature: "Icônes des dossiers racine ; fichiers masqués",
    run: (app) => ifExplorer(app, () => (document.querySelector(".nav-files-container") ? "ok" : "absent")),
  },
  {
    id: "drawer.vault-actions",
    feature: "Boutons pause et Claudian en bas du volet de gauche ; clic Paramètres → onglet Fallkasten",
    run: () => (document.querySelector(".workspace-drawer-vault-actions") ? "ok" : ["absent", "boutons placés dans le ruban à la place"]),
  },
  {
    id: "setting.openTabById",
    feature: "Icône Paramètres (en bas à gauche) : réglages ouverts sur l'onglet Fallkasten",
    run: (app) => {
      if (!hasSettingsModal(app)) return ["absent", "l'icône ouvre les réglages généraux d'Obsidian"];
      const actions = document.querySelector<HTMLElement>(".workspace-drawer-vault-actions");
      if (!actions) return "non vérifiable"; // zone absente : déjà signalée par drawer.vault-actions
      return settingsButton(actions) ? "ok" : ["absent", "bouton Paramètres introuvable (icône lucide-settings et libellé) : réglages généraux"];
    },
  },
  {
    id: "drawer.help-button",
    feature: "Bouton Aide (?) en bas du volet de gauche : ouvre le guide utilisateur du plugin",
    run: () => {
      const actions = document.querySelector<HTMLElement>(".workspace-drawer-vault-actions");
      if (!actions) return "non vérifiable"; // zone absente : déjà signalée par drawer.vault-actions
      return helpButton(actions) ? "ok" : ["absent", "bouton Aide introuvable (icône help) : aide native d'Obsidian"];
    },
  },
  {
    id: "menu.items.titleEl",
    feature: "Masquage d'entrées du clic droit",
    run: () => (hasMenuInternals(() => new Menu()) ? "ok" : "absent"),
  },
  {
    id: "plugins.manifests",
    feature: "Détection des dépendances installées (Claudian, Templater)",
    run: (app) => (hasPluginManifests(app) ? "ok" : "absent"),
  },
  {
    id: "plugins.enabledPlugins",
    feature: "Détection des dépendances activées (Claudian, Templater)",
    run: (app) => (hasEnabledPlugins(app) ? "ok" : "absent"),
  },
  {
    id: "plugins.installPlugin",
    feature: "Installation automatique des dépendances (Claudian, Templater)",
    run: (app) => (hasInstallPlugin(app) ? "ok" : ["absent", "installation automatique indisponible : lien vers la boutique à la place"]),
  },
  {
    id: "plugins.enablePluginAndSave",
    feature: "Activation de Claudian et Templater (dépendances)",
    run: (app) => {
      // les deux dépendances absentes : signalées par leur vérification de dépendance
      if (!isClaudianInstalled(app) && !isTemplaterInstalled(app)) return "non vérifiable";
      return hasEnablePluginAndSave(app) ? "ok" : "absent";
    },
  },
  {
    id: "commands.executeCommandById",
    feature: "Bouton Claudian (ouverture du panneau)",
    run: (app) => (!isClaudianInstalled(app) ? "non vérifiable" : hasExecuteCommand(app) ? "ok" : "absent"),
  },
  {
    id: "electron.remote",
    feature: "Export PDF en rendu simplifié (sans Word ni LibreOffice) : impression par Electron",
    run: () => (Platform.isDesktopApp ? (hasElectronRemote() ? "ok" : "absent") : "non vérifiable"),
  },
  {
    id: "metadataTypeManager",
    feature: "Type « nombre » des propriétés numériques (montant_forfait, taux_horaire…) dans le panneau Propriétés",
    run: (app) => (hasPropertyTypes(app) ? "ok" : "absent"),
  },
  {
    id: "vault.config",
    feature: "Réglages d'Obsidian appliqués par « Initialiser la structure du coffre » (fichiers .docx / .msg visibles)",
    run: (app) => (hasVaultConfig(app) ? "ok" : "absent"),
  },
  {
    id: "properties.metadata-container",
    feature: "Propriétés repliées (Alt+P)",
    run: (app) => {
      // réglage « Propriétés dans le document » autre que Visible : pas de bloc à replier, rien à vérifier
      const mode = getVaultConfig(app, "propertiesInDocument");
      if (mode && mode !== "visible") return "non vérifiable";
      let box: HTMLElement | null = null;
      app.workspace.iterateAllLeaves((l) => {
        if (box || !(l.view instanceof MarkdownView) || !l.view.file) return;
        const st = l.view.getState() as { mode?: string; source?: boolean };
        if (st.mode === "source" && st.source) return; // mode source : YAML brut, pas de bloc
        const fm = app.metadataCache.getFileCache(l.view.file)?.frontmatter;
        if (!fm || !Object.keys(fm).length) return;
        box = l.view.containerEl.querySelector<HTMLElement>(".metadata-container");
        if (!box) box = l.view.containerEl; // note à propriétés affichée sans bloc : sera jugé ci-dessous
      });
      if (!box) return "non vérifiable"; // aucune note à propriétés ouverte
      const b = box as HTMLElement;
      if (!b.matches(".metadata-container")) return ["absent", "aucun bloc .metadata-container dans une note qui a des propriétés (ou mode source)"];
      return b.querySelector(".metadata-properties-heading") ? "ok" : ["absent", "titre .metadata-properties-heading introuvable"];
    },
  },
  {
    id: "properties.property-key",
    feature: "Suggestion du fichier principal dans les propriétés d'une pièce",
    run: (app) => {
      let box: HTMLElement | null = null;
      app.workspace.iterateAllLeaves((l) => {
        if (box || !(l.view instanceof MarkdownView) || !l.view.file) return;
        const st = l.view.getState() as { mode?: string; source?: boolean };
        if (st.mode === "source" && st.source) return; // mode source : pas de panneau Propriétés
        const fm = app.metadataCache.getFileCache(l.view.file)?.frontmatter;
        if (!fm || !Object.keys(fm).length) return;
        box = l.view.containerEl.querySelector<HTMLElement>(".metadata-container");
      });
      if (!box) return "non vérifiable"; // aucune note à propriétés ouverte (ou mode source)
      const b = box as HTMLElement;
      return b.querySelector(".metadata-property[data-property-key]") ? "ok" : ["absent", "attribut data-property-key introuvable sur .metadata-property"];
    },
  },
  {
    id: "bases.toolbar",
    feature: "Agenda : bouton « Filtre : … » et masquage des boutons Groupe / Filtre / Propriétés / + Nouveau",
    run: () => {
      // vue Bases ouverte quelque part ? sinon rien à vérifier
      const bar = document.querySelector<HTMLElement>(BASES_TOOLBAR);
      if (!bar) return document.querySelector(".bases-header") ? ["absent", "barre .bases-toolbar introuvable"] : "non vérifiable";
      const missing = HIDDEN_TOOLBAR_ITEMS.filter((sel) => !bar.querySelector(sel));
      return missing.length ? ["absent", `boutons introuvables (${missing.join(", ")}) : ils peuvent réapparaître`] : "ok";
    },
  },
  {
    id: "locale.language",
    feature: "Langue d'Obsidian (format des dates, tris — src/locale.ts)",
    run: () => {
      // clé absente = langue par défaut d'Obsidian : repli navigator.language, pas une anomalie
      return hasLocalStorage() ? "ok" : ["absent", "localStorage inaccessible : langue déduite de navigator.language"];
    },
  },
];

export function runProbes(app: App): ProbeResult[] {
  return PROBES.map((p) => {
    try {
      const r = p.run(app);
      const [state, detail] = Array.isArray(r) ? r : [r, undefined];
      return { id: p.id, feature: p.feature, state, detail };
    } catch (e) {
      return { id: p.id, feature: p.feature, state: "absent" as ProbeState, detail: `erreur : ${(e as Error).message}` };
    }
  });
}

export class UiDiagnostic {
  private reportedProperties = false;

  constructor(private plugin: FallkastenPlugin) {}

  register(): void {
    const p = this.plugin;
    p.addCommand({ id: "diagnostic-interface", name: "Diagnostic de l'interface (éléments internes d'Obsidian)", callback: () => new DiagnosticModal(p.app, runProbes(p.app)).open() });
    // au démarrage, une fois l'explorateur rendu
    p.app.workspace.onLayoutReady(() => window.setTimeout(() => void this.startupCheck(), 3000));
    // le bloc Propriétés n'est vérifiable qu'avec une note à propriétés ouverte : on le reteste à l'ouverture des notes
    p.registerEvent(
      p.app.workspace.on("file-open", () => {
        if (this.reportedProperties) return;
        window.setTimeout(() => void this.startupCheck(), 800);
      })
    );
  }

  private async startupCheck(): Promise<void> {
    const results = runProbes(this.plugin.app);
    if (results.find((r) => r.id === "properties.metadata-container")?.state !== "non vérifiable") this.reportedProperties = true;
    const absent = results.filter((r) => r.state === "absent");
    const signature = `${apiVersion}|${absent.map((r) => r.id).join(",")}`;
    const s = this.plugin.state;
    if (signature === s.diagnosticSignature) return;
    const previous = s.diagnosticSignature;
    s.diagnosticSignature = signature;
    await this.plugin.saveSettings();
    if (absent.length) {
      for (const r of absent) await this.plugin.log("warn", "diagnostic", `Obsidian ${apiVersion} : ${r.id} absent → ${r.feature}${r.detail ? ` (${r.detail})` : ""}`);
      const n = new Notice(
        `⚠ Fallkasten : Obsidian ${apiVersion} a changé, ${absent.length} fonction(s) de l'interface ne marche(nt) plus :\n` +
          absent.map((r) => `• ${r.feature}`).join("\n") +
          "\nCliquer pour le détail.",
        0
      );
      n.messageEl.onclick = () => new DiagnosticModal(this.plugin.app, results).open();
    } else if (previous) {
      await this.plugin.log("info", "diagnostic", `Obsidian ${apiVersion} : tous les éléments internes vérifiables sont présents`);
    }
  }
}

class DiagnosticModal extends Modal {
  constructor(app: App, private results: ProbeResult[]) {
    super(app);
  }

  onOpen(): void {
    this.titleEl.setText(`Diagnostic de l'interface — Obsidian ${apiVersion}`);
    const c = this.contentEl;
    c.createEl("p", {
      text: "Éléments internes (non documentés) d'Obsidian utilisés par le plugin. « Non vérifiable » : l'élément n'est pas affiché en ce moment (ex. aucune note à propriétés ouverte, explorateur fermé).",
    });
    const t = c.createEl("table", { cls: "lcm-diagnostic" });
    const head = t.createEl("tr");
    ["État", "Fonction du plugin", "Élément"].forEach((h) => head.createEl("th", { text: h }));
    for (const r of this.results) {
      const tr = t.createEl("tr", { cls: `is-${r.state === "ok" ? "ok" : r.state === "absent" ? "absent" : "na"}` });
      tr.createEl("td", { text: r.state === "ok" ? "✓ ok" : r.state === "absent" ? "✗ absent" : "– non vérifiable" });
      tr.createEl("td", { text: r.feature + (r.detail ? ` (${r.detail})` : "") });
      tr.createEl("td").createEl("code", { text: r.id });
    }
    c.createEl("p", { text: "Hors Obsidian : « npm run check-obsidian » dans le dossier du plugin (voir GUIDE_UTILISATEUR.md)." });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

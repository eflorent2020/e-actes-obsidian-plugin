import type { App, Editor, Menu, MenuItem, WorkspaceLeaf } from "obsidian";

/**
 * SEUL point d'accès aux éléments internes (non documentés) d'Obsidian, hors explorateur de fichiers
 * (celui-ci a son propre module : ui/explorer-api.ts). Après une mise à jour d'Obsidian, c'est ici qu'on corrige.
 *
 * Règles :
 *  - chaque accès est tolérant : élément absent → valeur neutre (undefined / null / false), jamais d'exception ;
 *  - chaque élément a sa fonction `has…()`, appelée par ui/diagnostic.ts (vérification au démarrage) ;
 *  - chaque élément figure aussi dans scripts/obsidian-internals.json (vérification hors Obsidian, check-obsidian).
 * Les sélecteurs CSS internes (classes du DOM d'Obsidian) restent près de leur fonction, vérifiés par diagnostic.ts.
 */

type Fn = (...args: never[]) => unknown;
const isFn = (v: unknown): v is Fn => typeof v === "function";

// ---------------------------------------------------------------- gestionnaire des plugins (app.plugins)

/** Gestionnaire interne des plugins (tout est optionnel). */
export interface PluginManager {
  manifests?: Record<string, unknown>;
  enabledPlugins?: Set<string>;
  installPlugin?: (repo: string, version: string, manifest: unknown) => Promise<void>;
  enablePluginAndSave?: (id: string) => Promise<unknown>;
  /** Décharge / recharge un plugin sans modifier la liste des plugins activés (rechargement de ses réglages). */
  disablePlugin?: (id: string) => Promise<unknown>;
  enablePlugin?: (id: string) => Promise<unknown>;
  /** Instances des plugins chargés, par identifiant. */
  plugins?: Record<string, unknown>;
}

export const pluginManager = (app: App): PluginManager | undefined => (app as unknown as { plugins?: PluginManager }).plugins;

export const hasPluginManifests = (app: App): boolean => {
  const m = pluginManager(app)?.manifests;
  return !!m && typeof m === "object";
};
export const hasEnabledPlugins = (app: App): boolean => isFn(pluginManager(app)?.enabledPlugins?.has);
export const hasInstallPlugin = (app: App): boolean => isFn(pluginManager(app)?.installPlugin);
export const hasEnablePluginAndSave = (app: App): boolean => isFn(pluginManager(app)?.enablePluginAndSave);
export const hasPluginReload = (app: App): boolean => isFn(pluginManager(app)?.disablePlugin) && isFn(pluginManager(app)?.enablePlugin);

// ---------------------------------------------------------------- commandes (app.commands)

type Commands = { executeCommandById?: (id: string) => boolean };
const commands = (app: App): Commands | undefined => (app as unknown as { commands?: Commands }).commands;

/** Lance une commande d'Obsidian ou d'un plugin par son identifiant ; false si absente ou API indisponible. */
export function executeCommand(app: App, id: string): boolean {
  const run = commands(app)?.executeCommandById;
  return isFn(run) ? !!run.call(commands(app), id) : false;
}
export const hasExecuteCommand = (app: App): boolean => isFn(commands(app)?.executeCommandById);

// ---------------------------------------------------------------- réglages du coffre (vault.getConfig / setConfig)

type ConfigVault = { getConfig?: (k: string) => unknown; setConfig?: (k: string, v: unknown) => void };
const configVault = (app: App) => app.vault as unknown as ConfigVault;

/** Valeur d'un réglage d'Obsidian (`.obsidian/app.json`), undefined si absente ou API indisponible. */
export function getVaultConfig(app: App, key: string): unknown {
  const v = configVault(app);
  return isFn(v.getConfig) ? v.getConfig(key) : undefined;
}

/** Change un réglage d'Obsidian (appliqué tout de suite et enregistré par Obsidian). Lève si l'API manque. */
export function setVaultConfig(app: App, key: string, value: unknown): void {
  const v = configVault(app);
  if (!isFn(v.setConfig)) throw new Error("API d'Obsidian indisponible (vault.setConfig)");
  v.setConfig(key, value);
}
export const hasVaultConfig = (app: App): boolean => isFn(configVault(app).getConfig) && isFn(configVault(app).setConfig);

// ---------------------------------------------------------------- ruban (app.workspace.leftRibbon)

/** Bouton du ruban : `id` = « <id du plugin>:<titre> » (titre dans la langue d'Obsidian). */
export type RibbonItem = { id: string; hidden: boolean; buttonEl?: HTMLElement };
type Ribbon = { items?: RibbonItem[]; onChange?: (save: boolean) => void };
const leftRibbon = (app: App) => (app.workspace as unknown as { leftRibbon?: Ribbon }).leftRibbon;

/** Boutons du ruban de gauche (masqués compris), ou null si l'API manque. */
export function ribbonItems(app: App): RibbonItem[] | null {
  const items = leftRibbon(app)?.items;
  return Array.isArray(items) ? items : null;
}

/**
 * Place en tête du ruban le bouton `buttonEl` (ordre affiché et enregistré, comme un glisser-déposer). Renvoie false
 * si l'API manque ou si le bouton n'est pas dans le ruban.
 */
export function moveRibbonButtonFirst(app: App, buttonEl: HTMLElement): boolean {
  const r = leftRibbon(app);
  const items = r?.items;
  if (!Array.isArray(items) || !isFn(r?.onChange)) return false;
  const i = items.findIndex((it) => it.buttonEl === buttonEl);
  if (i < 0) return false;
  if (i > 0) {
    items.unshift(...items.splice(i, 1));
    r.onChange(true);
  }
  return true;
}

/** Masque ces boutons du ruban, comme le clic droit natif sur le ruban (affichage mis à jour, enregistré). */
export function hideRibbonItems(app: App, items: RibbonItem[]): void {
  const r = leftRibbon(app);
  if (!isFn(r?.onChange)) throw new Error("API d'Obsidian indisponible (leftRibbon.onChange)");
  for (const it of items) it.hidden = true;
  r.onChange(true);
}

// ---------------------------------------------------------------- types des propriétés (app.metadataTypeManager)

/** Type de propriété du panneau Propriétés (comme ceux d'Obsidian : texte, nombre, case à cocher…). */
export interface PropertyWidget {
  type: string;
  name: () => string;
  icon: string;
  validate: (value: unknown) => boolean;
  /** Dessine la valeur dans `el` ; `ctx.onChange(valeur)` l'enregistre dans la note. */
  render: (el: HTMLElement, value: unknown, ctx: { onChange: (value: unknown) => void; blur: () => void }) => { type: string; focus?: () => void };
}
type TypeManager = {
  getAssignedWidget?: (key: string) => string | null | undefined;
  setType?: (key: string, type: string) => void;
  registeredTypeWidgets?: Record<string, unknown>;
};
const typeManager = (app: App) => (app as unknown as { metadataTypeManager?: TypeManager }).metadataTypeManager;

/** Type d'une propriété dans le panneau Propriétés d'Obsidian (« number », « date »…), ou undefined si non assigné. */
export function propertyType(app: App, key: string): string | undefined {
  const tm = typeManager(app);
  return isFn(tm?.getAssignedWidget) ? tm!.getAssignedWidget!(key) ?? undefined : undefined;
}

/** Assigne le type d'une propriété (enregistré par Obsidian dans .obsidian/types.json). Lève si l'API manque. */
export function setPropertyType(app: App, key: string, type: string): void {
  const tm = typeManager(app);
  if (!isFn(tm?.setType)) throw new Error("API d'Obsidian indisponible (metadataTypeManager.setType)");
  tm!.setType!(key, type);
}
/**
 * Ajoute un type de propriété (registeredTypeWidgets) ; renvoie la fonction qui le retire, ou null si l'API manque ou
 * si Obsidian a déjà un type de ce nom (le sien est alors gardé).
 */
export function registerPropertyWidget(app: App, widget: PropertyWidget): (() => void) | null {
  const widgets = typeManager(app)?.registeredTypeWidgets;
  if (!widgets || typeof widgets !== "object" || widget.type in widgets) return null;
  widgets[widget.type] = widget;
  return () => {
    if (widgets[widget.type] === widget) delete widgets[widget.type];
  };
}

export const hasPropertyTypes = (app: App): boolean => isFn(typeManager(app)?.getAssignedWidget) && isFn(typeManager(app)?.setType);

// ---------------------------------------------------------------- fenêtre des réglages (app.setting)

type SettingsModal = { open?: () => void; openTabById?: (id: string) => unknown };
const settingsModal = (app: App): SettingsModal | undefined => (app as unknown as { setting?: SettingsModal }).setting;

/** Ouvre les réglages d'Obsidian sur l'onglet d'un plugin ; false si l'API manque (rien n'est ouvert). */
export function openSettingsTab(app: App, id: string): boolean {
  const m = settingsModal(app);
  if (!isFn(m?.open) || !isFn(m?.openTabById)) return false;
  m!.open!();
  m!.openTabById!(id);
  return true;
}
export const hasSettingsModal = (app: App): boolean => isFn(settingsModal(app)?.open) && isFn(settingsModal(app)?.openTabById);

// ---------------------------------------------------------------- Electron (window.electron.remote)

export interface PdfWindow {
  loadURL(url: string): Promise<void>;
  webContents: { printToPDF(options: Record<string, unknown>): Promise<Uint8Array> };
  destroy(): void;
}
export interface ElectronRemote {
  BrowserWindow: new (options: Record<string, unknown>) => PdfWindow;
}

/** `remote` d'Electron (@electron/remote) tel qu'exposé par Obsidian, ou null (mobile, version qui ne l'expose plus). */
export function electronRemote(): ElectronRemote | null {
  const e = (window as unknown as { electron?: { remote?: Partial<ElectronRemote> } }).electron;
  return isFn(e?.remote?.BrowserWindow) ? (e!.remote as ElectronRemote) : null;
}
export const hasElectronRemote = (): boolean => !!electronRemote();

/**
 * Dossier « Bureau » de l'utilisateur, selon le système (Windows, y compris redirigé vers OneDrive ; macOS ; Linux,
 * nom localisé XDG « Bureau »…) : `app.getPath("desktop")` d'Electron (window.electron.remote), ou null.
 */
export function electronDesktopPath(): string | null {
  const e = (window as unknown as { electron?: { remote?: { app?: { getPath?: (name: string) => string } } } }).electron;
  try {
    const p = e?.remote?.app?.getPath?.("desktop");
    return typeof p === "string" && p ? p : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- menus (Menu.items, MenuItem.dom / titleEl / section, Menu.sections)

export type InternalMenuItem = MenuItem & { dom?: HTMLElement; titleEl?: HTMLElement; section?: string };

/** Entrées d'un menu (tableau modifiable : retirer une entrée la retire du menu), ou null si l'API manque. */
export function menuItems(menu: Menu): InternalMenuItem[] | null {
  const items = (menu as unknown as { items?: unknown }).items;
  return Array.isArray(items) ? (items as InternalMenuItem[]) : null;
}

/** Élément DOM d'une entrée de menu (pour le style), ou undefined. */
export const menuItemDom = (item: MenuItem): HTMLElement | undefined => (item as InternalMenuItem).dom;

/** Libellé affiché d'une entrée de menu ("" si inconnu). */
export const menuItemTitle = (item: InternalMenuItem): string => item.titleEl?.textContent ?? "";

/** Ordre des sections d'un menu (tableau modifiable), ou null si l'API manque. */
export function menuSections(menu: Menu): string[] | null {
  const sections = (menu as unknown as { sections?: unknown }).sections;
  return Array.isArray(sections) ? (sections as string[]) : null;
}

/** Vérifie sur un menu jetable que `items` et `titleEl` existent. */
export function hasMenuInternals(make: () => Menu): boolean {
  const m = make();
  m.addItem((i) => i.setTitle("diagnostic"));
  const items = menuItems(m);
  return !!items && items[0]?.titleEl instanceof HTMLElement;
}

// ---------------------------------------------------------------- éditeur (editor.cm.dom)

/** Élément DOM racine de l'éditeur CodeMirror, ou undefined. */
export const editorDom = (editor: Editor): HTMLElement | undefined => (editor as unknown as { cm?: { dom?: HTMLElement } }).cm?.dom;

// ---------------------------------------------------------------- vues (leaf.view.file)

/**
 * Fichier affiché par un onglet, quel que soit le type de vue (note, PDF, vue Bases…). `view.file` n'est documenté
 * que pour FileView ; les vues Bases l'ont aussi, sans être typées comme telles.
 */
export const leafFile = (leaf: WorkspaceLeaf): { path: string } | undefined => (leaf.view as unknown as { file?: { path: string } }).file ?? undefined;

// ---------------------------------------------------------------- langue (localStorage « language »)

/** Langue choisie dans Obsidian (Paramètres → À propos), ou null (clé absente = langue par défaut, ou stockage inaccessible). */
export function obsidianLanguage(): string | null {
  try {
    return window.localStorage.getItem("language");
  } catch {
    return null;
  }
}
export function hasLocalStorage(): boolean {
  try {
    window.localStorage.getItem("language");
    return true;
  } catch {
    return false;
  }
}

/** Plugin principal d'Obsidian activé (ex. « sync » : Obsidian Sync) ; API interne, false si elle manque. */
export function internalPluginEnabled(app: App, id: string): boolean {
  const ip = (app as unknown as { internalPlugins?: { plugins?: Record<string, { enabled?: boolean }> } }).internalPlugins;
  return ip?.plugins?.[id]?.enabled === true;
}

/**
 * Obsidian Sync connecté à un coffre distant : plugin principal « sync » activé ET coffre distant configuré
 * (`getRemoteVaultId()` / `vaultId` de l'instance, null tant que Sync n'est pas configuré — Obsidian 1.16). Le plugin
 * est activé par défaut, même sans abonnement : « activé » seul ne veut pas dire « synchronise ». Instance sans ces
 * éléments (API changée) : activé = connecté, par prudence.
 */
export function obsidianSyncConnected(app: App): boolean {
  if (!internalPluginEnabled(app, "sync")) return false;
  type SyncInstance = { getRemoteVaultId?: () => unknown; vaultId?: unknown };
  const inst = (app as unknown as { internalPlugins?: { plugins?: Record<string, { instance?: SyncInstance }> } }).internalPlugins?.plugins?.sync?.instance;
  if (!inst) return true;
  if (typeof inst.getRemoteVaultId === "function") return !!inst.getRemoteVaultId();
  return "vaultId" in inst ? !!inst.vaultId : true;
}

/** Identifiant de l'emplacement du coffre (`app.appId`, propre au dossier, pas copié avec lui) ; "" si absent. */
export function vaultAppId(app: App): string {
  const id = (app as unknown as { appId?: unknown }).appId;
  return typeof id === "string" ? id : "";
}

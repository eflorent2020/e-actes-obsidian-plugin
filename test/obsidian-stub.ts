/**
 * Remplaçant minimal du module « obsidian » pour les tests (Obsidian n'existe pas hors de l'application).
 * Seules les fonctions pures en ont besoin ; les classes sont vides. Liste à compléter si un module en importe d'autres.
 */
export const normalizePath = (p: string): string =>
  p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "").normalize("NFC");
export const apiVersion = "test";
export const Platform = { isDesktop: true, isMobile: false, isWin: false, isMacOS: false };
export const debounce = <T extends (...a: never[]) => unknown>(fn: T) => fn;
export const setIcon = (): void => {};
export const getIcon = (): SVGSVGElement | null => null;
export const parseYaml = (): unknown => ({});
export const stringifyYaml = (): string => "";
export const displayTooltip = (): void => {};
export const addIcon = (): void => {};
export const sanitizeHTMLToDom = (_html: string): never => {
  throw new Error("sanitizeHTMLToDom non disponible hors Obsidian");
};
export const loadPdfJs = async (): Promise<never> => {
  throw new Error("pdf.js indisponible (tests)");
};
export const prepareFuzzySearch = (q: string) => (t: string) => (t.toLowerCase().includes(q.toLowerCase()) ? { score: 0, matches: [] } : null);
export const arrayBufferToBase64 = (b: ArrayBuffer): string => Buffer.from(b).toString("base64");
export const requestUrl =async (): Promise<never> => {
  throw new Error("requestUrl : hors Obsidian");
};
export class App {}
export class Plugin {}
export class PluginSettingTab {}
export class Modal {}
export class Setting {}
export class ButtonComponent {}
export class Notice {}
export class Menu {}
export class MenuItem {}
export class MarkdownView {}
export class AbstractInputSuggest {}
export class SuggestModal {}
export class EditorSuggest {}
export class TAbstractFile {}
export class TFile extends TAbstractFile {}
export class TFolder extends TAbstractFile {}
export class FileSystemAdapter {}
export class WorkspaceLeaf {}
export class Component {}
export class MarkdownRenderer {}

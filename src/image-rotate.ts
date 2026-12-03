import { App, Notice, TFile } from "obsidian";
import type FallkastenPlugin from "./main";
import { inFolder } from "./agenda";
import { LcmSettings } from "./settings";

/**
 * Rotation d'une image des dossiers de 90° (horaire / antihoraire), enregistrée à la place de l'original.
 * Formats que le moteur d'Obsidian sait relire ET réécrire : PNG (sans perte), JPEG et WebP (réencodés, qualité 0,95).
 * L'orientation EXIF d'une photo est appliquée avant la rotation (le résultat s'affiche comme on le voit).
 */

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/** Type MIME d'une image pivotable, ou null. (fonction pure, testée) */
export const rotatableMime = (extension: string): string | null => MIME[extension.toLowerCase()] ?? null;

/** Image pivotable : format pris en charge et rangée dans un dossier d'affaire ou dans « 00 A classer ». */
export function isRotatable(file: TFile, s: LcmSettings): boolean {
  return !!rotatableMime(file.extension) && (inFolder(file.path, s.casesFolder) || inFolder(file.path, s.inboxFolder));
}

/** Dimensions après un quart de tour (largeur et hauteur échangées). (fonction pure, testée) */
export const rotatedSize = (w: number, h: number): { width: number; height: number } => ({ width: h, height: w });

/** Pivote l'image de 90° et l'enregistre (même fichier, même format). */
export async function rotateImage(app: App, file: TFile, clockwise: boolean): Promise<void> {
  const mime = rotatableMime(file.extension);
  if (!mime) throw new Error(`Format non pris en charge : .${file.extension}`);
  const bitmap = await createImageBitmap(new Blob([await app.vault.readBinary(file)], { type: mime }), { imageOrientation: "from-image" });
  try {
    const size = rotatedSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Rendu de l'image impossible.");
    ctx.translate(size.width / 2, size.height / 2);
    ctx.rotate(((clockwise ? 1 : -1) * Math.PI) / 2);
    ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, mime === "image/png" ? undefined : 0.95));
    if (!blob || blob.type !== mime) throw new Error(`Enregistrement au format ${mime} impossible.`);
    await app.vault.modifyBinary(file, await blob.arrayBuffer());
  } finally {
    bitmap.close();
  }
  refreshDisplayedImage(app, file);
}

/**
 * Obsidian garde l'image en cache (même adresse) : chaque <img> affichant ce fichier reçoit une adresse neuve
 * (paramètre anti-cache), dans tous les onglets, y compris les fenêtres détachées et les images intégrées aux notes.
 */
export function refreshDisplayedImage(app: App, file: TFile): void {
  const base = app.vault.getResourcePath(file).split("?")[0];
  const fresh = `${base}?${Date.now()}`;
  const docs = new Set<Document>([document]);
  app.workspace.iterateAllLeaves((leaf) => docs.add(leaf.view.containerEl.ownerDocument));
  for (const doc of docs)
    doc.querySelectorAll("img").forEach((img) => {
      if (img.src.split("?")[0] === base) img.src = fresh;
    });
}

/** Action du menu / de la commande : pivote, journalise, informe. */
export async function rotateWithNotice(plugin: FallkastenPlugin, file: TFile, clockwise: boolean): Promise<void> {
  try {
    await rotateImage(plugin.app, file, clockwise);
    await plugin.log("info", "image", `rotation 90° ${clockwise ? "horaire" : "antihoraire"} : ${file.path}`);
    new Notice(`${clockwise ? "↻" : "↺"} ${file.name} pivotée de 90° et enregistrée.`);
  } catch (e) {
    await plugin.log("error", "image", `rotation impossible : ${file.path}`, e);
    new Notice(`Rotation impossible : ${(e as Error).message}`);
  }
}

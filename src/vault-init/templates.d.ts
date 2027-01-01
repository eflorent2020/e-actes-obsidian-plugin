// Modèles du dossier templates/ importés comme texte (esbuild : loader « text » pour .base et .md), et le modèle
// Word comme octets (loader « binary » pour .docx).
declare module "*.base" {
  const content: string;
  export default content;
}
declare module "*.md" {
  const content: string;
  export default content;
}
declare module "*.ps1" {
  const content: Uint8Array;
  export default content;
}
declare module "*.applescript" {
  const content: Uint8Array;
  export default content;
}
declare module "*.docx" {
  const content: Uint8Array;
  export default content;
}
// Scripts du relais BODACC du bac à sable (scripts/esbuild-relais.mjs), embarqués comme texte.
declare module "relais:*" {
  const content: string;
  export default content;
}

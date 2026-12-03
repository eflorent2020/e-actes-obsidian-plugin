// Modèles du dossier templates/ importés comme texte (esbuild : loader « text » pour .base et .md).
declare module "*.base" {
  const content: string;
  export default content;
}
declare module "*.md" {
  const content: string;
  export default content;
}

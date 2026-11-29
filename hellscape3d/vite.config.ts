import { defineConfig, type Plugin } from "vite";

/**
 * Due build:
 * - sviluppo e test (predefinita): il gioco (index), la vista della città
 *   (citta) e il catalogo dei pezzi (catalogo), in hellscape3d/dist, ignorata da git;
 * - `--mode pubblico`: solo il gioco, per il sito (workflow «Pubblicazione del
 *   sito»), in hellscape3d/dist-pubblico, con i file in gioco/ per non
 *   mescolarli con assets/ del sito e senza i parametri di sviluppo (main.ts).
 */
export default defineConfig(({ mode }) => {
  const published = mode === "pubblico";
  /** Pagina del sito: titolo definitivo e indicizzabile, come la versione precedente. */
  const publishedPage: Plugin = {
    name: "pagina-pubblicata",
    transformIndexHtml: (html) =>
      html.replace(/<title>[^<]*<\/title>/, "<title>Hellscape - Fuggi dall’inferno</title>").replace(/\s*<meta name="robots" content="noindex" \/>/, ""),
  };
  return {
    base: "./",
    plugins: published ? [publishedPage] : [],
    build: {
      outDir: published ? "dist-pubblico" : "dist",
      assetsDir: published ? "gioco" : "assets",
      emptyOutDir: true,
      target: "es2022",
      chunkSizeWarningLimit: 1024,
      rollupOptions: { input: published ? { index: "index.html" } : { index: "index.html", citta: "citta.html", catalogo: "catalogo.html" } },
    },
    // Le banche di domande della versione precedente stanno fuori dalla cartella del prototipo: si espongono solo quelle.
    server: { host: "127.0.0.1", fs: { allow: [".", "../datasets.json", "../dataset"] } },
    preview: { host: "127.0.0.1" },
  };
});

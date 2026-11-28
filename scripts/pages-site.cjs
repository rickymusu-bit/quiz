#!/usr/bin/env node
/*
 * Assembla il sito pubblicato su GitHub Pages (workflow «Pubblicazione del sito»).
 *
 * - Radice: tutti i file del repository, come quando il sito era pubblicato
 *   dal ramo main, tranne index.html, sostituito dal nuovo gioco
 *   (build `vite build hellscape3d --mode pubblico`, con i suoi file in gioco/).
 * - classico/: il gioco precedente completo (home, partita, regole, anteprima,
 *   asset e banche), raggiungibile con i suoi collegamenti relativi.
 *
 * Uso: node scripts/pages-site.cjs [cartella di uscita, predefinita _site]
 * Richiede la build pubblicata in hellscape3d/dist-pubblico.
 */
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const out = path.resolve(root, process.argv[2] || "_site");
const game = path.join(root, "hellscape3d", "dist-pubblico");
/** File e cartelle del gioco precedente, copiati anche sotto classico/. */
const CLASSIC = ["index.html", "Fool.html", "Fool_regole.html", "Ammo-preview.html", "datasets.json", "dataset/", "assets/"];

if (!fs.existsSync(path.join(game, "index.html"))) {
  console.error("Manca hellscape3d/dist-pubblico: eseguire prima `npx vite build hellscape3d --mode pubblico`.");
  process.exit(1);
}
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root }).toString().split("\0").filter(Boolean);
const copy = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};

fs.rmSync(out, { recursive: true, force: true });
let rootFiles = 0,
  classicFiles = 0;
for (const file of tracked) {
  if (file === "index.html" || file.startsWith("gioco/") || file.startsWith("classico/")) {
    if (file !== "index.html") throw new Error(`${file}: percorso riservato al sito assemblato`);
    continue;
  }
  copy(path.join(root, file), path.join(out, file));
  rootFiles++;
}
for (const file of tracked) {
  if (!CLASSIC.some((entry) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry))) continue;
  copy(path.join(root, file), path.join(out, "classico", file));
  classicFiles++;
}
copy(path.join(game, "index.html"), path.join(out, "index.html"));
fs.cpSync(path.join(game, "gioco"), path.join(out, "gioco"), { recursive: true });
console.log(`Sito in ${path.relative(root, out)}: ${rootFiles} file del repository, ${classicFiles} del gioco precedente in classico/, nuovo gioco in index.html e gioco/.`);

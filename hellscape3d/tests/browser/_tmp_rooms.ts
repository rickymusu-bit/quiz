import { chromium } from "playwright";
import { build, preview } from "vite";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCityLayout } from "../../src/layout/layout.ts";
import { roomOf } from "../../src/run/rooms.ts";
import { buildRoom } from "../../src/run/strip.ts";
import { newGame } from "../helpers.ts";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = process.argv[2]!;
const want = new Map<string, string>();
for (let n = 1; n <= 30 && want.size < 8; n++) {
  const { game } = newGame(`graybox-${n}`);
  const layout = buildCityLayout(game.map);
  for (const id of Object.keys(game.map.cells).sort()) {
    const room = roomOf(game.map, layout, id);
    const key = `${room.kind}-${room.slope}`;
    if (room.kind === "uscita" || want.has(key) || want.size >= 8) continue;
    const b = buildRoom(game.map.seed, room);
    want.set(key, `seed=graybox-${n}&anteprima=${id}`);
    console.log(key, b.primitives.length, "primitive,", b.composition!.pieces.length, "pezzi, dominante", b.composition!.palette.dominant, "+", b.composition!.palette.secondary.join(", "));
  }
}
await build({ root, logLevel: "warn" });
const server = await preview({ root, logLevel: "warn", preview: { port: 0, host: "127.0.0.1" } });
const url = server.resolvedUrls!.local[0]!;
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
for (const [key, q] of want) {
  await page.goto(`${url}?${q}&intro=off&t=1.3`);
  await page.waitForFunction(() => (window as any).__hellscape3d?.ready === true);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, `${key}.png`) });
}
await browser.close();
server.httpServer.close();

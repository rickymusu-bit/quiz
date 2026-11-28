/**
 * Geometria delle stanze della scena di corsa (specifica §6), graybox con i
 * pezzi e le tinte neutre del kit della città. Il giocatore corre sul posto
 * all'origine verso +X.
 *
 * - Stanze ripetute (corridoio, sala, ponte, pozzo, partenza): striscia
 *   periodica lungo X, con centri in [0, PERIOD). Il renderer ne affianca copie
 *   a passo PERIOD (spostate anche in quota se la stanza è in pendenza), quindi
 *   la ripetizione non ha giunture.
 * - Stanze con parete di fondo (bivio, uscita): non periodiche; la parete sta a
 *   x = WALL e il corridore vi si avvicina prima di fermarsi o di attraversarla.
 *
 * Le proporzioni seguono la grandezza della stanza: architettura smisurata
 * rispetto al personaggio, che si perde nella nebbia (riferimento di atmosfera:
 * Blame!, specifica §6). Nelle stanze ripetute la megastruttura è costruita dai
 * Builders (`builders.ts`), alle spalle del percorso.
 */
import { Builder, CONCRETE, DISTRICT_TINT, KIT, shade, type Primitive } from "../kit/kit.ts";
import { rngFromSeed, type Rng } from "../logic/rng.ts";
import type { Vec3 } from "../layout/types.ts";
import { runBuilders, runCells, type BuilderParams, type Cell, type Species } from "./builders.ts";
import type { Room, RoomKind } from "./rooms.ts";

export const STRIP = Object.freeze({
  /** Periodo delle stanze ripetute, in unità di scena (12 moduli da 4). */
  period: 48,
  module: 4,
  deckWidth: 2.6,
  deckThickness: 0.35,
  /** Pendenza delle stanze in salita e in discesa. */
  slope: (12 * Math.PI) / 180,
  /** Parete di fondo delle stanze con porte, misurata dal corridore fermo. */
  wall: 16,
  /** Quota fino a cui scendono piloni e pareti: il fondo si perde nella nebbia. */
  bottom: -160,
});

export interface RoomBuild {
  room: Room;
  /** Primitive della striscia periodica (stanze ripetute) o della stanza intera (con parete di fondo). */
  primitives: Primitive[];
  periodic: boolean;
  /** Inclinazione della striscia: positiva in salita. */
  angle: number;
  /** Centri delle porte nella parete di fondo (bivio: una per ramo; uscita: una). */
  doors: Vec3[];
}

/** Angolo della stanza secondo la pendenza. */
export function roomAngle(room: Room): number {
  return room.slope === "salita" ? STRIP.slope : room.slope === "discesa" ? -STRIP.slope : 0;
}

/** Passerella con cordoli, corrimano e montanti fra x0 e x1 (periodica se copre tutto il periodo). */
function walkway(b: Builder, x0: number, x1: number, tint: number, rng: Rng): void {
  const half = STRIP.deckWidth / 2;
  b.ref = { kind: "walkway", key: "passerella" };
  for (let x = x0; x < x1 - 1e-9; x += STRIP.module) {
    const centre = x + STRIP.module / 2;
    b.box("concrete", { x: centre, y: -STRIP.deckThickness / 2, z: 0 }, { x: STRIP.module - 0.04, y: STRIP.deckThickness, z: STRIP.deckWidth }, shade(tint, 0.96 + rng.next() * 0.08));
    for (const side of [-1, 1]) {
      b.box("dark", { x: centre, y: 0.06, z: side * (half - 0.08) }, { x: STRIP.module, y: 0.12, z: 0.16 });
      b.box("metal", { x: centre, y: KIT.railingHeight, z: side * (half - 0.08) }, { x: STRIP.module, y: 0.05, z: 0.05 });
    }
  }
  const posts = Math.round((x1 - x0) / KIT.postSpacing);
  for (let i = 0; i < posts; i++) {
    for (const side of [-1, 1]) b.cylinder("metal", { x: x0 + ((i + 0.5) * (x1 - x0)) / posts, y: KIT.railingHeight / 2, z: side * (half - 0.08) }, 0.06, KIT.railingHeight);
  }
}

/** Parete smisurata parallela al percorso, con costoloni verticali e fasce orizzontali. */
function megaWall(b: Builder, x0: number, x1: number, z: number, top: number, s: number, rng: Rng): void {
  b.ref = { kind: "mass", key: `parete:${z.toFixed(1)}` };
  const thickness = 4 * s;
  b.box("concrete", { x: (x0 + x1) / 2, y: (top + STRIP.bottom) / 2, z }, { x: x1 - x0, y: top - STRIP.bottom, z: thickness }, shade(CONCRETE.mass, 0.85 + rng.next() * 0.2));
  const face = z > 0 ? z - thickness / 2 : z + thickness / 2;
  const toward = z > 0 ? -1 : 1;
  for (let x = x0; x < x1 - 1e-9; x += STRIP.module * 2) {
    b.box("concrete", { x: x + STRIP.module, y: (top + STRIP.bottom) / 2, z: face + toward * 0.8 * s }, { x: 1.2 * s, y: top - STRIP.bottom, z: 1.6 * s }, shade(CONCRETE.pillar, 0.9));
  }
  for (let y = top - 6 * s; y > -60; y -= 9 * s) b.box("dark", { x: (x0 + x1) / 2, y, z: face + toward * 1.2 * s }, { x: x1 - x0, y: 0.8 * s, z: 2.4 * s });
}


/** Piloni sotto la passerella, fino al fondo. */
function deckPillars(b: Builder, x0: number, x1: number): void {
  b.ref = { kind: "pillar", key: "piloni" };
  for (let x = x0 + 6; x < x1; x += 12) {
    b.box("concrete", { x, y: (-STRIP.deckThickness + STRIP.bottom) / 2, z: 0 }, { x: 0.8, y: -STRIP.deckThickness - STRIP.bottom, z: 0.8 }, CONCRETE.pillar);
    for (let y = -STRIP.deckThickness - KIT.braceSpacing; y > -40; y -= KIT.braceSpacing) b.box("dark", { x, y, z: 0 }, { x: 1.1, y: 0.25, z: 1.1 });
  }
}

/**
 * Parametri PROVVISORI dei Builders per tipo di stanza ciclica: celle in quota
 * (j) e in profondità (k, alle spalle del percorso) in unità di 4 × grandezza.
 * Corridoio: costruttori fitti a ridosso del percorso; sala: pochi pilastri
 * enormi; ponte: vuoto vicino, attraversamenti lunghi lontano; pozzo: quasi
 * tutto verticale.
 */
export const BUILDER_PARAMS: Readonly<Partial<Record<RoomKind, BuilderParams>>> = {
  corridoio: { builders: 16, steps: [10, 28], straight: 0.72, bias: { x: 1, y: 1, z: 0.6 }, j: [-12, 14], k: [-9, -2], species: { pesante: 0.25, media: 0.45, leggera: 0.3 } },
  partenza: { builders: 12, steps: [10, 24], straight: 0.75, bias: { x: 1, y: 1, z: 0.6 }, j: [-12, 14], k: [-9, -2], species: { pesante: 0.3, media: 0.45, leggera: 0.25 } },
  sala: { builders: 9, steps: [8, 20], straight: 0.85, bias: { x: 0.4, y: 2, z: 0.4 }, j: [-14, 18], k: [-18, -3], species: { pesante: 0.6, media: 0.3, leggera: 0.1 } },
  ponte: { builders: 12, steps: [10, 30], straight: 0.8, bias: { x: 1.2, y: 0.5, z: 1 }, j: [-16, 12], k: [-20, -6], species: { pesante: 0.3, media: 0.4, leggera: 0.3 } },
  pozzo: { builders: 16, steps: [12, 30], straight: 0.75, bias: { x: 0.5, y: 2.2, z: 0.5 }, j: [-20, 24], k: [-8, -2], species: { pesante: 0.3, media: 0.4, leggera: 0.3 } },
};

/** Spessore (in frazione della cella) e materiale per famiglia di costruttore. */
const SPECIES: Readonly<Record<Species, { thickness: number; material: "concrete" | "metal"; tint: number }>> = {
  pesante: { thickness: 0.7, material: "concrete", tint: CONCRETE.mass },
  media: { thickness: 0.4, material: "concrete", tint: CONCRETE.pillar },
  leggera: { thickness: 0.12, material: "metal", tint: 0 },
};

/** Riferimento delle travi lungo X: seguono la pendenza della stanza come la passerella (buildRoom). */
const ALONG_X = "costruttori:x";

/** Megastruttura costruita dai Builders nella striscia periodica [0, PERIOD). */
function builderArchitecture(b: Builder, room: Room, seed: string): void {
  const params = BUILDER_PARAMS[room.kind];
  if (!params) return;
  const rng = rngFromSeed(seed, `costruttori:${room.key}`);
  const cellsX = STRIP.period / STRIP.module;
  const cs = STRIP.module * room.size;
  const work = runBuilders(rng, params, cellsX);
  const centre = (c: Cell): Vec3 => ({ x: c.i * STRIP.module + STRIP.module / 2, y: c.j * cs, z: c.k * cs });
  const look = (species: Species) => {
    const sp = SPECIES[species];
    return { w: Math.max(0.25, sp.thickness * cs), material: sp.material, tint: sp.material === "concrete" ? shade(sp.tint, 0.85 + rng.next() * 0.25) : 0 };
  };
  for (const run of work.runs) {
    const { w, material, tint } = look(run.species);
    const cells = runCells(run, cellsX);
    const first = centre(cells[0]!),
      last = centre(cells.at(-1)!);
    if (run.axis === "x") {
      // Lungo X il tratto può attraversare il confine del periodo: un pezzo per cella, fusi dove sono contigui.
      b.ref = { kind: "mass", key: ALONG_X };
      const half = STRIP.module / 2;
      const pieces = cells
        .map((c, n) => {
          const x = centre(c).x;
          let lo = x - half,
            hi = x + half;
          // Il tratto comincia e finisce al centro delle celle estreme (dove ci sono i giunti).
          if (n === 0) [lo, hi] = run.sign > 0 ? [x, hi] : [lo, x];
          if (n === cells.length - 1) [lo, hi] = run.sign > 0 ? [lo, x] : [x, hi];
          return [lo, hi];
        })
        .sort((a, c) => a[0]! - c[0]!);
      const merged: number[][] = [];
      for (const piece of pieces) {
        const prev = merged.at(-1);
        if (prev && Math.abs(prev[1]! - piece[0]!) < 1e-9) prev[1] = piece[1]!;
        else merged.push([...piece]);
      }
      for (const [x0, x1] of merged) if (x1! - x0! > 1e-9) b.box(material, { x: (x0! + x1!) / 2, y: first.y, z: first.z }, { x: x1! - x0!, y: w, z: w }, tint);
    } else if (run.axis === "y") {
      b.ref = { kind: "mass", key: "costruttori" };
      const y0 = Math.min(first.y, last.y),
        y1 = Math.max(first.y, last.y);
      b.box(material, { x: first.x, y: (y0 + y1) / 2, z: first.z }, { x: w, y: y1 - y0 + w, z: w }, tint);
      // Pilastri pesanti: anelli scuri ogni tre celle, per dare scala.
      if (run.species === "pesante") for (let y = y0 + cs * 1.5; y < y1; y += cs * 3) b.box("dark", { x: first.x, y, z: first.z }, { x: w * 1.3, y: cs * 0.15, z: w * 1.3 });
    } else {
      b.ref = { kind: "mass", key: "costruttori" };
      const z0 = Math.min(first.z, last.z),
        z1 = Math.max(first.z, last.z);
      b.box(material, { x: first.x, y: first.y, z: (z0 + z1) / 2 }, { x: w, y: w, z: z1 - z0 + w }, tint);
    }
  }
  b.ref = { kind: "mass", key: "costruttori" };
  for (const node of work.nodes) {
    const p = centre(node.cell);
    const { w, tint } = look(node.species);
    if (node.kind === "giunto") b.box("dark", p, { x: w * 1.5, y: w * 1.5, z: w * 1.5 });
    else {
      // Costruttore bloccato: un blocco edilizio, con una fascia scura.
      const size = { x: STRIP.module * 1.6, y: cs * 2.2, z: cs * 1.4 };
      b.box("concrete", { x: p.x, y: p.y, z: Math.min(p.z, -size.z / 2 - 1) }, size, tint || shade(CONCRETE.mass, 0.9));
      b.box("dark", { x: p.x, y: p.y + size.y * 0.3, z: Math.min(p.z, -size.z / 2 - 1) }, { x: size.x * 1.04, y: cs * 0.2, z: size.z * 1.04 });
    }
  }
}

/** Partenza, provvisoria: archi monumentali ripetuti sopra il percorso. */
function startArches(b: Builder, x0: number, x1: number): void {
  b.ref = { kind: "mass", key: "archi" };
  for (let x = x0 + 12; x < x1; x += 24) {
    for (const z of [-3.2, 3.2]) b.box("concrete", { x, y: 7, z }, { x: 1.6, y: 14, z: 1.6 }, shade(CONCRETE.light, 1.05));
    b.box("concrete", { x, y: 14.5, z: 0 }, { x: 1.8, y: 1.6, z: 8 }, shade(CONCRETE.light, 1.05));
  }
}

/** Parete di fondo con `doors` porte allineate sul percorso; restituisce i centri delle porte. */
function endWall(b: Builder, doors: number, exit: boolean, s: number): Vec3[] {
  b.ref = { kind: "mass", key: "parete-fondo" };
  const spread = doors === 1 ? [0] : doors === 2 ? [-3, 3] : [-5, 0, 5];
  const width = 2.4,
    height = 3.6,
    x = STRIP.wall;
  const zs = spread.map((z) => z * Math.min(1.4, s));
  // Parete a fasce verticali, interrotta dalle porte.
  const edges = [-40, ...zs.flatMap((z) => [z - width / 2, z + width / 2]), 40];
  for (let i = 0; i < edges.length; i += 2) {
    const z0 = edges[i]!,
      z1 = edges[i + 1]!;
    b.box("concrete", { x, y: (60 * s + STRIP.bottom) / 2, z: (z0 + z1) / 2 }, { x: 3, y: 60 * s - STRIP.bottom, z: z1 - z0 }, shade(CONCRETE.mass, 0.95));
  }
  for (const z of zs) b.box("concrete", { x, y: (height + 60 * s) / 2, z }, { x: 3, y: 60 * s - height, z: width }, shade(CONCRETE.mass, 0.95));
  // Passerelle dal corridore a ciascuna porta; architravi.
  b.ref = { kind: "walkway", key: "rami" };
  for (const z of zs) {
    b.beam("concrete", { x: 0, y: -STRIP.deckThickness / 2, z: 0 }, { x, y: -STRIP.deckThickness / 2, z }, STRIP.deckThickness, STRIP.deckWidth * 0.8, CONCRETE.walkway);
    b.box(exit ? "metal" : "dark", { x: x - 1.6, y: height + 0.3, z }, { x: 0.3, y: 0.6, z: width + 0.6 });
    // Stipiti chiari: la porta si legge anche nella penombra.
    for (const side of [-1, 1]) b.box("concrete", { x: x - 1.6, y: height / 2, z: z + side * (width / 2 + 0.15) }, { x: 0.35, y: height, z: 0.3 }, shade(CONCRETE.light, 1.3));
  }
  return zs.map((z) => ({ x, y: 0, z }));
}

export function buildRoom(seed: string, room: Room): RoomBuild {
  const rng = rngFromSeed(seed, `corsa:${room.key}`);
  const b = new Builder();
  const tint = DISTRICT_TINT[room.district] ?? CONCRETE.light;
  const P = STRIP.period;
  if (room.kind === "bivio" || room.kind === "uscita") {
    // Stanza con parete di fondo: si estende all'indietro di tre periodi.
    const x0 = -3 * P;
    walkway(b, x0, 0, tint, rng);
    deckPillars(b, x0, 0);
    megaWall(b, x0, STRIP.wall + 8, -9 * room.size, 80 * room.size, room.size, rng);
    const doors = endWall(b, room.kind === "uscita" ? 1 : room.doors, room.kind === "uscita", room.size);
    return { room, primitives: b.primitives, periodic: false, angle: 0, doors };
  }
  walkway(b, 0, P, tint, rng);
  deckPillars(b, 0, P);
  if (room.kind === "partenza") startArches(b, 0, P);
  builderArchitecture(b, room, seed);
  const angle = roomAngle(room);
  // Pendenza: la striscia si inclina restando periodica; le strutture verticali restano verticali.
  const tan = Math.tan(angle);
  // Seguono la pendenza i pezzi orizzontali lunghi lungo X: passerella, corrimano, fasce delle pareti.
  // Le travi dei Builders lungo X seguono la pendenza: ogni copia della striscia è più in alto della precedente, e una trave
  // orizzontale si spezzerebbe dove attraversa il confine del periodo.
  const follows = (p: Primitive): boolean =>
    p.shape === "box" && ((p.ref.kind === "walkway" && p.scale.x > 1) || p.ref.key === ALONG_X || (p.scale.x >= STRIP.module * 2 && p.scale.y < 4));
  const primitives = b.primitives.map((p) => {
    const x = ((p.position.x % P) + P) % P;
    const position = { ...p.position, x, y: p.position.y + x * tan };
    return follows(p) ? { ...p, position, rotation: { ...p.rotation, z: p.rotation.z + angle }, scale: { ...p.scale, x: p.scale.x / Math.cos(angle) } } : { ...p, position };
  });
  return { room, primitives, periodic: true, angle, doors: [] };
}

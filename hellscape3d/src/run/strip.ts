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
 * Blame!, specifica §6). Nelle stanze ripetute la megastruttura è composta con i
 * pezzi del catalogo (`composition.ts`), alle spalle del percorso.
 */
import { Builder, CONCRETE, DISTRICT_TINT, KIT, shade, type Primitive } from "../kit/kit.ts";
import { rngFromSeed, type Rng } from "../logic/rng.ts";
import type { Vec3 } from "../layout/types.ts";
import { composeRoom, type Composition } from "./composition.ts";
import type { Room } from "./rooms.ts";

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
  /** Megastruttura composta con i pezzi del catalogo (stanze ripetute). */
  composition: Composition | null;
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
 * Strato lontano: grandi sagome semplici (torri, muraglie, solette) oltre la
 * megastruttura composta, che la foschia sfuma. Riempie lo sfondo senza il
 * costo dei pezzi del catalogo. PROVVISORIO.
 */
export const FAR = Object.freeze({ near: 70, far: 190, items: 10 });

function farLayer(b: Builder, room: Room, seed: string): void {
  const rng = rngFromSeed(seed, `lontano:${room.key}`);
  const P = STRIP.period;
  const near = FAR.near * Math.max(1, room.size);
  b.ref = { kind: "mass", key: "lontano" };
  for (let i = 0; i < FAR.items; i++) {
    const x = rng.next() * P,
      z = -(near + rng.next() * (FAR.far - near));
    // Colore piatto (materiale senza luci): poco più scuro della foschia, che lo sfuma con la distanza.
    const tint = shade(0x3a3e46, 0.7 + rng.next() * 0.35);
    const kind = rng.next();
    if (kind < 0.45) {
      // Torre o pilone: dal fondo fino a una quota a caso.
      const w = 6 + rng.next() * 20,
        top = -40 + rng.next() * 220;
      b.box("far", { x, y: (top + STRIP.bottom * 1.5) / 2, z }, { x: w, y: top - STRIP.bottom * 1.5, z: w * (0.6 + rng.next() * 0.8) }, tint);
    } else if (kind < 0.75) {
      // Muraglia parallela al percorso.
      const length = 20 + rng.next() * 28,
        h = 40 + rng.next() * 140,
        y = -60 + rng.next() * 120;
      b.box("far", { x, y, z }, { x: length, y: h, z: 3 + rng.next() * 6 }, tint);
    } else {
      // Soletta sospesa, vista di taglio.
      const length = 20 + rng.next() * 28;
      b.box("far", { x, y: -80 + rng.next() * 200, z }, { x: length, y: 1.5 + rng.next() * 2.5, z: 15 + rng.next() * 30 }, tint);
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
    return { room, primitives: b.primitives, periodic: false, angle: 0, doors, composition: null };
  }
  walkway(b, 0, P, tint, rng);
  deckPillars(b, 0, P);
  if (room.kind === "partenza") startArches(b, 0, P);
  farLayer(b, room, seed);
  const angle = roomAngle(room);
  // Pendenza: la striscia si inclina restando periodica; le strutture verticali restano verticali.
  const tan = Math.tan(angle);
  // Seguono la pendenza i pezzi orizzontali lunghi lungo X del percorso: passerella e corrimano.
  const follows = (p: Primitive): boolean => p.shape === "box" && ((p.ref.kind === "walkway" && p.scale.x > 1) || (p.scale.x >= STRIP.module * 2 && p.scale.y < 4));
  const path = b.primitives.map((p) => {
    const x = ((p.position.x % P) + P) % P;
    const position = { ...p.position, x, y: p.position.y + x * tan };
    return follows(p) ? { ...p, position, rotation: { ...p.rotation, z: p.rotation.z + angle }, scale: { ...p.scale, x: p.scale.x / Math.cos(angle) } } : { ...p, position };
  });
  // Megastruttura: i pezzi del catalogo, già riportati nel periodo e alzati lungo la pendenza in blocco (composition.ts).
  const composition = composeRoom(seed, room, P, tan, path);
  return { room, primitives: [...path, ...composition.primitives], periodic: true, angle, doors: [], composition };
}

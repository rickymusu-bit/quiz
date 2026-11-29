/**
 * Quello che la camera di una stanza ripetuta inquadra, per la composizione
 * (run/composition.ts). Per alcune posizioni del corridore lungo il periodo
 * proietta le primitive sullo schermo di riferimento e tiene:
 * - una griglia di copertura: quanta parte dell'inquadratura è occupata da
 *   qualcosa entro la distanza in cui la foschia lascia ancora vedere;
 * - la zona del percorso e dei corridori, che nulla in primo piano deve coprire
 *   (anche con la camera più vicina della domanda).
 * Il fov della camera è verticale: in uno schermo verticale l'altezza
 * inquadrata è la stessa e la larghezza minore, quindi basta lo schermo
 * orizzontale di riferimento. Puro, senza Three.js; un test confronta la
 * proiezione con three.js.
 */
import { primitiveCorners } from "../kit/bounds.ts";
import type { Primitive } from "../kit/kit.ts";
import type { Vec3 } from "../layout/types.ts";
import type { Rng } from "../logic/rng.ts";
import { poseFor, type CameraPose, type RoomShot } from "./camera.ts";

export const VIEW = Object.freeze({
  /** Schermo di riferimento (orizzontale). */
  aspect: 16 / 9,
  columns: 32,
  rows: 18,
  /** Posizioni del corridore nel periodo su cui si misura la copertura. */
  offsets: 4,
  /** Distanza oltre la quale un pezzo non conta per la copertura: la foschia lo ha quasi cancellato. */
  maxDepth: 120,
  /** Distanza minima dalla camera: più vicino, un pezzo riempirebbe lo schermo. */
  near: 2,
});

/** Zona dei corridori attorno al punto del percorso inquadrato (il primo corridore sta in x = 0). */
const RUNNERS = { min: { x: -4, y: 0, z: -1.5 }, max: { x: 1.5, y: 2.2, z: 1.5 } };

export interface Eye {
  position: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  tanX: number;
  tanY: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a.x, a.y, a.z);
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};

/** Camera di una posa, spostata lungo il percorso di `shift` (il corridore avanza, il mondo resta). */
export function eyeOf(pose: CameraPose, aspect: number, shift: Vec3 = { x: 0, y: 0, z: 0 }): Eye {
  const position = { x: pose.position[0] + shift.x, y: pose.position[1] + shift.y, z: pose.position[2] + shift.z };
  const target = { x: pose.target[0] + shift.x, y: pose.target[1] + shift.y, z: pose.target[2] + shift.z };
  const forward = unit(sub(target, position));
  const right = unit(cross(forward, { x: 0, y: 1, z: 0 }));
  const tanY = Math.tan((pose.fov * Math.PI) / 360);
  return { position, forward, right, up: cross(right, forward), tanY, tanX: tanY * aspect };
}

/** Coordinate normalizzate sullo schermo (−1…1 dentro l'inquadratura) e distanza lungo l'asse della camera. */
export function project(eye: Eye, p: Vec3, dx = 0, dy = 0): { u: number; v: number; depth: number } {
  const x = p.x + dx - eye.position.x,
    y = p.y + dy - eye.position.y,
    z = p.z - eye.position.z;
  const depth = x * eye.forward.x + y * eye.forward.y + z * eye.forward.z;
  return { u: (x * eye.right.x + y * eye.right.y + z * eye.right.z) / (depth * eye.tanX), v: (x * eye.up.x + y * eye.up.y + z * eye.up.z) / (depth * eye.tanY), depth };
}

type P2 = { u: number; v: number };

/** Inviluppo convesso (catena monotona), in senso antiorario. */
function hull(points: P2[]): P2[] {
  const p = [...points].sort((a, b) => a.u - b.u || a.v - b.v);
  const turn = (o: P2, a: P2, b: P2): number => (a.u - o.u) * (b.v - o.v) - (a.v - o.v) * (b.u - o.u);
  const lower: P2[] = [],
    upper: P2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && turn(lower.at(-2)!, lower.at(-1)!, q) <= 0) lower.pop();
    lower.push(q);
  }
  for (const q of p.reverse()) {
    while (upper.length >= 2 && turn(upper.at(-2)!, upper.at(-1)!, q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Celle della griglia il cui centro cade nel poligono convesso. */
function cellsIn(poly: P2[], out: number[]): void {
  if (poly.length < 3) return;
  const { columns: C, rows: R } = VIEW;
  const toCol = (u: number) => ((u + 1) / 2) * C - 0.5,
    toRow = (v: number) => ((v + 1) / 2) * R - 0.5;
  let minU = Infinity,
    maxU = -Infinity,
    minV = Infinity,
    maxV = -Infinity;
  for (const q of poly) {
    if (q.u < minU) minU = q.u;
    if (q.u > maxU) maxU = q.u;
    if (q.v < minV) minV = q.v;
    if (q.v > maxV) maxV = q.v;
  }
  const c0 = Math.max(0, Math.ceil(toCol(minU))),
    c1 = Math.min(C - 1, Math.floor(toCol(maxU))),
    r0 = Math.max(0, Math.ceil(toRow(minV))),
    r1 = Math.min(R - 1, Math.floor(toRow(maxV)));
  if (c0 > c1 || r0 > r1) return;
  for (let r = r0; r <= r1; r++) {
    const v = ((r + 0.5) / R) * 2 - 1;
    for (let c = c0; c <= c1; c++) {
      const u = ((c + 0.5) / C) * 2 - 1;
      let inside = true;
      for (let i = 0; i < poly.length && inside; i++) {
        const a = poly[i]!,
          b = poly[(i + 1) % poly.length]!;
        if ((b.u - a.u) * (v - a.v) - (b.v - a.v) * (u - a.u) < 0) inside = false;
      }
      if (inside) out.push(r * C + c);
    }
  }
}

/** Celle coperte da un pezzo per ciascuna camera; `close`: qualche vertice è troppo vicino alla camera o dietro. */
export interface Footprint {
  cells: number[][];
  close: boolean;
}

export class RoomView {
  /** Camere per la copertura: inquadratura normale, una per posizione del corridore. */
  readonly eyes: Eye[];
  /** Camere per la zona protetta: anche quelle della domanda, più vicine. */
  private readonly guards: Eye[];
  private readonly covered: Uint8Array[];
  private readonly protectedCells: Uint8Array[];
  private readonly period: number;
  private readonly tan: number;

  constructor(shot: RoomShot, period: number, tan: number, path: readonly Primitive[] = []) {
    this.period = period;
    this.tan = tan;
    const shifts = Array.from({ length: VIEW.offsets }, (_, i) => (i * period) / VIEW.offsets).map((x) => ({ x, y: x * tan, z: 0 }));
    this.eyes = shifts.map((s) => eyeOf(poseFor(shot), VIEW.aspect, s));
    this.guards = [...this.eyes, ...shifts.map((s) => eyeOf(poseFor(shot, { question: true }), VIEW.aspect, s))];
    const size = VIEW.columns * VIEW.rows;
    this.covered = this.eyes.map(() => new Uint8Array(size));
    this.protectedCells = this.guards.map(() => new Uint8Array(size));
    // Zona protetta: il percorso (passerella e ringhiere) e i corridori.
    const runnerBox: Primitive = {
      shape: "box",
      material: "dark",
      position: { x: (RUNNERS.min.x + RUNNERS.max.x) / 2, y: (RUNNERS.min.y + RUNNERS.max.y) / 2, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: RUNNERS.max.x - RUNNERS.min.x, y: RUNNERS.max.y - RUNNERS.min.y, z: RUNNERS.max.z - RUNNERS.min.z },
      color: 0,
      ref: { kind: "walkway", key: "corridori" },
    };
    const guarded = [...path.filter((p) => p.ref.kind === "walkway"), ...shifts.map((s) => ({ ...runnerBox, position: { ...runnerBox.position, x: runnerBox.position.x + s.x, y: runnerBox.position.y + s.y } }))];
    this.guards.forEach((eye, i) => {
      const cells: number[] = [];
      for (const p of guarded) this.primitiveCells(eye, p, Infinity, cells);
      for (const c of cells) this.protectedCells[i]![c] = 1;
    });
    if (path.length > 0) this.cover(this.footprint(path));
  }

  /** Celle dell'inquadratura coperte da una primitiva, con tutte le sue copie nella striscia. */
  private primitiveCells(eye: Eye, p: Primitive, maxDepth: number, out: number[], small = false): boolean {
    let corners: Vec3[] | null = null;
    // Sfera d'ingombro: scarta subito le copie che non possono entrare nell'inquadratura.
    const radius = Math.hypot(p.scale.x, p.scale.y, p.scale.z) * 0.75;
    let close = false;
    for (let k = -8; k <= 8; k++) {
      const dx = k * this.period,
        dy = dx * this.tan;
      const d = { x: p.position.x + dx - eye.position.x, y: p.position.y + dy - eye.position.y, z: p.position.z - eye.position.z };
      const depth = dot(d, eye.forward);
      if (depth + radius < VIEW.near || depth - radius > maxDepth) continue;
      const reach = Math.max(depth + radius, 0);
      if (Math.abs(dot(d, eye.right)) - radius > reach * eye.tanX * 3 || Math.abs(dot(d, eye.up)) - radius > reach * eye.tanY * 3) continue;
      // Per la copertura: più piccola di mezza cella non ne copre il centro.
      if (small && depth > VIEW.near + radius && radius / (depth * eye.tanY) < 1 / VIEW.rows) continue;
      corners ??= primitiveCorners(p);
      const projected = corners.map((c) => project(eye, c, dx, dy));
      if (projected.every((q) => q.depth > maxDepth)) continue;
      if (projected.some((q) => q.depth < VIEW.near)) {
        // Attraversa il piano vicino della camera: lo si segnala se la parte davanti entra (o quasi) nell'inquadratura,
        // altrimenti è una copia di lato, alle spalle della camera.
        if (projected.some((q) => q.depth >= VIEW.near && Math.abs(q.u) < 3 && Math.abs(q.v) < 3)) close = true;
        continue;
      }
      if (projected.every((q) => q.u > 1) || projected.every((q) => q.u < -1) || projected.every((q) => q.v > 1) || projected.every((q) => q.v < -1)) continue;
      cellsIn(hull(projected), out);
    }
    return close;
  }

  footprint(prims: readonly Primitive[]): Footprint {
    let close = false;
    const cells = this.eyes.map((eye) => {
      const out: number[] = [];
      for (const p of prims) close = this.primitiveCells(eye, p, VIEW.maxDepth, out, true) || close;
      return out;
    });
    return { cells, close };
  }

  /** Il pezzo copre (in parte) il percorso o i corridori per qualche posizione del corridore o con la camera della domanda. */
  occludes(prims: readonly Primitive[]): boolean {
    return this.guards.some((eye, i) => {
      const out: number[] = [];
      for (const p of prims) if (this.primitiveCells(eye, p, Infinity, out)) return true;
      return out.some((c) => this.protectedCells[i]![c] === 1);
    });
  }

  cover(f: Footprint): void {
    f.cells.forEach((cells, i) => {
      for (const c of cells) this.covered[i]![c] = 1;
    });
  }

  /** Celle nuove che il pezzo coprirebbe, sommate sulle camere. */
  gain(f: Footprint): number {
    let n = 0;
    f.cells.forEach((cells, i) => {
      for (const c of new Set(cells)) if (this.covered[i]![c] === 0) n++;
    });
    return n;
  }

  /** Quota media dell'inquadratura coperta. */
  coverage(): number {
    let n = 0;
    for (const grid of this.covered) for (const c of grid) n += c;
    return n / (this.covered.length * VIEW.columns * VIEW.rows);
  }

  /**
   * Punto a caso dietro una cella scoperta, a una distanza fra `near` e `far` lungo il raggio,
   * nelle coordinate della striscia prima della pendenza (come i nuclei della composizione).
   */
  sample(rng: Rng, near: number, far: number): { at: Vec3; depth: number } | null {
    const i = Math.floor(rng.next() * this.eyes.length);
    const grid = this.covered[i]!;
    const free: number[] = [];
    grid.forEach((c, index) => c === 0 && free.push(index));
    if (free.length === 0) return null;
    const cell = free[Math.floor(rng.next() * free.length)]!;
    const u = (((cell % VIEW.columns) + rng.next()) / VIEW.columns) * 2 - 1,
      v = ((Math.floor(cell / VIEW.columns) + rng.next()) / VIEW.rows) * 2 - 1;
    const eye = this.eyes[i]!;
    const depth = near + rng.next() * (far - near);
    const dir = { x: eye.forward.x + u * eye.tanX * eye.right.x + v * eye.tanY * eye.up.x, y: eye.forward.y + u * eye.tanX * eye.right.y + v * eye.tanY * eye.up.y, z: eye.forward.z + u * eye.tanX * eye.right.z + v * eye.tanY * eye.up.z };
    const p = { x: eye.position.x + dir.x * depth, y: eye.position.y + dir.y * depth, z: eye.position.z + dir.z * depth };
    return { at: { x: p.x, y: p.y - p.x * this.tan, z: p.z }, depth };
  }
}
